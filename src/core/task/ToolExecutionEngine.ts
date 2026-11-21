import * as path from "path";
import { serializeError } from "serialize-error";
import cloneDeep from "clone-deep";
import { setTimeout as setTimeoutPromise } from "node:timers/promises";
import * as vscode from "vscode";
import { Anthropic } from "@anthropic-ai/sdk";
import {
  BrowserAction,
  BrowserActionResult,
  browserActions,
  ValorIDEAsk,
  ValorIDESay,
  ValorIDEAskUseMcpServer,
  ValorIDESayBrowserAction,
  ValorIDESayTool,
} from "@shared/ExtensionMessage";
import { formatResponse } from "@core/prompts/responses";

import { extractTextFromFile } from "@integrations/misc/extract-text";
import { listFiles } from "@services/glob/list-files";
import { parseSourceCodeForDefinitionsTopLevel } from "@services/tree-sitter";
import { regexSearchFiles } from "@services/ripgrep";
import { fixModelHtmlEscaping, removeInvalidChars } from "@utils/string";
import { fileExistsAtPath } from "@utils/fs";
import { getReadablePath, isLocatedInWorkspace } from "@utils/path";
import { constructNewFileContent } from "@core/assistant-message/diff";
import { findLast, parsePartialArrayString } from "@shared/array";
import {
  combineCommandSequences,
  COMMAND_REQ_APP_STRING,
} from "@shared/combineCommandSequences";
import { loadMcpDocumentation } from "@core/prompts/loadMcpDocumentation";
import {
  AssistantMessageContent,
  normalizeToolUseName,
  ToolParamName,
  ToolUseName,
} from "@core/assistant-message";
import { ToolDescriptionHelper } from "./ToolDescriptionHelper";
import { TagProcessingUtils } from "./TagProcessingUtils";
import { ToolApprovalManager } from "./ToolApprovalManager";
import { ToolManager, ToolContext } from "./tools";
import type { ToolExecutionOutcome } from "./tools/BaseToolHandler";
import { Logger } from "@services/logging/Logger";
import { ValorIDEHookService } from "@core/hooks/ValorIDEHookService";
import { mutatesWorkspaceDuringStreaming } from "./InitialCheckpointCoordinator";
import { SPECIALIST_REFERENCE_SCHEME } from "@integrations/specialists/specialistContract";
import type { SpecialistProfile } from "@integrations/specialists/SpecialistCatalog";

type ToolResponse =
  | string
  | Array<Anthropic.TextBlockParam | Anthropic.ImageBlockParam>;
type ToolFeedback = { text?: string; images?: string[] };

/**
 * Core tool execution engine that handles all tool implementations
 * Extracted from the massive switch statement in Task.presentAssistantMessage
 */
export class ToolExecutionEngine {
  private toolApprovalManager: ToolApprovalManager;
  private toolManager: ToolManager;
  private hookService: ValorIDEHookService;

  constructor(
    private task: any, // Task reference for accessing methods and properties
    private cwd: string,
  ) {
    this.toolApprovalManager = new ToolApprovalManager(
      this.task.autoApprovalSettings,
      this.task.ask.bind(this.task),
      this.task.say.bind(this.task),
    );
    this.hookService = new ValorIDEHookService({
      cwd: this.cwd,
      taskId: this.task.taskId,
      // Workspace hooks run before ordinary tool approval and are not ACP permissions.
      enabled: this.task.isExternalAgentTask?.() ? false : undefined,
    });

    // Create ToolContext from task properties
    const toolContext: ToolContext = {
      // Core services
      valorideIgnoreController: this.task.valorideIgnoreController,
      fileContextTracker: this.task.fileContextTracker,
      diffViewProvider: this.task.diffViewProvider,
      terminalManager: this.task.terminalManager,
      browserSession: this.task.browserSession,
      mcpHub: this.task.mcpHub,
      urlContentFetcher: this.task.urlContentFetcher,
      workspaceTracker: this.task.workspaceTracker,
      checkpointTracker: this.task.checkpointTracker,
      api: this.task.api,
      getProcedureClient: this.task.getProcedureClient?.bind(this.task),
      getChatMode: () => this.task.chatSettings?.mode,
      isTaskActive: () => !this.task.abort && !this.task.abandoned,
      isExternalAgentTask: () => this.task.isExternalAgentTask?.() === true,
      recordAutoApprovedRequest: () => {
        this.task.consecutiveAutoApprovedRequestsCount++;
      },
      recordCommandEvidence: (command, result) => {
        this.task.recordCommandEvidence(command, result);
      },
      shouldAutoApproveCommand: this.task.shouldAutoApproveCommand?.bind(
        this.task,
      ),
      recordCommandApproval: this.task.recordCommandApproval?.bind(this.task),
      recordCommandOutcome: this.task.recordCommandOutcome?.bind(this.task),

      // State
      taskId: this.task.taskId,
      cwd: this.cwd,
      get autoApprovalSettings() {
        return task.autoApprovalSettings;
      },
      didEditFile: this.task.didEditFile,
      get consecutiveMistakeCount() {
        return task.consecutiveMistakeCount;
      },
      set consecutiveMistakeCount(value: number) {
        task.consecutiveMistakeCount = value;
      },
      get consecutiveAutoApprovedRequestsCount() {
        return task.consecutiveAutoApprovedRequestsCount;
      },
      set consecutiveAutoApprovedRequestsCount(value: number) {
        task.consecutiveAutoApprovedRequestsCount = value;
      },

      // Callbacks
      say: this.task.say.bind(this.task),
      ask: this.task.ask.bind(this.task),
      saveCheckpoint: () => this.task.saveCheckpoint(false, true),
      shouldAutoApproveTool: this.task.shouldAutoApproveTool.bind(this.task),
      shouldAutoApproveToolWithPath:
        this.task.shouldAutoApproveToolWithPath.bind(this.task),
      sayAndCreateMissingParamError:
        this.task.sayAndCreateMissingParamError.bind(this.task),
      removeLastPartialMessageIfExistsWithType:
        this.task.removeLastPartialMessageIfExistsWithType.bind(this.task),

      // Flags
      didRejectTool: false,
      didAlreadyUseTool: false,
    };

    this.toolManager = new ToolManager(toolContext);
  }

  /**
   * Execute a tool based on the block content
   */
  async executeToolBlock(
    block: AssistantMessageContent & { type: "tool_use" },
    toolDescription: () => string,
    userMessageContent: (
      | Anthropic.TextBlockParam
      | Anthropic.ImageBlockParam
    )[],
    didRejectTool: boolean,
    didAlreadyUseTool: boolean,
    removeClosingTag: (tag: ToolParamName, text?: string) => string,
    handleFeedback: (feedback?: ToolFeedback) => Promise<void> | void,
  ): Promise<{
    shouldContinue: boolean;
    didRejectTool: boolean;
    didAlreadyUseTool: boolean;
    handled: boolean;
  }> {
    const canonicalName = normalizeToolUseName(block.name);
    if (canonicalName && canonicalName !== block.name) {
      block = { ...block, name: canonicalName };
    }
    if (!block.partial)
      Logger.info(
        `[ToolExecutionEngine] executeToolBlock start name=${block.name} partial=${block.partial} didReject=${didRejectTool} didAlreadyUse=${didAlreadyUseTool}`,
      );
    if (didRejectTool) {
      // ignore any tool content after user has rejected tool once
      if (!block.partial) {
        userMessageContent.push({
          type: "text",
          text: `Skipping tool ${toolDescription()} due to user rejecting a previous tool.`,
        });
      } else {
        // partial tool after user rejected a previous tool
        userMessageContent.push({
          type: "text",
          text: `Tool ${toolDescription()} was interrupted and not executed due to user rejecting a previous tool.`,
        });
      }
      return {
        shouldContinue: false,
        didRejectTool,
        didAlreadyUseTool,
        handled: true,
      };
    }

    if (didAlreadyUseTool) {
      // ignore any content after a tool has already been used
      userMessageContent.push({
        type: "text",
        text: formatResponse.toolAlreadyUsed(block.name),
      });
      return {
        shouldContinue: false,
        didRejectTool,
        didAlreadyUseTool,
        handled: true,
      };
    }

    const pushToolResult = (content: ToolResponse) => {
      this.toolApprovalManager.pushToolResult(
        userMessageContent,
        content,
        toolDescription(),
      );
      // Mark that we've used a tool
      didAlreadyUseTool = true;
    };

    const handleError = async (action: string, error: Error) => {
      if (this.task.abandoned) {
        console.log(
          "Ignoring error since task was abandoned (i.e. from task cancellation after resetting)",
        );
        return;
      }
      const errorString = `Error ${action}: ${JSON.stringify({ message: error.message, stack: error.stack })}`;
      await this.task.say(
        "error",
        `Error ${action}:\n${error.message ?? JSON.stringify({ message: error.message, stack: error.stack }, null, 2)}`,
      );
      pushToolResult(formatResponse.toolError(errorString));
    };

    const appendHookContext = (context?: string) => {
      if (!context) {
        return;
      }
      userMessageContent.push({
        type: "text",
        text: `ValorIDE hook context:\n${context}`,
      });
    };

    const reference = block.name === "read_file" && block.params.path?.startsWith(SPECIALIST_REFERENCE_SCHEME)
      ? block.params.path : undefined;
    if (reference) {
      // A virtual, user-installed reference isn't a workspace file or a hook input.
      if (block.partial) return { shouldContinue: false, didRejectTool, didAlreadyUseTool, handled: true };
      const profile: SpecialistProfile | undefined = this.task.specialist;
      const active = () => vscode.workspace.isTrusted && !this.task.abort && !this.task.abandoned;
      if (!profile?.referenceKeys.includes(reference) || !active()) {
        pushToolResult("Only linked references from the active installed specialist are available.");
      } else {
        try {
          const answer = await this.task.ask("tool", JSON.stringify({
            tool: "readFile", path: reference, operationIsLocatedInWorkspace: false,
          } satisfies ValorIDESayTool), false);
          if (answer.response !== "yesButtonClicked" || !active()) {
            didRejectTool = true;
            pushToolResult("The specialist reference was not approved or the session is no longer active.");
          } else {
            const contents = await profile.readReference(reference);
            if (!active()) throw new Error("Inactive specialist session");
            pushToolResult(contents);
          }
        } catch {
          pushToolResult("The specialist reference could not be read in this session.");
        }
      }
      return { shouldContinue: true, didRejectTool, didAlreadyUseTool, handled: true };
    }

    let effectiveBlock = block;
    if (
      !block.partial &&
      block.name === "use_procedure" &&
      this.task.chatSettings?.mode !== "act"
    ) {
      const result = await this.executeSpecificTool(
        block,
        pushToolResult,
        handleError,
        removeClosingTag,
        toolDescription,
        handleFeedback,
      );
      return { ...result, handled: result.handled ?? false };
    }
    // File tools can open/create their diff target while their arguments are
    // still streaming. Join the initial snapshot before either partial or
    // complete execution reaches a workspace-mutating handler.
    if (!block.partial || mutatesWorkspaceDuringStreaming(block.name)) {
      await this.task.awaitInitialCheckpointForTool?.(
        block.name,
        !block.partial && this.hookService.hasHook("PreToolUse"),
      );
    }

    if (!block.partial) {
      if (this.hookService.findHookScripts("PreToolUse").length > 0) {
        await this.task.saveCheckpoint(false, true);
      }
      const preHookControl = await this.hookService.runPreToolUse(
        block.name,
        block.params,
      );
      appendHookContext(preHookControl?.context);

      if (
        preHookControl?.overrideInput &&
        typeof preHookControl.overrideInput === "object" &&
        !Array.isArray(preHookControl.overrideInput)
      ) {
        effectiveBlock = {
          ...block,
          params: {
            ...block.params,
            ...(preHookControl.overrideInput as Record<string, string>),
          },
        };
      }

      if (preHookControl?.cancel) {
        const reason = preHookControl.context
          ? ` Hook context: ${preHookControl.context}`
          : "";
        pushToolResult(
          `Tool ${toolDescription()} was blocked by PreToolUse.${reason}`,
        );
        await this.task.say(
          "error",
          `PreToolUse hook blocked ${block.name}.${reason}`,
        );
        return {
          shouldContinue: true,
          didRejectTool: true,
          didAlreadyUseTool: true,
          handled: true,
        };
      }
    }

    if (!effectiveBlock.partial && effectiveBlock.name !== "browser_action") {
      await this.task.browserSession.closeBrowser();
    }

    const resultStartIndex = userMessageContent.length;
    const startedAt = Date.now();
    // Execute the specific tool
    const result = await this.executeSpecificTool(
      effectiveBlock,
      pushToolResult,
      handleError,
      removeClosingTag,
      toolDescription,
      handleFeedback,
    );
    const executionTimeMs = Date.now() - startedAt;

    if (!block.partial && result.handled === true) {
      const postHookControl = await this.hookService.runPostToolUse({
        toolName: effectiveBlock.name,
        parameters: effectiveBlock.params,
        result: serializeToolResponse(
          userMessageContent.slice(resultStartIndex),
        ),
        outcome: result.outcome ?? "unknown",
        success: result.outcome === "succeeded",
        executionTimeMs,
      });
      appendHookContext(postHookControl?.context);
    }

    return {
      shouldContinue: result.shouldContinue,
      didRejectTool: result.didRejectTool || didRejectTool,
      didAlreadyUseTool: result.didAlreadyUseTool || didAlreadyUseTool,
      handled: result.handled ?? false,
    };
  }

  /**
   * Execute the specific tool using the ToolManager for refactored tools,
   * falling back to legacy implementations for unhandled tools
   */
  private async executeSpecificTool(
    block: AssistantMessageContent & { type: "tool_use" },
    pushToolResult: (content: ToolResponse) => void,
    handleError: (action: string, error: Error) => Promise<void>,
    removeClosingTag: (tag: ToolParamName, text?: string) => string,
    toolDescription: () => string,
    handleFeedback: (feedback?: ToolFeedback) => Promise<void> | void,
  ): Promise<{
    outcome?: ToolExecutionOutcome;
    shouldContinue: boolean;
    didRejectTool: boolean;
    didAlreadyUseTool: boolean;
    handled?: boolean;
  }> {
    try {
      // Try to execute with the refactored ToolManager first
      const result = await this.toolManager.executeTool(
        block,
        block.partial || false,
        false, // didRejectTool - handled at higher level
        false, // didAlreadyUseTool - handled at higher level
      );

      // If the ToolManager handled the tool
      if (result.handled || result.shouldContinue) {
        // Push the tool result if there is one
        if (result.toolResponse) {
          pushToolResult(result.toolResponse);
        }
        if (result.feedback) {
          try {
            await handleFeedback(result.feedback);
          } catch {
            // The operation has already returned. A feedback-card failure cannot
            // turn that observed result into an execution failure or prompt replay.
            pushToolResult(
              "Feedback display could not be verified. The tool result is preserved. Do not repeat the operation to repair the display.",
            );
          }
        }
        if (!block.partial)
          Logger.info(
            `[ToolExecutionEngine] Tool manager handled ${block.name} shouldContinue=${result.shouldContinue} userRejected=${result.userRejected} didAlreadyUse=${result.didAlreadyUseTool}`,
          );

        return {
          outcome:
            result.outcome ??
            (result.didRejectTool || result.userRejected
              ? "rejected"
              : "unknown"),
          shouldContinue: result.shouldContinue,
          didRejectTool: result.didRejectTool || result.userRejected || false,
          didAlreadyUseTool: result.didAlreadyUseTool || false,
          handled: true,
        };
      }

      // If ToolManager couldn't handle it, fall back to legacy implementation
      Logger.info(
        `[ToolExecutionEngine] Tool manager did not handle ${block.name}; falling back to legacy implementation`,
      );
      return {
        shouldContinue: true,
        didRejectTool: false,
        didAlreadyUseTool: false,
        handled: false,
      };
    } catch (error) {
      await handleError(`executing ${block.name}`, error as Error);
      Logger.error(
        `[ToolExecutionEngine] Error executing ${block.name}: ${(error as Error).message}`,
      );
      return {
        outcome: "failed",
        shouldContinue: false,
        didRejectTool: false,
        didAlreadyUseTool: true,
        handled: true,
      };
    }
  }

  private async executeAttemptCompletion(
    block: AssistantMessageContent & { type: "tool_use" },
    pushToolResult: (content: ToolResponse) => void,
    removeClosingTag: (tag: ToolParamName, text?: string) => string,
    toolDescription: () => string,
  ) {
    pushToolResult(
      "Attempt completion not yet implemented in refactored engine",
    );
    return {
      shouldContinue: false,
      didRejectTool: false,
      didAlreadyUseTool: true,
    };
  }
}

const serializeToolResponse = (
  content: Array<Anthropic.TextBlockParam | Anthropic.ImageBlockParam>,
): string =>
  content
    .map((part) => {
      if (part.type === "text") {
        return part.text;
      }
      if (part.type === "image") {
        const mediaType =
          part.source && "media_type" in part.source
            ? part.source.media_type
            : "unknown";
        return `[image:${mediaType}]`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .slice(0, 20_000);
