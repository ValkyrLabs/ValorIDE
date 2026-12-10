import { vi } from "vitest";
import {
  clearStoredAuthSession,
  clearStoredJwtToken,
  clearStoredPrincipal,
  getPrincipalRoles,
  readStoredPrincipal,
  reconcileSignedOutAuthSession,
  storeJwtToken,
  writeStoredPrincipal,
} from "./accessControl";
import { getValkyraiHost } from "./valkyraiHost";

describe("accessControl role handling", () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearStoredPrincipal();
  });

  it("stores role names (not ids) and exposes them for access checks", () => {
    const principal = {
      id: "user-123",
      username: "demo",
      roles: [
        { roleName: "ADMIN", id: "uuid-admin" },
        { roleName: "EVERYONE", id: "uuid-everyone" },
      ],
      grantedAuthorities: [],
    };

    writeStoredPrincipal(principal as any);

    const storedRaw = sessionStorage.getItem("authenticatedPrincipal");
    expect(storedRaw).toBeTruthy();

    const stored = storedRaw ? JSON.parse(storedRaw) : null;
    expect(stored?.roles).toEqual(["ADMIN", "EVERYONE"]);

    const loaded = readStoredPrincipal();
    expect(loaded?.roles).toEqual(["ADMIN", "EVERYONE"]);

    const roles = getPrincipalRoles(loaded);
    expect(roles).toEqual(
      expect.arrayContaining(["ROLE_ADMIN", "ROLE_EVERYONE"]),
    );
    expect(roles).toHaveLength(2);
  });

  it("preserves billing account identifiers needed for credit balance lookups", () => {
    writeStoredPrincipal({
      id: "user-123",
      username: "demo",
      customerId: "customer-456",
      creditAccountId: "credit-789",
      customer: { id: "nested-customer-1", name: "Nested Customer" },
      account: { id: "nested-account-1", name: "Nested Account" },
      roles: [],
      grantedAuthorities: [],
    } as any);

    const loaded = readStoredPrincipal() as any;

    expect(loaded?.customerId).toBe("customer-456");
    expect(loaded?.creditAccountId).toBe("credit-789");
    expect(loaded?.customer?.id).toBe("nested-customer-1");
    expect(loaded?.account?.id).toBe("nested-account-1");
  });
});

describe("auth state refresh notifications", () => {
  beforeEach(() => {
    sessionStorage.clear();
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does not emit logout events when already signed out", () => {
    const listener = vi.fn();
    window.addEventListener("jwt-token-updated", listener);
    try {
      clearStoredJwtToken("extension-state");
      clearStoredJwtToken("extension-state");
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("jwt-token-updated", listener);
    }
  });

  it("still emits a logout event when a stored session is removed", () => {
    storeJwtToken("stored-session", "test", getValkyraiHost());
    const listener = vi.fn();
    window.addEventListener("jwt-token-updated", listener);
    try {
      reconcileSignedOutAuthSession();
      reconcileSignedOutAuthSession();
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].detail).toMatchObject({
        token: null,
        source: "extension-state",
      });
      expect(sessionStorage.getItem("jwtToken")).toBeNull();
      expect(localStorage.getItem("jwtToken")).toBeNull();
    } finally {
      window.removeEventListener("jwt-token-updated", listener);
    }
  });

  it("always signals an explicit logout even when storage is already empty", () => {
    const listener = vi.fn();
    window.addEventListener("authSessionInvalidated", listener);
    try {
      clearStoredAuthSession("explicit-logout");
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("authSessionInvalidated", listener);
    }
  });
});
