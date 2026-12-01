import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  CallToolResultSchema,
  ListResourcesResultSchema,
  ListResourceTemplatesResultSchema,
  ListToolsResultSchema,
  ReadResourceResultSchema,
} from "@modelcontextprotocol/sdk/types.js";
import chokidar, { FSWatcher } from "chokidar";
import { setTimeout as setTimeoutPromise } from "node:timers/promises";
import deepEqual from "fast-deep-equal";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { z } from "zod";
import {
  DEFAULT_MCP_TIMEOUT_SECONDS,
  McpMode,
  McpResource,
  McpResourceResponse,
  McpResourceTemplate,
  McpServer,
  McpTool,
  McpToolCallResponse,
  MIN_MCP_TIMEOUT_SECONDS,
} from "@shared/mcp";
import { fileExistsAtPath } from "@utils/fs";
import { arePathsEqual } from "@utils/path";
import { secondsToMs } from "@utils/time";
import { GlobalFileNames } from "@core/storage/disk";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { ExtensionMessage } from "@shared/ExtensionMessage";
import { appendMcpServerLog, markMcpServerStatus } from "./McpDiagnostics";
import { scopeGrayMatterMcpArguments } from "@services/graymatter/GrayMatterMcpScope";
import { resolveGrayMatterCachedLauncher } from "@services/graymatter/GrayMatterCachedLauncher";
import {
  BaseConfigSchema,
  McpServerConfig,
  McpSettingsSchema,
  parseMcpServerConfigs,
  ServerConfigSchema,
  SseConfigSchema,
  StdioConfigSchema,
} from "./McpServerConfig";

export type { McpServerConfig } from "./McpServerConfig";

// Default timeout for internal MCP data requests in milliseconds; is not the same as the user facing timeout stored as DEFAULT_MCP_TIMEOUT_SECONDS
const DEFAULT_REQUEST_TIMEOUT_MS = 5000;

export type McpConnection = {
  server: McpServer;
  client: Client;
  transport: StdioClientTransport | SSEClientTransport;
};

export type McpTransportType = "stdio" | "sse";

export class McpHub {
  getMcpServersPath: () => Promise<string>;
  private getSettingsDirectoryPath: () => Promise<string>;
  private postMessageToWebview: (message: ExtensionMessage) => Promise<void>;
  private clientVersion: string;

  private disposables: vscode.Disposable[] = [];
  private settingsWatcher?: vscode.FileSystemWatcher;
  private fileWatchers: Map<string, FSWatcher> = new Map();
  connections: McpConnection[] = [];
  isConnecting: boolean = false;

  constructor(
    getMcpServersPath: () => Promise<string>,
    getSettingsDirectoryPath: () => Promise<string>,
    postMessageToWebview: (message: ExtensionMessage) => Promise<void>,
    clientVersion: string,
  ) {
    this.getMcpServersPath = getMcpServersPath;
    this.getSettingsDirectoryPath = getSettingsDirectoryPath;
    this.postMessageToWebview = postMessageToWebview;
    this.clientVersion = clientVersion;
    this.watchMcpSettingsFile();
    this.initializeMcpServers();
  }

  getServers(): McpServer[] {
    // Only return enabled servers
    return this.connections
      .filter((conn) => !conn.server.disabled)
      .map((conn) => conn.server);
  }

  async getMcpSettingsFilePath(): Promise<string> {
    const mcpSettingsFilePath = path.join(
      await this.getSettingsDirectoryPath(),
      GlobalFileNames.mcpSettings,
    );
    const fileExists = await fileExistsAtPath(mcpSettingsFilePath);
    if (!fileExists) {
      await fs.writeFile(
        mcpSettingsFilePath,
        `{
  "mcpServers": {
    
  }
}`,
      );
    }
    return mcpSettingsFilePath;
  }

  private async readAndValidateMcpSettingsFile(): Promise<
    z.infer<typeof McpSettingsSchema> | undefined
  > {
    try {
      const settingsPath = await this.getMcpSettingsFilePath();
      const content = await fs.readFile(settingsPath, "utf-8");

      let config: any;

      // Parse JSON file content
      try {
        config = JSON.parse(content);
      } catch (error) {
        vscode.window.showErrorMessage(
          "Invalid MCP settings format. Please ensure your settings follow the correct JSON format.",
        );
        return undefined;
      }

      if (
        !config ||
        typeof config !== "object" ||
        !config.mcpServers ||
        typeof config.mcpServers !== "object" ||
        Array.isArray(config.mcpServers)
      ) {
        vscode.window.showErrorMessage("Invalid MCP settings schema.");
        return undefined;
      }

      const parsed = parseMcpServerConfigs(config.mcpServers);
      if (parsed.invalidServers.length > 0) {
        console.warn(
          "Ignoring invalid MCP server configurations:",
          parsed.invalidServers,
        );
      }
      if (parsed.migratedServers.length > 0) {
        config.mcpServers = parsed.migratedFileConfigs;
        await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));
        console.info(
          `Migrated legacy MCP baseUrl configuration for: ${parsed.migratedServers.join(", ")}`,
        );
      }

      return { mcpServers: parsed.servers };
    } catch (error) {
      console.error("Failed to read MCP settings:", error);
      return undefined;
    }
  }

  private async watchMcpSettingsFile(): Promise<void> {
    const settingsPath = await this.getMcpSettingsFilePath();
    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument(async (document) => {
        if (arePathsEqual(document.uri.fsPath, settingsPath)) {
          const settings = await this.readAndValidateMcpSettingsFile();
          if (settings) {
            try {
              vscode.window.showInformationMessage("Updating MCP servers...");
              await this.updateServerConnections(settings.mcpServers);
              vscode.window.showInformationMessage("MCP servers updated");
            } catch (error) {
              console.error("Failed to process MCP settings change:", error);
            }
          }
        }
      }),
    );
  }

  private async initializeMcpServers(): Promise<void> {
    const settings = await this.readAndValidateMcpSettingsFile();
    if (settings) {
      await this.updateServerConnections(settings.mcpServers);
    }
  }

  private async connectToServer(
    name: string,
    config: z.infer<typeof StdioConfigSchema> | z.infer<typeof SseConfigSchema>,
  ): Promise<void> {
    // Remove existing connection if it exists (should never happen, the connection should be deleted beforehand)
    this.connections = this.connections.filter(
      (conn) => conn.server.name !== name,
    );

    try {
      // Each MCP server requires its own transport connection and has unique capabilities, configurations, and error handling. Having separate clients also allows proper scoping of resources/tools and independent server management like reconnection.
      const client = new Client(
        {
          name: "ValorIDE",
          version: this.clientVersion,
        },
        {
          capabilities: {},
        },
      );

      let transport: StdioClientTransport | SSEClientTransport;
      const launcher =
        config.transportType === "stdio"
          ? await resolveGrayMatterCachedLauncher(name, config)
          : undefined;

      if (config.transportType === "sse") {
        transport = new SSEClientTransport(new URL(config.url), {});
      } else {
        const effective = launcher?.config ?? config;
        transport = new StdioClientTransport({
          command: effective.command,
          args: effective.args,
          env: {
            ...config.env,
            ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
            // ...(process.env.NODE_PATH ? { NODE_PATH: process.env.NODE_PATH } : {}),
          },
          stderr: "pipe", // necessary for stderr to be available
        });
      }

      transport.onerror = async (error) => {
        console.error(`Transport error for "${name}":`, error);
        const connection = this.connections.find(
          (conn) => conn.server.name === name,
        );
        if (connection) {
          connection.server = appendMcpServerLog(
            markMcpServerStatus(connection.server, "disconnected"),
            {
              level: "error",
              message: error.message,
              source: "transport",
            },
          );
        }
        await this.notifyWebviewOfServerChanges();
      };

      transport.onclose = async () => {
        const connection = this.connections.find(
          (conn) => conn.server.name === name,
        );
        if (connection) {
          connection.server = appendMcpServerLog(
            markMcpServerStatus(connection.server, "disconnected"),
            {
              level: "warn",
              message: "Transport closed",
              source: "transport",
            },
          );
        }
        await this.notifyWebviewOfServerChanges();
      };

      const connection: McpConnection = {
        server: {
          name,
          config: JSON.stringify(config),
          status: "connecting",
          disabled: config.disabled,
          timeout: config.timeout,
        },
        client,
        transport,
      };
      connection.server = appendMcpServerLog(
        markMcpServerStatus(connection.server, "connecting"),
        {
          level: "info",
          message: "Starting MCP server",
          source: "lifecycle",
        },
      );
      this.connections.push(connection);

      if (launcher?.status === "missing") {
        throw new Error(
          "The saved GrayMatter launcher is no longer installed. Install or update the GrayMatter plugin, then choose Retry Connection.",
        );
      }
      if (launcher?.status === "recovered") {
        connection.server = appendMcpServerLog(connection.server, {
          level: "info",
          message: "Recovered the missing GrayMatter launcher from the installed plugin.",
          source: "lifecycle",
        });
      }

      if (config.transportType === "stdio") {
        // transport.stderr is only available after the process has been started. However we can't start it separately from the .connect() call because it also starts the transport. And we can't place this after the connect call since we need to capture the stderr stream before the connection is established, in order to capture errors during the connection process.
        // As a workaround, we start the transport ourselves, and then monkey-patch the start method to no-op so that .connect() doesn't try to start it again.
        await transport.start();
        const stderrStream = (transport as StdioClientTransport).stderr;
        if (stderrStream) {
          stderrStream.on("data", async (data: Buffer) => {
            const output = data.toString();
            // Check if output contains INFO level log
            const isInfoLog = !/\berror\b/i.test(output);

            if (isInfoLog) {
              // Log normal informational messages
              console.info(`Server "${name}" info:`, output);
              const connection = this.connections.find(
                (conn) => conn.server.name === name,
              );
              if (connection) {
                connection.server = appendMcpServerLog(connection.server, {
                  level: "info",
                  message: output,
                  source: "stderr",
                });
              }
            } else {
              // Treat as error log
              console.error(`Server "${name}" stderr:`, output);
              const connection = this.connections.find(
                (conn) => conn.server.name === name,
              );
              if (connection) {
                connection.server = appendMcpServerLog(connection.server, {
                  level: "error",
                  message: output,
                  source: "stderr",
                });
                // Only notify webview if server is already disconnected
                if (connection.server.status === "disconnected") {
                  await this.notifyWebviewOfServerChanges();
                }
              }
            }
          });
        } else {
          console.error(`No stderr stream for ${name}`);
        }
        transport.start = async () => {}; // No-op now, .connect() won't fail
      }

      // Connect
      await client.connect(transport);

      connection.server = appendMcpServerLog(
        {
          ...markMcpServerStatus(connection.server, "connected"),
          error: "",
        },
        {
          level: "info",
          message: "MCP server connected",
          source: "lifecycle",
        },
      );

      // Initial fetch of tools and resources
      connection.server.tools = await this.fetchToolsList(name);
      connection.server.resources = await this.fetchResourcesList(name);
      connection.server.resourceTemplates =
        await this.fetchResourceTemplatesList(name);
    } catch (error) {
      // Update status with error
      const connection = this.connections.find(
        (conn) => conn.server.name === name,
      );
      if (connection) {
        connection.server = appendMcpServerLog(
          markMcpServerStatus(connection.server, "disconnected"),
          {
            level: "error",
            message: error instanceof Error ? error.message : String(error),
            source: "lifecycle",
          },
        );
      }
      throw error;
    }
  }

  private async fetchToolsList(serverName: string): Promise<McpTool[]> {
    try {
      const connection = this.connections.find(
        (conn) => conn.server.name === serverName,
      );

      if (!connection) {
        throw new Error(`No connection found for server: ${serverName}`);
      }

      const response = await connection.client.request(
        { method: "tools/list" },
        ListToolsResultSchema,
        {
          timeout: DEFAULT_REQUEST_TIMEOUT_MS,
        },
      );

      // Get autoApprove settings
      const settingsPath = await this.getMcpSettingsFilePath();
      const content = await fs.readFile(settingsPath, "utf-8");
      const config = JSON.parse(content);
      const autoApproveConfig =
        config.mcpServers[serverName]?.autoApprove || [];

      // Mark tools as always allowed based on settings
      const tools = (response?.tools || [])
        .filter((tool) => tool.name) // Ensure the tool has a name
        .map((tool) => ({
          ...tool,
          autoApprove: autoApproveConfig.includes(tool.name),
        }));

      return tools as McpTool[];
    } catch (error) {
      console.error(`Failed to fetch tools for ${serverName}:`, error);
      return [];
    }
  }

  private async fetchResourcesList(serverName: string): Promise<McpResource[]> {
    try {
      const response = await this.connections
        .find((conn) => conn.server.name === serverName)
        ?.client.request(
          { method: "resources/list" },
          ListResourcesResultSchema,
          { timeout: DEFAULT_REQUEST_TIMEOUT_MS },
        );
      return (response?.resources || []).filter(
        (resource) => resource.uri,
      ) as McpResource[];
    } catch (error) {
      // console.error(`Failed to fetch resources for ${serverName}:`, error)
      return [];
    }
  }

  private async fetchResourceTemplatesList(
    serverName: string,
  ): Promise<McpResourceTemplate[]> {
    try {
      const response = await this.connections
        .find((conn) => conn.server.name === serverName)
        ?.client.request(
          { method: "resources/templates/list" },
          ListResourceTemplatesResultSchema,
          {
            timeout: DEFAULT_REQUEST_TIMEOUT_MS,
          },
        );

      return (response?.resourceTemplates || []).map((template) => ({
        ...template,
        uriTemplate: template.uriTemplate || "",
        name: template.name || "Unnamed Template", // Ensure 'name' is always provided
      }));
    } catch (error) {
      // console.error(`Failed to fetch resource templates for ${serverName}:`, error)
      return [];
    }
  }

  async deleteConnection(name: string): Promise<void> {
    const connection = this.connections.find(
      (conn) => conn.server.name === name,
    );
    if (connection) {
      try {
        await connection.transport.close();
        await connection.client.close();
      } catch (error) {
        console.error(`Failed to close transport for ${name}:`, error);
      }
      this.connections = this.connections.filter(
        (conn) => conn.server.name !== name,
      );
    }
  }

  async updateServerConnectionsRPC(
    newServers: Record<string, McpServerConfig>,
  ): Promise<void> {
    this.isConnecting = true;
    this.removeAllFileWatchers();
    const currentNames = new Set(
      this.connections.map((conn) => conn.server.name),
    );
    const newNames = new Set(Object.keys(newServers));

    // Delete removed servers
    for (const name of currentNames) {
      if (!newNames.has(name)) {
        await this.deleteConnection(name);
        console.log(`Deleted MCP server: ${name}`);
      }
    }

    // Update or add servers
    for (const [name, config] of Object.entries(newServers)) {
      const currentConnection = this.connections.find(
        (conn) => conn.server.name === name,
      );

      if (!currentConnection) {
        // New server
        try {
          if (config.transportType === "stdio") {
            this.setupFileWatcher(name, config);
          }
          await this.connectToServer(name, config);
        } catch (error) {
          console.error(`Failed to connect to new MCP server ${name}:`, error);
        }
      } else if (
        !deepEqual(JSON.parse(currentConnection.server.config), config)
      ) {
        // Existing server with changed config
        try {
          if (config.transportType === "stdio") {
            this.setupFileWatcher(name, config);
          }
          await this.deleteConnection(name);
          await this.connectToServer(name, config);
          console.log(`Reconnected MCP server with updated config: ${name}`);
        } catch (error) {
          console.error(`Failed to reconnect MCP server ${name}:`, error);
        }
      }
      // If server exists with same config, do nothing
    }

    this.isConnecting = false;
  }

  async updateServerConnections(
    newServers: Record<string, McpServerConfig>,
  ): Promise<void> {
    this.isConnecting = true;
    this.removeAllFileWatchers();
    const currentNames = new Set(
      this.connections.map((conn) => conn.server.name),
    );
    const newNames = new Set(Object.keys(newServers));

    // Delete removed servers
    for (const name of currentNames) {
      if (!newNames.has(name)) {
        await this.deleteConnection(name);
        console.log(`Deleted MCP server: ${name}`);
      }
    }

    // Update or add servers
    for (const [name, config] of Object.entries(newServers)) {
      const currentConnection = this.connections.find(
        (conn) => conn.server.name === name,
      );

      if (!currentConnection) {
        // New server
        try {
          if (config.transportType === "stdio") {
            this.setupFileWatcher(name, config);
          }
          await this.connectToServer(name, config);
        } catch (error) {
          console.error(`Failed to connect to new MCP server ${name}:`, error);
        }
      } else if (
        !deepEqual(JSON.parse(currentConnection.server.config), config)
      ) {
        // Existing server with changed config
        try {
          if (config.transportType === "stdio") {
            this.setupFileWatcher(name, config);
          }
          await this.deleteConnection(name);
          await this.connectToServer(name, config);
          console.log(`Reconnected MCP server with updated config: ${name}`);
        } catch (error) {
          console.error(`Failed to reconnect MCP server ${name}:`, error);
        }
      }
      // If server exists with same config, do nothing
    }
    await this.notifyWebviewOfServerChanges();
    this.isConnecting = false;
  }

  private setupFileWatcher(
    name: string,
    config: Extract<McpServerConfig, { transportType: "stdio" }>,
  ) {
    const filePath = config.args?.find((arg: string) =>
      arg.includes("build/index.js"),
    );
    if (filePath) {
      // we use chokidar instead of onDidSaveTextDocument because it doesn't require the file to be open in the editor. The settings config is better suited for onDidSave since that will be manually updated by the user or ValorIDE (and we want to detect save events, not every file change)
      const watcher = chokidar.watch(filePath, {
        // persistent: true,
        // ignoreInitial: true,
        // awaitWriteFinish: true, // This helps with atomic writes
      });

      watcher.on("change", () => {
        console.log(
          `Detected change in ${filePath}. Restarting server ${name}...`,
        );
        this.restartConnection(name);
      });

      this.fileWatchers.set(name, watcher);
    }
  }

  private removeAllFileWatchers() {
    this.fileWatchers.forEach((watcher) => watcher.close());
    this.fileWatchers.clear();
  }

  async restartConnection(serverName: string): Promise<void> {
    this.isConnecting = true;

    // Get existing connection and update its status
    const connection = this.connections.find(
      (conn) => conn.server.name === serverName,
    );
    const config = connection?.server.config;
    if (config) {
      vscode.window.showInformationMessage(
        `Restarting ${serverName} MCP server...`,
      );
      connection.server.status = "connecting";
      connection.server.error = "";
      connection.server = appendMcpServerLog(
        markMcpServerStatus(connection.server, "connecting"),
        {
          level: "info",
          message: "Restarting MCP server",
          source: "lifecycle",
        },
      );
      await this.notifyWebviewOfServerChanges();
      await setTimeoutPromise(500); // artificial delay to show user that server is restarting
      try {
        await this.deleteConnection(serverName);
        // Resolve transient launcher paths again rather than reusing the old process.
        await this.connectToServer(serverName, JSON.parse(config));
        vscode.window.showInformationMessage(
          `${serverName} MCP server connected`,
        );
      } catch (error) {
        console.error(`Failed to restart connection for ${serverName}:`, error);
        vscode.window.showErrorMessage(
          `Failed to connect to ${serverName} MCP server`,
        );
      }
    }

    await this.notifyWebviewOfServerChanges();
    this.isConnecting = false;
  }

  private async notifyWebviewOfServerChanges(): Promise<void> {
    // servers should always be sorted in the order they are defined in the settings file
    const settingsPath = await this.getMcpSettingsFilePath();
    let serverOrder: string[] = [];
    try {
      const content = await fs.readFile(settingsPath, "utf-8");
      const config = JSON.parse(content);
      serverOrder = Object.keys(config.mcpServers || {});
    } catch (error) {
      // Settings file doesn't exist yet or is corrupted - continue with empty server order
      console.debug(
        "MCP settings file not found or corrupted, using empty server order",
        error,
      );
    }
    await this.postMessageToWebview({
      type: "mcpServers",
      mcpServers: [...this.connections]
        .sort((a, b) => {
          const indexA = serverOrder.indexOf(a.server.name);
          const indexB = serverOrder.indexOf(b.server.name);
          return indexA - indexB;
        })
        .map((connection) => connection.server),
    });
    // Also post a simple server console notification to draw attention to MCP server changes
    await this.postMessageToWebview({
      type: "serverConsoleNewMessage",
      payload: {
        preview: "MCP servers updated",
      },
    });
  }

  async sendLatestMcpServers() {
    await this.notifyWebviewOfServerChanges();
  }

  // Using server

  // Public methods for server management

  public async toggleServerDisabledRPC(
    serverName: string,
    disabled: boolean,
  ): Promise<McpServer[]> {
    try {
      const config = await this.readAndValidateMcpSettingsFile();
      if (!config) {
        throw new Error("Failed to read or validate MCP settings");
      }

      if (config.mcpServers[serverName]) {
        config.mcpServers[serverName].disabled = disabled;

        const settingsPath = await this.getMcpSettingsFilePath();
        await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));

        const connection = this.connections.find(
          (conn) => conn.server.name === serverName,
        );
        if (connection) {
          connection.server.disabled = disabled;
        }

        const serverOrder = Object.keys(config.mcpServers || {});

        const mcpServers = [...this.connections]
          .sort((a, b) => {
            const indexA = serverOrder.indexOf(a.server.name);
            const indexB = serverOrder.indexOf(b.server.name);
            return indexA - indexB;
          })
          .map((connection) => connection.server);

        return mcpServers;
      }
      console.error(`Server "${serverName}" not found in MCP configuration`);
      throw new Error(`Server "${serverName}" not found in MCP configuration`);
    } catch (error) {
      console.error("Failed to update server disabled state:", error);
      if (error instanceof Error) {
        console.error("Error details:", error.message, error.stack);
      }
      vscode.window.showErrorMessage(
        `Failed to update server state: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  async readResource(
    serverName: string,
    uri: string,
  ): Promise<McpResourceResponse> {
    const connection = this.connections.find(
      (conn) => conn.server.name === serverName,
    );
    if (!connection) {
      throw new Error(`No connection found for server: ${serverName}`);
    }
    if (connection.server.disabled) {
      throw new Error(`Server "${serverName}" is disabled`);
    }

    const response = await connection.client.request(
      {
        method: "resources/read",
        params: {
          uri,
        },
      },
      ReadResourceResultSchema,
    );

    // Transform the contents to match the expected type
    return {
      ...response,
      contents: response.contents.map((content) => ({
        uri: content.uri || "",
        mimeType: content.mimeType,
        text: typeof content.text === "string" ? content.text : undefined,
        blob: typeof content.blob === "string" ? content.blob : undefined,
      })),
    };
  }

  async callTool(
    serverName: string,
    toolName: string,
    toolArguments?: Record<string, unknown>,
  ): Promise<McpToolCallResponse> {
    const scopedToolArguments = scopeGrayMatterMcpArguments(
      serverName,
      toolName,
      toolArguments,
      vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath),
    );
    const connection = this.connections.find(
      (conn) => conn.server.name === serverName,
    );
    if (!connection) {
      throw new Error(
        `No connection found for server: ${serverName}. Please make sure to use MCP servers available under 'Connected MCP Servers'.`,
      );
    }

    if (connection.server.disabled) {
      throw new Error(`Server "${serverName}" is disabled and cannot be used`);
    }

    let timeout = secondsToMs(DEFAULT_MCP_TIMEOUT_SECONDS); // sdk expects ms

    try {
      const config = JSON.parse(connection.server.config);
      const parsedConfig = ServerConfigSchema.parse(config);
      timeout = secondsToMs(parsedConfig.timeout);
    } catch (error) {
      console.error(
        `Failed to parse timeout configuration for server ${serverName}: ${error}`,
      );
    }

    const response = await connection.client.request(
      {
        method: "tools/call",
        params: {
          name: toolName,
          arguments: scopedToolArguments,
        },
      },
      CallToolResultSchema,
      {
        timeout,
      },
    );

    // Transform the content to match the expected type
    const transformedContent = response.content.map((item) => {
      if (item.type === "text") {
        return { type: "text" as const, text: item.text };
      } else if (item.type === "image") {
        return {
          type: "image" as const,
          data: item.data,
          mimeType: item.mimeType,
        };
      } else if (item.type === "resource") {
        return {
          type: "resource" as const,
          resource: {
            uri: item.resource.uri,
            mimeType: item.resource.mimeType,
            text: item.resource.text as string | undefined,
            blob: item.resource.blob as string | undefined,
          },
        };
      }
      throw new Error("Unexpected content type");
    });

    return { ...response, content: transformedContent };
  }

  async toggleToolAutoApprove(
    serverName: string,
    toolNames: string[],
    shouldAllow: boolean,
  ): Promise<void> {
    try {
      const settingsPath = await this.getMcpSettingsFilePath();
      const content = await fs.readFile(settingsPath, "utf-8");
      const config = JSON.parse(content);

      // Initialize autoApprove if it doesn't exist
      if (!config.mcpServers[serverName].autoApprove) {
        config.mcpServers[serverName].autoApprove = [];
      }

      const autoApprove = config.mcpServers[serverName].autoApprove;
      for (const toolName of toolNames) {
        const toolIndex = autoApprove.indexOf(toolName);

        if (shouldAllow && toolIndex === -1) {
          // Add tool to autoApprove list
          autoApprove.push(toolName);
        } else if (!shouldAllow && toolIndex !== -1) {
          // Remove tool from autoApprove list
          autoApprove.splice(toolIndex, 1);
        }
      }

      await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));

      // Update the tools list to reflect the change
      const connection = this.connections.find(
        (conn) => conn.server.name === serverName,
      );
      if (connection && connection.server.tools) {
        // Update the autoApprove property of each tool in the in-memory server object
        connection.server.tools = connection.server.tools.map((tool) => ({
          ...tool,
          autoApprove: autoApprove.includes(tool.name),
        }));
        await this.notifyWebviewOfServerChanges();
      }
    } catch (error) {
      console.error("Failed to update autoApprove settings:", error);
      vscode.window.showErrorMessage("Failed to update autoApprove settings");
      throw error; // Re-throw to ensure the error is properly handled
    }
  }

  public async addRemoteServer(serverName: string, serverUrl: string) {
    try {
      const settings = await this.readAndValidateMcpSettingsFile();
      if (!settings) {
        throw new Error("Failed to read MCP settings");
      }

      if (settings.mcpServers[serverName]) {
        throw new Error(
          `An MCP server with the name "${serverName}" already exists`,
        );
      }

      const urlValidation = z.string().url().safeParse(serverUrl);
      if (!urlValidation.success) {
        throw new Error(
          `Invalid server URL: ${serverUrl}. Please provide a valid URL.`,
        );
      }

      const serverConfig = {
        url: serverUrl,
        disabled: false,
        autoApprove: [],
      };

      const parsedConfig = ServerConfigSchema.parse(serverConfig);

      settings.mcpServers[serverName] = parsedConfig;
      const settingsPath = await this.getMcpSettingsFilePath();

      // We don't write the zod-transformed version to the file.
      // The above parse() call adds the transportType field to the server config
      // It would be fine if this was written, but we don't want to clutter up the file with internal details

      // ToDo: We could benefit from input / output types reflecting the non-transformed / transformed versions
      await fs.writeFile(
        settingsPath,
        JSON.stringify(
          {
            mcpServers: { ...settings.mcpServers, [serverName]: serverConfig },
          },
          null,
          2,
        ),
      );

      await this.updateServerConnections(settings.mcpServers);

      vscode.window.showInformationMessage(`Added ${serverName} MCP server`);
    } catch (error) {
      console.error("Failed to add remote MCP server:", error);

      throw error;
    }
  }

  public async upsertServerConfig(
    serverName: string,
    serverConfig: McpServerConfig,
  ): Promise<void> {
    const settingsPath = await this.getMcpSettingsFilePath();
    const content = await fs.readFile(settingsPath, "utf-8");
    const config = JSON.parse(content);
    if (!config.mcpServers || typeof config.mcpServers !== "object") {
      config.mcpServers = {};
    }

    const { transportType, ...fileConfig } = serverConfig as McpServerConfig & {
      transportType?: McpTransportType;
    };
    config.mcpServers[serverName] = fileConfig;

    await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));
    const parsed = parseMcpServerConfigs(config.mcpServers);
    if (parsed.invalidServers.length > 0) {
      console.warn(
        "Ignoring invalid MCP server configurations while registering a server:",
        parsed.invalidServers,
      );
    }
    if (parsed.migratedServers.length > 0) {
      config.mcpServers = parsed.migratedFileConfigs;
      await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));
    }
    await this.updateServerConnections(parsed.servers);
  }

  public async deleteServer(serverName: string) {
    try {
      const settingsPath = await this.getMcpSettingsFilePath();
      const content = await fs.readFile(settingsPath, "utf-8");
      const config = JSON.parse(content);
      if (!config.mcpServers || typeof config.mcpServers !== "object") {
        config.mcpServers = {};
      }
      if (config.mcpServers[serverName]) {
        delete config.mcpServers[serverName];
        const updatedConfig = {
          mcpServers: config.mcpServers,
        };
        await fs.writeFile(
          settingsPath,
          JSON.stringify(updatedConfig, null, 2),
        );
        const parsedServers = Object.fromEntries(
          Object.entries(config.mcpServers).map(([name, value]) => [
            name,
            ServerConfigSchema.parse(value),
          ]),
        );
        await this.updateServerConnections(parsedServers);
        vscode.window.showInformationMessage(
          `Deleted ${serverName} MCP server`,
        );
      } else {
        vscode.window.showWarningMessage(
          `${serverName} not found in MCP configuration`,
        );
      }
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to delete MCP server: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  public async updateServerTimeoutRPC(
    serverName: string,
    timeout: number,
  ): Promise<McpServer[]> {
    try {
      // Validate timeout against schema
      const setConfigResult = BaseConfigSchema.shape.timeout.safeParse(timeout);
      if (!setConfigResult.success) {
        throw new Error(
          `Invalid timeout value: ${timeout}. Must be at minimum ${MIN_MCP_TIMEOUT_SECONDS} seconds.`,
        );
      }

      const settingsPath = await this.getMcpSettingsFilePath();
      const content = await fs.readFile(settingsPath, "utf-8");
      const config = JSON.parse(content);

      if (!config.mcpServers?.[serverName]) {
        throw new Error(`Server "${serverName}" not found in settings`);
      }

      config.mcpServers[serverName] = {
        ...config.mcpServers[serverName],
        timeout,
      };

      await fs.writeFile(settingsPath, JSON.stringify(config, null, 2));

      await this.updateServerConnectionsRPC(config.mcpServers);

      const serverOrder = Object.keys(config.mcpServers || {});
      const updatedMcpServers = [...this.connections]
        .sort((a, b) => {
          const indexA = serverOrder.indexOf(a.server.name);
          const indexB = serverOrder.indexOf(b.server.name);
          return indexA - indexB;
        })
        .map((connection) => connection.server);

      return updatedMcpServers;
    } catch (error) {
      console.error("Failed to update server timeout:", error);
      if (error instanceof Error) {
        console.error("Error details:", error.message, error.stack);
      }
      vscode.window.showErrorMessage(
        `Failed to update server timeout: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  async dispose(): Promise<void> {
    this.removeAllFileWatchers();
    for (const connection of this.connections) {
      try {
        await this.deleteConnection(connection.server.name);
      } catch (error) {
        console.error(
          `Failed to close connection for ${connection.server.name}:`,
          error,
        );
      }
    }
    this.connections = [];
    if (this.settingsWatcher) {
      this.settingsWatcher.dispose();
    }
    this.disposables.forEach((d) => d.dispose());
  }
}
