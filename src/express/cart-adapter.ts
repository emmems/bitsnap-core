import type { Transport } from "@connectrpc/connect";
import type { CartStore } from "../cart/store";
import { DEFAULT_HOST } from "../config";
import type { ExpressStorage } from "./cart-record";
import { ExpressCartSession, type ExpressCartLocal } from "./cart-session";
import {
  fetchInpostPayStatus,
  fetchRevolutPayStatus,
  readExpressCart,
  startExpressProvider,
  writeExpressCart,
  type FetchLike,
} from "./client";
import type {
  CartEnvironment,
  ExpressPayStatus,
  RevolutPayStatus,
} from "./contracts";
import {
  createDeliveryQuoteCache,
  prepareExpressCartUpload,
  withDeliveryQuote,
  type DeliveryQuoteCache,
} from "./delivery-quote";

/**
 * Adapts a `CartStore` instance to the `ExpressCartLocal` interface.
 */
export function cartStoreToExpressLocal(options: {
  cart: CartStore;
  host: string;
  projectID: string;
  quoteCache?: DeliveryQuoteCache;
}): ExpressCartLocal {
  const { cart, host, projectID, quoteCache } = options;
  return {
    lines: () =>
      cart.readLocalCartLines().map((line) => ({
        id: line.productID,
        quantity: line.quantity,
      })),
    signature: () => cart.readLocalCartSignature(),
    upload: (locale) => {
      const upload = cart.buildLocalCartUpload(locale);
      if (upload == null) {
        return undefined;
      }
      const snap = cart.getSnapshot();
      return withDeliveryQuote(
        upload,
        quoteCache?.read(host, projectID, upload, {
          postalCode: snap.postalCode,
          selectedDeliveryMethod: snap.selectedDeliveryMethod,
        }),
      );
    },
    adoptSnapshot: (snapshot) => {
      cart.replaceLocalCartLines(
        snapshot.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
        })),
      );
    },
    appendLines: (lines) => cart.appendLocalCartLines(lines),
    removeLines: (lines) => cart.removeLocalCartLines(lines),
    replaceLines: (lines) => {
      cart.replaceLocalCartLines(
        lines.map((line) => ({
          productId: line.id,
          quantity: line.quantity,
        })),
      );
    },
  };
}

export type ExpressSessionOptions = {
  projectID: string;
  host?: string;
  fetch?: FetchLike;
  storage?: ExpressStorage;
  signal?: AbortSignal;
  now?: () => number;
  clientTag?: string;
  transport?: Transport;
  quoteCache?: DeliveryQuoteCache;
  /** CartStore instance to bind to when `local` is not supplied directly. */
  cart?: CartStore;
  /** Explicit local cart adapter (takes precedence over `cart`). */
  local?: ExpressCartLocal;
};

export function createExpressSession(
  options: ExpressSessionOptions,
): ExpressCartSession {
  const host = options.host ?? DEFAULT_HOST;
  const quoteCache = options.quoteCache ?? createDeliveryQuoteCache(options.now);
  const local =
    options.local ??
    (options.cart != null
      ? cartStoreToExpressLocal({
          cart: options.cart,
          host,
          projectID: options.projectID,
          quoteCache,
        })
      : undefined);
  if (local == null) {
    throw new Error(
      "createExpressSession requires either `cart` (CartStore) or `local` (ExpressCartLocal)",
    );
  }
  const clientOptions = {
    projectID: options.projectID,
    host,
    ...(options.fetch != null ? { fetch: options.fetch } : {}),
    ...(options.signal != null ? { signal: options.signal } : {}),
    ...(options.clientTag != null ? { clientTag: options.clientTag } : {}),
  };
  return new ExpressCartSession({
    projectID: options.projectID,
    host,
    local,
    ...(options.storage != null ? { storage: options.storage } : {}),
    ...(options.now != null ? { now: options.now } : {}),
    write: (upload, current) =>
      writeExpressCart(clientOptions, upload, current),
    read: (cartId, cartToken) =>
      readExpressCart(clientOptions, cartId, cartToken),
  });
}

export async function startProviderForCart(
  options: ExpressSessionOptions & {
    locale: string;
    environment?: CartEnvironment;
    returnUrl?: string;
    cancelUrl?: string;
    embedOrigin?: string;
  },
  provider: "inpostPay" | "revolutPay",
  session?: ExpressCartSession,
) {
  const quoteCache =
    options.quoteCache ?? createDeliveryQuoteCache(options.now);
  const activeSession =
    session ?? createExpressSession({ ...options, quoteCache });
  const host = options.host ?? DEFAULT_HOST;
  const preview = activeSession.previewUpload(options.locale);
  if (preview != null) {
    const snap = options.cart?.getSnapshot();
    const prepared = await prepareExpressCartUpload({
      host,
      projectID: options.projectID,
      upload: preview,
      selection: snap
        ? {
            postalCode: snap.postalCode,
            selectedDeliveryMethod: snap.selectedDeliveryMethod,
          }
        : undefined,
      transport: options.transport,
      ...(options.fetch != null ? { fetch: options.fetch } : {}),
      ...(options.clientTag != null ? { clientTag: options.clientTag } : {}),
      cache: quoteCache,
    });
    if (!prepared.ok) {
      return {
        ok: false as const,
        code: "invalid-cart" as const,
        message: prepared.message,
      };
    }
  }
  return activeSession.start(provider, {
    locale: options.locale,
    ...(options.environment != null
      ? { environment: options.environment }
      : {}),
    ...(options.returnUrl != null ? { returnUrl: options.returnUrl } : {}),
    ...(options.cancelUrl != null ? { cancelUrl: options.cancelUrl } : {}),
    ...(options.embedOrigin != null
      ? { embedOrigin: options.embedOrigin }
      : {}),
    start: (request) =>
      startExpressProvider(
        {
          projectID: options.projectID,
          host,
          ...(options.fetch != null ? { fetch: options.fetch } : {}),
          ...(options.signal != null ? { signal: options.signal } : {}),
          ...(options.clientTag != null ? { clientTag: options.clientTag } : {}),
        },
        provider,
        request,
      ),
  });
}

export function getRevolutStatus(
  options: ExpressSessionOptions,
  session?: ExpressCartSession,
): Promise<RevolutPayStatus> {
  return getProviderStatus(options, "revolutPay", session);
}

export function getInpostStatus(
  options: ExpressSessionOptions,
  session?: ExpressCartSession,
): Promise<ExpressPayStatus> {
  return getProviderStatus(options, "inpostPay", session);
}

function getProviderStatus(
  options: ExpressSessionOptions,
  provider: "inpostPay" | "revolutPay",
  session?: ExpressCartSession,
): Promise<ExpressPayStatus> {
  const host = options.host ?? DEFAULT_HOST;
  const active = session ?? createExpressSession(options);
  return active.status((cartId, cartToken) =>
    (provider === "inpostPay" ? fetchInpostPayStatus : fetchRevolutPayStatus)(
      {
        projectID: options.projectID,
        host,
        ...(options.fetch != null ? { fetch: options.fetch } : {}),
        ...(options.signal != null ? { signal: options.signal } : {}),
        ...(options.clientTag != null ? { clientTag: options.clientTag } : {}),
      },
      cartId,
      cartToken,
    ),
  );
}
