export interface MemoryReceiptView {
  heading: string;
  fields: Array<[string, string]>;
}

const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const identifier = (value: unknown, max = 160): value is string =>
  typeof value === "string" &&
  value.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
const statuses = new Set([
  "SUCCEEDED",
  "FAILED",
  "BLOCKED",
  "WAITING_APPROVAL",
  "OUTCOME_UNCERTAIN",
]);

/** Expose the selected receipt's bound fields, never the raw memory, request headers or token. */
export function presentMemoryReceipt(
  entry: Record<string, unknown>,
): MemoryReceiptView {
  const fields: Array<[string, string]> = [["MemoryEntry", String(entry.id)]];
  if (entry.sourceChannel !== "valkyr-swarm:receipts") {
    if (identifier(entry.type)) fields.push(["Type", entry.type]);
    return { heading: "GrayMatter memory", fields };
  }
  let memory: Record<string, unknown> = {};
  try {
    memory = object(
      JSON.parse(typeof entry.text === "string" ? entry.text : ""),
    );
  } catch {
    /* Checked below. */
  }
  const result = object(memory.result);
  const outcome = object(result.outcome);
  const command = memory.commandId;
  const agent = memory.agentId;
  if (
    memory.schemaVersion !== "valkyr-swarm-command-receipt/0.1" ||
    outcome.schemaVersion !== "valkyr-swarm-runtime-outcome/v1" ||
    !identifier(command) ||
    command !== outcome.commandId ||
    !identifier(agent) ||
    agent !== outcome.targetInstanceId ||
    !identifier(memory.status) ||
    entry.sourceMessageId !==
      "swarm-command:" + command + ":" + memory.status ||
    !digest(outcome.actionDigest) ||
    result.actionDigest !== outcome.actionDigest ||
    !digest(outcome.scopeDigest) ||
    result.scopeDigest !== outcome.scopeDigest ||
    (memory.approvalRef != null &&
      memory.approvalRef !== outcome.approvalRef) ||
    (outcome.approvalRef != null && !identifier(outcome.approvalRef)) ||
    typeof outcome.status !== "string" ||
    !statuses.has(outcome.status)
  ) {
    return { heading: "SWARM receipt bindings could not be verified", fields };
  }
  fields.unshift(["Worker outcome", outcome.status]);
  fields.push(["Command", command], ["Worker", agent]);
  if (identifier(memory.action)) fields.push(["Action", memory.action]);
  if (identifier(memory.workflowExecutionRef, 240))
    fields.push(["Workflow execution", memory.workflowExecutionRef]);
  if (Array.isArray(outcome.evidenceRefs)) {
    const artifact = object(result.artifact);
    let effect = artifact;
    if (typeof artifact.structuredSummary === "string") {
      try {
        effect = object(JSON.parse(artifact.structuredSummary));
      } catch {
        effect = {};
      }
    }
    if (
      result.adapter === "workspace-record-batch" &&
      identifier(effect.entity) &&
      identifier(effect.intentKey) &&
      typeof effect.file === "string" &&
      typeof effect.fileSha256 === "string" &&
      typeof effect.payloadSha256 === "string" &&
      /^[a-f0-9]{64}$/.test(effect.fileSha256) &&
      /^[a-f0-9]{64}$/.test(effect.payloadSha256) &&
      outcome.evidenceRefs.includes(
        effect.file + ":sha256=" + effect.fileSha256,
      ) &&
      outcome.evidenceRefs.includes(
        "record-batch:" + effect.intentKey + ":sha256=" + effect.payloadSha256,
      ) &&
      typeof effect.inserted === "number" &&
      Number.isSafeInteger(effect.inserted) &&
      effect.inserted >= 0
    ) {
      fields.push(
        ["Collection", effect.entity],
        ["Intent", effect.intentKey],
        ["Records added", String(effect.inserted)],
      );
    }
    for (const ref of outcome.evidenceRefs.slice(0, 8)) {
      if (
        typeof ref === "string" &&
        ref.length <= 340 &&
        /^[A-Za-z0-9][A-Za-z0-9._:/-]*:sha256=[a-f0-9]{64}$/.test(ref)
      ) {
        fields.push(["Evidence", ref]);
      }
    }
  }
  fields.push(
    ["Action digest", outcome.actionDigest],
    ["Scope digest", outcome.scopeDigest],
  );
  return { heading: "SWARM worker receipt", fields };
}
