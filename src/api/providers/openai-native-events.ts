const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";

export const isOpenAiResponsesCompletedEvent = (event: unknown): boolean =>
  isRecord(event) &&
  (event.type === "response.completed" || event.type === "response.done");

/**
 * OpenAI's `response.completed` (Codex also uses `response.done`) ends a Responses
 * stream. Stop consuming there so a transport that remains open cannot leave
 * ValorIDE in a permanent streaming/Working state.
 */
export async function* takeOpenAiResponsesEventsThroughCompletion<T>(
  events: AsyncIterable<T>,
): AsyncGenerator<T> {
  for await (const event of events) {
    yield event;
    if (isOpenAiResponsesCompletedEvent(event)) {
      return;
    }
  }
}

/** The API sends both token deltas and complete snapshots of the same summary at
 * several boundaries. Deduplicate snapshots by item/part identity, never token value. */
export class OpenAiSummaryStream {
  private readonly parts = new Map<string, string>();
  private readonly itemIds = new Map<number, string>();
  private readonly seenSequences = new Set<number>();
  private lastKey?: string;

  private key(id: unknown, index: unknown, part: unknown): string {
    if (typeof id === "string" && typeof index === "number" && this.itemIds.get(index) !== id) {
      this.itemIds.set(index, id);
      for (const [oldKey, text] of this.parts) {
        const [item, summaryIndex] = JSON.parse(oldKey) as [unknown, unknown];
        if (item !== index) continue;
        const newKey = JSON.stringify([id, summaryIndex]);
        if (!this.parts.has(newKey)) this.parts.set(newKey, text);
        this.parts.delete(oldKey);
        if (this.lastKey === oldKey) this.lastKey = newKey;
      }
    }
    const item = typeof id === "string"
      ? id
      : typeof index === "number"
        ? this.itemIds.get(index) ?? index
        : 0;
    return JSON.stringify([item, part ?? 0]);
  }

  private accept(key: string, text: unknown, delta: boolean): string {
    if (typeof text !== "string" || !text) return "";
    const previous = this.parts.get(key) ?? "";
    const next = delta
      ? text
      : text.startsWith(previous)
        ? text.slice(previous.length)
        : "";
    if (!next) return "";
    this.parts.set(key, previous + next);
    const separator =
      this.lastKey !== undefined && this.lastKey !== key ? "\n\n" : "";
    this.lastKey = key;
    return separator + next;
  }

  private item(item: unknown, index: unknown): string {
    if (
      !isRecord(item) ||
      item.type !== "reasoning" ||
      !Array.isArray(item.summary)
    )
      return "";
    return item.summary
      .map((p, i) =>
        isRecord(p) && p.type === "summary_text"
          ? this.accept(
              this.key(item.id, index, i),
              p.text,
              false,
            )
          : "",
      )
      .join("");
  }

  consume(event: unknown): string {
    if (!isRecord(event)) return "";
    if (typeof event.sequence_number === "number") {
      if (this.seenSequences.has(event.sequence_number)) return "";
      this.seenSequences.add(event.sequence_number);
    }
    const key = this.key(event.item_id, event.output_index, event.summary_index);
    switch (event.type) {
      case "response.reasoning_summary_text.delta":
      case "response.reasoning_summary.delta":
        return this.accept(key, event.delta, true);
      case "response.reasoning_summary_text.done":
      case "response.reasoning_summary.done":
        return this.accept(key, event.text, false);
      case "response.reasoning_summary_part.added":
      case "response.reasoning_summary_part.done":
        return isRecord(event.part) && event.part.type === "summary_text"
          ? this.accept(key, event.part.text, false)
          : "";
      case "response.output_item.added":
      case "response.output_item.done":
        return this.item(event.item, event.output_index);
      case "response.completed":
      case "response.done":
        return isRecord(event.response) && Array.isArray(event.response.output)
          ? event.response.output.map((item, i) => this.item(item, i)).join("")
          : "";
      default:
        return ""; // Never surface signatures, encrypted_content or private reasoning events.
    }
  }
}

export const extractOpenAiResponsesReasoningText = (
  event: unknown,
): string | undefined => new OpenAiSummaryStream().consume(event) || undefined;
