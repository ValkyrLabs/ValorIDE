// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import { setTimeout as setTimeoutPromise } from "node:timers/promises";
import * as vscode from "vscode";
import pWaitFor from "p-wait-for";
import { Logger } from "./services/logging/Logger";
import { createValorIDEAPI } from "./exports";
import "./utils/path"; // necessary to have access to String.prototype.toPosix
import { DIFF_VIEW_URI_SCHEME } from "./integrations/editor/DiffViewProvider";
import assert from "node:assert";

import { WebviewProvider } from "./core/webview";
import { ErrorService } from "./services/error/ErrorService";
import { initializeTestMode, cleanupTestMode } from "./services/test/TestMode";
import { registerUrlCommands } from "./commands/urlCommands";
import { registerAliasCommands } from "./commands/aliasCommands";
import { StartupAuthService } from "./services/auth/StartupAuthService";
import { disposeAgentRuntimeCoordinator } from "./services/communication/AgentRuntimeCoordinator";
import { ValorideAuthCodeExchangeService } from "./services/auth/ValorideAuthCodeExchangeService";
import {
  hasDirectCallbackCredentials,
  parseAuthCallbackQuery,
  summarizeAuthCallback,
} from "./security/authCallback";
import { buildAuthCallbackDiagnostics } from "./utils/authCallback";
import { applicationDeepLinkOptions } from "./services/applicationDeepLink";
import { OpenAPIEditorPanel } from "./views/openapi/OpenAPIEditorPanel";
import { initializePromptService } from "./services/promptService";
import { initializeMemoryBankLoader } from "./services/memoryBankLoader";
import { initializeLLMContextInjector } from "./services/llmContextInjector";
import { GrayMatterContextProvider } from "./services/graymatter/GrayMatterContextProvider";
import { initializeSwarmOrchestrator } from "./services/swarmOrchestrator";
import { initializeThorAPIGeneratorService } from "./services/thorapiGeneratorService";
import { initializeToolRankingEngine } from "./services/toolRankingEngine";
import { initializeBrowserErrorCapture } from "./services/browser/errorCapture";
import { initializeSwarmPromptBroadcaster } from "./services/swarmPromptBroadcaster";
import { initializeThorAPIModelRegistry } from "./services/thorapiModelRegistry";
import { initializeRatingService } from "./services/ratingService";
import { initializeStatusBarService } from "./services/StatusBarService";
import { backgroundUsageQueue } from "./services/usage-tracking/BackgroundUsageQueue";
import {
  createExtensionHostLLMDetailsService,
  initializeLLMPromptService,
  refreshLLMPromptServiceAfterAuthentication,
  SelectedPrompt,
} from "./services/llmPromptService";
import {
  decideStartupReveal,
  FIRST_ACTIVATION_REVEAL_STATE_KEY,
  LEGACY_STARTUP_REVEAL_STATE_KEY,
  getExplicitStartupSetting,
  StartupRevealMode,
} from "./services/startupRevealPolicy";
import { getAllExtensionState } from "./core/storage/state";
import {
  refreshGrayMatterStatus,
  registerGrayMatterCommands,
} from "./commands/graymatter/graymatterCommands";
import { SelectedLlmDetails } from "@shared/llm";
import { registerAcp } from "./integrations/acp/registerAcp";
import { registerSpecialists } from "./integrations/specialists/registerSpecialists";

/*
Built using https://github.com/microsoft/vscode-webview-ui-toolkit

Inspired by
https://github.com/microsoft/vscode-webview-ui-toolkit-samples/tree/main/default/weather-webview
https://github.com/microsoft/vscode-webview-ui-toolkit-samples/tree/main/frameworks/hello-world-react-cra

*/

let outputChannel: vscode.OutputChannel;

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
// Defer loading of browser-only CommunicationService to avoid pulling Vite/runtime
// modules into the extension host at activation time.
let communicationService: any | null = null;
let toolRelayService: any | null = null;

export function activate(context: vscode.ExtensionContext) {
  outputChannel = vscode.window.createOutputChannel("ValorIDE");
  context.subscriptions.push(outputChannel);
  const getChatController = () => WebviewProvider.getVisibleInstance()?.controller || WebviewProvider.getSidebarInstance()?.controller;
  registerAcp(context, getChatController,
    () => WebviewProvider.getAllInstances().every(instance => !instance.controller.task));
  registerSpecialists(context, getChatController);

  ErrorService.initialize();
  Logger.initialize(outputChannel);

  // Initialize PromptService (load system.json, thorapi-catalog.json, swarm-rules.json)
  const workspaceRoot =
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
  const promptReady = initializePromptService(workspaceRoot, outputChannel)
    .then(() => {
      Logger.log("PromptService initialized successfully");
    })
    .catch((error) => {
      Logger.log(`PromptService initialization failed: ${error}`);
    });

  // Initialize MemoryBankLoader (load .valoride/memorybank/)
  const memoryBankReady = initializeMemoryBankLoader(
    workspaceRoot,
    outputChannel,
  )
    .then(() => {
      Logger.log("MemoryBankLoader initialized successfully");
    })
    .catch((error) => {
      Logger.log(`MemoryBankLoader initialization failed: ${error}`);
    });

  // Initialize LLMPromptService (load base prompt + manual overrides)
  const llmPromptReady = (async () => {
    try {
      const { selectedLlmDetails } = await getAllExtensionState(context);
      const manualSelection: SelectedPrompt | undefined = selectedLlmDetails
        ? {
            llmDetailsId: selectedLlmDetails.id,
            name: selectedLlmDetails.name,
            prompt: selectedLlmDetails.prompt,
            mode: selectedLlmDetails.mode,
            tags: selectedLlmDetails.tags,
            source:
              selectedLlmDetails.source === "fallback" ? "fallback" : "thorapi",
            stackSpecific: true,
          }
        : undefined;

      await initializeLLMPromptService(
        workspaceRoot,
        outputChannel,
        createExtensionHostLLMDetailsService(context, outputChannel),
        manualSelection,
      );
      Logger.log("LLMPromptService initialized successfully");
    } catch (error) {
      Logger.log(`LLMPromptService initialization failed: ${error}`);
    }
  })();

  // Initialize LLMContextInjector (synthesize all prompt layers)
  void Promise.all([promptReady, memoryBankReady, llmPromptReady])
    .then(() =>
      initializeLLMContextInjector(
        outputChannel,
        new GrayMatterContextProvider(outputChannel),
        context,
      ),
    )
    .then(() => {
      Logger.log("LLMContextInjector initialized successfully");
    })
    .catch((error) => {
      Logger.log(`LLMContextInjector initialization failed: ${error}`);
    });

  // The broadcaster must exist before the orchestrator registers its workers.
  initializeSwarmPromptBroadcaster(outputChannel);
  Logger.log("SwarmPromptBroadcaster initialized successfully");

  // Initialize SwarmOrchestrator (Supervisor agent for task routing)
  initializeSwarmOrchestrator(outputChannel);
  Logger.log("SwarmOrchestrator initialized successfully");

  // Initialize ThorAPIGeneratorService (6-stage app generation)
  initializeThorAPIGeneratorService(workspaceRoot, outputChannel);
  Logger.log("ThorAPIGeneratorService initialized successfully");

  // Initialize ToolRankingEngine (Auto-rank tools by relevance)
  initializeToolRankingEngine(outputChannel);
  Logger.log("ToolRankingEngine initialized successfully");

  // Initialize BrowserErrorCapture (Console error + auto-fix)
  initializeBrowserErrorCapture(workspaceRoot, outputChannel);
  Logger.log("BrowserErrorCapture initialized successfully");

  // Initialize ThorAPIModelRegistry (Auto-discover models/services)
  initializeThorAPIModelRegistry(workspaceRoot, outputChannel);
  Logger.log("ThorAPIModelRegistry initialized successfully");

  // Initialize RatingService (Prompt self-improvement)
  initializeRatingService(outputChannel);
  Logger.log("RatingService initialized successfully");

  // Initialize StatusBarService (Token tracking & status display)
  initializeStatusBarService(context);
  Logger.log("StatusBarService initialized successfully");
  void refreshGrayMatterStatus(context).catch((error) => {
    Logger.log(`GrayMatter status refresh failed: ${error}`);
  });

  // Register the webview view provider FIRST
  const sidebarWebview = new WebviewProvider(context, outputChannel);
  registerGrayMatterCommands(context, () => sidebarWebview.controller.mcpHub);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      WebviewProvider.sideBarId,
      sidebarWebview,
      {
        webviewOptions: { retainContextWhenHidden: true },
      },
    ),
  );

  Logger.log("ValorIDE extension activated");

  // Initialize startup authentication restoration in background
  void (async () => {
    try {
      const startupAuthService = StartupAuthService.getInstance(context);
      const authResult = await startupAuthService.restoreAuthentication();

      if (authResult.success) {
        Logger.log("Successfully restored authentication from stored tokens");
        // Reuse the prompt service held by the context injector. A startup query
        // may have completed before stored authentication became available.
        void llmPromptReady
          .then(() =>
            refreshLLMPromptServiceAfterAuthentication(
              createExtensionHostLLMDetailsService(context, outputChannel),
            ),
          )
          .catch((error) =>
            Logger.log(`LLMPromptService refresh failed: ${error}`),
          );
        await refreshGrayMatterStatus(context);
        // Notify the webview that authentication was restored
        sidebarWebview.controller.postMessageToWebview({
          type: "loginSuccess",
          token: authResult.tokens?.jwtToken,
          authenticatedPrincipal: authResult.user
            ? JSON.stringify(authResult.user)
            : undefined,
        });
      } else {
        Logger.log(
          `Authentication restoration failed: ${authResult.error || "Unknown error"}`,
        );
        // Reconcile stale pre-login capability/auth state after restoration.
        // A newer interactive login wins inside StartupAuthService, and its
        // own messages will contain the current authenticated state.
        await refreshGrayMatterStatus(context);
      }
      await sidebarWebview.controller.postStateToWebview();
    } catch (error) {
      Logger.log(`Error during startup authentication restoration: ${error}`);
    }
  })();

  // Register utility commands
  registerUrlCommands(context);
  registerAliasCommands(context);

  // Initialize CommunicationService only in browser-like contexts (e.g., web UI)
  // Use dynamic import to avoid loading Vite/webview code in Node extension host.
  void (async () => {
    const hasWindow = typeof (globalThis as any).window !== "undefined";
    if (!hasWindow) {
      Logger.log(
        "CommunicationService not supported in this environment; skipping init.",
      );
      return;
    }
    const mod = await import("./services/communication/CommunicationService");
    if (!mod?.CommunicationService?.isSupported()) {
      Logger.log(
        "CommunicationService not supported in this environment; skipping init.",
      );
      return;
    }
    const role = process.env.VALORIDE_ROLE === "manager" ? "manager" : "worker";
    communicationService = new mod.CommunicationService({ role });
    communicationService.connect();

    communicationService.on("message", (message: any) => {
      Logger.log(
        `CommunicationService received message: ${JSON.stringify(message)}`,
      );
      // TODO: Add message handling logic here, e.g., dispatch commands or update UI
    });

    // Optional: surface service errors to output channel (won't crash)
    communicationService.on("error", (err: any) => {
      Logger.log(`CommunicationService error: ${String(err)}`);
    });

    // Initialize ToolRelayService for remote control capabilities
    try {
      const toolRelayMod = await import(
        "./services/communication/ToolRelayService"
      );
      const visibleWebview =
        WebviewProvider.getVisibleInstance() || sidebarWebview;
      if (visibleWebview?.controller) {
        toolRelayService = new toolRelayMod.ToolRelayService(
          communicationService,
          visibleWebview.controller,
        );
        Logger.log("ToolRelayService initialized for remote control");
      }
    } catch (error) {
      Logger.log(`Failed to initialize ToolRelayService: ${error}`);
    }
  })();

  // Register Explorer decorations and context actions for downloaded ThorAPI projects
  void import("./integrations/explorer/ProjectDecorationProvider")
    .then(({ registerProjectExplorerIntegrations }) => {
      registerProjectExplorerIntegrations(context, outputChannel);
    })
    .catch((e) => {
      Logger.log(`Explorer integration registration failed: ${String(e)}`);
    });

  // Register the Projects tree view with inline actions
  void import("./integrations/explorer/ProjectsView")
    .then(({ registerProjectsView }) => {
      registerProjectsView(context, outputChannel);
    })
    .catch((e) => {
      Logger.log(`Projects view registration failed: ${String(e)}`);
    });

  // Project authenticated workflow definitions, fixtures, traces, and secured
  // artifact metadata into one read-only developer filesystem. Execution and
  // mutation remain in ValkyrAI's governed workflow services.
  void import("./integrations/workflows/WorkflowProjectProvider")
    .then(({ registerWorkflowProjects }) => {
      registerWorkflowProjects(context, outputChannel);
    })
    .catch((e) => {
      Logger.log(`Workflow project registration failed: ${String(e)}`);
    });

  // Initialize test mode and set dev mode context
  context.subscriptions.push(...initializeTestMode(context, sidebarWebview));
  vscode.commands.executeCommand(
    "setContext",
    "valoride.isDevMode",
    IS_DEV && IS_DEV === "true",
  );

  const startupConfiguration = vscode.workspace.getConfiguration("valoride");
  const revealDecision = decideStartupReveal({
    revealOnStartupSetting: getExplicitStartupSetting(
      startupConfiguration.inspect<boolean>("revealOnStartup"),
    ),
    legacyRevealMode: getExplicitStartupSetting(
      startupConfiguration.inspect<StartupRevealMode>("startup.revealSidebar"),
    ),
    firstActivationRevealCompleted: context.globalState.get<boolean>(
      FIRST_ACTIVATION_REVEAL_STATE_KEY,
      false,
    ),
    legacyRevealCompleted: context.globalState.get<boolean>(
      LEGACY_STARTUP_REVEAL_STATE_KEY,
      false,
    ),
  });

  if (revealDecision.shouldReveal) {
    Logger.log(
      `Revealing ValorIDE sidebar on activation: ${revealDecision.reason}`,
    );
    void vscode.commands.executeCommand(
      "workbench.view.extension.valoride-activitybar",
    );
    void vscode.commands.executeCommand(`${WebviewProvider.sideBarId}.focus`);
    void context.globalState.update(FIRST_ACTIVATION_REVEAL_STATE_KEY, true);
  } else {
    Logger.log(`ValorIDE startup reveal skipped: ${revealDecision.reason}`);
  }

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.plusButtonClicked",
      async (webview: any) => {
        const openChat = async (instance?: WebviewProvider) => {
          await instance?.controller.clearTask();
          await instance?.controller.postStateToWebview();
          await instance?.controller.postMessageToWebview({
            type: "action",
            action: "chatButtonClicked",
          });
        };
        const isSidebar = !webview;
        if (isSidebar) {
          openChat(WebviewProvider.getSidebarInstance());
        } else {
          WebviewProvider.getTabInstances().forEach(openChat);
        }
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.mcpButtonClicked",
      (webview: any) => {
        const openMcp = (instance?: WebviewProvider) =>
          instance?.controller.postMessageToWebview({
            type: "action",
            action: "mcpButtonClicked",
          });
        const isSidebar = !webview;
        if (isSidebar) {
          openMcp(WebviewProvider.getSidebarInstance());
        } else {
          WebviewProvider.getTabInstances().forEach(openMcp);
        }
      },
    ),
  );

  const openValorIDEInNewTab = async () => {
    Logger.log("Opening ValorIDE in new tab");
    // (this example uses webviewProvider activation event which is necessary to deserialize cached webview, but since we use retainContextWhenHidden, we don't need to use that event)
    // https://github.com/microsoft/vscode-extension-samples/blob/main/webview-sample/src/extension.ts
    const tabWebview = new WebviewProvider(context, outputChannel);
    //const column = vscode.window.activeTextEditor ? vscode.window.activeTextEditor.viewColumn : undefined
    const lastCol = Math.max(
      ...vscode.window.visibleTextEditors.map(
        (editor) => editor.viewColumn || 0,
      ),
    );

    // Check if there are any visible text editors, otherwise open a new group to the right
    const hasVisibleEditors = vscode.window.visibleTextEditors.length > 0;
    if (!hasVisibleEditors) {
      await vscode.commands.executeCommand("workbench.action.newGroupRight");
    }
    const targetCol = hasVisibleEditors
      ? Math.max(lastCol + 1, 1)
      : vscode.ViewColumn.Two;

    const panel = vscode.window.createWebviewPanel(
      WebviewProvider.tabPanelId,
      "ValorIDE",
      targetCol,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [context.extensionUri],
      },
    );
    // TODO: use better svg icon with light and dark variants (see https://stackoverflow.com/questions/58365687/vscode-extension-iconpath)

    panel.iconPath = {
      light: vscode.Uri.joinPath(
        context.extensionUri,
        "assets",
        "icons",
        "robot_panel_light.png",
      ),
      dark: vscode.Uri.joinPath(
        context.extensionUri,
        "assets",
        "icons",
        "robot_panel_dark.png",
      ),
    };
    tabWebview.resolveWebviewView(panel);

    // Mark editor title context so our toolbar buttons appear in tab view
    await vscode.commands.executeCommand(
      "setContext",
      "valoride.isValorIDETab",
      panel.active === true,
    );

    // Update context when tab selection changes
    panel.onDidChangeViewState(
      () => {
        void vscode.commands.executeCommand(
          "setContext",
          "valoride.isValorIDETab",
          panel.active === true,
        );
      },
      undefined,
      context.subscriptions,
    );

    // Clear context on dispose
    panel.onDidDispose(
      () => {
        void vscode.commands.executeCommand(
          "setContext",
          "valoride.isValorIDETab",
          false,
        );
      },
      undefined,
      context.subscriptions,
    );

    // Lock the editor group so clicking on files doesn't open them over the panel
    await setTimeoutPromise(100);
    await vscode.commands.executeCommand("workbench.action.lockEditorGroup");
  };

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.popoutButtonClicked",
      openValorIDEInNewTab,
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.openInNewTab",
      openValorIDEInNewTab,
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.settingsButtonClicked",
      (webview: any) => {
        WebviewProvider.getAllInstances().forEach((instance) => {
          const openSettings = async (instance?: WebviewProvider) => {
            instance?.controller.postMessageToWebview({
              type: "action",
              action: "settingsButtonClicked",
            });
          };
          const isSidebar = !webview;
          if (isSidebar) {
            openSettings(WebviewProvider.getSidebarInstance());
          } else {
            WebviewProvider.getTabInstances().forEach(openSettings);
          }
        });
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.historyButtonClicked",
      (webview: any) => {
        WebviewProvider.getAllInstances().forEach((instance) => {
          const openHistory = async (instance?: WebviewProvider) => {
            instance?.controller.postMessageToWebview({
              type: "action",
              action: "historyButtonClicked",
            });
          };
          const isSidebar = !webview;
          if (isSidebar) {
            openHistory(WebviewProvider.getSidebarInstance());
          } else {
            WebviewProvider.getTabInstances().forEach(openHistory);
          }
        });
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.accountButtonClicked",
      (webview: any) => {
        WebviewProvider.getAllInstances().forEach((instance) => {
          const openAccount = async (instance?: WebviewProvider) => {
            instance?.controller.postMessageToWebview({
              type: "action",
              action: "accountButtonClicked",
            });
          };
          const isSidebar = !webview;
          if (isSidebar) {
            openAccount(WebviewProvider.getSidebarInstance());
          } else {
            WebviewProvider.getTabInstances().forEach(openAccount);
          }
        });
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.serverConsoleButtonClicked",
      (webview: any) => {
        WebviewProvider.getAllInstances().forEach((instance) => {
          const openServerConsole = async (instance?: WebviewProvider) => {
            instance?.controller.postMessageToWebview({
              type: "action",
              action: "serverConsoleButtonClicked",
            });
          };
          const isSidebar = !webview;
          if (isSidebar) {
            openServerConsole(WebviewProvider.getSidebarInstance());
          } else {
            WebviewProvider.getTabInstances().forEach(openServerConsole);
          }
        });
      },
    ),
  );

  /*
  We use the text document content provider API to show the left side for diff view by creating a virtual document for the original content. This makes it readonly so users know to edit the right side if they want to keep their changes.

  - This API allows you to create readonly documents in VSCode from arbitrary sources, and works by claiming an uri-scheme for which your provider then returns text contents. The scheme must be provided when registering a provider and cannot change afterwards.
  - Note how the provider doesn't create uris for virtual documents - its role is to provide contents given such an uri. In return, content providers are wired into the open document logic so that providers are always considered.
  https://code.visualstudio.com/api/extension-guides/virtual-documents
  */
  const diffContentProvider = new (class
    implements vscode.TextDocumentContentProvider
  {
    provideTextDocumentContent(uri: vscode.Uri): string {
      return Buffer.from(uri.query, "base64").toString("utf-8");
    }
  })();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(
      DIFF_VIEW_URI_SCHEME,
      diffContentProvider,
    ),
  );

  // URI Handler
  const handleUri = async (uri: vscode.Uri) => {
    const path = uri.path;
    if (path === "/application") {
      const thor_options = applicationDeepLinkOptions(
        new URLSearchParams(uri.query),
      );
      if (!thor_options) {
        await vscode.window.showErrorMessage(
          "This application link is invalid. Open a Blueprint from your ValkyrAI applications.",
        );
        return;
      }
      // The existing editor re-resolves the Blueprint through the authenticated
      // RTK transport. A link never starts generation, a command, or deployment.
      OpenAPIEditorPanel.open(context, thor_options);
      return;
    }
    const query = parseAuthCallbackQuery(uri.query);
    Logger.log(
      `URI callback received: ${JSON.stringify(buildAuthCallbackDiagnostics(path, query))}`,
    );
    const visibleWebview = WebviewProvider.getVisibleInstance();

    Logger.log(
      `URI Handler called with: ${JSON.stringify(
        summarizeAuthCallback(query, uri.path, uri.scheme),
      )}`,
    );

    if (!visibleWebview) {
      return;
    }
    switch (path) {
      case "/openrouter": {
        const code = query.get("code");
        if (code) {
          await visibleWebview?.controller.handleOpenRouterCallback(code);
        }
        break;
      }
      case "/auth": {
        const state = query.get("state");

        // Validate state before reading any credential-bearing field.
        if (!(await visibleWebview?.controller.validateAuthState(state))) {
          vscode.window.showErrorMessage("Invalid auth state");
          return;
        }

        const startupAuthService = StartupAuthService.getInstance(context);
        const loginRevision = startupAuthService.getAuthenticationRevision();
        const code = query.get("code");
        if (code && state) {
          const exchange =
            await new ValorideAuthCodeExchangeService().exchangeCode(
              code,
              state,
            );
          await startupAuthService.handleSuccessfulLogin(
            exchange.tokens,
            exchange.user,
            loginRevision,
          );
          await refreshGrayMatterStatus(context);

          if (exchange.tokens.apiKey) {
            await visibleWebview?.controller.handleAuthCallback(
              exchange.tokens.jwtToken,
              exchange.tokens.apiKey,
              exchange.user,
              exchange.tokens.issuanceOrigin,
            );
          } else {
            await visibleWebview?.controller.postMessageToWebview({
              type: "loginSuccess",
              token: exchange.tokens.jwtToken,
              credentialOrigin: exchange.tokens.issuanceOrigin,
              authenticatedPrincipal: exchange.user
                ? JSON.stringify(exchange.user)
                : undefined,
            });
            await visibleWebview?.controller.postStateToWebview();
          }
          break;
        }

        if (hasDirectCallbackCredentials(query)) {
          const isProductionExtension =
            context.extensionMode === vscode.ExtensionMode.Production ||
            process.env.NODE_ENV === "production";
          if (isProductionExtension) {
            Logger.log(
              `Rejected direct credential auth callback: ${JSON.stringify(
                summarizeAuthCallback(query, uri.path, uri.scheme),
              )}`,
            );
            vscode.window.showErrorMessage(
              "ValorIDE sign-in must use a one-time authorization code. Please retry sign-in.",
            );
            return;
          }

          // Credential-bearing URI callbacks cannot establish issuance origin.
          vscode.window.showErrorMessage(
            "Sign in through Account or a new one-time authorization code.",
          );
          return;
        }
        break;
      }
      default:
        break;
    }
  };
  context.subscriptions.push(vscode.window.registerUriHandler({ handleUri }));

  // Register size testing commands in development mode
  if (IS_DEV && IS_DEV === "true") {
    // Use dynamic import to avoid loading the module in production
    import("./dev/commands/tasks")
      .then((module) => {
        const devTaskCommands = module.registerTaskCommands(
          context,
          sidebarWebview.controller,
        );
        context.subscriptions.push(...devTaskCommands);
        Logger.log("ValorIDE dev task commands registered");
      })
      .catch((error) => {
        Logger.log("Failed to register dev task commands: " + error);
      });
  }

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.addToChat",
      async (range?: vscode.Range, diagnostics?: vscode.Diagnostic[]) => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          return;
        }

        // Use provided range if available, otherwise use current selection
        // (vscode command passes an argument in the first param by default, so we need to ensure it's a Range object)
        const textRange =
          range instanceof vscode.Range ? range : editor.selection;
        const selectedText = editor.document.getText(textRange);

        if (!selectedText) {
          return;
        }

        // Get the file path and language ID
        const filePath = editor.document.uri.fsPath;
        const languageId = editor.document.languageId;

        const visibleWebview = WebviewProvider.getVisibleInstance();
        await visibleWebview?.controller.addSelectedCodeToChat(
          selectedText,
          filePath,
          languageId,
          Array.isArray(diagnostics) ? diagnostics : undefined,
        );
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.addTerminalOutputToChat",
      async () => {
        const terminal = vscode.window.activeTerminal;
        if (!terminal) {
          return;
        }

        // Save current clipboard content
        const tempCopyBuffer = await vscode.env.clipboard.readText();

        try {
          // Copy the *existing* terminal selection (without selecting all)
          await vscode.commands.executeCommand(
            "workbench.action.terminal.copySelection",
          );

          // Get copied content
          let terminalContents = (await vscode.env.clipboard.readText()).trim();

          // Restore original clipboard content
          await vscode.env.clipboard.writeText(tempCopyBuffer);

          if (!terminalContents) {
            // No terminal content was copied (either nothing selected or some error)
            return;
          }

          // [Optional] Any additional logic to process multi-line content can remain here
          // For example:
          /*
        const lines = terminalContents.split("\n")
        const lastLine = lines.pop()?.trim()
        if (lastLine) {
          let i = lines.length - 1
          while (i >= 0 && !lines[i].trim().startsWith(lastLine)) {
            i--
          }
          terminalContents = lines.slice(Math.max(i, 0)).join("\n")
        }
        */

          // Send to sidebar provider
          const visibleWebview = WebviewProvider.getVisibleInstance();
          await visibleWebview?.controller.addSelectedTerminalOutputToChat(
            terminalContents,
            terminal.name,
          );
        } catch (error) {
          // Ensure clipboard is restored even if an error occurs
          await vscode.env.clipboard.writeText(tempCopyBuffer);
          console.error("Error getting terminal contents:", error);
          vscode.window.showErrorMessage("Failed to get terminal contents");
        }
      },
    ),
  );

  // Register code action provider
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      "*",
      new (class implements vscode.CodeActionProvider {
        public static readonly providedCodeActionKinds = [
          vscode.CodeActionKind.QuickFix,
        ];

        provideCodeActions(
          document: vscode.TextDocument,
          range: vscode.Range,
          context: vscode.CodeActionContext,
        ): vscode.CodeAction[] {
          // Expand range to include surrounding 3 lines
          const expandedRange = new vscode.Range(
            Math.max(0, range.start.line - 3),
            0,
            Math.min(document.lineCount - 1, range.end.line + 3),
            document.lineAt(
              Math.min(document.lineCount - 1, range.end.line + 3),
            ).text.length,
          );

          const addAction = new vscode.CodeAction(
            "Add to ValorIDE",
            vscode.CodeActionKind.QuickFix,
          );
          addAction.command = {
            command: "valoride.addToChat",
            title: "Add to ValorIDE",
            arguments: [expandedRange, context.diagnostics],
          };

          const fixAction = new vscode.CodeAction(
            "Fix with ValorIDE",
            vscode.CodeActionKind.QuickFix,
          );
          fixAction.command = {
            command: "valoride.fixWithValorIDE",
            title: "Fix with ValorIDE",
            arguments: [expandedRange, context.diagnostics],
          };

          // Only show actions when there are errors
          if (context.diagnostics.length > 0) {
            return [addAction, fixAction];
          } else {
            return [];
          }
        }
      })(),
      {
        providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
      },
    ),
  );

  // Register the command handler
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "valoride.fixWithValorIDE",
      async (range: vscode.Range, diagnostics: vscode.Diagnostic[]) => {
        // Add this line to focus the chat input first
        await vscode.commands.executeCommand("valoride.focusChatInput");
        // Wait for a webview instance to become visible after focusing
        await pWaitFor(() => !!WebviewProvider.getVisibleInstance());
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          return;
        }

        const selectedText = editor.document.getText(range);
        const filePath = editor.document.uri.fsPath;
        const languageId = editor.document.languageId;

        // Send to sidebar provider with diagnostics
        const visibleWebview = WebviewProvider.getVisibleInstance();
        await visibleWebview?.controller.fixWithValorIDE(
          selectedText,
          filePath,
          languageId,
          diagnostics,
        );
      },
    ),
  );

  // Register the focusChatInput command handler
  context.subscriptions.push(
    vscode.commands.registerCommand("valoride.focusChatInput", () => {
      let visibleWebview = WebviewProvider.getVisibleInstance();
      if (!visibleWebview) {
        vscode.commands.executeCommand("valoride-dev.SidebarProvider.focus");
        visibleWebview = WebviewProvider.getSidebarInstance();
        // showing the extension will call didBecomeVisible which focuses it already
        // but it doesn't focus if a tab is selected which focusChatInput accounts for
      }

      visibleWebview?.controller.postMessageToWebview({
        type: "action",
        action: "focusChatInput",
      });
    }),
  );

  // Add diagnostic command to help troubleshoot extension issues
  context.subscriptions.push(
    vscode.commands.registerCommand("valoride.diagnostics", () => {
      const diagnostics = {
        activeInstances: WebviewProvider.getAllInstances().length,
        sidebarInstance: !!WebviewProvider.getSidebarInstance(),
        tabInstances: WebviewProvider.getTabInstances().length,
        visibleInstance: !!WebviewProvider.getVisibleInstance(),
        extensionVersion: context.extension?.packageJSON?.version,
        vscodeVersion: vscode.version,
        platform: process.platform,
        extensionMode: context.extensionMode,
        globalStoragePath: context.globalStorageUri.fsPath,
        workspaceStoragePath: context.storageUri?.fsPath,
        machineId: vscode.env.machineId,
        sessionId: vscode.env.sessionId,
        uriScheme: vscode.env.uriScheme,
      };

      const diagnosticsText = JSON.stringify(diagnostics, null, 2);
      Logger.log(`ValorIDE Diagnostics:\n${diagnosticsText}`);

      vscode.window
        .showInformationMessage(
          `ValorIDE Diagnostics logged to output channel. Active instances: ${diagnostics.activeInstances}`,
          "Show Output",
        )
        .then((selection) => {
          if (selection === "Show Output") {
            outputChannel.show();
          }
        });
    }),
  );

  // Command: Fix Layout (Resets view locations and focuses ValorIDE container/view)
  context.subscriptions.push(
    vscode.commands.registerCommand("valoride.fixLayout", async () => {
      const choice = await vscode.window.showWarningMessage(
        "Reset all view locations to defaults? This can fix ValorIDE appearing in Chat instead of the sidebar.",
        { modal: true },
        "Reset",
        "Cancel",
      );
      if (choice !== "Reset") return;

      try {
        await vscode.commands.executeCommand(
          "workbench.action.resetViewLocations",
        );
      } catch (err) {
        Logger.log(`Error running resetViewLocations: ${err}`);
      }

      // Bring our container and view to the front after reset
      void vscode.commands.executeCommand(
        "workbench.view.extension.valoride-activitybar",
      );
      void vscode.commands.executeCommand(`${WebviewProvider.sideBarId}.focus`);

      vscode.window.showInformationMessage(
        "View locations reset. ValorIDE sidebar restored (if previously moved).",
      );
    }),
  );

  return createValorIDEAPI(outputChannel, sidebarWebview.controller);
}

// TODO: Find a solution for automatically removing DEV related content from production builds.
//  This type of code is fine in production to keep. We just will want to remove it from production builds
//  to bring down built asset sizes.
//
// This is a workaround to reload the extension when the source code changes
// since vscode doesn't support hot reload for extensions
const { IS_DEV, DEV_WORKSPACE_FOLDER } = process.env;

// This method is called when your extension is deactivated
export async function deactivate() {
  Logger.log("Starting ValorIDE extension deactivation...");

    try {
      disposeAgentRuntimeCoordinator();
      Logger.log("Agent runtime coordinator disposed successfully");
    } catch (error) {
      Logger.log(`Error disposing agent runtime coordinator: ${error}`);
      console.error("Error disposing agent runtime coordinator:", error);
    }

    try {
      // Clean up test mode
      cleanupTestMode();
      Logger.log("Test mode cleaned up successfully");
    } catch (error) {
      Logger.log(`Error cleaning up test mode: ${error}`);
      console.error("Error cleaning up test mode:", error);
    }

  try {
    await backgroundUsageQueue.onIdle();
  } catch (error) {
    Logger.log(`Error draining usage accounting: ${error}`);
  }

  Logger.log("ValorIDE extension deactivated successfully");
}

// Set up development mode file watcher
if (IS_DEV && IS_DEV !== "false") {
  assert(
    DEV_WORKSPACE_FOLDER,
    "DEV_WORKSPACE_FOLDER must be set in development",
  );
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(DEV_WORKSPACE_FOLDER, "src/**/*"),
  );

  watcher.onDidChange(({ scheme, path }) => {
    console.info(`${scheme} ${path} changed. Reloading VSCode...`);

    vscode.commands.executeCommand("workbench.action.reloadWindow");
  });
}
