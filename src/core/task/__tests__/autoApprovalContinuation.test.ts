import { strict as assert } from "node:assert";
import { describe, it, vi } from "vitest";
import { Task } from "../index";
import { DEFAULT_AUTO_APPROVAL_SETTINGS } from "@shared/AutoApprovalSettings";

vi.mock("@services/test/TestMode", () => ({ isInTestMode: () => false }));
vi.mock("@integrations/editor/DiffViewProvider", () => ({ DiffViewProvider: class {} }));
vi.mock("@api/index", () => ({ buildApiHandler: vi.fn() }));
vi.mock("@services/telemetry/TelemetryService", () => ({ telemetryService: {} }));

describe("ValorIDE task auto-approval", () => {
  it("starts the next API turn after 20 approved actions with legacy preferences", async () => {
    const requestStarted = new Error("test reached API request preparation");
    const messages: string[] = [];
    const task = Object.assign(Object.create(Task.prototype), {
      context: { globalState: { get: () => undefined } },
      autoApprovalSettings: { ...DEFAULT_AUTO_APPROVAL_SETTINGS, enabled: true, maxRequests: 20 },
      consecutiveAutoApprovedRequestsCount: 20,
      pendingUserMessages: [],
      valorideMessages: [{ type: "say", say: "api_req_started", text: "{}" }],
      buildAgentContextSection: async () => "",
      ask: async (kind: string) => assert.fail(`Unexpected task prompt: ${kind}`),
      say: async (kind: string) => { messages.push(kind); },
      // End at the context-loading boundary before making a paid model call.
      loadContext: async () => { throw requestStarted; },
    }) as Task;

    await assert.rejects(
      task.recursivelyMakeValorIDERequests([{ type: "text", text: "Continue the task" }]),
      (error) => error === requestStarted,
    );
    assert.deepEqual(messages, ["api_req_started"]);
  });
});
