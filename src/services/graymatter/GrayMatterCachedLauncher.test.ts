import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolveGrayMatterCachedLauncher } from "./GrayMatterCachedLauncher";

let home: string;
let cache: string;
const old = "0.3.3+codex.20260909171430";
const latest = "0.3.6+codex.20261109";

const commandPath = (version: string, launcher = "gm-mcp-launcher") =>
  path.join(cache, version, "scripts", launcher);
const configured = () => ({
  transportType: "stdio" as const,
  command: commandPath(old),
  args: ["--stdio"],
  timeout: 75,
  disabled: false,
  autoApprove: ["memory_read"],
  env: { GRAYMATTER_PROFILE: "same-fixture-profile" },
});

async function install(
  version: string,
  launcher = "gm-mcp-launcher",
  name = "graymatter",
) {
  const command = commandPath(version, launcher);
  const manifest = path.join(cache, version, ".codex-plugin");
  await mkdir(path.dirname(command), { recursive: true });
  await mkdir(manifest, { recursive: true });
  await writeFile(
    path.join(manifest, "plugin.json"),
    JSON.stringify({ name, version }),
  );
  await writeFile(command, "fixture-only", { mode: 0o755 });
  return command;
}

beforeEach(async () => {
  home = await realpath(
    await mkdtemp(path.join(tmpdir(), "valoride-graymatter-cache-")),
  );
  cache = path.join(
    home,
    ".codex",
    "plugins",
    "cache",
    "graymatter",
    "graymatter",
  );
});
afterEach(() => rm(home, { recursive: true, force: true }));

test("recovers a pruned Codex package without changing approval, timeout, or account settings", async () => {
  const command = await install(latest);
  const config = configured();
  await expect(
    resolveGrayMatterCachedLauncher("graymatter-memory", config, home),
  ).resolves.toEqual({ status: "recovered", config: { ...config, command } });
  expect(config.command).toBe(commandPath(old));
});

test("repairs the portable Node entrypoint without changing its interpreter", async () => {
  const launcher = "gm-mcp-launcher.mjs";
  const config = {
    ...configured(),
    command: "node",
    args: [commandPath(old, launcher), "--stdio"],
  };
  const updated = await install(latest, launcher);
  await expect(
    resolveGrayMatterCachedLauncher("graymatter", config, home),
  ).resolves.toEqual({
    status: "recovered",
    config: { ...config, args: [updated, "--stdio"] },
  });
});

test("keeps an existing pin even when a newer plugin is installed", async () => {
  await install(old);
  await install(latest);
  const config = configured();
  await expect(
    resolveGrayMatterCachedLauncher("graymatter-memory", config, home),
  ).resolves.toEqual({ status: "unchanged", config });
});

test("requires an installed compatible version instead of downgrading or guessing", async () => {
  await install("0.3.2");
  await install("0.3.3+codex.20260908171430");
  await install("0.3.6-preview+codex.20261109");
  await install("0.3.10", "gm-mcp-launcher", "not-graymatter");
  const config = configured();
  await expect(
    resolveGrayMatterCachedLauncher("graymatter-memory", config, home),
  ).resolves.toEqual({ status: "missing", config });
});

test("compares numeric versions and skips unusable releases", async () => {
  await install("0.3.9+codex.20261201");
  await install("0.3.10+codex.20261201");
  const expected = await install("0.3.10+codex.20261202");
  await install("0.3.11", "gm-mcp-launcher.mjs");
  if (process.platform !== "win32") await chmod(await install("0.3.12"), 0o644);
  await expect(
    resolveGrayMatterCachedLauncher("graymatter-memory", configured(), home),
  ).resolves.toMatchObject({
    status: "recovered",
    config: { command: expected },
  });
});

test("does not follow a launcher symlink or rewrite custom, disabled, or unrelated servers", async () => {
  const unsafe = await install(latest);
  if (process.platform !== "win32") {
    const outside = path.join(home, "other-launcher");
    await writeFile(outside, "fixture-only", { mode: 0o755 });
    await rm(unsafe);
    await symlink(outside, unsafe);
    await expect(
      resolveGrayMatterCachedLauncher("graymatter-memory", configured(), home),
    ).resolves.toMatchObject({ status: "missing" });
  }
  const untouched: Array<[string, ReturnType<typeof configured>]> = [
    ["graymatter-memory", { ...configured(), disabled: true }],
    [
      "graymatter-memory",
      {
        ...configured(),
        command: path.join(home, "local-profile", "gm-mcp-launcher"),
      },
    ],
    ["graymatter-memory", { ...configured(), args: ["--stdio", "--custom"] }],
    ["unrelated-server", configured()],
  ];
  for (const [name, config] of untouched) {
    await expect(
      resolveGrayMatterCachedLauncher(name, config, home),
    ).resolves.toEqual({ status: "unchanged", config });
  }
});
