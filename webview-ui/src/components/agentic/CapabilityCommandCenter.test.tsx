import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CapabilityCommandCenter from "./CapabilityCommandCenter";

const mockUseExtensionState = vi.fn();
const mockUseGetMcpServersQuery = vi.fn();
const mockUseMothershipOptional = vi.fn();
const mockPostMessage = vi.fn();

vi.mock("@thorapi/context/ExtensionStateContext", () => ({
  useExtensionState: () => mockUseExtensionState(),
}));

vi.mock("@thorapi/context/MothershipContext", () => ({
  useMothershipOptional: () => mockUseMothershipOptional(),
}));

vi.mock("@thorapi/redux/services/McpServerService", () => ({
  useGetMcpServersQuery: () => mockUseGetMcpServersQuery(),
}));

vi.mock("@thorapi/utils/vscode", () => ({
  vscode: {
    postMessage: (...args: unknown[]) => mockPostMessage(...args),
  },
}));

describe("CapabilityCommandCenter", () => {
  beforeEach(() => {
    mockUseExtensionState.mockReset();
    mockUseGetMcpServersQuery.mockReset();
    mockUseMothershipOptional.mockReset();
    mockUseGetMcpServersQuery.mockReturnValue({ data: undefined });
    mockUseMothershipOptional.mockReturnValue(null);
    mockPostMessage.mockReset();
  });

  it("summarizes authenticated agentic connections and recent command audit", () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        apiProvider: "openai-native",
        apiModelId: "gpt-5.5",
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      authenticatedUser: {
        username: "jm",
        email: "john@example.com",
      },
      userInfo: {
        username: "ignored",
      },
      grayMatterSession: {
        status: "ready",
        baseUrl: "https://api-0.valkyrlabs.com/v1",
        capabilities: {
          memoryQuery: true,
          memoryWrite: true,
          swarmOps: true,
          swarmGraph: true,
        },
        checkedAt: "2026-05-13T17:00:00.000Z",
      },
      mcpServers: [
        {
          name: "filesystem",
          config: "{}",
          status: "connected",
          tools: [{ name: "read_file" }],
        },
        {
          name: "broken",
          config: "{}",
          status: "disconnected",
          error: "missing token",
        },
      ],
      agenticState: {
        approvalPolicy: "ask",
        swarm: {
          status: "online",
          instanceId: "valoride-local-1",
          lastAckAt: "2026-05-13T17:01:00.000Z",
          capabilities: ["graymatter.memory", "terminal.execute"],
        },
        recentCommands: [
          {
            commandId: "cmd-1",
            capabilityId: "terminal.execute",
            source: "swarm",
            status: "completed",
            startedAt: "2026-05-13T17:00:30.000Z",
            completedAt: "2026-05-13T17:00:31.000Z",
            elapsedMs: 1000,
            approved: true,
            requiresApproval: true,
            toolLabel: "Shell",
          },
        ],
      },
    });

    render(<CapabilityCommandCenter />);

    expect(screen.queryByText("jm")).not.toBeInTheDocument();
    expect(screen.queryByText("api-0.valkyrlabs.com")).not.toBeInTheDocument();
    expect(
      screen.queryByText("openai-native / gpt-5.5"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("GrayMatter Ready")).toBeInTheDocument();
    expect(
      screen.getByText("memory query, memory write, swarm ops, swarm graph"),
    ).toBeInTheDocument();
    expect(screen.getByText("SWARM Online")).toBeInTheDocument();
    expect(screen.getByText("valoride-local-1")).toBeInTheDocument();
    expect(screen.getByText("MCP 2 installed / 1 healthy")).toBeInTheDocument();
    expect(
      screen.getByText("1 of 2 installed MCP servers healthy. Approval: ask."),
    ).toBeInTheDocument();
    expect(screen.getByText("terminal.execute")).toBeInTheDocument();
    expect(screen.getByText("completed in 1.0s")).toBeInTheDocument();
  });

  it("renders degraded statuses without crashing when extension state is partial", () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        apiProvider: "ollama",
        ollamaModelId: "gemma4:26b",
      },
      grayMatterSession: {
        status: "unauthenticated",
        capabilities: {
          memoryQuery: false,
          memoryWrite: false,
          swarmOps: false,
          swarmGraph: false,
        },
        checkedAt: "2026-05-13T17:00:00.000Z",
      },
      mcpServers: undefined,
      agenticState: undefined,
    });

    render(<CapabilityCommandCenter />);

    expect(screen.queryByText("Not signed in")).not.toBeInTheDocument();
    expect(screen.queryByText("ollama / gemma4:26b")).not.toBeInTheDocument();
    expect(screen.getByText("GrayMatter Sign in needed")).toBeInTheDocument();
    expect(screen.getByText("SWARM Offline")).toBeInTheDocument();
    expect(screen.getByText("MCP 0 installed / 0 healthy")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No MCP servers installed yet; marketplace servers are available.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No recent remote commands"),
    ).not.toBeInTheDocument();
  });

  it("does not call a websocket transport connection SWARM online", () => {
    mockUseMothershipOptional.mockReturnValue({
      instanceId: "valoride-unregistered",
      isConnected: true,
    });
    mockUseExtensionState.mockReturnValue({
      grayMatterSession: { status: "ready", capabilities: {} },
      mcpServers: [],
    });

    render(<CapabilityCommandCenter />);

    expect(screen.getByText("SWARM Registering")).toBeInTheDocument();
    expect(
      screen.getByText("Transport connected; awaiting registration ACK"),
    ).toBeInTheDocument();
    expect(screen.queryByText("SWARM Online")).not.toBeInTheDocument();
  });

  it("shows a neutral, not-ready connection while a new workspace is being set up", () => {
    mockUseExtensionState.mockReturnValue({
      isLoggedIn: true,
      grayMatterSession: { status: "provisioning", capabilities: {} },
    });

    render(<CapabilityCommandCenter compact />);

    const setup = screen.getByText("GrayMatter Setup in progress");
    expect(setup.closest(".capability-command-center__pill")).toHaveClass(
      "capability-command-center__pill--neutral",
    );
    expect(screen.getByText("1 of 3 ready")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("turns GrayMatter quota blocks into recharge, upgrade, and usage recovery actions", async () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        apiProvider: "openai-native",
        apiModelId: "gpt-5.5",
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      authenticatedUser: {
        username: "jm",
      },
      grayMatterSession: {
        status: "quota",
        balanceCredits: 0,
        estimatedUnlockCredits: 25,
        lastBlockedAction: {
          capabilityId: "graymatter.memory",
          commandId: "cmd-quota-1",
          label: "Recall project memory",
        },
        capabilities: {
          memoryQuery: true,
          memoryWrite: true,
        },
        checkedAt: "2026-05-13T17:00:00.000Z",
      },
      mcpServers: [],
      agenticState: {
        swarm: { status: "online" },
        recentCommands: [
          {
            commandId: "cmd-fallback",
            capabilityId: "terminal.execute",
            source: "swarm",
            status: "failed",
            startedAt: "2026-05-13T17:00:30.000Z",
            approved: true,
            requiresApproval: true,
            toolLabel: "Shell",
          },
        ],
      },
    });

    render(<CapabilityCommandCenter />);

    expect(screen.getByText("GrayMatter Quota blocked")).toBeInTheDocument();
    expect(
      screen.getByText(/GrayMatter is waiting on credits for/i),
    ).toHaveTextContent(
      "GrayMatter is waiting on credits for graymatter.memory. Balance: 0 credits. Estimated unlock: 25 credits.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Recharge credits" }));
    expect(mockPostMessage).toHaveBeenLastCalledWith({
      type: "openInBrowser",
      url: "https://api-0.valkyrlabs.com/buy-credits?source=valoride-graymatter-quota&intent=resume-blocked-action&returnTo=valoride%3A%2F%2Fagentic-command-center%2Frecovery%3Faction%3Dresume_blocked_action&capability=graymatter.memory&resumeCommand=cmd-quota-1&action=Recall+project+memory",
    });
    expect(mockPostMessage).toHaveBeenCalledWith({
      event: "valoride_activation_recovery_action",
      payload: {
        action: "recharge_credits",
        status: "quota",
        surface: "graymatter",
      },
      type: "trackFunnelEvent",
    });

    fireEvent.click(screen.getByRole("button", { name: "Upgrade plan" }));
    expect(mockPostMessage).toHaveBeenLastCalledWith({
      type: "openInBrowser",
      url: "https://api-0.valkyrlabs.com/pricing?source=valoride-graymatter-quota&intent=resume-blocked-action&returnTo=valoride%3A%2F%2Fagentic-command-center%2Frecovery%3Faction%3Dresume_blocked_action&capability=graymatter.memory&resumeCommand=cmd-quota-1&action=Recall+project+memory",
    });

    fireEvent.click(screen.getByRole("button", { name: "View usage" }));
    expect(mockPostMessage).toHaveBeenLastCalledWith({
      type: "showAccountViewClicked",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Retry after recharge" }),
    );
    expect(mockPostMessage).toHaveBeenLastCalledWith({
      resumeActionLabel: "Recall project memory",
      resumeCapabilityId: "graymatter.memory",
      resumeCommandId: "cmd-quota-1",
      type: "retryGrayMatterBlockedAction",
    });
    expect(mockPostMessage).toHaveBeenCalledWith({
      event: "valoride_activation_recovery_action",
      payload: {
        action: "retry_after_recharge",
        status: "quota",
        surface: "graymatter",
      },
      type: "trackFunnelEvent",
    });
  });

  it("opens the local ValorIDE sign-in panel for unauthenticated sessions", async () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      grayMatterSession: {
        status: "unauthenticated",
      },
      mcpServers: [],
    });

    render(<CapabilityCommandCenter />);

    fireEvent.click(
      screen.getByRole("button", { name: "Sign in to ValkyrAI" }),
    );
    expect(mockPostMessage).toHaveBeenLastCalledWith({
      type: "showAccountViewClicked",
    });
    expect(mockPostMessage).toHaveBeenCalledWith({
      event: "valoride_activation_recovery_action",
      payload: {
        action: "sign_in",
        status: "unauthenticated",
        surface: "graymatter",
      },
      type: "trackFunnelEvent",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Dismiss GrayMatter sign-in prompt",
      }),
    );
    expect(
      screen.queryByRole("button", { name: "Sign in to ValkyrAI" }),
    ).not.toBeInTheDocument();
  });

  it("does not show the local sign-in prompt when ValorIDE is already signed in", async () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      isLoggedIn: true,
      jwtToken: "jwt-token",
      grayMatterSession: {
        status: "unauthenticated",
      },
      mcpServers: [],
    });

    render(<CapabilityCommandCenter />);

    expect(
      screen.queryByRole("button", { name: "Sign in to ValkyrAI" }),
    ).not.toBeInTheDocument();
  });

  it("summarizes RBAC status without extra recovery dialogs", async () => {
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      grayMatterSession: {
        status: "forbidden",
      },
      mcpServers: [{ name: "broken", status: "disconnected", disabled: false }],
    });

    render(<CapabilityCommandCenter />);

    expect(screen.getByText("GrayMatter RBAC blocked")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Request access" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open admin RBAC" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry discovery" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open MCP setup" }),
    ).not.toBeInTheDocument();
  });

  it("summarizes SWARM failure and command details without exposing user identity", async () => {
    mockUseMothershipOptional.mockReturnValue({
      instanceId: "valoride-73b882-dwrwqq",
      isConnected: true,
    });
    mockUseExtensionState.mockReturnValue({
      apiConfiguration: {
        valkyraiHost: "https://api-0.valkyrlabs.com/v1",
      },
      authenticatedUser: {
        username: "jm",
        email: "john@example.com",
      },
      grayMatterSession: {
        status: "ready",
        capabilities: {
          swarmOps: true,
        },
      },
      mcpServers: [],
      agenticState: {
        approvalPolicy: "ask",
        swarm: {
          status: "error",
          lastError: "Registration rejected by policy",
        },
        recentCommands: [
          {
            commandId: "cmd-swarm-1",
            capabilityId: "swarm.dispatch",
            source: "swarm",
            status: "failed",
            startedAt: "2026-05-13T17:00:30.000Z",
            approved: false,
            requiresApproval: true,
            toolLabel: "Remote command",
          },
        ],
      },
    });

    render(<CapabilityCommandCenter />);

    expect(screen.queryByText("jm")).not.toBeInTheDocument();
    expect(screen.queryByText("john@example.com")).not.toBeInTheDocument();
    expect(screen.getByText("SWARM Error")).toBeInTheDocument();
    expect(
      screen.getByText("Registration rejected by policy"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("valoride-73b882-dwrwqq"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Remote command · swarm.dispatch · approval required"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry SWARM" }),
    ).not.toBeInTheDocument();
  });

  it("normalizes opaque SWARM ErrorEvent details into an actionable websocket message", async () => {
    mockUseExtensionState.mockReturnValue({
      grayMatterSession: {
        status: "ready",
        capabilities: {
          memoryQuery: true,
        },
      },
      mcpServers: [],
      agenticState: {
        approvalPolicy: "local-confirmation-required",
        swarm: {
          status: "error",
          lastError: "[object ErrorEvent]",
        },
        recentCommands: [],
      },
    });

    render(<CapabilityCommandCenter />);

    expect(screen.getByText("SWARM Error")).toBeInTheDocument();
    expect(
      screen.getByText(
        "WebSocket connection failed; verify the ValkyrAI /swarm STOMP endpoint and session token.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("MCP 0 installed / 0 healthy")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No MCP servers installed yet; marketplace servers are available. Approval: local-confirmation-required.",
      ),
    ).toBeInTheDocument();
  });
});
