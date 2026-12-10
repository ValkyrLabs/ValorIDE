import { clearCredentialOrigins, registerCredentialOrigin } from "@shared/CredentialOrigin";
import { it } from "@jest/globals";
import { GrayMatterClient } from "./GrayMatterClient";

const response = (status: number): Response => new Response(JSON.stringify([]), {
  status, headers: { "content-type": "application/json" },
});

beforeEach(() => registerCredentialOrigin("retry-test-token", "https://api.example.test"));
afterEach(() => clearCredentialOrigins());

const clientFor = (fetch: (url: string, init?: RequestInit) => Promise<Response>, requestTimeoutMs = 500) =>
  new GrayMatterClient({
    baseUrl: "https://api.example.test/v1",
    fetch, requestTimeoutMs, getAuthToken: () => "retry-test-token",
  });

describe("bounded GrayMatter read retries", () => {
  it("recovers from a transient gateway failure with the same credentials", async () => {
    const fetch = jest.fn<Promise<Response>, [string, RequestInit?]>()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200));
    await expect(clientFor(fetch).listMemory()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[0][0]);
    expect(fetch.mock.calls[1][1]?.headers).toEqual(fetch.mock.calls[0][1]?.headers);
  });

  it("retries an aborted read within the original deadline", async () => {
    const fetch = jest.fn<Promise<Response>, [string, RequestInit?]>()
      .mockImplementationOnce(async (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }))
      .mockResolvedValueOnce(response(200));
    await expect(clientFor(fetch, 100).listMemory()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it.each([401, 402, 403, 404, 429])("does not retry HTTP %s", async (status) => {
    const fetch = jest.fn(async () => response(status));
    await expect(clientFor(fetch).listMemory()).rejects.toMatchObject({ status });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never replays a POST after a gateway failure", async () => {
    const fetch = jest.fn(async () => response(503));
    await expect(clientFor(fetch).retrieveMemoryWithReceipt({ query: "context" }))
      .rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry arbitrary transport failures or replay unbounded requests", async () => {
    const fetch = jest.fn(async () => { throw new Error("credential or transport failure"); });
    await expect(clientFor(fetch).listMemory()).rejects.toThrow("credential or transport failure");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("limits transient failures to two attempts", async () => {
    const fetch = jest.fn(async () => response(503));
    await expect(clientFor(fetch).listMemory()).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});