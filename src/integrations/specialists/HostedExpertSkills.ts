import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { ExtensionContext } from "vscode";
import {
  credentialOrigin,
  registeredCredentialOrigin,
} from "@shared/CredentialOrigin";
import { TokenStorageService } from "@services/auth/TokenStorageService";
import {
  getValkyrLabsRtkApiClient,
  ValkyrLabsApiError,
  type ValkyrLabsFetch,
  type ValkyrLabsRtkApiClient,
} from "@services/valkyrai/ValkyrLabsRtkApi";
import { getValkyraiBasePath } from "@utils/serverValkyraiHost";
import {
  createHostedExpertProfile,
  isExpertMarkdownPath,
} from "./SpecialistCatalog";
import {
  isSpecialistId,
  parseSpecialistId,
  type SpecialistBinding,
} from "./specialistContract";

const schema = "valkyr-expert-skill/v1";
const sha256 = /^[a-f0-9]{64}$/u;
const maxFile = 16 * 1024;
const maxPackage = 64 * 1024;
const maxFiles = 17;
const maxCacheReads = 16;
const route = "/sagechat/specialists";
type Session = { baseUrl: string; token: string };
type Material = { files: ReadonlyMap<string, string>; sha256: string };
export type HostedExpert = { id: string; name: string };

const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const digestOf = (files: ReadonlyMap<string, string>) =>
  hash(
    [...files.keys()]
      .sort()
      .map((file) => `${file}\0${hash(files.get(file)!)}\n`)
      .join(""),
  );
const invalid = () =>
  new Error("ValkyrAI did not return a verified expert skill package.");

function verifyFiles(value: unknown, digest: string): Material {
  if (!Array.isArray(value) || !value.length || value.length > maxFiles)
    throw invalid();
  const files = new Map<string, string>();
  let bytes = 0;
  for (const item of value) {
    if (
      typeof item?.path !== "string" ||
      !isExpertMarkdownPath(item.path) ||
      files.has(item.path) ||
      typeof item.markdown !== "string" ||
      !item.markdown.trim() ||
      item.markdown.includes("\0")
    )
      throw invalid();
    const length = Buffer.byteLength(item.markdown);
    bytes += length;
    if (length > maxFile || bytes > maxPackage) throw invalid();
    files.set(item.path, item.markdown);
  }
  if (!files.has("SKILL.md") || digestOf(files) !== digest) throw invalid();
  return { files, sha256: digest };
}

async function readCacheFile(file: string): Promise<string> {
  if ((await fs.realpath(file)) !== file) throw invalid();
  const handle = await fs.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > maxFile)
      throw invalid();
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) throw invalid();
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes.subarray(0, bytesRead),
    );
  } finally {
    await handle.close();
  }
}

/** A cached file is only a byte optimization; the backend must authorize every activation. */
export class HostedExpertSkills {
  private readonly api: ValkyrLabsRtkApiClient;
  private readonly latest = new Map<string, string>();

  constructor(
    private readonly options: {
      cacheRoot: string;
      readSession: () => Promise<Session | undefined>;
      isCurrent: (session: Session) => boolean;
      fetch?: ValkyrLabsFetch;
    },
  ) {
    this.api = getValkyrLabsRtkApiClient(options.fetch);
  }

  async list(): Promise<HostedExpert[]> {
    const session = await this.options.readSession();
    if (!session) return [];
    const { data } = await this.api.request<unknown>({
      url: `${session.baseUrl}${route}`,
      headers: this.headers(session),
      timeoutMs: 2_500,
      maxResponseBytes: 24 * 1024,
      responseType: "json",
    });
    this.assertCurrent(session);
    if (!Array.isArray(data) || data.length > 128) throw invalid();
    return data
      .filter(
        (item) =>
          item?.downloadable === true &&
          isSpecialistId(item.id) &&
          typeof item.name === "string" &&
          item.name.trim().length > 0 &&
          item.name.length <= 120,
      )
      .map(({ id, name }) => ({
        id,
        name: name.replace(/[\p{C}\s]+/gu, " ").trim(),
      }));
  }

  async open(idInput: unknown, expected?: SpecialistBinding) {
    const id = parseSpecialistId(idInput);
    const session = await this.options.readSession();
    if (!session)
      throw new Error(
        "Sign in to ValkyrAI in ValorIDE to download this expert.",
      );
    const directory = path.join(this.options.cacheRoot, id);
    const cached = await this.loadCache(id, directory);
    this.assertCurrent(session);
    let data: Record<string, unknown>;
    try {
      ({ data } = await this.api.request<Record<string, unknown>>({
        url: `${session.baseUrl}${route}/${id}/skill`,
        params: { knownSha256: cached?.sha256 },
        headers: this.headers(session),
        timeoutMs: 8_000,
        // JSON escaping can expand the bounded Markdown byte size.
        maxResponseBytes: maxPackage * 6 + 4096,
        responseType: "json",
      }));
    } catch (error) {
      if (error instanceof ValkyrLabsApiError && error.status === 401)
        throw new Error(
          "Sign in to ValkyrAI in ValorIDE to download this expert.",
        );
      if (
        error instanceof ValkyrLabsApiError &&
        [403, 404].includes(Number(error.status))
      )
        throw new Error(
          "This expert's skill is unavailable or was blocked by your ValkyrAI backend. Refresh the expert list or check with your administrator.",
        );
      throw new Error(
        "Could not download the expert from ValkyrAI. Try again when your backend is reachable.",
      );
    }
    this.assertCurrent(session);
    if (
      data?.schema !== schema ||
      data.id !== id ||
      typeof data.sha256 !== "string" ||
      !sha256.test(data.sha256) ||
      typeof data.unchanged !== "boolean"
    )
      throw invalid();
    const verified = data.unchanged
      ? Array.isArray(data.files) &&
        !data.files.length &&
        cached?.sha256 === data.sha256
        ? cached
        : undefined
      : verifyFiles(data.files, data.sha256);
    if (!verified) throw invalid();
    const profile = createHostedExpertProfile(
      id,
      verified.sha256,
      verified.files,
      () => this.assertCurrent(session),
    );
    if (
      expected &&
      (expected.id !== id || expected.digest !== profile.binding.digest)
    ) {
      throw new Error(
        `Expert ${id} changed since this conversation. Start a new expert session.`,
      );
    }
    if (cached?.sha256 !== verified.sha256)
      await this.saveCache(id, directory, verified);
    this.assertCurrent(session);
    return profile;
  }

  private headers(session: Session) {
    this.assertCurrent(session);
    return {
      Accept: "application/json",
      Authorization: `Bearer ${session.token}`,
    };
  }

  private assertCurrent(session: Session) {
    if (!this.options.isCurrent(session)) {
      throw new Error(
        "The ValkyrAI session changed. Select the expert again with your current account.",
      );
    }
  }

  private async loadCache(
    id: string,
    directory: string,
  ): Promise<Material | undefined> {
    const read = async (root: string) => {
      if (!root.startsWith(`${directory}${path.sep}`)) throw invalid();
      const meta = JSON.parse(
        await readCacheFile(path.join(root, "manifest.json")),
      );
      if (
        meta?.id !== id ||
        typeof meta.sha256 !== "string" ||
        !sha256.test(meta.sha256) ||
        !Array.isArray(meta.paths) ||
        meta.paths.length > maxFiles
      )
        throw invalid();
      const files = [];
      for (const relative of meta.paths) {
        if (typeof relative !== "string" || !isExpertMarkdownPath(relative))
          throw invalid();
        files.push({
          path: relative,
          markdown: await readCacheFile(path.join(root, relative)),
        });
      }
      const material = verifyFiles(files, meta.sha256);
      this.latest.set(id, root);
      return material;
    };
    const latest = this.latest.get(id);
    if (latest)
      try {
        return await read(latest);
      } catch {
        /* Refresh missing/changed bytes. */
      }
    try {
      if ((await fs.realpath(directory)) !== directory) return undefined;
      let entries = 0;
      for await (const entry of await fs.opendir(directory)) {
        if (++entries > maxCacheReads) break;
        if (!entry.isDirectory() || !/^skill-[A-Za-z0-9]+$/u.test(entry.name))
          continue;
        try {
          return await read(path.join(directory, entry.name));
        } catch {
          /* No usable cache. */
        }
      }
    } catch {
      /* Cache is optional; only validated bytes can be reused. */
    }
    return undefined;
  }

  private async saveCache(id: string, directory: string, material: Material) {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    if ((await fs.realpath(directory)) !== directory)
      throw new Error("The expert skill cache must not use links.");
    const root = await fs.mkdtemp(path.join(directory, "skill-"));
    try {
      for (const [relative, markdown] of material.files) {
        const file = path.join(root, relative);
        await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await fs.writeFile(file, markdown, { flag: "wx", mode: 0o600 });
      }
      // Publish last, so another chooser never treats a partial download as installed.
      await fs.writeFile(
        path.join(root, "manifest.json"),
        JSON.stringify({
          id,
          sha256: material.sha256,
          paths: [...material.files.keys()],
        }),
        { flag: "wx", mode: 0o600 },
      );
      this.latest.set(id, root);
    } catch (error) {
      await fs
        .rm(root, { recursive: true, force: true })
        .catch(() => undefined);
      throw error;
    }
  }
}

const instances = new WeakMap<ExtensionContext, HostedExpertSkills>();
export function hostedExpertSkills(
  context: ExtensionContext,
): HostedExpertSkills {
  let service = instances.get(context);
  if (!service) {
    service = new HostedExpertSkills({
      cacheRoot: path.join(context.globalStorageUri.fsPath, "hosted-experts"),
      async readSession() {
        const baseUrl = getValkyraiBasePath();
        const token = await TokenStorageService.getInstance(context).getJwtToken();
        return token ? { baseUrl, token } : undefined;
      },
      isCurrent: ({ baseUrl, token }) =>
        getValkyraiBasePath() === baseUrl &&
        registeredCredentialOrigin(token) === credentialOrigin(baseUrl),
    });
    instances.set(context, service);
  }
  return service;
}
