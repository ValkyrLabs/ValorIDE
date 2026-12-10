import { Anthropic } from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { withRetry } from "../retry";
import { ApiHandler } from "../";
import {
  ApiHandlerOptions,
  ModelInfo,
  openAiNativeDefaultModelId,
  OpenAiNativeModelId,
  openAiNativeModels,
} from "@shared/api";
import { convertToOpenAiMessages } from "../transform/openai-format";
import { ApiStream } from "../transform/stream";
import type { ChatCompletionReasoningEffort } from "openai/resources/chat/completions";
import type {
  EasyInputMessage,
  ResponseInputMessageContentList,
  ResponseStreamEvent,
} from "openai/resources/responses/responses";
import {
  resolveOpenAiNativeAuth,
  OpenAiNativeAuth,
} from "./openai-native-auth";
import { normalizeOpenAiUsageChunk } from "../transform/openai-usage";
import {
  OpenAiSummaryStream,
  isOpenAiResponsesCompletedEvent,
  takeOpenAiResponsesEventsThroughCompletion,
} from "./openai-native-events";

interface OpenAiNativeHandlerOptions {
  openAiNativeApiKey?: string;
  reasoningEffort?: string;
  apiModelId?: string;
}

const OPENAI_NATIVE_REASONING_SUMMARY = "detailed" as const;
// Codex OAuth transport matches OpenClaw; never send this grant to Platform.
const OPENAI_CODEX_BASE_URL = "https://chatgpt.com/backend-api/codex";
const OPENAI_PLATFORM_BASE_URL = "https://api.openai.com/v1";

export class OpenAiNativeHandler implements ApiHandler {
  private options: OpenAiNativeHandlerOptions;
  private client: OpenAI | undefined;
  private clientAuth: OpenAiNativeAuth | undefined;

  constructor(options: OpenAiNativeHandlerOptions) {
    this.options = options;
  }

  private async ensureClient(): Promise<{
    client: OpenAI;
    auth: OpenAiNativeAuth;
  }> {
    const auth = await resolveOpenAiNativeAuth({
      openAiNativeApiKey: this.options.openAiNativeApiKey,
    });
    if (!auth) {
      this.client = undefined;
      this.clientAuth = undefined;
      throw new Error(
        "OpenAI authentication is required. Connect ChatGPT OAuth in ValorIDE settings, run `codex login`, or provide an OpenAI API key.",
      );
    }
    if (auth.mode === "oauth" && !auth.accountId) {
      this.client = undefined;
      this.clientAuth = undefined;
      throw new Error(
        "Your ChatGPT OAuth session is missing its account ID. Reconnect ChatGPT OAuth in ValorIDE settings or run `codex login` again.",
      );
    }
    if (
      !this.client ||
      this.clientAuth?.mode !== auth.mode ||
      this.clientAuth?.token !== auth.token ||
      (auth.mode === "oauth" &&
        this.clientAuth?.mode === "oauth" &&
        this.clientAuth.accountId !== auth.accountId)
    ) {
      try {
        this.client = new OpenAI({
          apiKey: auth.token,
          baseURL:
            auth.mode === "oauth"
              ? OPENAI_CODEX_BASE_URL
              : OPENAI_PLATFORM_BASE_URL,
          ...(auth.mode === "oauth"
            ? {
                defaultHeaders: {
                  "ChatGPT-Account-Id": auth.accountId!,
                  "OpenAI-Beta": "responses=experimental",
                  originator: "valoride",
                  Accept: "text/event-stream",
                },
              }
            : {}),
        });
        this.clientAuth = auth;
      } catch (error: any) {
        throw new Error(`Error creating OpenAI client: ${error.message}`);
      }
    }
    return { client: this.client, auth };
  }

  private async *yieldUsage(
    info: ModelInfo,
    usage: OpenAI.Completions.CompletionUsage | undefined,
  ): ApiStream {
    yield normalizeOpenAiUsageChunk(info, usage);
  }

  private convertToResponsesInput(
    messages: Anthropic.Messages.MessageParam[],
  ): EasyInputMessage[] {
    return messages
      .map((message): EasyInputMessage | undefined => {
        if (typeof message.content === "string") {
          return {
            role: message.role,
            content: message.content,
          };
        }

        if (message.role === "assistant") {
          const text = message.content
            .map((part) => {
              if (part.type === "text") return part.text;
              if (part.type === "tool_use") {
                return `<${part.name}>\n${JSON.stringify(part.input)}\n</${part.name}>`;
              }
              return "";
            })
            .filter(Boolean)
            .join("\n\n");

          return text
            ? {
                role: "assistant",
                content: text,
              }
            : undefined;
        }

        const content = message.content.reduce<ResponseInputMessageContentList>(
          (acc, part) => {
            if (part.type === "text") {
              acc.push({ type: "input_text", text: part.text });
            } else if (part.type === "image") {
              acc.push({
                type: "input_image",
                detail: "auto",
                image_url:
                  part.source.type === "base64"
                    ? `data:${part.source.media_type};base64,${part.source.data}`
                    : part.source.url,
              });
            } else if (part.type === "tool_result") {
              const toolText =
                typeof part.content === "string"
                  ? part.content
                  : (part.content ?? [])
                      .map((block) => {
                        if (block.type === "text") return block.text;
                        if (block.type === "image") {
                          return "(tool result image omitted from Responses input)";
                        }
                        return "";
                      })
                      .filter(Boolean)
                      .join("\n");
              acc.push({
                type: "input_text",
                text: `<tool_result id="${part.tool_use_id}">\n${toolText}\n</tool_result>`,
              });
            }
            return acc;
          },
          [],
        );

        return {
          role: message.role,
          content,
        };
      })
      .filter((message): message is EasyInputMessage => Boolean(message));
  }

  private async *createResponsesMessage(
    systemPrompt: string,
    messages: Anthropic.Messages.MessageParam[],
    client: OpenAI,
    isOAuth: boolean,
  ): ApiStream {
    const model = this.getModel();
    if (
      (model.id === "gpt-6.2-sol" || model.id === "gpt-6.2-astra") &&
      this.options.reasoningEffort === "none"
    ) {
      throw new Error(`${model.id} does not support reasoning effort "none".`);
    }
    const summaries = new OpenAiSummaryStream();
    const stream = await client.responses.create({
      model: model.id,
      instructions: isOAuth
        ? systemPrompt || "You are a helpful assistant."
        : systemPrompt,
      input: this.convertToResponsesInput(messages),
      stream: true,
      ...(isOAuth ? { store: false } : {}),
      reasoning: {
        effort:
          (this.options.reasoningEffort as ChatCompletionReasoningEffort) ||
          "medium",
        summary: OPENAI_NATIVE_REASONING_SUMMARY,
      },
    });

    for await (const event of takeOpenAiResponsesEventsThroughCompletion(
      stream as AsyncIterable<ResponseStreamEvent>,
    )) {
      const reasoningText = summaries.consume(event);
      if (reasoningText) {
        yield {
          type: "reasoning",
          reasoning: reasoningText,
        };
      }

      if (isOpenAiResponsesCompletedEvent(event)) {
        const response = (event as { response?: OpenAI.Responses.Response })
          .response;
        if (response?.status === "failed") {
          throw new Error(response.error?.message || "OpenAI response failed");
        }
        if (response?.status === "incomplete") {
          throw new Error(
            "OpenAI response ended before completion. Retry the request or reduce its size.",
          );
        }
        yield normalizeOpenAiUsageChunk(model.info, response?.usage);
        continue;
      }

      switch (event.type) {
        case "response.output_text.delta":
        case "response.refusal.delta":
          if (event.delta) {
            yield {
              type: "text",
              text: event.delta,
            };
          }
          break;
        case "response.failed":
          throw new Error(
            event.response.error?.message || "OpenAI response failed",
          );
        case "response.incomplete":
          throw new Error(
            "OpenAI response ended before completion. Retry the request or reduce its size.",
          );
        case "error":
          throw new Error(event.message || "OpenAI response stream failed");
      }
    }
  }

  @withRetry()
  async *createMessage(
    systemPrompt: string,
    messages: Anthropic.Messages.MessageParam[],
  ): ApiStream {
    const { client, auth } = await this.ensureClient();
    const model = this.getModel();

    if (auth.mode === "oauth") {
      try {
        yield* this.createResponsesMessage(
          systemPrompt,
          messages,
          client,
          true,
        );
      } catch (error: any) {
        if (error?.status === 401) {
          this.client = undefined;
          this.clientAuth = undefined;
          throw new Error(
            "Your ChatGPT OAuth session was rejected. Reconnect ChatGPT OAuth in ValorIDE settings or run `codex login` again.",
          );
        }
        if (error?.status === 403) {
          throw new Error(
            "Your ChatGPT account cannot use this Codex model. Check your ChatGPT subscription and workspace access, or select an available model.",
          );
        }
        throw error;
      }
      return;
    }

    switch (model.id) {
      case "gpt-6.2-sol":
      case "gpt-6.2-astra":
      case "gpt-6.1-sol":
      case "gpt-6-astra":
      case "gpt-6-luna":
      case "gpt-5.6-sol":
      case "gpt-5.6-terra":
      case "gpt-5.6-luna":
      case "gpt-5.5":
      case "gpt-5.4":
      case "gpt-5.4-mini":
      case "gpt-5.4-nano":
        yield* this.createResponsesMessage(
          systemPrompt,
          messages,
          client,
          false,
        );
        break;
      default: {
        const stream = await client.chat.completions.create({
          model: model.id,
          // max_completion_tokens: this.getModel().info.maxTokens,
          temperature: 0,
          messages: [
            { role: "system", content: systemPrompt },
            ...convertToOpenAiMessages(messages),
          ],
          stream: true,
          stream_options: { include_usage: true },
        });

        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta;
          if (delta?.content) {
            yield {
              type: "text",
              text: delta.content,
            };
          }
          if (
            delta &&
            "reasoning_content" in delta &&
            delta.reasoning_content
          ) {
            yield {
              type: "reasoning",
              reasoning: (delta.reasoning_content as string | undefined) || "",
            };
          }
          if (chunk.usage) {
            // Only last chunk contains usage
            yield* this.yieldUsage(model.info, chunk.usage);
          }
        }
      }
    }
  }

  getModel(): { id: OpenAiNativeModelId; info: ModelInfo } {
    const modelId = this.options.apiModelId;
    if (modelId && modelId in openAiNativeModels) {
      const id = modelId as OpenAiNativeModelId;
      return { id, info: openAiNativeModels[id] };
    }
    return {
      id: openAiNativeDefaultModelId,
      info: openAiNativeModels[openAiNativeDefaultModelId],
    };
  }
}
