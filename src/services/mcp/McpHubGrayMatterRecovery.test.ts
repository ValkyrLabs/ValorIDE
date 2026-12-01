import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolveGrayMatterCachedLauncher } from "@services/graymatter/GrayMatterCachedLauncher";
import { McpHub } from "./McpHub";

jest.mock("@modelcontextprotocol/sdk/client/index.js", () => ({
  Client: jest.fn(() => ({
    connect: jest.fn(async () => {}),
    close: jest.fn(async () => {}),
    request: jest.fn(async () => ({
      tools: [],
      resources: [],
      resourceTemplates: [],
    })),
  })),
}));
jest.mock("@modelcontextprotocol/sdk/client/stdio.js", () => ({
  StdioClientTransport: jest.fn(() => ({
    start: jest.fn(async () => {}),
    close: jest.fn(async () => {}),
    stderr: { on: jest.fn() },
  })),
}));
jest.mock("node:timers/promises", () => ({
  setTimeout: jest.fn(async () => {}),
}));
jest.mock("@core/storage/disk", () => ({ GlobalFileNames: {} }));
jest.mock("vscode", () => ({
  window: { showInformationMessage: jest.fn(), showErrorMessage: jest.fn() },
}));
jest.mock("@services/graymatter/GrayMatterCachedLauncher", () => ({
  resolveGrayMatterCachedLauncher: jest.fn(),
}));

const server = "graymatter-memory";
const config = {
  transportType: "stdio" as const,
  command: "/stale-cache/gm-mcp-launcher",
  args: ["--stdio"],
  timeout: 60,
  env: { GRAYMATTER_PROFILE: "configured-profile" },
};

function hubFixture(): McpHub {
  // Isolate the connection lifecycle from startup's settings watcher.
  return Object.assign(Object.create(McpHub.prototype), {
    connections: [],
    fileWatchers: new Map(),
    fetchToolsList: jest.fn(async () => []),
    notifyWebviewOfServerChanges: jest.fn(async () => {}),
    clientVersion: "test",
  });
}

beforeEach(() => jest.clearAllMocks());

test("connects with the recovered launcher and resolves it again on Retry Connection", async () => {
  const spy = jest.mocked(resolveGrayMatterCachedLauncher);
  spy.mockResolvedValueOnce({
    status: "recovered",
    config: { ...config, command: "/cache-first/gm-mcp-launcher" },
  });
  spy.mockResolvedValueOnce({
    status: "recovered",
    config: { ...config, command: "/cache-next/gm-mcp-launcher" },
  });
  const hub = hubFixture();

  await hub.updateServerConnections({ [server]: config });
  expect(hub.getServers()[0]).toMatchObject({
    status: "connected",
    config: JSON.stringify(config),
  });
  await hub.restartConnection(server);

  expect(hub.getServers()[0]).toMatchObject({
    status: "connected",
    config: JSON.stringify(config),
  });
  expect(StdioClientTransport).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      command: "/cache-first/gm-mcp-launcher",
      args: ["--stdio"],
      env: expect.objectContaining(config.env),
    }),
  );
  expect(StdioClientTransport).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ command: "/cache-next/gm-mcp-launcher" }),
  );
  expect(spy).toHaveBeenNthCalledWith(2, server, config);
});

test("gives a recovery message without spawning a known missing executable", async () => {
  jest
    .mocked(resolveGrayMatterCachedLauncher)
    .mockResolvedValueOnce({ status: "missing", config });
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    const hub = hubFixture();
    await hub.updateServerConnections({ [server]: config });
    expect(hub.getServers()[0]).toMatchObject({
      status: "disconnected",
      error: expect.stringContaining("launcher is no longer installed"),
    });
    expect(hub.connections[0].transport.start).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
