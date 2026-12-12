import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import path from "node:path";
import {
  checkpointGitEnvironment,
  createCheckpointGit,
} from "./CheckpointGitEnvironment";

const scopedHelper = "credential.https://git.example.test.helper";

describe("checkpoint Git environment", () => {
  it("restores only adjacent helper resets without changing the parent environment", () => {
    const inherited = {
      GIT_CONFIG_COUNT: "6",
      GIT_CONFIG_KEY_0: scopedHelper,
      GIT_CONFIG_KEY_1: scopedHelper,
      GIT_CONFIG_VALUE_1: "fixture-helper",
      GIT_CONFIG_KEY_2: "core.editor",
      GIT_CONFIG_VALUE_2: "",
      GIT_CONFIG_KEY_3: "credential.helper",
      GIT_CONFIG_KEY_4: "credential.helper",
      GIT_CONFIG_VALUE_4: "fixture-helper-two",
      GIT_CONFIG_KEY_5: "http.sslVerify",
      GIT_CONFIG_VALUE_5: "true",
      UNRELATED: "",
    };
    expect(checkpointGitEnvironment(inherited)).toEqual({
      ...inherited,
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_VALUE_3: "",
    });
    expect(inherited).not.toHaveProperty("GIT_CONFIG_VALUE_0");
    expect(inherited).not.toHaveProperty("GIT_CONFIG_VALUE_3");
  });

  it("doesn't guess at unrelated values, unpaired helpers, or inactive entries", () => {
    const inherited = {
      GIT_CONFIG_COUNT: "4",
      GIT_CONFIG_KEY_0: "http.sslVerify",
      GIT_CONFIG_KEY_1: "http.sslVerify",
      GIT_CONFIG_VALUE_1: "true",
      GIT_CONFIG_KEY_2: scopedHelper,
      GIT_CONFIG_KEY_3: "credential.https://other.example.test.helper",
      GIT_CONFIG_VALUE_3: "fixture-helper",
      GIT_CONFIG_KEY_4: scopedHelper,
      GIT_CONFIG_KEY_5: scopedHelper,
      GIT_CONFIG_VALUE_5: "fixture-inactive-helper",
    };
    expect(checkpointGitEnvironment(inherited)).toEqual(inherited);
    const invalidCount = { ...inherited, GIT_CONFIG_COUNT: "9999999999" };
    expect(checkpointGitEnvironment(invalidCount)).toEqual(invalidCount);
  });

  it("creates a real local rollback commit under the previously failing config", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "valoride-checkpoint-config-"));
    const env = {
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: scopedHelper,
      GIT_CONFIG_KEY_1: scopedHelper,
      GIT_CONFIG_VALUE_1: "fixture-helper",
    };
    try {
      const broken = spawnSync("git", ["init", "--quiet"], {
        cwd: dir,
        env,
        encoding: "utf8",
      });
      expect(broken.status).not.toBe(0);
      expect(broken.stderr).toContain("missing config value GIT_CONFIG_VALUE_0");

      const git = createCheckpointGit(dir, env);
      await git.init();
      await git.addConfig("user.name", "Checkpoint Fixture");
      await git.addConfig("user.email", "checkpoint@example.test");
      const checkpoint = await git.commit("Rollback baseline", {
        "--allow-empty": null,
      });
      expect(checkpoint.commit).toMatch(/^[a-f0-9]+$/);
      expect(await git.raw(["config", "--get-all", scopedHelper])).toBe(
        "\nfixture-helper\n",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
