import type Anthropic from "@anthropic-ai/sdk";

/** Append reference data in the request copy, not in the stored chat or privileged prompt. */
export function attachExpertReference(
  history: Anthropic.MessageParam[],
  reference: string | undefined,
): Anthropic.MessageParam[] {
  if (!reference) return history;
  const index = history.findIndex((message) => message.role === "user");
  if (index < 0) return history;
  const message = history[index];
  const content: Anthropic.ContentBlockParam[] =
    typeof message.content === "string"
      ? [{ type: "text", text: message.content }]
      : [...message.content];
  content.push({ type: "text", text: reference });
  const copy = history.slice();
  copy[index] = { ...message, content };
  return copy;
}
