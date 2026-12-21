import type { Transport } from "@connectrpc/connect";
import {
  CART_SNAPSHOT_KEY,
  createCartSnapshotCache,
  type CartSnapshotCache,
} from "./cart/cart-snapshot";
import { createCheckoutClient, type CheckoutClient } from "./cart/checkout";
import {
  createCartStore,
  DEFAULT_CART_STORAGE_KEY,
  type CartStore,
} from "./cart/store";
import {
  createApplePayOrchestrator,
  type ApplePayOrchestrator,
} from "./cart/wallets/apple-pay";
import {
  createGooglePayOrchestrator,
  type GooglePayOrchestrator,
} from "./cart/wallets/google-pay";
import { createCatalogClient, type CatalogClient } from "./catalog/client";
import {
  prefixStorageKey,
  resolveConfig,
  type BitsnapConfig,
  type ResolvedBitsnapConfig,
} from "./config";
import {
  getContactForm,
  submitInquiry,
  type ContactConfig,
  type ContactInquiry,
  type ContactResult,
  type SubmitInquiryInput,
} from "./contact/client";
import { createReturnsClient, type ReturnsClient } from "./returns/client";
import { createBitsnapTransport } from "./transport";

export * from "./version";
export * from "./config";
export * from "./client-header";
export * from "./transport";
export type { BearerAuth } from "./cart/checkout";

export interface ContactFacade {
  getForm(signal?: AbortSignal): Promise<ContactResult<ContactConfig>>;
  submitInquiry(
    input: SubmitInquiryInput,
    signal?: AbortSignal,
  ): Promise<ContactResult<ContactInquiry>>;
}

export interface WalletsFacade {
  readonly applePay: ApplePayOrchestrator;
  readonly googlePay: GooglePayOrchestrator;
}

export interface BitsnapClient {
  readonly config: ResolvedBitsnapConfig;
  readonly transport: Transport;
  readonly cart: CartStore;
  readonly snapshotCache: CartSnapshotCache;
  readonly checkout: CheckoutClient;
  readonly catalog: CatalogClient;
  readonly returns: ReturnsClient;
  readonly contact: ContactFacade;
  readonly wallets: WalletsFacade;
  /** Releases listeners and in-memory caches held by this instance. */
  destroy(): void;
}

/**
 * Creates a fully isolated, SSR-safe Bitsnap SDK client instance.
 * Multiple instances with different `projectId`s or `StorageAdapter`s
 * never share state, caches, or ConnectRPC transports.
 */
export function createBitsnap(config: BitsnapConfig): BitsnapClient {
  const resolved = resolveConfig(config);
  const transport = createBitsnapTransport({
    host: resolved.host,
    fetch: resolved.fetch,
    credentials: resolved.credentials,
    clientTag: resolved.clientTag,
  });

  const cart = createCartStore({
    storage: resolved.storage,
    storageKey: prefixStorageKey(
      resolved.storageKeyPrefix,
      DEFAULT_CART_STORAGE_KEY,
    ),
    locale: resolved.locale,
  });

  const snapshotCache = createCartSnapshotCache({
    projectId: resolved.projectId,
    host: resolved.host,
    locale: resolved.locale,
    storage: resolved.storage,
    storageKey: prefixStorageKey(resolved.storageKeyPrefix, CART_SNAPSHOT_KEY),
    now: resolved.now,
  });

  const checkout = createCheckoutClient(resolved, transport, cart);
  const catalog = createCatalogClient(resolved);
  const returns = createReturnsClient(transport);

  const contact: ContactFacade = {
    getForm(signal) {
      return getContactForm({
        projectID: resolved.projectId,
        host: resolved.host,
        fetch: (input, init) => resolved.fetch(input, init),
        signal,
      });
    },
    submitInquiry(input, signal) {
      return submitInquiry(
        {
          projectID: resolved.projectId,
          host: resolved.host,
          fetch: (i, init) => resolved.fetch(i, init),
          signal,
        },
        input,
      );
    },
  };

  const wallets: WalletsFacade = {
    applePay: createApplePayOrchestrator(resolved, transport),
    googlePay: createGooglePayOrchestrator(resolved, transport),
  };

  return {
    config: resolved,
    transport,
    cart,
    snapshotCache,
    checkout,
    catalog,
    returns,
    contact,
    wallets,
    destroy() {
      cart.destroy();
      snapshotCache.destroy();
      catalog.clearCache();
    },
  };
}
