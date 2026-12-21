import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBitsnap,
  type BearerAuth as RootBearerAuth,
  type FetchLike,
} from "../src/index";
import {
  isErr,
  type BearerAuth as CartBearerAuth,
} from "../src/cart/index";
import type { BearerAuth as CheckoutBearerAuth } from "../src/cart/checkout";

// Compile-time equivalence check across root, cart barrel, and checkout module
type AssertAssignable<T, U extends T> = U;
type _CheckRootToCheckout = AssertAssignable<CheckoutBearerAuth, RootBearerAuth>;
type _CheckCheckoutToRoot = AssertAssignable<RootBearerAuth, CheckoutBearerAuth>;
type _CheckCartToRoot = AssertAssignable<RootBearerAuth, CartBearerAuth>;

function okLinkResponse(url = "https://bitsnap.pl/pay/ord_1"): Response {
  return new Response(JSON.stringify({ url }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("checkout.createCheckoutLink BearerAuth", () => {
  const originalWindowDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "window",
  );

  afterEach(() => {
    if (originalWindowDescriptor) {
      Object.defineProperty(globalThis, "window", originalWindowDescriptor);
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  });

  it("supports static bsat_ string auth and excludes auth from JSON body", async () => {
    const fetchMock = vi.fn<FetchLike>(async () =>
      okLinkResponse("https://bitsnap.pl/pay/static"),
    );
    const client = createBitsnap({
      projectId: "proj_auth",
      fetch: fetchMock,
    });

    const auth: RootBearerAuth = "bsat_static_token_123";
    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth,
    });

    expect(result).toEqual({
      status: "ok",
      redirectURL: "https://bitsnap.pl/pay/static",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://bitsnap.pl/api/payment/link/auto/proj_auth");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer bsat_static_token_123");
    const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(parsedBody).not.toHaveProperty("auth");
    expect(parsedBody).not.toHaveProperty("apiKey");
    client.destroy();
  });

  it("supports async function auth returning bsat_", async () => {
    const fetchMock = vi.fn<FetchLike>(async () =>
      okLinkResponse("https://bitsnap.pl/pay/async"),
    );
    const authFn = vi.fn(async () => "bsat_async_token_456");
    const client = createBitsnap({
      projectId: "proj_auth",
      fetch: fetchMock,
    });

    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 2 }],
      auth: authFn,
    });

    expect(result).toEqual({
      status: "ok",
      redirectURL: "https://bitsnap.pl/pay/async",
    });
    expect(authFn).toHaveBeenCalledTimes(1);
    expect(authFn).toHaveBeenCalledWith({ forceRefresh: false });

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBe("Bearer bsat_async_token_456");
    client.destroy();
  });

  it("retries once on HTTP 401 by calling auth({ forceRefresh: true }) before buyErrorFromResponse", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(
        errorResponse(401, { code: "unauthorized", error: "expired token" }),
      )
      .mockResolvedValueOnce(
        okLinkResponse("https://bitsnap.pl/pay/refreshed"),
      );

    const authFn = vi.fn(async (ctx?: { forceRefresh?: boolean }) =>
      ctx?.forceRefresh ? "bsat_fresh_token" : "bsat_expired_token",
    );

    const client = createBitsnap({
      projectId: "proj_retry",
      fetch: fetchMock,
    });

    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: authFn,
    });

    expect(result).toEqual({
      status: "ok",
      redirectURL: "https://bitsnap.pl/pay/refreshed",
    });
    expect(authFn).toHaveBeenCalledTimes(2);
    expect(authFn).toHaveBeenNthCalledWith(1, { forceRefresh: false });
    expect(authFn).toHaveBeenNthCalledWith(2, { forceRefresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(firstHeaders.Authorization).toBe("Bearer bsat_expired_token");
    expect(secondHeaders.Authorization).toBe("Bearer bsat_fresh_token");
    client.destroy();
  });

  it("returns Err & { status: 'error' } without looping when retry also returns 401", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(
        errorResponse(401, { code: "unauthorized", error: "first 401" }),
      )
      .mockResolvedValueOnce(
        errorResponse(401, { code: "unauthorized", error: "still 401" }),
      );

    const authFn = vi.fn(async (ctx?: { forceRefresh?: boolean }) =>
      ctx?.forceRefresh ? "bsat_second_attempt" : "bsat_first_attempt",
    );

    const client = createBitsnap({
      projectId: "proj_retry_fail",
      fetch: fetchMock,
    });

    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: authFn,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authFn).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("error");
    expect(isErr(result)).toBe(true);
    if (result.status === "error") {
      expect(result.error).toBe("unauthorized");
    }
    client.destroy();
  });

  it("does not retry on 401 when auth is a static string", async () => {
    const fetchMock = vi.fn(async () =>
      errorResponse(401, { code: "unauthorized", error: "bad token" }),
    );
    const client = createBitsnap({
      projectId: "proj_static_401",
      fetch: fetchMock,
    });

    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: "bsat_static_bad",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("error");
    expect(isErr(result)).toBe(true);
    client.destroy();
  });

  it("strips case-insensitive Authorization headers from options.headers without mutating input", async () => {
    const fetchMock = vi.fn<FetchLike>(async () => okLinkResponse());
    const client = createBitsnap({
      projectId: "proj_headers",
      fetch: fetchMock,
    });

    const callerHeaders: Record<string, string> = {
      Authorization: "Bearer old_upper",
      aUtHoRiZaTiOn: "Bearer old_mixed",
      authorization: "Bearer old_lower",
      "X-Custom-Header": "keep-me",
    };
    const snapshotBefore = { ...callerHeaders };

    const result = await client.checkout.createCheckoutLink(
      {
        items: [{ id: "prod_1", quantity: 1 }],
        auth: "bsat_authoritative",
      },
      { headers: callerHeaders },
    );

    expect(result.status).toBe("ok");
    // Caller headers object must not be mutated
    expect(callerHeaders).toEqual(snapshotBefore);

    const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    const authHeaderKeys = Object.keys(sentHeaders).filter(
      (k) => k.toLowerCase() === "authorization",
    );
    expect(authHeaderKeys).toEqual(["Authorization"]);
    expect(sentHeaders.Authorization).toBe("Bearer bsat_authoritative");
    expect(sentHeaders["X-Custom-Header"]).toBe("keep-me");
    client.destroy();
  });

  it("blocks credentials in browser runtimes without throwing while allowing storefront calls without auth", async () => {
    Object.defineProperty(globalThis, "window", {
      value: {},
      configurable: true,
      writable: true,
    });

    const fetchMock = vi.fn(async () =>
      okLinkResponse("https://bitsnap.pl/pay/storefront"),
    );
    const client = createBitsnap({
      projectId: "proj_browser",
      storage: null,
      fetch: fetchMock,
    });

    // Storefront call without auth/apiKey must still succeed in browser
    const storefrontRes = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
    });
    expect(storefrontRes).toEqual({
      status: "ok",
      redirectURL: "https://bitsnap.pl/pay/storefront",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Passing secrets or auth providers in browser returns Err & { status: "error" } and never calls fetch
    const providerSpy = vi.fn(async () => "bsat_should_not_run");
    const blockedCases: Array<Parameters<typeof client.checkout.createCheckoutLink>> = [
      [{ items: [{ id: "p1", quantity: 1 }], apiKey: "bs_live_secret_123" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: "bs_live_secret_123" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: "bs_test_secret_123" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: "api_legacy_secret" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: "bscs_oauth_client_secret" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: "bsat_server_token" }],
      [{ items: [{ id: "p1", quantity: 1 }], auth: providerSpy }],
      [
        { items: [{ id: "p1", quantity: 1 }] },
        { headers: { aUtHoRiZaTiOn: "Bearer bs_live_header_leak" } },
      ],
    ];

    for (const [req, opts] of blockedCases) {
      const res = await client.checkout.createCheckoutLink(req, opts);
      expect(res.status).toBe("error");
      expect(isErr(res)).toBe(true);
      if (res.status === "error") {
        expect(res.error).toBe("browser-credentials-not-allowed");
        expect(res.type).toBe("badInput");
        expect(
          (res.data as { message?: string } | undefined)?.message,
        ).toMatch(/browser/i);
      }
    }

    expect(providerSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    client.destroy();
  });

  it("catches sync throw, async rejection, and empty string from auth() and returns Err & { status: 'error' }", async () => {
    const fetchMock = vi.fn(async () => okLinkResponse());
    const client = createBitsnap({
      projectId: "proj_err",
      fetch: fetchMock,
    });

    // Synchronous throw
    const syncRes = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: () => {
        throw new Error("sync token boom");
      },
    });
    expect(syncRes.status).toBe("error");
    expect(isErr(syncRes)).toBe(true);
    if (syncRes.status === "error") {
      expect(syncRes.error).toBe("auth-error");
      expect((syncRes.data as { message?: string }).message).toBe(
        "sync token boom",
      );
    }

    // Async rejection
    const asyncRes = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: async () => {
        throw new Error("oauth endpoint unreachable");
      },
    });
    expect(asyncRes.status).toBe("error");
    expect(isErr(asyncRes)).toBe(true);
    if (asyncRes.status === "error") {
      expect(asyncRes.error).toBe("auth-error");
      expect((asyncRes.data as { message?: string }).message).toBe(
        "oauth endpoint unreachable",
      );
    }

    // Empty / whitespace token
    const emptyRes = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: async () => "   ",
    });
    expect(emptyRes.status).toBe("error");
    expect(isErr(emptyRes)).toBe(true);
    if (emptyRes.status === "error") {
      expect(emptyRes.error).toBe("invalid-auth-token");
    }

    expect(fetchMock).not.toHaveBeenCalled();
    client.destroy();
  });

  it("catches rejection during 401 refresh retry without throwing", async () => {
    const fetchMock = vi.fn(async () =>
      errorResponse(401, { code: "unauthorized" }),
    );
    const authFn = vi.fn(async (ctx?: { forceRefresh?: boolean }) => {
      if (ctx?.forceRefresh) {
        throw new Error("refresh failed");
      }
      return "bsat_initial";
    });
    const client = createBitsnap({
      projectId: "proj_retry_throw",
      fetch: fetchMock,
    });

    const result = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: authFn,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(authFn).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("error");
    expect(isErr(result)).toBe(true);
    if (result.status === "error") {
      expect(result.error).toBe("auth-error");
      expect((result.data as { message?: string }).message).toBe(
        "refresh failed",
      );
    }
    client.destroy();
  });

  it("returns invalid-auth-token without throwing when auth({ forceRefresh: true }) returns empty or whitespace on 401 retry", async () => {
    for (const badToken of ["", "   "]) {
      const fetchMock = vi.fn<FetchLike>(async () =>
        errorResponse(401, { code: "unauthorized" }),
      );
      const authFn = vi.fn(async (ctx?: { forceRefresh?: boolean }) =>
        ctx?.forceRefresh ? badToken : "bsat_initial",
      );
      const client = createBitsnap({
        projectId: "proj_retry_empty",
        fetch: fetchMock,
      });

      const result = await client.checkout.createCheckoutLink({
        items: [{ id: "prod_1", quantity: 1 }],
        auth: authFn,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(authFn).toHaveBeenCalledTimes(2);
      expect(authFn).toHaveBeenNthCalledWith(1, { forceRefresh: false });
      expect(authFn).toHaveBeenNthCalledWith(2, { forceRefresh: true });
      expect(result.status).toBe("error");
      expect(isErr(result)).toBe(true);
      if (result.status === "error") {
        expect(result.error).toBe("invalid-auth-token");
      }
      client.destroy();
    }
  });

  it("keeps backward-compatible apiKey alias working and prefers auth when both are passed", async () => {
    const fetchMock = vi.fn<FetchLike>(async () =>
      okLinkResponse("https://bitsnap.pl/pay/legacy"),
    );
    const client = createBitsnap({
      projectId: "proj_legacy",
      fetch: fetchMock,
    });

    const legacyRes = await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      apiKey: "bs_test_legacy_key",
      testMode: true,
    });

    expect(legacyRes).toEqual({
      status: "ok",
      redirectURL: "https://bitsnap.pl/pay/legacy",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://bitsnap.pl/api/payment/link/auto/proj_legacy/test",
    );
    expect(
      (fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)
        .Authorization,
    ).toBe("Bearer bs_test_legacy_key");

    // Precedence: auth wins over apiKey
    await client.checkout.createCheckoutLink({
      items: [{ id: "prod_1", quantity: 1 }],
      auth: "bsat_preferred",
      apiKey: "bs_test_ignored",
    });
    expect(
      (fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>)
        .Authorization,
    ).toBe("Bearer bsat_preferred");

    client.destroy();
  });
});
