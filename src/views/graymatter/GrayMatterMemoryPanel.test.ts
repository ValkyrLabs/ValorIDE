import { it } from "@jest/globals";
import type { ExtensionContext } from "vscode";
import * as vscode from "vscode";
import {
  clearCredentialOrigins,
  registerCredentialOrigin,
} from "@shared/CredentialOrigin";
import { GrayMatterClient } from "@services/graymatter/GrayMatterClient";
import { GrayMatterMemoryPanel } from "./GrayMatterMemoryPanel";
import { presentMemoryReceipt } from "./memoryReceipt";

jest.mock(
  "vscode",
  () => ({
    ViewColumn: { Beside: 2 },
    window: { createWebviewPanel: jest.fn() },
    workspace: {
      onDidChangeConfiguration: jest.fn(),
      onDidChangeWorkspaceFolders: jest.fn(),
    },
    commands: { executeCommand: jest.fn() },
  }),
  { virtual: true },
);
jest.mock("@core/storage/state", () => ({ getGlobalState: jest.fn() }));
jest.mock("@services/graymatter/GrayMatterMemoryQueueStorage", () => ({
  loadPendingGrayMatterWrites: async () => [],
}));
jest.mock("@utils/serverValkyraiHost", () => ({
  ...jest.requireActual("@utils/serverValkyraiHost"),
  getValkyraiBasePath: () => "http://127.0.0.1:8131/v1",
}));

const base = "http://127.0.0.1:8131/v1";
const id = "a1c537ba-76c1-4121-bd56-cf9c242e6ffb";
const commandId = "afa7265d-4f50-42bf-8a13-15d8f488bad0";
const otherId = "17acd34b-313a-47e5-b1d6-ad9604da5302";
const hash = "a".repeat(64);
const digest = "sha256:" + hash;
const token = "synthetic-local";
const receipt = {
  schemaVersion: "valkyr-swarm-command-receipt/0.1",
  type: "ACK",
  commandId,
  status: "completed",
  action: "code.execute",
  agentId: "local-worker",
  approvalRef: null,
  workflowExecutionRef: "workflow_execution:example",
  privateLog: "private-diagnostic",
  result: {
    status: "completed",
    actionDigest: digest,
    scopeDigest: digest,
    outcome: {
      schemaVersion: "valkyr-swarm-runtime-outcome/v1",
      status: "SUCCEEDED",
      targetInstanceId: "local-worker",
      commandId,
      actionDigest: digest,
      scopeDigest: digest,
      approvalRef: "gm_approval_" + hash,
      evidenceRefs: [
        "items.json:sha256=" + hash,
        "record-batch:example:sha256=" + hash,
        "private-diagnostic",
      ],
    },
    adapter: "workspace-record-batch",
    artifact: {
      structuredSummary: JSON.stringify({
        file: "items.json",
        fileSha256: hash,
        payloadSha256: hash,
        entity: "Item",
        intentKey: "example",
        inserted: 2,
      }),
    },
  },
};
const entry = {
  id,
  type: "artifact",
  sourceChannel: "valkyr-swarm:receipts",
  sourceMessageId: "swarm-command:" + commandId + ":completed",
  text: JSON.stringify(receipt),
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const makeClient = (
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  getToken = (): string | undefined => token,
) =>
  new GrayMatterClient({
    baseUrl: base,
    fetch,
    getAuthToken: getToken,
    getTenantContext: () => ({ tenantId: "test-tenant" }),
  });
beforeEach(() => {
  clearCredentialOrigins();
  registerCredentialOrigin(token, base);
});
afterEach(() => {
  jest.restoreAllMocks();
  clearCredentialOrigins();
});

describe("explicit MemoryEntry lookup", () => {
  it("sends a single origin-bound GET and projects only authenticated receipt metadata", async () => {
    const fetch = jest
      .fn<Promise<Response>, [string, RequestInit?]>()
      .mockResolvedValue(reply(entry));
    const loaded = await makeClient(fetch).readMemoryEntry(
      "MemoryEntry:" + id.toUpperCase(),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(base + "/MemoryEntry/" + id);
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer " + token,
    );
    expect(new Headers(init?.headers).get("X-Tenant-Id")).toBe("test-tenant");
    const view = presentMemoryReceipt(loaded);
    expect(view.heading).toBe("SWARM worker receipt");
    expect(view.fields).toEqual(
      expect.arrayContaining([
        ["Command", commandId],
        ["Worker outcome", "SUCCEEDED"],
        ["Records added", "2"],
      ]),
    );
    expect(JSON.stringify(view)).not.toMatch(
      /private-diagnostic|synthetic-local/,
    );
  });

  it.each([
    "/MemoryEntry",
    "../" + id,
    "https://other.invalid/" + id,
    id + "?access=all",
    "MemoryEntry:",
  ])("rejects non-explicit references before HTTP", async (ref) => {
    const fetch = jest.fn();
    await expect(makeClient(fetch).readMemoryEntry(ref)).rejects.toThrow(
      TypeError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends no request with a missing or foreign credential", async () => {
    const fetch = jest.fn();
    await expect(
      makeClient(fetch, () => undefined).readMemoryEntry(id),
    ).rejects.toMatchObject({ kind: "unauthenticated" });
    registerCredentialOrigin("other", "https://other.invalid");
    await expect(
      makeClient(fetch, () => "other").readMemoryEntry(id),
    ).rejects.toThrow(/not bound/i);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([401, 403, 404])(
    "preserves the server's %i response",
    async (status) => {
      await expect(
        makeClient(async () =>
          reply({ message: "not accessible" }, status),
        ).readMemoryEntry(id),
      ).rejects.toMatchObject({ status });
    },
  );
  it.each([
    { ...entry, id: otherId },
    { ...entry, trashed: true },
  ])("never displays a mismatched or deleted record", async (body) => {
    await expect(
      makeClient(async () => reply(body)).readMemoryEntry(id),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("drops an in-flight result after an account switch and caps oversized records", async () => {
    let tenantId = "original";
    const fetch = async () => {
      tenantId = "new";
      return reply(entry);
    };
    const client = new GrayMatterClient({
      baseUrl: base,
      getAuthToken: () => token,
      getTenantContext: () => ({ tenantId }),
      fetch,
    });
    await expect(client.readMemoryEntry(id)).rejects.toMatchObject({
      kind: "unauthenticated",
    });
    await expect(
      makeClient(async () =>
        reply({ ...entry, text: "x".repeat(262144) }),
      ).readMemoryEntry(id),
    ).rejects.toThrow();
  });
  it("withholds unbound receipts and other memories' private content", () => {
    const changed = { ...receipt, approvalRef: "unexpected" };
    expect(
      presentMemoryReceipt({ ...entry, text: JSON.stringify(changed) }).fields,
    ).toEqual([["MemoryEntry", id]]);
    expect(
      presentMemoryReceipt({
        ...entry,
        sourceMessageId: "swarm-command:" + otherId + ":completed",
      }).fields,
    ).toEqual([["MemoryEntry", id]]);
    expect(presentMemoryReceipt({ ...entry, sourceChannel: "notes" })).toEqual({
      heading: "GrayMatter memory",
      fields: [
        ["MemoryEntry", id],
        ["Type", "artifact"],
      ],
    });
  });
});

describe("native memory browser lifecycle", () => {
  type Callback = (value: any) => any;
  function event() {
    let fn: Callback = () => undefined;
    return {
      subscribe: jest.fn((listener: Callback) => {
        fn = listener;
        return { dispose: jest.fn() };
      }),
      fire: (value?: unknown) => fn(value),
    };
  }
  function setup() {
    const secret = event(),
      config = event(),
      workspace = event(),
      message = event(),
      disposed = event();
    const postMessage = jest.fn();
    const webview = {
      onDidReceiveMessage: message.subscribe,
      postMessage,
      html: "",
    };
    const panel = {
      webview,
      onDidDispose: disposed.subscribe,
      dispose: jest.fn(() => disposed.fire()),
    };
    jest.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as any);
    jest
      .mocked(vscode.workspace.onDidChangeConfiguration)
      .mockImplementation(config.subscribe);
    jest
      .mocked(vscode.workspace.onDidChangeWorkspaceFolders)
      .mockImplementation(workspace.subscribe);
    const context = {
      secrets: { onDidChange: secret.subscribe },
    } as unknown as ExtensionContext;
    return {
      context,
      secret,
      config,
      workspace,
      message,
      panel,
      webview,
      postMessage,
    };
  }
  it.each(["secret", "config", "workspace"] as const)(
    "discards pending content when the %s changes",
    async (boundary) => {
      const fixture = setup();
      let resolve!: (record: Record<string, unknown>) => void;
      jest.spyOn(GrayMatterClient.prototype, "readMemoryEntry").mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      await GrayMatterMemoryPanel.open(fixture.context, async () => ({}));
      const pending = fixture.message.fire({
        type: "readMemory",
        reference: id,
      });
      if (boundary === "secret") fixture.secret.fire({ key: "jwtToken" });
      if (boundary === "config")
        fixture.config.fire({
          affectsConfiguration: (key: string) =>
            key === "valoride.valkyrai.host",
        });
      if (boundary === "workspace") fixture.workspace.fire();
      resolve(entry);
      await pending;
      if (boundary === "secret") {
        expect(fixture.postMessage.mock.calls).toEqual([
          [{ type: "clearReceipt" }],
        ]);
        expect(fixture.panel.dispose).not.toHaveBeenCalled();
      } else {
        expect(fixture.panel.dispose).toHaveBeenCalledTimes(1);
        expect(fixture.postMessage).not.toHaveBeenCalled();
      }
    },
  );
  it("discards superseded reads and renders only the latest explicit lookup", async () => {
    const fixture = setup();
    let resolve!: (record: Record<string, unknown>) => void;
    const reads = jest
      .spyOn(GrayMatterClient.prototype, "readMemoryEntry")
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      )
      .mockResolvedValueOnce({ ...entry, id: otherId });
    await GrayMatterMemoryPanel.open(fixture.context, async () => ({}));
    expect(fixture.webview.html).toContain("MemoryEntry ID");
    expect(fixture.webview.html).not.toContain(token);
    const first = fixture.message.fire({ type: "readMemory", reference: id });
    await fixture.message.fire({ type: "readMemory", reference: otherId });
    resolve(entry);
    await first;
    expect(reads).toHaveBeenCalledTimes(2);
    expect(fixture.postMessage).toHaveBeenCalledTimes(1);
    expect(fixture.postMessage.mock.calls[0][0].fields).toContainEqual([
      "MemoryEntry",
      otherId,
    ]);
  });
});
