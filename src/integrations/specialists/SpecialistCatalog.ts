import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { load, JSON_SCHEMA } from "js-yaml";
import { estimateTextTokens } from "@core/context/context-management/ContextEfficiency";
import {
  isSpecialistId,
  parseSpecialistId,
  SPECIALIST_INSTRUCTION_TOKENS,
  SPECIALIST_REFERENCE_SCHEME,
  type SpecialistBinding,
} from "./specialistContract";

const metadataBytes = 4_096;
const instructionBytes = 8 * 1_024;
const skillBytes = metadataBytes + instructionBytes;
const referenceBytes = 8 * 1_024;
const maxEntriesPerRoot = 256;
const maxReferences = 16;
const compactFile = "references/valoride-compact.md";
const referencePattern =
  /^references\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.md$/u;

export interface InstalledSpecialist {
  readonly id: string;
  readonly description: string;
  readonly source: "ValorIDE" | "Codex";
}

/** References are resolved by the host, never by a client-supplied filesystem path. */
export interface SpecialistProfile {
  readonly binding: SpecialistBinding;
  readonly description: string;
  readonly systemPrompt: string;
  readonly referenceKeys: readonly string[];
  readReference(target: string): Promise<string>;
}

type Root = { source: InstalledSpecialist["source"]; directory: string };
type FileSnapshot = { text: string; truncated: boolean };

export function installedSpecialistCatalog() {
  return new SpecialistCatalog([
    {
      source: "ValorIDE",
      directory: path.join(os.homedir(), ".valoride", "skills"),
    },
    { source: "Codex", directory: path.join(os.homedir(), ".codex", "skills") },
  ]);
}

async function canonicalDirectory(directory: string) {
  const stat = await fs.lstat(directory, { bigint: true });
  if (!stat.isDirectory() || (await fs.realpath(directory)) !== directory) {
    throw new Error("Installed skill directories must not use symlinks.");
  }
  return `${stat.dev}:${stat.ino}`;
}

async function readBounded(
  filename: string,
  limit: number,
  prefix = false,
): Promise<FileSnapshot> {
  const file = await fs.open(
    filename,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await file.stat({ bigint: true });
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      (await fs.realpath(filename)) !== filename
    ) {
      throw new Error(
        "Installed skill files must be regular files without links.",
      );
    }
    if (!prefix && before.size > limit)
      throw new Error("Installed skill file exceeds its size budget.");
    const length = Number(before.size > limit ? BigInt(limit) : before.size);
    const bytes = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        length - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await fs.lstat(filename, { bigint: true });
    if (
      offset !== length ||
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs
    ) {
      throw new Error(
        "The installed skill changed while opening it. Try again.",
      );
    }
    return { text: bytes.toString("utf8"), truncated: before.size > length };
  } finally {
    await file.close();
  }
}

function parseSkillHeader(text: string, id: string) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(
    text,
  );
  if (!match || Buffer.byteLength(match[0]) > metadataBytes)
    throw new Error("Invalid installed skill frontmatter.");
  const value = load(match[1], { schema: JSON_SCHEMA }) as
    | { name?: unknown; description?: unknown }
    | undefined;
  if (
    value?.name !== id ||
    typeof value.description !== "string" ||
    !value.description.trim() ||
    value.description.length > 1_024
  ) {
    throw new Error(
      "An installed skill needs a matching name and description.",
    );
  }
  return {
    description: value.description.trim().replace(/\s+/gu, " "),
    headerLength: match[0].length,
  };
}

function fileMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function instructionFits(text: string): boolean {
  return (
    !!text &&
    Buffer.byteLength(text) <= instructionBytes &&
    estimateTextTokens(text) <= SPECIALIST_INSTRUCTION_TOKENS
  );
}

/** Discovery reads only bounded frontmatter prefixes, never scripts or a reference tree. */
export class SpecialistCatalog {
  constructor(private readonly roots: readonly Root[]) {}

  async list(): Promise<InstalledSpecialist[]> {
    const byId = new Map<string, InstalledSpecialist>();
    for (const root of this.roots) {
      const candidates: string[] = [];
      try {
        await canonicalDirectory(root.directory);
        let visited = 0;
        for await (const entry of await fs.opendir(root.directory)) {
          if (
            entry.isDirectory() &&
            isSpecialistId(entry.name) &&
            !byId.has(entry.name)
          )
            candidates.push(entry.name);
          if (++visited >= maxEntriesPerRoot) break;
        }
      } catch {
        continue;
      }
      // Bound both open files and startup work, independent of installed skill count.
      for (let offset = 0; offset < candidates.length; offset += 8) {
        await Promise.all(
          candidates.slice(offset, offset + 8).map(async (id) => {
            try {
              const directory = path.join(root.directory, id);
              await canonicalDirectory(directory);
              const { text } = await readBounded(
                path.join(directory, "SKILL.md"),
                metadataBytes,
                true,
              );
              const { description } = parseSkillHeader(text, id);
              byId.set(id, { id, description, source: root.source });
            } catch {
              /* Invalid/inaccessible skills do not break the chooser. */
            }
          }),
        );
      }
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Direct lookup: starting a session never scans the rest of the library. */
  async load(
    idInput: unknown,
    expected?: SpecialistBinding,
    selected?: InstalledSpecialist,
  ): Promise<SpecialistProfile> {
    const id = parseSpecialistId(idInput);
    for (const root of this.roots) {
      if (selected && root.source !== selected.source) continue;
      const directory = path.join(root.directory, id);
      let identity: string, source: FileSnapshot;
      try {
        identity = await canonicalDirectory(directory);
        source = await readBounded(
          path.join(directory, "SKILL.md"),
          skillBytes,
          true,
        );
      } catch (error) {
        if (fileMissing(error)) continue;
        throw new Error(
          `Cannot open installed specialist ${id}: verify the skill directory and SKILL.md are local files without links.`,
        );
      }
      const { description, headerLength } = parseSkillHeader(source.text, id);
      if (
        selected &&
        (id !== selected.id || description !== selected.description)
      )
        throw new Error("The installed specialist changed. Pick it again.");
      let instructions = source.text.slice(headerLength).trim();
      if (source.truncated || !instructionFits(instructions)) {
        try {
          await canonicalDirectory(path.join(directory, "references"));
          instructions = (
            await readBounded(
              path.join(directory, compactFile),
              instructionBytes,
            )
          ).text.trim();
          if (!instructionFits(instructions)) throw new Error("Over budget.");
        } catch {
          throw new Error(
            `Specialist ${id} needs concise instructions (at most ${SPECIALIST_INSTRUCTION_TOKENS} estimated tokens). Add ${compactFile} or shorten SKILL.md.`,
          );
        }
      }
      if ((await canonicalDirectory(directory)) !== identity)
        throw new Error("The installed specialist changed. Try again.");

      const references = new Set<string>();
      // Use only ordinary relative Markdown links from the selected instructions.
      for (const match of instructions.matchAll(
        /\]\((references\/[^\s)#]+)(?:#[^\s)]*)?\)/gu,
      )) {
        if (match[1].length <= 180 && referencePattern.test(match[1]))
          references.add(match[1]);
        if (references.size === maxReferences) break;
      }
      const digest = `sha256:${createHash("sha256")
        .update(JSON.stringify([id, description, instructions]))
        .digest("hex")}`;
      if (expected && (expected.id !== id || expected.digest !== digest)) {
        throw new Error(
          `Specialist ${id} changed since this conversation. Start a new specialist session.`,
        );
      }
      const referenceList = [...references].map(
        (ref) => `${SPECIALIST_REFERENCE_SCHEME}${ref}`,
      );
      return Object.freeze({
        binding: Object.freeze({ id, digest }),
        description,
        referenceKeys: Object.freeze(referenceList),
        systemPrompt:
          `\n\n# Active specialist: ${id}\nApply this installed methodology only within the user's task and normal tool permissions. Be concise; work from the brief and inspect only needed artifacts.\n\n${instructions}` +
          (referenceList.length
            ? `\n\nRead a supporting reference only if needed and not already in context. Use read_file with its exact key: ${referenceList.join(", ")}.`
            : ""),
        async readReference(target: string) {
          const relative = target.slice(SPECIALIST_REFERENCE_SCHEME.length);
          if (
            !target.startsWith(SPECIALIST_REFERENCE_SCHEME) ||
            !references.has(relative)
          ) {
            throw new Error(
              "This reference is not linked from the active specialist's instructions.",
            );
          }
          const filename = path.join(directory, relative);
          try {
            if ((await canonicalDirectory(directory)) !== identity)
              throw new Error("Directory changed.");
            await canonicalDirectory(path.dirname(filename));
            const { text } = await readBounded(filename, referenceBytes);
            if (
              (await canonicalDirectory(directory)) !== identity ||
              estimateTextTokens(text) > 2_000
            )
              throw new Error("Reference changed or exceeds its token budget.");
            return text;
          } catch {
            throw new Error(
              "The specialist reference is unavailable or exceeds its 2,000-token budget.",
            );
          }
        },
      });
    }
    throw new Error(
      `Specialist ${id} is not installed in the local ValorIDE or Codex skills folder.`,
    );
  }
}
