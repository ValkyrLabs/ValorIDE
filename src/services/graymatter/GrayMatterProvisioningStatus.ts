import { performance } from "node:perf_hooks";
import {
  getValkyrLabsRtkApiClient,
  type ValkyrLabsFetch,
} from "../valkyrai/ValkyrLabsRtkApi";

const SETUP_STATUS_BUDGET_MS = 1_500;
const PENDING_STATES = new Set(["requested", "running", "provisioning"]);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The backend preserves this reason in the /graymatter/control 403 body.
export const GRAYMATTER_MISSING_REGISTRY_MESSAGE =
  "Tenant schema context is required for GrayMatter operation graymatter.control (reason: tenant_schema_registry_missing_or_inactive)";

type SetupStatus =
  | { status: "provisioning" | "provisioning_failed" }
  | { status: "active"; recheckTimeoutMs: number };

/** Presentation only: an active receipt still requires fresh control discovery. */
export async function readGrayMatterProvisioningStatus({
  baseUrl,
  fetch,
  requestTimeoutMs,
  tenantId,
  token,
}: {
  baseUrl: string;
  fetch?: ValkyrLabsFetch;
  requestTimeoutMs?: number;
  tenantId?: string;
  token: string;
}): Promise<SetupStatus | undefined> {
  const deadline =
    performance.now() +
    Math.min(
      SETUP_STATUS_BUDGET_MS,
      requestTimeoutMs ?? SETUP_STATUS_BUDGET_MS,
    );
  const api = getValkyrLabsRtkApiClient(fetch);
  const read = async (path: string) => {
    const remainingMs = deadline - performance.now();
    if (remainingMs <= 0) return undefined;
    const response = await api.request<Record<string, unknown> | null>({
      // The authenticated principal selects the organization; never send a tenant override.
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      maxResponseBytes: 128 * 1024,
      responseType: "json",
      timeoutMs: remainingMs,
      url: `${baseUrl}${path}`,
    });
    return response.status === 200 ? response.data : undefined;
  };

  try {
    const organizationId = (await read("/organization-lookup/current"))?.id;
    if (
      typeof organizationId !== "string" ||
      !UUID.test(organizationId) ||
      (tenantId && tenantId.toLowerCase() !== organizationId.toLowerCase())
    ) {
      return undefined;
    }

    const receipt = await read(
      `/organization-lookup/${organizationId}/provisioning-status`,
    );
    if (receipt?.organizationId !== organizationId) return undefined;
    const recheckTimeoutMs = deadline - performance.now();
    if (recheckTimeoutMs <= 0) return undefined;
    if (receipt.ready === true && receipt.terminal === true) {
      return { status: "active", recheckTimeoutMs };
    }
    if (receipt.ready !== false) return undefined;
    if (receipt.terminal === true && receipt.status === "failed") {
      return { status: "provisioning_failed" };
    }
    if (
      receipt.terminal === false &&
      typeof receipt.status === "string" &&
      PENDING_STATES.has(receipt.status)
    ) {
      return { status: "provisioning" };
    }
  } catch {
    // A failed or unverified status lookup must not override the original denial.
  }
  return undefined;
}
