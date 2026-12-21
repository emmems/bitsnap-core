import { createClient, type Client, type Transport } from "@connectrpc/connect";
import { createClientHeaders } from "../client-header";
import { prefixStorageKey, type ResolvedBitsnapConfig } from "../config";
import { PublicApiService } from "../models/proto/public/v1/public_api_pb";
import type { LinkRequest } from "../models/types";
import { buyErrorFromResponse } from "./buy-error";
import { Err } from "./err";
import {
  fetchPaymentMethodChoice,
  type PaymentMethodChoice,
} from "./payment-method";
import {
  orderStatusFromResponse,
  PENDING_ORDER_KEY,
  reconcilePendingOrder as runReconcilePendingOrder,
  rememberPendingOrder,
  throttleOrderStatus,
  type PendingOrderLine,
  type PendingOrderOutcome,
} from "./reconciliation";
import type { CartStore } from "./store";

/**
 * Server-side Bearer token or async token provider (for example,
 * `provider.getAccessToken` from `bitsnap-js/oauth`).
 * Never pass credentials in browser code.
 */
export type BearerAuth =
  | string
  | ((ctx?: { forceRefresh?: boolean }) => string | Promise<string>);

export type CheckoutSessionResult =
  | {
      url: string;
      sessionID?: string;
      orderId?: string;
      projectId?: string;
    }
  | Err;

export type CreateCheckoutLinkResult =
  | { status: "ok"; redirectURL: string }
  | (Err & { status: "error" });

export interface CheckoutClient {
  /** Calls `POST /api/integrations/<projectId>/public-commerce/buy`. */
  createCheckoutSession(
    request: LinkRequest,
    options?: {
      headers?: Record<string, string>;
      rememberPending?: boolean;
      pendingLines?: PendingOrderLine[];
    },
  ): Promise<CheckoutSessionResult>;

  /** Calls `POST /api/integrations/<projectId>/public-commerce/payment-methods`. */
  getPaymentMethodChoice(
    request: LinkRequest,
    options?: { headers?: Record<string, string>; timeoutMs?: number },
  ): Promise<PaymentMethodChoice | null>;

  /** Calls `POST /api/payment/link/auto/<projectId>` (or `/test`). */
  createCheckoutLink(
    request: LinkRequest & {
      /**
       * Server-side Bearer token (`bsat_…`) or async token provider (for example
       * `provider.getAccessToken` from `bitsnap-js/oauth`). Takes precedence over
       * `apiKey` when both are provided. Never pass credentials in browser code.
       */
      auth?: BearerAuth;
      /**
       * @deprecated Use `auth` with an OAuth 2.1 access token (`bsat_…`) or
       * token provider from `bitsnap-js/oauth` on the server instead.
       */
      apiKey?: string;
      testMode?: boolean;
    },
    options?: { headers?: Record<string, string> },
  ): Promise<CreateCheckoutLinkResult>;

  /** Checks any stored pending order against `PublicApiService.getOrder` and settles paid lines. */
  reconcilePendingOrder(options?: {
    cart?: CartStore;
    removeLines?: (lines: PendingOrderLine[]) => Promise<unknown> | unknown;
  }): Promise<PendingOrderOutcome>;
}

const BROWSER_SECRET_PREFIXES = [
  "bs_live_",
  "bs_test_",
  "api_",
  "bscs_",
  "bsrt_",
  "bsat_",
] as const;

function stripAuthorizationHeader(
  headers?: Record<string, string>,
): Record<string, string> {
  if (!headers) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "authorization") {
      continue;
    }
    out[key] = value;
  }
  return out;
}

function hasBrowserSecretHeader(headers?: Record<string, string>): boolean {
  if (!headers) {
    return false;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== "authorization" || typeof value !== "string") {
      continue;
    }
    const trimmed = value.trim();
    const token = /^bearer\s+/i.test(trimmed)
      ? trimmed.replace(/^bearer\s+/i, "").trim()
      : trimmed;
    if (BROWSER_SECRET_PREFIXES.some((prefix) => token.startsWith(prefix))) {
      return true;
    }
  }
  return false;
}

async function readBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

export function createCheckoutClient(
  config: ResolvedBitsnapConfig,
  transport: Transport,
  cart?: CartStore,
): CheckoutClient {
  const publicApi: Client<typeof PublicApiService> = createClient(
    PublicApiService,
    transport,
  );
  const pendingOrderKey = prefixStorageKey(
    config.storageKeyPrefix,
    PENDING_ORDER_KEY,
  );

  const throttledStatus = throttleOrderStatus(async (order) => {
    const res = await publicApi.getOrder({
      id: order.orderId,
      projectId: order.projectId,
    });
    return orderStatusFromResponse(res);
  }, config.now);

  function buildCommerceUrl(path: string): string {
    return `${config.host}/api/integrations/${encodeURIComponent(config.projectId)}/public-commerce${path}`;
  }

  function injectReference(request: LinkRequest): LinkRequest {
    const ref = config.storage?.getItem("bitsnap-ref");
    if (!ref) {
      return request;
    }
    return {
      ...request,
      metadata: {
        ...request.metadata,
        ref,
      },
    };
  }

  function buildRequestInit(
    request: LinkRequest,
    extraHeaders?: Record<string, string>,
  ) {
    const withRef = injectReference(request);
    const bodyPayload: LinkRequest = {
      ...withRef,
      locale: withRef.locale ?? config.locale,
    };
    return {
      headers: {
        ...createClientHeaders(config.clientTag),
        ...extraHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyPayload),
    };
  }

  return {
    async createCheckoutSession(request, options) {
      const init = buildRequestInit(request, options?.headers);
      const response = await config.fetch(buildCommerceUrl("/buy"), {
        method: "POST",
        headers: init.headers,
        body: init.body,
      });

      if (response.status !== 200) {
        return buyErrorFromResponse(response.status, await readBody(response));
      }

      const payload: {
        url: string;
        sessionID?: string;
        orderId?: string;
        projectId?: string;
      } = await response.json();

      if (options?.rememberPending !== false) {
        const lines: PendingOrderLine[] =
          options?.pendingLines ??
          request.items.map((item) => ({
            id: item.id,
            quantity: item.quantity,
          }));
        rememberPendingOrder(payload, {
          storage: config.storage,
          storageKey: pendingOrderKey,
          cartProjectId: config.projectId,
          lines,
          now: config.now(),
        });
      }

      return {
        url: payload.url,
        ...(payload.sessionID != null ? { sessionID: payload.sessionID } : {}),
        ...(payload.orderId != null ? { orderId: payload.orderId } : {}),
        ...(payload.projectId != null ? { projectId: payload.projectId } : {}),
      };
    },

    async getPaymentMethodChoice(request, options) {
      const init = buildRequestInit(request, options?.headers);
      return fetchPaymentMethodChoice(
        buildCommerceUrl("/payment-methods"),
        {
          headers: init.headers,
          body: init.body,
          fetch: config.fetch,
        },
        options?.timeoutMs,
      );
    },

    async createCheckoutLink(request, options) {
      const { auth, apiKey, testMode, ...rest } = request;
      const effectiveAuth: BearerAuth | undefined =
        auth !== undefined ? auth : apiKey;

      if (
        typeof window !== "undefined" &&
        (effectiveAuth != null || hasBrowserSecretHeader(options?.headers))
      ) {
        return {
          ...Err("browser-credentials-not-allowed", "badInput", {
            message:
              "Passing credentials (auth or apiKey) to createCheckoutLink is blocked in browser runtimes. Use server-side code for authenticated checkout links, or omit auth/apiKey for storefront checkout.",
          }),
          status: "error" as const,
        };
      }

      const bodyPayload: LinkRequest = {
        ...injectReference(rest),
        locale: rest.locale ?? config.locale,
      };
      const serializedBody = JSON.stringify(bodyPayload);
      const path = testMode
        ? `/api/payment/link/auto/${encodeURIComponent(config.projectId)}/test`
        : `/api/payment/link/auto/${encodeURIComponent(config.projectId)}`;
      const url = `${config.host}${path}`;

      const isAuthFn = typeof effectiveAuth === "function";
      const baseExtraHeaders =
        effectiveAuth != null
          ? stripAuthorizationHeader(options?.headers)
          : options?.headers;

      for (let attempt = 0; ; attempt++) {
        let token: string | undefined;
        if (effectiveAuth != null) {
          if (isAuthFn) {
            try {
              token = await effectiveAuth({ forceRefresh: attempt > 0 });
            } catch (err) {
              const message =
                err instanceof Error && err.message.trim().length > 0
                  ? err.message
                  : "Failed to resolve Bearer authentication token.";
              return {
                ...Err("auth-error", "badInput", { message, cause: err }),
                status: "error" as const,
              };
            }
          } else {
            token = effectiveAuth;
          }

          if (typeof token !== "string" || token.trim() === "") {
            return {
              ...Err("invalid-auth-token", "badInput", {
                message: "Authentication token must be a non-empty string.",
              }),
              status: "error" as const,
            };
          }
          token = token.trim();
        }

        const headers: Record<string, string> = {
          ...createClientHeaders(config.clientTag),
          ...baseExtraHeaders,
          "Content-Type": "application/json",
          ...(token !== undefined ? { Authorization: `Bearer ${token}` } : {}),
        };

        const response = await config.fetch(url, {
          method: "POST",
          headers,
          body: serializedBody,
        });

        if (response.status === 401 && isAuthFn && attempt === 0) {
          await response.body?.cancel?.().catch(() => {});
          continue;
        }

        if (!response.ok) {
          return {
            ...buyErrorFromResponse(response.status, await readBody(response)),
            status: "error" as const,
          };
        }

        const payload: { url: string } = await response.json();
        return {
          status: "ok" as const,
          redirectURL: payload.url,
        };
      }
    },

    reconcilePendingOrder(options) {
      const activeCart = options?.cart ?? cart;
      return runReconcilePendingOrder({
        fetchStatus: throttledStatus,
        removeLines:
          options?.removeLines ??
          ((lines) => {
            activeCart?.removeLocalCartLines(lines);
          }),
        projectId: config.projectId,
        storage: config.storage,
        storageKey: pendingOrderKey,
        now: config.now,
      });
    },
  };
}
