import { constants } from "node:fs";
import { access, lstat, readdir, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { McpServerConfig } from "@services/mcp/McpServerConfig";

type StdioConfig = Extract<McpServerConfig, { transportType: "stdio" }>;
type LaunchResolution = {
  config: StdioConfig;
  status: "unchanged" | "recovered" | "missing";
};

// Published Codex cache releases use a stable version with an optional numeric build stamp.
const versionName = /^\d+\.\d+\.\d+(?:\+codex\.\d+)?$/u;
const directLauncher = "gm-mcp-launcher";
const portableLauncher = "gm-mcp-launcher.mjs";
const compareVersions = (left: string, right: string) =>
  left.localeCompare(right, "en", { numeric: true });

/** Recover only a missing canonical Codex GrayMatter launcher, never a custom executable. */
export async function resolveGrayMatterCachedLauncher(
  name: string,
  config: StdioConfig,
  home = homedir(),
): Promise<LaunchResolution> {
  const unchanged: LaunchResolution = { config, status: "unchanged" };
  if (!["graymatter-memory", "graymatter"].includes(name) || config.disabled)
    return unchanged;

  const args = config.args ?? [];
  const direct = args.length === 1 && args[0] === "--stdio";
  const viaNode =
    config.command === "node" && args.length === 2 && args[1] === "--stdio";
  if (!direct && !viaNode) return unchanged;

  const launcher = direct ? config.command : args[0];
  const filename = direct ? directLauncher : portableLauncher;
  if (!path.isAbsolute(launcher) || path.normalize(launcher) !== launcher)
    return unchanged;

  const cache = path.join(
    home,
    ".codex",
    "plugins",
    "cache",
    "graymatter",
    "graymatter",
  );
  const [version, scripts, file, extra] = path
    .relative(cache, launcher)
    .split(path.sep);
  if (
    !versionName.test(version) ||
    scripts !== "scripts" ||
    file !== filename ||
    extra !== undefined
  ) {
    return unchanged;
  }

  try {
    // An existing path, including a user-managed link or inaccessible file, is
    // not a cache-pruning failure and should not be silently replaced.
    await lstat(launcher);
    return unchanged;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return unchanged;
  }

  try {
    const canonicalCache = await realpath(cache);
    const versions = (await readdir(cache, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && versionName.test(entry.name))
      .map((entry) => entry.name)
      .filter((installed) => compareVersions(installed, version) >= 0)
      .sort((left, right) => compareVersions(right, left));

    for (const installed of versions) {
      const root = path.join(canonicalCache, installed);
      const candidate = path.join(root, "scripts", filename);
      const manifest = path.join(root, ".codex-plugin", "plugin.json");
      try {
        // Do not execute a sibling skill, a checkout, or a link out of the plugin cache.
        if (
          (await realpath(candidate)) !== candidate ||
          !(await lstat(candidate)).isFile() ||
          (await realpath(manifest)) !== manifest
        )
          continue;
        const info = await lstat(manifest);
        if (!info.isFile() || info.size > 64 * 1_024) continue;
        const metadata = JSON.parse(await readFile(manifest, "utf8"));
        if (metadata?.name !== "graymatter" || metadata.version !== installed)
          continue;
        await access(
          candidate,
          direct && process.platform !== "win32"
            ? constants.X_OK
            : constants.R_OK,
        );
        return {
          config: direct
            ? { ...config, command: candidate }
            : { ...config, args: [candidate, "--stdio"] },
          status: "recovered",
        };
      } catch {
        // An incomplete or unavailable version is not a runnable installation.
      }
    }
  } catch {
    // Nothing usable is currently installed in the expected cache.
  }
  return { config, status: "missing" };
}
