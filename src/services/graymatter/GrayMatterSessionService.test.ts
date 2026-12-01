import { it } from "@jest/globals";
import {
  clearCredentialOrigins,
  registerCredentialOrigin,
} from "@shared/CredentialOrigin";
import {
  createGrayMatterSessionState,
  degradeGrayMatterSession,
  defaultGrayMatterCapabilities,
  reconcileGrayMatterSessionRefresh,
} from "./GrayMatterSessionService";

const jsonResponse = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? "application/json" : null,
    },
    json: jest.fn(async () => body),
    text: jest.fn(async () => JSON.stringify(body)),
  }) as unknown as Response;

const baseUrl = "https://api-0.valkyrlabs.com/v1";
const organizationId = "11111111-2222-4333-8444-555555555555";
const otherOrganizationId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const missingRegistry = () =>
  jsonResponse(403, {
    message:
      "Tenant schema context is required for GrayMatter operation graymatter.control (reason: tenant_schema_registry_missing_or_inactive)",
  });
const streamedJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const pendingReceipt = {
  organizationId,
  status: "requested",
  ready: false,
  terminal: false,
};
const readyControl = () =>
  jsonResponse(200, {
    memory: { primitives: ["GrayMatter", "MemoryEntry"] },
    endpoints: {
      memory: {
        query: "/MemoryEntry/query",
        read: "/MemoryEntry/read",
        write: "/MemoryEntry/write",
      },
    },
  });

const runDiscovery = (
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  options: { tenantId?: string; requestTimeoutMs?: number } = {},
) =>
  createGrayMatterSessionState({
    baseUrl,
    fetch,
    requestTimeoutMs: options.requestTimeoutMs,
    tenantContext: { tenantId: options.tenantId },
    token: "jwt-token",
  });

const provisioningFetch = (receipt: unknown) =>
  jest
    .fn<Promise<Response>, [string, RequestInit?]>()
    .mockResolvedValueOnce(missingRegistry())
    .mockResolvedValueOnce(streamedJson({ id: organizationId }))
    .mockResolvedValueOnce(streamedJson(receipt));

describe("GrayMatterSessionService", () => {
  beforeEach(() => {
    clearCredentialOrigins();
    registerCredentialOrigin("jwt-token", "https://api-0.valkyrlabs.com/v1");
  });
  afterEach(() => clearCredentialOrigins());

  it("keeps backend failures retryable without implying that sign-in is lost", async () => {
    const fetch = jest.fn(async () =>
      jsonResponse(503, { message: "Temporarily unavailable" }),
    );
    const session = await createGrayMatterSessionState({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      fetch,
      token: "jwt-token",
    });
    expect(session).toMatchObject({
      status: "unavailable",
      recovery: { actions: [], retryable: true },
    });
    expect(session.recovery?.message).toContain("Retry this task");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never sends an unbound credential to discovery", async () => {
    const fetch = jest.fn();
    const state = await createGrayMatterSessionState({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      fetch,
      token: "unbound-token",
    });
    expect(state.status).toBe("unavailable");
    expect(state.error).toContain("not bound");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not carry ready capabilities into a different backend", () => {
    const previous = {
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: {
        ...defaultGrayMatterCapabilities,
        grayMatter: true,
        memoryRead: true,
      },
      checkedAt: "2026-10-09T02:01:34.008Z",
      status: "ready" as const,
    };
    const unavailable = {
      ...previous,
      baseUrl: "http://localhost:8080/v1",
      status: "unavailable" as const,
    };
    expect(reconcileGrayMatterSessionRefresh(previous, unavailable)).toBe(
      unavailable,
    );
  });

  it("preserves the last ready session across a transient transport timeout", () => {
    const previous = {
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: {
        ...defaultGrayMatterCapabilities,
        grayMatter: true,
        memoryQuery: true,
        memoryRead: true,
      },
      checkedAt: "2026-09-03T12:00:00.000Z",
      status: "ready" as const,
    };
    const refreshed = degradeGrayMatterSession(
      previous,
      "unavailable",
      "Valkyr Labs API request timed out after 960000 ms.",
      () => new Date("2026-09-03T12:05:00.000Z"),
    );

    expect(reconcileGrayMatterSessionRefresh(previous, refreshed)).toEqual({
      ...previous,
      checkedAt: "2026-09-03T12:05:00.000Z",
    });
  });

  for (const status of [
    "forbidden",
    "quota",
    "unauthenticated",
    "provisioning",
    "provisioning_failed",
  ] as const) {
    it(`does not preserve stale readiness after a ${status} response`, () => {
      const previous = {
        baseUrl: "https://api-0.valkyrlabs.com/v1",
        capabilities: {
          ...defaultGrayMatterCapabilities,
          grayMatter: true,
        },
        checkedAt: "2026-09-03T12:00:00.000Z",
        status: "ready" as const,
      };
      const refreshed = degradeGrayMatterSession(
        previous,
        status,
        status,
        () => new Date("2026-09-03T12:05:00.000Z"),
      );

      expect(reconcileGrayMatterSessionRefresh(previous, refreshed)).toBe(
        refreshed,
      );
    });
  }

  it("invalidates cached ready capabilities after a live request is denied", () => {
    expect(
      degradeGrayMatterSession(
        {
          baseUrl: "https://api-0.valkyrlabs.com/v1",
          capabilities: {
            ...defaultGrayMatterCapabilities,
            grayMatter: true,
            memoryQuery: true,
            memoryRead: true,
          },
          checkedAt: "2026-05-13T12:00:00.000Z",
          status: "ready",
        },
        "forbidden",
        "Access temporarily restricted",
        () => new Date("2026-05-13T12:05:00.000Z"),
      ),
    ).toMatchObject({
      capabilities: defaultGrayMatterCapabilities,
      checkedAt: "2026-05-13T12:05:00.000Z",
      error: "Access temporarily restricted",
      recovery: { reason: "forbidden", retryable: true },
      status: "forbidden",
    });
  });

  it.each(["requested", "running", "provisioning"])(
    "treats signup with confirmed %s workspace setup as pending without granting memory access",
    async (status) => {
      const fetchMock = provisioningFetch({ ...pendingReceipt, status });

      await expect(
        runDiscovery(fetchMock, { tenantId: organizationId }),
      ).resolves.toMatchObject({
        status: "provisioning",
        capabilities: defaultGrayMatterCapabilities,
        error: undefined,
        recovery: { actions: [], reason: "provisioning", retryable: true },
      });
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        `${baseUrl}/graymatter/control`,
        `${baseUrl}/organization-lookup/current`,
        `${baseUrl}/organization-lookup/${organizationId}/provisioning-status`,
      ]);
      for (const [, request] of fetchMock.mock.calls.slice(1)) {
        expect(request).toMatchObject({
          method: "GET",
          credentials: "omit",
          redirect: "error",
        });
        const headers = new Headers(request?.headers);
        expect(headers.get("authorization")).toBe("Bearer jwt-token");
        expect(headers.has("x-tenant-id")).toBe(false);
      }
    },
  );

  it("reports a confirmed workspace setup failure without sign-in or credit recovery", async () => {
    const fetchMock = provisioningFetch({
      ...pendingReceipt,
      status: "failed",
      terminal: true,
    });

    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "provisioning_failed",
      capabilities: defaultGrayMatterCapabilities,
      recovery: {
        actions: [],
        message: expect.stringContaining("setup failed"),
      },
    });
  });

  it.each([
    [
      "is for another organization",
      { ...pendingReceipt, organizationId: otherOrganizationId },
    ],
    ["is not requested", { ...pendingReceipt, status: "not_requested" }],
    ["has invalid flags", { ...pendingReceipt, terminal: "false" }],
    ["contradicts its state", { ...pendingReceipt, terminal: true }],
  ])(
    "preserves the denial if the setup receipt %s",
    async (_reason, receipt) => {
      await expect(
        runDiscovery(provisioningFetch(receipt)),
      ).resolves.toMatchObject({
        status: "forbidden",
        capabilities: defaultGrayMatterCapabilities,
      });
    },
  );

  it("does not query a receipt if discovery was scoped to a different tenant", async () => {
    const fetchMock = provisioningFetch(pendingReceipt);
    await expect(
      runDiscovery(fetchMock, { tenantId: otherOrganizationId }),
    ).resolves.toMatchObject({ status: "forbidden" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not treat an unavailable setup lookup as proof of setup", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(missingRegistry())
      .mockResolvedValueOnce(streamedJson({ message: "Unavailable" }, 503));
    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "forbidden",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bounds the extra status check and preserves access denial when it times out", async () => {
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit?]>()
      .mockResolvedValueOnce(missingRegistry())
      .mockImplementationOnce(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener(
              "abort",
              () => reject(new Error("Aborted status lookup")),
              { once: true },
            );
          }),
      );

    await expect(
      runDiscovery(fetchMock, { requestTimeoutMs: 100 }),
    ).resolves.toMatchObject({ status: "forbidden" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });

  it("discovers memory on the next task with the same login after setup", async () => {
    const fetchMock =
      provisioningFetch(pendingReceipt).mockResolvedValueOnce(readyControl());

    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "provisioning",
    });
    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "ready",
      capabilities: { memoryRead: true, memoryQuery: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3][0]).toBe(`${baseUrl}/graymatter/control`);
  });

  it("rechecks control discovery once if setup finished during the status check", async () => {
    const fetchMock = provisioningFetch({
      ...pendingReceipt,
      status: "completed",
      terminal: true,
      ready: true,
    }).mockResolvedValueOnce(readyControl());

    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "ready",
      capabilities: { memoryRead: true, memoryQuery: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3][0]).toBe(`${baseUrl}/graymatter/control`);
  });

  it("never grants access based on an active receipt if control still denies access", async () => {
    const fetchMock = provisioningFetch({
      ...pendingReceipt,
      status: "active",
      terminal: true,
      ready: true,
    }).mockResolvedValueOnce(
      jsonResponse(403, { message: "Forbidden by RBAC" }),
    );

    await expect(runDiscovery(fetchMock)).resolves.toMatchObject({
      status: "forbidden",
      error: "Forbidden by RBAC",
      capabilities: defaultGrayMatterCapabilities,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("loads the Valhalla GrayMatter control surface when api-0 exposes it", async () => {
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>(
      async () =>
        jsonResponse(200, {
          suite: {
            backend: "ValkyrAI api-0",
            memoryLayer: "GrayMatter",
            name: "Valhalla",
          },
          memory: {
            excludedPrimitives: ["SwarmOps"],
            primitives: ["MemoryEntry", "GrayMatter", "SemanticIndexEntry"],
          },
          objectGraph: {
            businessDomains: ["Project"],
            coordinationPrimitives: ["Agent", "SwarmOps"],
            mode: "rbac_visible_schema",
            suitePrimitives: ["Project", "ProjectObjectLink"],
          },
          clients: {
            valoride: {
              grayMatterClient: true,
              swarmAgent: true,
            },
          },
          endpoints: {
            agent: {
              activate: "/Agent/{id}/activate",
              list: "/Agent",
            },
            memory: {
              query: "/MemoryEntry/query",
              read: "/MemoryEntry/read",
              write: "/MemoryEntry/write",
            },
            projects: {
              list: "/Project",
              objectLinks: "/ProjectObjectLink",
            },
            swarm: {
              graph: "/swarm-ops/graph",
              register: "/swarm-ops/register",
            },
          },
        }),
    );

    await expect(
      createGrayMatterSessionState({
        baseUrl: "https://api-0.valkyrlabs.com",
        fetch: fetchMock,
        now: () => new Date("2026-05-26T12:00:00.000Z"),
        token: "jwt-token",
      }),
    ).resolves.toMatchObject({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: {
        agent: true,
        grayMatter: true,
        memoryEntry: true,
        memoryQuery: true,
        memoryRead: true,
        memoryWrite: true,
        project: true,
        projectObjectLink: true,
        swarmGraph: true,
        swarmOps: true,
      },
      checkedAt: "2026-05-26T12:00:00.000Z",
      controlSurface: {
        suite: {
          name: "Valhalla",
        },
        memory: {
          excludedPrimitives: ["SwarmOps"],
        },
        objectGraph: {
          mode: "rbac_visible_schema",
        },
      },
      error: undefined,
      status: "ready",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api-0.valkyrlabs.com/v1/graymatter/control",
      expect.any(Object),
    );
  });

  it("loads RBAC-scoped capability state after authentication", async () => {
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>(
      async (url) =>
        url.endsWith("/graymatter/control")
          ? jsonResponse(404, { message: "Control surface unavailable" })
          : jsonResponse(200, {
              paths: {
                "/v1/Agent": {},
                "/v1/GrayMatter/search": {},
                "/v1/MemoryEntry": {},
                "/v1/MemoryEntry/query": {},
                "/v1/MemoryEntry/write": {},
                "/v1/Project": {},
                "/v1/ProjectObjectLink": {},
                "/v1/swarm-ops/register": {},
              },
            }),
    );

    await expect(
      createGrayMatterSessionState({
        baseUrl: "https://api-0.valkyrlabs.com",
        fetch: fetchMock,
        now: () => new Date("2026-05-13T12:00:00.000Z"),
        token: "jwt-token",
      }),
    ).resolves.toEqual({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: {
        agent: true,
        grayMatter: true,
        memoryEntry: true,
        memoryQuery: true,
        memoryRead: true,
        memoryWrite: true,
        project: true,
        projectObjectLink: true,
        swarmGraph: false,
        swarmOps: true,
      },
      checkedAt: "2026-05-13T12:00:00.000Z",
      error: undefined,
      status: "ready",
    });
  });

  it("surfaces RBAC denials without pretending GrayMatter is ready", async () => {
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>(
      async () => jsonResponse(403, { message: "Forbidden by RBAC" }),
    );

    await expect(
      createGrayMatterSessionState({
        baseUrl: "https://api-0.valkyrlabs.com/v1",
        fetch: fetchMock,
        now: () => new Date("2026-05-13T12:00:00.000Z"),
        token: "jwt-token",
      }),
    ).resolves.toMatchObject({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: defaultGrayMatterCapabilities,
      checkedAt: "2026-05-13T12:00:00.000Z",
      error: "Forbidden by RBAC",
      recovery: {
        backendBaseUrl: "https://api-0.valkyrlabs.com/v1",
        command: "valoride.accountButtonClicked",
        actions: [
          {
            command: "valoride.accountButtonClicked",
            id: "open_account",
            primary: true,
          },
        ],
        reason: "forbidden",
        retryable: true,
      },
      status: "forbidden",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("routes exhausted GrayMatter credits to the recharge flow", async () => {
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>(
      async () => jsonResponse(402, { message: "Insufficient credits" }),
    );

    const session = await createGrayMatterSessionState({
      baseUrl: "https://api-0.valkyrlabs.com",
      fetch: fetchMock,
      now: () => new Date("2026-05-13T12:00:00.000Z"),
      token: "jwt-token",
    });

    expect(session).toMatchObject({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: defaultGrayMatterCapabilities,
      checkedAt: "2026-05-13T12:00:00.000Z",
      error: "Insufficient credits",
      recovery: {
        backendBaseUrl: "https://api-0.valkyrlabs.com/v1",
        command: "valoride.accountButtonClicked",
        actions: [
          {
            command: "valoride.accountButtonClicked",
            id: "buy_credits",
            primary: true,
          },
          {
            command: "valoride.accountButtonClicked",
            id: "open_account",
          },
        ],
        reason: "quota",
        retryable: true,
      },
      status: "quota",
    });
  });

  it("marks the session unauthenticated when no token is available", async () => {
    await expect(
      createGrayMatterSessionState({
        baseUrl: "https://api-0.valkyrlabs.com/v1",
        now: () => new Date("2026-05-13T12:00:00.000Z"),
        token: undefined,
      }),
    ).resolves.toMatchObject({
      baseUrl: "https://api-0.valkyrlabs.com/v1",
      capabilities: defaultGrayMatterCapabilities,
      checkedAt: "2026-05-13T12:00:00.000Z",
      error: "GrayMatter authentication is required.",
      recovery: {
        backendBaseUrl: "https://api-0.valkyrlabs.com/v1",
        command: "valoride.accountButtonClicked",
        actions: [
          {
            command: "valoride.accountButtonClicked",
            id: "open_account",
            primary: true,
          },
        ],
        reason: "unauthenticated",
        retryable: true,
      },
      status: "unauthenticated",
    });
  });
});
