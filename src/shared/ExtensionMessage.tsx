// type that represents json data that is sent from extension to webview, called ExtensionMessage and has 'type' enum which can be 'plusButtonClicked' or 'settingsButtonClicked' or 'hello'

import { GitCommit } from "../utils/git";
import { ApiConfiguration, ModelInfo } from "./api";
import { LlmDetailsSummary, SelectedLlmDetails } from "./llm";
import { AutoApprovalSettings } from "./AutoApprovalSettings";
import { BrowserSettings } from "./BrowserSettings";
import { ValorIDEAdvancedSettings } from "./AdvancedSettings";
import { ChatSettings } from "./ChatSettings";
import type { TaskTerminalKind } from "./TaskLifecycle";
import type { TaskVerificationEvidence } from "./TaskSummary";
import { HistoryItem } from "./HistoryItem";
import {
  McpServer,
  McpMarketplaceCatalog,
  McpDownloadResponse,
  McpViewTab,
} from "./mcp";
import { TelemetrySetting } from "./TelemetrySetting";
import { ValorIDERulesToggles } from "./valoride-rules";
import type { GrayMatterSessionState } from "./GrayMatterSession";
import type { McpPublicationDisposition, McpPublicationMode } from "./McpPublication";
import type { AgenticCapabilityCommandCenterState } from "./AgenticState";
import type { RemoteCodingCommandResult } from "../services/communication/RemoteCodingSessionOrchestrator";
import type {
  BuildModeAutomationSnapshot,
  BuildModeCommandReceipt,
  ValorTaskBridgePayload,
} from "./BuildMode";

export interface RemoteCommand {
  id: string;
  type: string;
  payload: any;
  sourceInstanceId: string;
  targetInstanceId?: string;
}

export interface WidgetCommandEnvelope {
  protocolVersion: "1.0";
  action: "open" | "configure" | "submit";
  widgetType: string;
  requestId: string;
  sourceCommandId?: string;
  sourceInstanceId?: string;
  targetInstanceId?: string;
  payload?: Record<string, unknown>;
}

// webview will hold state
export interface ExtensionMessage {
  type:
    | "action"
    | "state"
    | "selectedImages"
    | "ollamaModels"
    | "lmStudioModels"
    | "theme"
    | "workspaceUpdated"
    | "invoke"
    | "partialMessage"
    | "openRouterModels"
    | "openAiModels"
    | "openAiNativeOAuthResult"
    | "requestyModels"
    | "llmDetailsUpdated"
    | "mcpServers"
    | "grayMatterSetupResult"
    | "relinquishControl"
    | "vsCodeLmModels"
    | "requestVsCodeLmModels"
    | "authCallback"
    | "mcpMarketplaceCatalog"
    | "mcpDownloadDetails"
    | "commitSearchResults"
    | "openGraphData"
    | "isImageUrlResult"
    | "didUpdateSettings"
    | "addRemoteServerResult"
    | "totalTasksSize"
    | "addToInput"
    | "browserConnectionResult"
    | "detectedChromePath"
    | "scrollToSettings"
    | "browserRelaunchResult"
    | "relativePathsResponse" // Handles single and multiple path responses
    | "fileSearchResults"
    | "grpc_response" // New type for gRPC responses
    | "loginSuccess"
    | "accountLoginResult"
    | "clearClientAuthState"
    | "streamToThorapiResult"
    | "applicationSourcePublishProgress"
    | "applicationSourcePublishResult"
    | "applicationSourceRestoreResult"
    | "thorapiResponse"
    | "openFileExplorerResult"
    | "workspaceFiles"
    | "contentData"
    | "LIST_APPLICATION_SUCCESS"
    | "agenticState"
    | "remoteCommand"
    | "uploadOpenAPISpecResult"
    | "swarm:task-assignment"
    | "swarm:task-cancelled"
    | "swarm:remote-command"
    | "swarm:widget-command"
    | "swarm:command-response"
    | "swarm:broadcast"
    | "valkyraiHostTestResult"
    | "valkyraiHostSaveResult"
    | "swarm:private-message"
    | "taskCompletionFilePreview"
    | "webviewError"
    | "remoteCodingSessionEvent"
    | "serverConsoleNewMessage"
    | "valorBuildModeTask"
    | "valorBuildModeLaunchRejected"
    | "valorBuildModeAutomationSnapshot"
    | "valorBuildModeCommandResult";
  text?: string;
  path?: string; // Used for openFileExplorerResult
  paths?: (string | null)[]; // Used for relativePathsResponse
  number?: number; // task completion file index
  seeNewChangesSinceLastTaskCompletion?: boolean;
  action?:
    | "chatButtonClicked"
    | "mcpButtonClicked"
    | "settingsButtonClicked"
    | "historyButtonClicked"
    | "didBecomeVisible"
    | "accountLoginClicked"
    | "accountLogoutClicked"
    | "accountButtonClicked"
    | "focusChatInput"
    | "generatedFilesButtonClicked"
    | "serverConsoleButtonClicked";

  invoke?: Invoke;
  state?: ExtensionState;
  images?: string[];
  ollamaModels?: string[];
  lmStudioModels?: string[];
  vsCodeLmModels?: {
    vendor?: string;
    family?: string;
    version?: string;
    id?: string;
  }[];
  filePaths?: string[];
  partialMessage?: ValorIDEMessage;
  openRouterModels?: Record<string, ModelInfo>;
  openAiModels?: string[];
  requestyModels?: Record<string, ModelInfo>;
  models?: Record<string, any>; // For legacy llmDetailsUpdated payloads
  llmDetails?: LlmDetailsSummary[]; // Preferred llmDetails payload
  payload?: any;
  valorTaskBridgePayload?: Partial<ValorTaskBridgePayload>;
  buildModeAutomationSnapshot?: BuildModeAutomationSnapshot;
  buildModeCommandReceipt?: BuildModeCommandReceipt;
  mcpServers?: McpServer[];
  customToken?: string;
  token?: string; // JWT token for authentication
  credentialOrigin?: string;
  authenticatedPrincipal?: string; // JSON string of authenticated principal
  requestId?: string;
  success?: boolean;
  mcpMarketplaceCatalog?: McpMarketplaceCatalog;
  error?: string;
  mcpDownloadDetails?: McpDownloadResponse;
  commits?: GitCommit[];
  openGraphData?: {
    title?: string;
    description?: string;
    image?: string;
    url?: string;
    siteName?: string;
    type?: string;
  };
  // For task completion file preview
  before?: string;
  after?: string;
  isBinary?: boolean;
  relativePath?: string;
  url?: string;
  isImage?: boolean;
  totalTasksSize?: number | null;
  endpoint?: string;
  isBundled?: boolean;
  isConnected?: boolean;
  isRemote?: boolean;
  host?: string;
  requiresAuth?: boolean;
  mentionsRequestId?: string;
  results?: Array<{
    path: string;
    type: "file" | "folder";
    label?: string;
  }>;
  addRemoteServerResult?: {
    success: boolean;
    serverName: string;
    error?: string;
  };
  tab?: McpViewTab;
  accountTab?:
    | "login"
    | "signup"
    | "account"
    | "applications"
    | "appGeneration"
    | "contextPage"
    | "generatedFiles"
    | "receipts"
    | "swarm"
    | "agenticCommandCenter"
    | "userPreferences"
    | "serverConsole";
  grpc_response?: {
    message?: any; // JSON serialized protobuf message
    request_id: string; // Same ID as the request
    error?: string; // Optional error message
  };
  streamToThorapiResult?: {
    requestId?: string;
    success: boolean;
    applicationId?: string;
    error?: string;
    filePath?: string;
    filename?: string;
    extractedPath?: string;
    applicationVersion?: string;
    mcpPublicationMode?: McpPublicationMode;
    mcpPublicationDisposition?: McpPublicationDisposition;
    preservedFiles?: string[];
    configurationWarnings?: string[];
    readmePath?: string;
    step?: string;
    message?: string;
  };
  applicationId?: string;
  sourcePublishStatus?: string;
  sourceRestoreResult?: {
    success: boolean;
    applicationId: string;
    error?: string;
  };
  sourcePublishResult?: {
    success: boolean;
    applicationId: string;
    error?: string;
    revisionRef?: string;
    checksumSha256?: string;
    sizeBytes?: number;
    createdAt?: string;
  };
  files?: Array<{
    name: string;
    path: string;
    type: "file" | "directory";
    children?: Array<{
      name: string;
      path: string;
      type: "file" | "directory";
    }>;
  }>;
  contentData?: any; // Data from the ContentData endpoint
  command?: RemoteCommand; // Remote command from mothership
  uploadOpenAPISpecResult?: {
    success: boolean;
    filename?: string;
    specPath?: string;
    message?: string;
    error?: string;
  };
  filename?: string;
  specPath?: string;
  message?: string;
  widgetCommand?: WidgetCommandEnvelope;
  swarmCommandResponse?: Record<string, unknown>;
  agenticState?: AgenticCapabilityCommandCenterState;
  remoteCodingSessionEvent?: RemoteCodingCommandResult;
  thorapiResponse?: {
    requestId: string;
    ok: boolean;
    status?: number;
    statusText?: string;
    data?: unknown;
    headers?: Record<string, string>;
    bodyBase64?: string;
    error?: string;
  };
}

export type Invoke =
  | "sendMessage"
  | "primaryButtonClick"
  | "secondaryButtonClick";

export type Platform =
  | "aix"
  | "darwin"
  | "freebsd"
  | "linux"
  | "openbsd"
  | "sunos"
  | "win32"
  | "unknown";

export const DEFAULT_PLATFORM = "unknown";

export interface UserInfo {
  username: string | null;
  email: string | null;
  avatarUrl?: string | null;
  password: string; // Make password optional
}

export interface TaskProgressCorrelation {
  commandId: string;
  correlationId: string;
  localTaskId: string;
  sessionId: string;
  taskId?: string;
}

export interface ExtensionState {
  apiConfiguration?: ApiConfiguration;
  autoApprovalSettings: AutoApprovalSettings;
  browserSettings: BrowserSettings;
  advancedSettings?: ValorIDEAdvancedSettings;
  thorapiFolderPath?: string;
  remoteBrowserHost?: string;
  chatSettings: ChatSettings;
  checkpointTrackerErrorMessage?: string;
  valorideMessages: ValorIDEMessage[];
  currentTaskId?: string;
  currentTaskItem?: HistoryItem;
  taskProgressCorrelation?: TaskProgressCorrelation;
  customInstructions?: string;
  mcpMarketplaceEnabled?: boolean;
  planActSeparateModelsSetting: boolean;
  platform: Platform;
  shouldShowAnnouncement: boolean;
  taskHistory: HistoryItem[];
  telemetrySetting: TelemetrySetting;
  uriScheme?: string;
  userInfo?: UserInfo;
  version: string;
  vscMachineId: string;
  globalValorIDERulesToggles: ValorIDERulesToggles;
  localValorIDERulesToggles: ValorIDERulesToggles;
  jwtToken?: string;
  credentialOrigin?: string;
  authenticatedPrincipal?: any;
  grayMatterSession?: GrayMatterSessionState;
  agenticState?: AgenticCapabilityCommandCenterState;
  isLoggedIn?: boolean;
  selectedLlmDetails?: SelectedLlmDetails;
}

export type ValorIDEFileChangeStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "typechange";

export interface ValorIDEFileChangeSummary {
  relativePath: string;
  absolutePath: string;
  insertions: number;
  deletions: number;
  status: ValorIDEFileChangeStatus;
  previousRelativePath?: string;
  isBinary?: boolean;
}

export interface ValorIDEChangesSummary {
  /** A checkpoint diff does not attribute concurrent/user edits to this task. */
  scope?: "workspace";
  totalFiles: number;
  totalInsertions: number;
  totalDeletions: number;
  files: ValorIDEFileChangeSummary[];
}

export interface ValorIDEMessage {
  ts: number;
  type: "ask" | "say";
  ask?: ValorIDEAsk;
  say?: ValorIDESay;
  text?: string;
  reasoning?: string;
  images?: string[];
  partial?: boolean;
  lastCheckpointHash?: string;
  isCheckpointCheckedOut?: boolean;
  isOperationOutsideWorkspace?: boolean;
  conversationHistoryIndex?: number;
  conversationHistoryDeletedRange?: [number, number]; // for when conversation history is truncated for API requests
  changesSummary?: ValorIDEChangesSummary;
  summaryMarkdown?: string;
  summaryTitle?: string;
  summaryCompletedAt?: string;
  summarySchemaVersion?: 2;
  summaryOutcome?: TaskTerminalKind;
  summaryEvidenceRefs?: string[];
  summaryVerificationEvidence?: TaskVerificationEvidence[];
}

export type ValorIDEAsk =
  | "followup"
  | "plan_mode_respond"
  | "command"
  | "command_output"
  | "completion_result"
  | "tool"
  | "api_req_failed"
  | "resume_task"
  | "resume_completed_task"
  | "mistake_limit_reached"
  | "auto_approval_max_req_reached" // Historical task transcripts only.
  | "browser_action"
  | "browser_action_launch"
  | "use_mcp_server"
  | "new_task"
  | "condense";

export type ValorIDESay =
  | "task"
  | "error"
  | "api_req_started"
  | "api_req_finished"
  | "text"
  | "reasoning"
  | "provider_status"
  | "graymatter_context"
  | "completion_result"
  | "user_feedback"
  | "user_feedback_diff"
  | "api_req_retried"
  | "command"
  | "command_output"
  | "tool"
  | "shell_integration_warning"
  | "browser_action_launch"
  | "browser_action"
  | "browser_action_result"
  | "mcp_server_request_started"
  | "mcp_server_response"
  | "use_mcp_server"
  | "diff_error"
  | "deleted_api_reqs"
  | "valorideignore_error"
  | "workspace_access_error"
  | "checkpoint_created"
  | "load_mcp_documentation"
  | "p2p_chat_message";

export interface ValorIDESayTool {
  tool:
    | "editedExistingFile"
    | "newFileCreated"
    | "readFile"
    | "listFilesTopLevel"
    | "listFilesRecursive"
    | "listCodeDefinitionNames"
    | "searchFiles"
    | "precisionSearchAndReplace"
    | "useProcedure";
  procedureAction?: string;
  path?: string;
  diff?: string;
  content?: string;
  regex?: string;
  filePattern?: string;
  operationIsLocatedInWorkspace?: boolean;
}

// must keep in sync with system prompt
export const browserActions = [
  "launch",
  "click",
  "type",
  "scroll_down",
  "scroll_up",
  "close",
] as const;
export type BrowserAction = (typeof browserActions)[number];

export interface ValorIDESayBrowserAction {
  action: BrowserAction;
  coordinate?: string;
  text?: string;
  url?: string;
}

export type BrowserActionResult = {
  screenshot?: string;
  logs?: string;
  currentUrl?: string;
  currentMousePosition?: string;
};

export interface ValorIDEAskUseMcpServer {
  serverName: string;
  type: "use_mcp_tool" | "access_mcp_resource";
  toolName?: string;
  arguments?: string;
  uri?: string;
}

export interface ValorIDEPlanModeResponse {
  response: string;
  options?: unknown[];
  selected?: string;
}

export interface ValorIDEAskQuestion {
  question: string;
  options?: unknown[];
  selected?: string;
}

export interface ValorIDEAskNewTask {
  context: string;
}

export interface ValorIDEP2PChatMessage {
  fromHandle: string;
  toHandle?: string; // If undefined, it's a broadcast message
  message: string;
  timestamp: number;
  messageId: string;
}

export interface ValorIDEApiReqInfo {
  bifrostCompilerVersion?: string;
  bifrostContextHash?: string;
  bifrostContextPageRef?: string;
  bifrostIncludedItemCount?: number;
  bifrostLineageHash?: string;
  bifrostPromptHash?: string;
  bifrostRetrievalReceiptRef?: string;
  bifrostSourceHashCount?: number;
  bifrostTraceId?: string;
  contextInputBudget?: number;
  contextMode?: "compact" | "standard";
  contextPolicyReason?: string;
  contextWindow?: number;
  conversationTokensEstimated?: number;
  estimatedTokensIn?: number;
  estimatedTokensOut?: number;
  grayMatterTokensEstimated?: number;
  request?: string;
  systemPromptTokensEstimated?: number;
  tokensIn?: number;
  tokensOut?: number;
  cacheWrites?: number;
  cacheReads?: number;
  cost?: number;
  costUnit?: "usd" | "credits";
  isComplete?: boolean;
  usagePending?: boolean;
  cancelReason?: ValorIDEApiReqCancelReason;
  streamingFailedMessage?: string;
}

export type ValorIDEApiReqCancelReason = "streaming_failed" | "user_cancelled";

export const COMPLETION_RESULT_CHANGES_FLAG = "HAS_CHANGES";
