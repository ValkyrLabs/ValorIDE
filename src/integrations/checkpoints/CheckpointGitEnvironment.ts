import simpleGit, { type SimpleGit } from "simple-git";

const credentialHelperKey = /^credential\.(?:[^\r\n]+\.)?helper$/i;

export function checkpointGitEnvironment(
  inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env = { ...inherited };
  const rawCount = env.GIT_CONFIG_COUNT ?? "";
  const count = Number(rawCount);
  if (!/^\d+$/.test(rawCount) || count > Object.keys(env).length) return env;

  for (let i = 0; i + 1 < count; i++) {
    const key = env[`GIT_CONFIG_KEY_${i}`];
    const value = `GIT_CONFIG_VALUE_${i}`;
    const next = i + 1;
    // Some host launchers drop empty strings. A missing credential-helper
    // reset immediately followed by the same helper's replacement is safe
    // to reconstruct; don't guess other missing Git configuration values.
    if (
      env[value] === undefined &&
      key &&
      credentialHelperKey.test(key) &&
      env[`GIT_CONFIG_KEY_${next}`] === key &&
      env[`GIT_CONFIG_VALUE_${next}`]
    ) {
      env[value] = "";
    }
  }
  return env;
}

export function createCheckpointGit(
  baseDir?: string,
  inherited: NodeJS.ProcessEnv = process.env,
): SimpleGit {
  return simpleGit(baseDir).env(checkpointGitEnvironment(inherited));
}
