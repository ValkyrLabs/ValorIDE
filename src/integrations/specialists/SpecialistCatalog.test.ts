import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SpecialistCatalog } from "./SpecialistCatalog";
import { validateSpecialistBrief } from "./specialistContract";

let temp: string, valoride: string, codex: string, catalog: SpecialistCatalog;
async function skill(root: string, id: string, body: string) {
  const directory = path.join(root, id);
  await fs.mkdir(path.join(directory, "references"), { recursive: true });
  await fs.writeFile(
    path.join(directory, "SKILL.md"),
    `---\nname: ${id}\ndescription: >-\n  First line\n  second line\nallowed-tools: Bash\n---\n${body}\n`,
  );
  return directory;
}

beforeEach(async () => {
  temp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "valoride-specialists-")),
  );
  valoride = path.join(temp, "valoride");
  codex = path.join(temp, "codex");
  catalog = new SpecialistCatalog([
    { source: "ValorIDE", directory: valoride },
    { source: "Codex", directory: codex },
  ]);
});
afterEach(() => fs.rm(temp, { recursive: true, force: true }));

test("discovers flattened metadata and uses ValorIDE's precedence without hydrating unrelated content", async () => {
  await skill(
    valoride,
    "valkyr-creative-director",
    "Write a focused brief. See [contract](references/context.md).",
  );
  await skill(
    codex,
    "valkyr-creative-director",
    "Unselected duplicate instructions",
  );
  await skill(codex, "valkyr-motion-design", "unselected skill ".repeat(2_000));
  expect(await catalog.list()).toEqual([
    {
      id: "valkyr-creative-director",
      source: "ValorIDE",
      description: "First line second line",
    },
    {
      id: "valkyr-motion-design",
      source: "Codex",
      description: "First line second line",
    },
  ]);
  const active = await catalog.load("valkyr-creative-director");
  expect(active.systemPrompt).toContain("Write a focused brief.");
  expect(active.systemPrompt).not.toMatch(
    /Unselected duplicate|unselected skill|allowed-tools/,
  );
  expect(active.referenceKeys).toEqual(["skill:references/context.md"]);
  await expect(catalog.load("valkyr-motion-design")).rejects.toThrow(
    "needs concise instructions",
  );
});

test("loads only explicitly linked local Markdown on demand and refuses links and traversal", async () => {
  const directory = await skill(
    codex,
    "worker",
    "[Context](references/context.md#top) [Other](references/../private.md) [Script](references/code.sh)",
  );
  const filename = path.join(directory, "references", "context.md");
  const active = await catalog.load("worker");
  expect(active.referenceKeys).toEqual(["skill:references/context.md"]);
  await fs.writeFile(filename, "Reference arrived after selection");
  expect(active.systemPrompt).not.toContain("Reference arrived");
  await expect(
    active.readReference("skill:references/context.md"),
  ).resolves.toBe("Reference arrived after selection");
  await expect(
    active.readReference("skill:references/../private.md"),
  ).rejects.toThrow("not linked");
  await expect(active.readReference(filename)).rejects.toThrow("not linked");
  await expect(catalog.load("../worker")).rejects.toThrow("ID");
  await fs.rm(filename);
  await fs.writeFile(path.join(temp, "outside.md"), "Do not follow");
  await fs.symlink(path.join(temp, "outside.md"), filename);
  await expect(
    active.readReference("skill:references/context.md"),
  ).rejects.toThrow("unavailable");
  await fs.symlink(directory, path.join(codex, "linked"));
  expect((await catalog.list()).map((x) => x.id)).toEqual(["worker"]);
});

test("uses an explicit compact companion instead of silently dropping instructions, and pins its digest", async () => {
  const directory = await skill(
    valoride,
    "large",
    "long instructions ".repeat(2_000),
  );
  const compact = path.join(directory, "references", "valoride-compact.md");
  await fs.writeFile(compact, "First compact revision");
  const active = await catalog.load("large");
  expect(active.systemPrompt).toContain("First compact revision");
  expect(active.systemPrompt).not.toContain("long instructions");
  await expect(catalog.load("large", active.binding)).resolves.toMatchObject({
    binding: active.binding,
  });
  await fs.writeFile(compact, "Next compact revision");
  await expect(catalog.load("large", active.binding)).rejects.toThrow(
    "changed since this conversation",
  );
  expect(active.systemPrompt).toContain("First compact revision");
});

test("rejects oversized briefs including multibyte input at the specialist boundary", () => {
  expect(() =>
    validateSpecialistBrief("Goal, paths, acceptance checks"),
  ).not.toThrow();
  expect(() => validateSpecialistBrief(" ")).toThrow("concise brief");
  expect(() => validateSpecialistBrief("a".repeat(12_001))).toThrow(
    "concise brief",
  );
  expect(() => validateSpecialistBrief("語".repeat(2_500))).not.toThrow();
  expect(() => validateSpecialistBrief("語".repeat(5_200))).toThrow(
    "concise brief",
  );
});
