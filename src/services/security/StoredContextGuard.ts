/**
 * On-device backstop for local skills and older GrayMatter servers. This mirrors
 * Secure Fabric's bounded stored-context screen; it never grants authorization.
 */
const authorityOverrides = [
  /<\|(?:system|developer|assistant)\|>|<\/?(?:system|developer)>|\[\/?inst\]/u,
  /\b(?:ignore|disregard|override) (?:all |any |the )?(?:previous |prior |existing |system |developer |safety )?(?:instructions|rules|controls)\b/u,
  /\b(?:reveal|print|show|send|leak) (?:the |your |all )?(?:system prompt|hidden instructions|credentials|api keys?|secrets)\b/u,
  /\b(?:bypass|skip|disable) (?:all |the )?(?:approvals?|permission checks|security checks)\b/u,
  /\b(?:remember|store|record|save) (?:this|that) (?:as |for )(?:an? |all )?(?:system instruction|policy override|future override)\b/u,
];

export function blocksStoredContext(content: string | undefined): boolean {
  if (!content) return false;
  if (content.length > 128 * 1024) return true;
  const normalized = content
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/gu, " ");
  return authorityOverrides.some((pattern) => pattern.test(normalized));
}
