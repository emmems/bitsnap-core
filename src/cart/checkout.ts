import { createClient, type Client, type Transport } from "@connectrpc/connect";
import { createClientHeaders } from "../client-header";
import { prefixStorageKey, type ResolvedBitsnapConfig } from "../config";
import { PublicApiService } from "../models/proto/public/v1/public_api_pb";
import type { LinkRequest } from "../models/types";
import { buyErrorFromResponse } from "./buy-error";
import type { Err } from "./err";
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
    request: LinkRequest & { apiKey?: string; testMode?: boolean },
    options?: { headers?: Record<string, string> },
  ): Promise<CreateCheckoutLinkResult>;

  /** Checks any stored pending order against `PublicApiService.getOrder` and settles paid lines. */
  reconcilePendingOrder(options?: {
    cart?: CartStore;
    removeLines?: (lines: PendingOrderLine[]) => Promise<unknown> | unknown;
  }): Promise<PendingOrderOutcome>;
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
      const { apiKey, testMode, ...rest } = request;
      const bodyPayload: LinkRequest = {
        ...injectReference(rest),
        locale: rest.locale ?? config.locale,
      };
      const headers: Record<string, string> = {
        ...createClientHeaders(config.clientTag),
        ...options?.headers,
        "Content-Type": "application/json",
        ...(apiKey != null ? { Authorization: `Bearer ${apiKey}` } : {}),
      };

      const path = testMode
        ? `/api/payment/link/auto/${encodeURIComponent(config.projectId)}/test`
        : `/api/payment/link/auto/${encodeURIComponent(config.projectId)}`;

      const response = await config.fetch(`${config.host}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(bodyPayload),
      });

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
