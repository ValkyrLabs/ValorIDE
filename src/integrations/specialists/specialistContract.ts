import { estimateTextTokens } from "@core/context/context-management/ContextEfficiency";
import type { SpecialistBinding } from "../../shared/SpecialistBinding";
export type { SpecialistBinding } from "../../shared/SpecialistBinding";

/** ACP metadata selects a local skill. It is not identity, consent or a grant. */
export const SPECIALIST_META = "valkyrlabs.com/specialist/v1";
export const SPECIALIST_REFERENCE_SCHEME = "skill:";
export const SPECIALIST_INSTRUCTION_TOKENS = 1_800;
export const SPECIALIST_BRIEF_TOKENS = 3_000;

export type SpecialistSession = {
  sessionId: string;
  specialist?: SpecialistBinding;
};

export function isSpecialistId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value)
  );
}

export function parseSpecialistId(value: unknown): string {
  if (!isSpecialistId(value))
    throw new Error(
      "Use an installed specialist ID, not a path or instructions.",
    );
  return value;
}

export function parseSpecialistBinding(value: unknown): SpecialistBinding {
  const binding = value as Partial<SpecialistBinding> | undefined;
  if (
    !binding ||
    !isSpecialistId(binding.id) ||
    typeof binding.digest !== "string" ||
    !/^sha256:[a-f0-9]{64}$/u.test(binding.digest)
  ) {
    throw new Error("Invalid installed specialist binding.");
  }
  return { id: binding.id, digest: binding.digest };
}

export function confirmSpecialistSelection(
  requested: string | undefined,
  value: unknown,
): SpecialistBinding | undefined {
  if (requested === undefined && value === undefined) return undefined;
  const binding = parseSpecialistBinding(value);
  if (binding.id !== requested)
    throw new Error(
      "ValorIDE did not open the requested specialist. No prompt was started.",
    );
  return binding;
}

export function validateSpecialistBrief(text: string): void {
  if (
    !text.trim() ||
    Buffer.byteLength(text) > 12_000 ||
    estimateTextTokens(text) > SPECIALIST_BRIEF_TOKENS
  ) {
    throw new Error(
      `Give the specialist a concise brief (up to ${SPECIALIST_BRIEF_TOKENS.toLocaleString("en-US")} estimated tokens). Share workspace paths for supporting material.`,
    );
  }
}
