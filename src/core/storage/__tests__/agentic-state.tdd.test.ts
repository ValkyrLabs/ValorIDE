import * as vscode from "vscode";
import { it } from "@jest/globals";
import { DEFAULT_AUTO_APPROVAL_SETTINGS } from "@shared/AutoApprovalSettings";
import { AgenticCapabilityCommandCenterState } from "@shared/AgenticState";
import { getAllExtensionState } from "../state";

function createContext() {
  const globalStateValues = new Map<string, any>();
  const secretValues = new Map<string, string>();

  return {
    context: {
      globalState: {
        update: jest.fn(async (key: string, value: any) => {
          globalStateValues.set(key, value);
        }),
        get: jest.fn(async (key: string) => globalStateValues.get(key)),
        keys: jest.fn(() => Array.from(globalStateValues.keys())),
      },
      secrets: {
        store: jest.fn(async (key: string, value: string) => {
          secretValues.set(key, value);
        }),
        delete: jest.fn(async (key: string) => {
          secretValues.delete(key);
        }),
        get: jest.fn(async (key: string) => secretValues.get(key)),
      },
      workspaceState: {
        update: jest.fn(),
        get: jest.fn(),
      },
    } as any,
    globalStateValues,
  };
}

describe("Agentic extension state", () => {
  beforeEach(() => {
    (vscode.workspace.getConfiguration as jest.Mock).mockImplementation(() => ({
      get: jest.fn((_key: string, fallback?: unknown) => fallback),
    }));
  });

  it.each([null, "invalid history", { task: "not a list" }])("normalizes invalid persisted task history: %j", async (history) => {
    const { context, globalStateValues } = createContext();
    globalStateValues.set("taskHistory", history);
    expect((await getAllExtensionState(context)).taskHistory).toEqual([]);
  });

  it("retains valid persisted task history", async () => {
    const { context, globalStateValues } = createContext();
    const history = [{ id: "existing-task", task: "Keep original work" }];
    globalStateValues.set("taskHistory", history);
    expect((await getAllExtensionState(context)).taskHistory).toEqual(history);
  });

  it("ignores the retired request limit while loading the user's saved approvals", async () => {
    const { context, globalStateValues } = createContext();
    const preferences = {
      ...DEFAULT_AUTO_APPROVAL_SETTINGS,
      version: 6,
      enabled: true,
      actions: { ...DEFAULT_AUTO_APPROVAL_SETTINGS.actions, readFiles: true },
      enableNotifications: true,
    };
    globalStateValues.set("autoApprovalSettings", { ...preferences, maxRequests: 20 });
    expect((await getAllExtensionState(context)).autoApprovalSettings).toEqual(preferences);
    expect(DEFAULT_AUTO_APPROVAL_SETTINGS).not.toHaveProperty("maxRequests");
  });

  it("posts SWARM status and command audit state to the webview state", async () => {
    const { context, globalStateValues } = createContext();
    const agenticState: AgenticCapabilityCommandCenterState = {
      approvalPolicy: "local-confirmation-required",
      recentCommands: [
        {
          approved: true,
          capabilityId: "terminal.execute",
          commandId: "cmd-1",
          completedAt: "2026-05-13T18:00:01.000Z",
          elapsedMs: 1000,
          requiresApproval: true,
          source: "swarm",
          startedAt: "2026-05-13T18:00:00.000Z",
          status: "completed",
          toolLabel: "Shell",
        },
      ],
      swarm: {
        capabilities: ["graymatter.memory", "terminal.execute"],
        instanceId: "valoride-local-1",
        lastAckAt: "2026-05-13T18:00:02.000Z",
        status: "online",
      },
    };
    globalStateValues.set("agenticState", agenticState);

    const state = await getAllExtensionState(context);

    expect(state.agenticState).toEqual(agenticState);
  });
});
