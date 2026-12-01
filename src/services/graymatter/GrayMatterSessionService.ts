import {
  GrayMatterCapabilities,
  GrayMatterClient,
  GrayMatterClientError,
} from "./GrayMatterClient";
import { normalizeValkyraiHost } from "@utils/serverValkyraiHost";
import type {
  GrayMatterRecovery,
  GrayMatterSessionState,
  GrayMatterSessionStatus,
} from "@shared/GrayMatterSession";
import {
  defaultGrayMatterCapabilities,
  GRAYMATTER_PROVISIONING_FAILED_MESSAGE,
  GRAYMATTER_PROVISIONING_MESSAGE,
} from "@shared/GrayMatterSession";
import type { TenantContext } from "../auth/tenantContext";
import {
  GRAYMATTER_MISSING_REGISTRY_MESSAGE,
  readGrayMatterProvisioningStatus,
} from "./GrayMatterProvisioningStatus";

export type { GrayMatterSessionStatus, GrayMatterSessionState };
export { defaultGrayMatterCapabilities } from "@shared/GrayMatterSession";

export interface CreateGrayMatterSessionStateOptions {
  baseUrl: string;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  getTenantContext?: () =>
    | Promise<TenantContext | undefined>
    | TenantContext
    | undefined;
  now?: () => Date;
  requestTimeoutMs?: number;
  tenantContext?: TenantContext;
  token?: string;
}

export const degradeGrayMatterSession = (
  session: GrayMatterSessionState,
  status: Exclude<GrayMatterSessionStatus, "ready">,
  error: string,
  now = () => new Date(),
): GrayMatterSessionState => ({
  baseUrl: session.baseUrl,
  capabilities: defaultGrayMatterCapabilities,
  checkedAt: now().toISOString(),
  error,
  recovery: buildGrayMatterRecovery(status, session.baseUrl),
  status,
});

/**
 * Keep a previously authorized capability snapshot during a transient transport
 * outage. Authentication, quota, authorization, and verified provisioning
 * states must still replace the prior state immediately.
 */
export const reconcileGrayMatterSessionRefresh = (
  previous: GrayMatterSessionState | undefined,
  refreshed: GrayMatterSessionState,
): GrayMatterSessionState => {
  if (
    previous?.status === "ready" &&
    refreshed.status === "unavailable" &&
    previous.baseUrl === refreshed.baseUrl
  ) {
    return {
      ...previous,
      checkedAt: refreshed.checkedAt,
    };
  }
  return refreshed;
};

export const buildGrayMatterRecovery = (
  status: GrayMatterSessionStatus,
  backendBaseUrl: string,
): GrayMatterRecovery | undefined => {
  if (status === "ready") {
    return undefined;
  }

  const recoveryBase = {
    backendBaseUrl,
    command: "valoride.accountButtonClicked" as const,
    reason: status,
  };

  if (status === "provisioning" || status === "provisioning_failed") {
    return {
      ...recoveryBase,
      actions: [],
      message:
        status === "provisioning"
          ? GRAYMATTER_PROVISIONING_MESSAGE
          : GRAYMATTER_PROVISIONING_FAILED_MESSAGE,
      retryable: status === "provisioning",
    };
  }

  if (status === "quota") {
    return {
      ...recoveryBase,
      actions: [
        {
          id: "buy_credits",
          command: "valoride.accountButtonClicked",
          label: "Open ValorIDE account and credits",
          primary: true,
        },
        {
          id: "open_account",
          command: "valoride.accountButtonClicked",
          label: "Open ValorIDE account",
        },
      ],
      message:
        "This ValorIDE account needs credits before GrayMatter memory, schema, and swarm operations can continue.",
      retryable: true,
    };
  }

  if (status === "forbidden") {
    return {
      ...recoveryBase,
      actions: [
        {
          id: "open_account",
          command: "valoride.accountButtonClicked",
          label: "Open ValorIDE account",
          primary: true,
        },
      ],
      message:
        "ValorIDE is signed in, but this principal is missing GrayMatter permissions on the selected backend.",
      retryable: true,
    };
  }

  if (status === "unauthenticated") {
    return {
      ...recoveryBase,
      actions: [
        {
          id: "open_account",
          command: "valoride.accountButtonClicked",
          label: "Open ValorIDE sign-in",
          primary: true,
        },
      ],
      message:
        "Sign in to ValorIDE with the application panel. GrayMatter uses the same backend session.",
      retryable: true,
    };
  }

  return {
    ...recoveryBase,
    actions: [],
    message:
      "GrayMatter's connection check failed. Retry this task; if it persists, check the configured ValkyrAI backend.",
    retryable: true,
  };
};

export const createGrayMatterSessionState = async ({
  baseUrl,
  fetch,
  getTenantContext,
  now = () => new Date(),
  requestTimeoutMs,
  tenantContext,
  token,
}: CreateGrayMatterSessionStateOptions): Promise<GrayMatterSessionState> => {
  const normalizedBaseUrl = normalizeValkyraiHost(baseUrl);
  const checkedAt = now().toISOString();

  if (!token) {
    return {
      baseUrl: normalizedBaseUrl,
      capabilities: defaultGrayMatterCapabilities,
      checkedAt,
      error: "GrayMatter authentication is required.",
      recovery: buildGrayMatterRecovery("unauthenticated", normalizedBaseUrl),
      status: "unauthenticated",
    };
  }

  let resolvedTenantContext = tenantContext;
  const discover = async (timeoutMs: number | undefined) => {
    const client = new GrayMatterClient({
      baseUrl: normalizedBaseUrl,
      fetch,
      getAuthToken: () => token,
      getTenantContext: () => resolvedTenantContext,
      requestTimeoutMs: timeoutMs,
    });
    const discovery = await client.loadDiscovery();
    const sessionState: GrayMatterSessionState = {
      baseUrl: normalizedBaseUrl,
      capabilities: discovery.capabilities,
      checkedAt,
      error: undefined,
      status: "ready",
    };

    if (discovery.controlSurface) {
      sessionState.controlSurface = discovery.controlSurface;
    }

    return sessionState;
  };

  let failure: unknown;
  try {
    if (getTenantContext) resolvedTenantContext = await getTenantContext();
    return await discover(requestTimeoutMs);
  } catch (error) {
    failure = error;
  }

  if (
    failure instanceof GrayMatterClientError &&
    failure.status === 403 &&
    failure.message === GRAYMATTER_MISSING_REGISTRY_MESSAGE
  ) {
    const setup = await readGrayMatterProvisioningStatus({
      baseUrl: normalizedBaseUrl,
      fetch,
      requestTimeoutMs,
      tenantId: resolvedTenantContext?.tenantId,
      token,
    });
    if (setup?.status === "active") {
      // Setup finished after the first control response. Only fresh discovery
      // can authorize capabilities, even with an active provisioning receipt.
      try {
        const refreshed = await discover(setup.recheckTimeoutMs);
        if (refreshed.controlSurface) return refreshed;
      } catch (error) {
        // A transport failure on recheck must not revive cached access after 403.
        if (
          error instanceof GrayMatterClientError &&
          error.kind !== "unavailable"
        ) {
          failure = error;
        }
      }
    } else if (setup) {
      return {
        baseUrl: normalizedBaseUrl,
        capabilities: defaultGrayMatterCapabilities,
        checkedAt,
        error:
          setup.status === "provisioning_failed"
            ? GRAYMATTER_PROVISIONING_FAILED_MESSAGE
            : undefined,
        recovery: buildGrayMatterRecovery(setup.status, normalizedBaseUrl),
        status: setup.status,
      };
    }
  }

  const status =
    failure instanceof GrayMatterClientError ? failure.kind : "unavailable";
  return {
    baseUrl: normalizedBaseUrl,
    capabilities: defaultGrayMatterCapabilities,
    checkedAt,
    error:
      failure instanceof Error
        ? failure.message
        : "GrayMatter capability discovery failed.",
    recovery: buildGrayMatterRecovery(status, normalizedBaseUrl),
    status,
  };
};
