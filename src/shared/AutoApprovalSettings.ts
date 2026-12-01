export interface AutoApprovalSettings {
  // Version for race condition prevention (incremented on every change)
  version: number;
  // Whether auto-approval is enabled
  enabled: boolean;
  // Individual action permissions
  actions: {
    readFiles: boolean; // Read files and directories in the working directory
    readFilesExternally?: boolean; // Read files and directories outside of the working directory
    editFiles: boolean; // Edit files in the working directory
    editFilesExternally?: boolean; // Edit files outside of the working directory
    executeSafeCommands?: boolean; // Execute safe commands
    executeAllCommands?: boolean; // Execute all commands
    useBrowser: boolean; // Use browser
    useMcp: boolean; // Use MCP servers
    useProcedures?: boolean; // Use ValkyrAI procedures; server approval floors remain authoritative
  };
  // Global settings
  enableNotifications: boolean; // Show notifications for approval and task completion
}

export const DEFAULT_AUTO_APPROVAL_SETTINGS: AutoApprovalSettings = {
  version: 1,
  enabled: false,
  actions: {
    readFiles: false,
    readFilesExternally: false,
    editFiles: false,
    editFilesExternally: false,
    executeSafeCommands: false,
    executeAllCommands: false,
    useBrowser: false,
    useMcp: false,
    useProcedures: false,
  },
  enableNotifications: false,
};

/** Read only supported preferences from stored settings and older webviews. */
export function normalizeAutoApprovalSettings(settings?: AutoApprovalSettings): AutoApprovalSettings {
  const { version, enabled, actions, enableNotifications } = settings ?? DEFAULT_AUTO_APPROVAL_SETTINGS;
  return { version, enabled, actions, enableNotifications };
}
