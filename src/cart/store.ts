import {
  DEFAULT_LOCALE,
  normalizeLocale,
  resolveBrowserStorageArea,
  type StorageAdapter,
} from "../config";
import { cartItemURL } from "./cart-items";
import { clampQuantity } from "./quantity";
import {
  parseStoredCheckout,
  type Checkout,
  type CheckoutProduct,
  type GooglePayConfig,
} from "./validate";

export const DEFAULT_CART_STORAGE_KEY = "checkout";

export interface CartState {
  readonly products: readonly CheckoutProduct[];
  readonly country?: string;
  readonly couponCode?: string;
  readonly selectedDeliveryMethod?: string;
  readonly postalCode?: string;
  readonly email?: string;
  readonly googlePayConfig?: GooglePayConfig;
}

export type CartEvent =
  | { type: "product_added"; item: CheckoutProduct }
  | { type: "quantity_updated"; id: string; productID: string; quantity: number }
  | { type: "product_removed"; id: string; productID: string }
  | { type: "cart_cleared" }
  | {
      type: "selection_changed";
      field:
        | "country"
        | "couponCode"
        | "selectedDeliveryMethod"
        | "postalCode"
        | "email"
        | "googlePayConfig";
    }
  | { type: "lines_replaced"; count: number }
  | { type: "synced_from_storage" };

export type AddProductInput = {
  id?: string;
  productID: string;
  quantity?: number;
  priceVersion?: string;
  amount?: number;
  metadata?: Record<string, string | undefined>;
  url?: string;
};

export type LocalCartLine = {
  id: string;
  productID: string;
  quantity: number;
  metadata?: Record<string, string | undefined>;
  url?: string;
};

export type LocalCartUpload = {
  locale: string;
  items: Array<{
    id: string;
    quantity: number;
    priceVersion?: string;
    amount?: number;
  }>;
  countries?: string[];
  couponCode?: string;
  deliveryMethod?: string;
};

export interface CartStoreOptions {
  /** Storage adapter (defaults to `null` — in-memory only — if not provided). */
  storage?: StorageAdapter | null;
  /** Key used in `storage` (default: `"checkout"`). */
  storageKey?: string;
  /** Default locale for `buildLocalCartUpload` (default: `"pl-PL"`). */
  locale?: string;
  /** Base URL for resolving relative product URLs. */
  baseUrl?: string;
  /** Whether to listen for cross-tab `window` `storage` events (default: `true`). */
  syncAcrossTabs?: boolean;
}

export interface CartStore {
  /** Referentially stable snapshot for `useSyncExternalStore`. */
  getSnapshot(): CartState;
  /** Frozen empty snapshot for SSR (`useSyncExternalStore` server snapshot). */
  getServerSnapshot(): CartState;
  /** Subscribe to state changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Subscribe to structured cart lifecycle events. */
  onEvent(listener: (event: CartEvent) => void): () => void;

  // Mutations
  addProduct(input: AddProductInput): CheckoutProduct;
  updateQuantity(idOrProductId: string, quantity: number): boolean;
  removeProduct(idOrProductId: string): boolean;
  clear(): void;
  setCountry(country: string | undefined): void;
  setCouponCode(couponCode: string | undefined): void;
  setPostalCode(postalCode: string | undefined): void;
  setDeliveryMethod(deliveryMethod: string | undefined): void;
  setEmail(email: string | undefined): void;
  setGooglePayConfig(config: GooglePayConfig | undefined): void;

  // Express-sync helpers
  readLocalCartLines(): LocalCartLine[];
  readLocalCartSignature(): string;
  buildLocalCartUpload(locale?: string): LocalCartUpload | undefined;
  replaceLocalCartLines(
    lines: readonly { productId: string; quantity: number }[],
  ): void;
  removeLocalCartLines(
    lines: readonly { id: string; quantity: number }[],
  ): void;
  appendLocalCartLines(
    lines: readonly { id: string; quantity: number }[],
  ): void;

  /** Cleans up subscribers and any browser `storage` event listener. */
  destroy(): void;
}

const SERVER_SNAPSHOT: CartState = Object.freeze({
  products: Object.freeze([]),
});

function createLineId(): string {
  const cryptoObj =
    typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (typeof cryptoObj?.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  return `line_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function sameMetadata(
  a: Record<string, string | undefined> | undefined,
  b: Record<string, string | undefined> | undefined,
): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a[k] === b[k]);
}

function checkoutToState(checkout: Checkout): CartState {
  return {
    products: checkout.products ? checkout.products.slice() : [],
    ...(checkout.country !== undefined ? { country: checkout.country } : {}),
    ...(checkout.couponCode !== undefined
      ? { couponCode: checkout.couponCode }
      : {}),
    ...(checkout.selectedDeliveryMethod !== undefined
      ? { selectedDeliveryMethod: checkout.selectedDeliveryMethod }
      : {}),
    ...(checkout.postalCode !== undefined
      ? { postalCode: checkout.postalCode }
      : {}),
    ...(checkout.email !== undefined ? { email: checkout.email } : {}),
    ...(checkout.googlePayConfig !== undefined
      ? { googlePayConfig: checkout.googlePayConfig }
      : {}),
  };
}

function readFromStorage(
  storage: StorageAdapter | null,
  storageKey: string,
): CartState {
  if (storage == null) {
    return { products: [] };
  }
  try {
    const raw = storage.getItem(storageKey);
    if (raw == null || raw.length === 0) {
      return { products: [] };
    }
    const parsed = parseStoredCheckout(JSON.parse(raw));
    return checkoutToState(parsed);
  } catch {
    return { products: [] };
  }
}

function writeToStorage(
  storage: StorageAdapter | null,
  storageKey: string,
  state: CartState,
): void {
  if (storage == null) {
    return;
  }
  try {
    const payload: Checkout = {
      ...(state.country !== undefined ? { country: state.country } : {}),
      ...(state.couponCode !== undefined
        ? { couponCode: state.couponCode }
        : {}),
      ...(state.selectedDeliveryMethod !== undefined
        ? { selectedDeliveryMethod: state.selectedDeliveryMethod }
        : {}),
      ...(state.postalCode !== undefined
        ? { postalCode: state.postalCode }
        : {}),
      ...(state.email !== undefined ? { email: state.email } : {}),
      products: state.products.slice(),
      ...(state.googlePayConfig !== undefined
        ? { googlePayConfig: state.googlePayConfig }
        : {}),
    };
    storage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Quota exceeded or storage blocked — keep state in memory.
  }
}

export function createCartStore(options: CartStoreOptions = {}): CartStore {
  const storage = options.storage ?? null;
  const browserStorageArea = resolveBrowserStorageArea(storage);
  const storageKey = options.storageKey ?? DEFAULT_CART_STORAGE_KEY;
  const defaultLocale = normalizeLocale(options.locale) ?? DEFAULT_LOCALE;
  const syncAcrossTabs = options.syncAcrossTabs !== false;

  let snapshot: CartState = readFromStorage(storage, storageKey);
  const listeners = new Set<() => void>();
  const eventListeners = new Set<(event: CartEvent) => void>();
  let storageListenerAttached = false;

  function emitEvent(event: CartEvent): void {
    for (const listener of eventListeners) {
      try {
        listener(event);
      } catch {
        // Never break cart mutations due to an event listener.
      }
    }
  }

  function notify(): void {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // Never break cart mutations due to a subscriber.
      }
    }
  }

  function commit(next: CartState, event?: CartEvent): void {
    snapshot = next;
    writeToStorage(storage, storageKey, next);
    if (event != null) {
      emitEvent(event);
    }
    notify();
  }

  function handleWindowStorage(event: StorageEvent): void {
    if (
      browserStorageArea == null ||
      (event.storageArea != null && event.storageArea !== browserStorageArea)
    ) {
      return;
    }
    if (event.key !== storageKey && event.key !== null) {
      return;
    }
    const next = readFromStorage(storage, storageKey);
    if (JSON.stringify(next) === JSON.stringify(snapshot)) {
      return;
    }
    snapshot = next;
    emitEvent({ type: "synced_from_storage" });
    notify();
  }

  function detachWindowStorage(): void {
    if (storageListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleWindowStorage);
      storageListenerAttached = false;
    }
  }

  function baseUrl(): string | undefined {
    if (options.baseUrl != null) return options.baseUrl;
    if (typeof window !== "undefined" && window.location?.href) {
      return window.location.href;
    }
    return undefined;
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    getServerSnapshot() {
      return SERVER_SNAPSHOT;
    },

    subscribe(listener) {
      listeners.add(listener);
      if (
        syncAcrossTabs &&
        !storageListenerAttached &&
        browserStorageArea != null &&
        typeof window !== "undefined"
      ) {
        window.addEventListener("storage", handleWindowStorage);
        storageListenerAttached = true;
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          detachWindowStorage();
        }
      };
    },

    onEvent(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },

    addProduct(input) {
      const qty = clampQuantity(input.quantity ?? 1);
      const safeUrl = cartItemURL(input.url, baseUrl());
      const existingIndex = snapshot.products.findIndex(
        (p) =>
          p.productID === input.productID &&
          p.amount === input.amount &&
          sameMetadata(p.metadata, input.metadata),
      );

      let products: CheckoutProduct[];
      let resultItem: CheckoutProduct;

      if (existingIndex >= 0) {
        const current = snapshot.products[existingIndex];
        resultItem = {
          ...current,
          quantity: clampQuantity(current.quantity + qty),
          ...(input.priceVersion !== undefined
            ? { priceVersion: input.priceVersion }
            : {}),
          ...(safeUrl !== undefined ? { url: safeUrl } : {}),
        };
        products = snapshot.products.slice();
        products[existingIndex] = resultItem;
      } else {
        resultItem = {
          id: input.id?.trim() || createLineId(),
          productID: input.productID,
          quantity: qty,
          ...(input.priceVersion !== undefined
            ? { priceVersion: input.priceVersion }
            : {}),
          ...(input.amount !== undefined ? { amount: input.amount } : {}),
          ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
          ...(safeUrl !== undefined ? { url: safeUrl } : {}),
        };
        products = [...snapshot.products, resultItem];
      }

      commit(
        { ...snapshot, products },
        { type: "product_added", item: resultItem },
      );
      return resultItem;
    },

    updateQuantity(idOrProductId, quantity) {
      const index = snapshot.products.findIndex(
        (p) => p.id === idOrProductId || p.productID === idOrProductId,
      );
      if (index === -1) {
        return false;
      }
      const target = snapshot.products[index];
      if (quantity <= 0) {
        const products = snapshot.products.filter((_, i) => i !== index);
        commit(
          { ...snapshot, products },
          {
            type: "product_removed",
            id: target.id,
            productID: target.productID,
          },
        );
        return true;
      }
      const clamped = clampQuantity(quantity);
      if (clamped === target.quantity) {
        return true;
      }
      const products = snapshot.products.slice();
      products[index] = { ...target, quantity: clamped };
      commit(
        { ...snapshot, products },
        {
          type: "quantity_updated",
          id: target.id,
          productID: target.productID,
          quantity: clamped,
        },
      );
      return true;
    },

    removeProduct(idOrProductId) {
      const index = snapshot.products.findIndex(
        (p) => p.id === idOrProductId || p.productID === idOrProductId,
      );
      if (index === -1) {
        return false;
      }
      const target = snapshot.products[index];
      const products = snapshot.products.filter((_, i) => i !== index);
      commit(
        { ...snapshot, products },
        {
          type: "product_removed",
          id: target.id,
          productID: target.productID,
        },
      );
      return true;
    },

    clear() {
      if (snapshot.products.length === 0) {
        return;
      }
      commit({ ...snapshot, products: [] }, { type: "cart_cleared" });
    },

    setCountry(country) {
      if (snapshot.country === country) return;
      const next: CartState = { ...snapshot };
      if (country === undefined) {
        delete (next as { country?: string }).country;
      } else {
        (next as { country?: string }).country = country;
      }
      commit(next, { type: "selection_changed", field: "country" });
    },

    setCouponCode(couponCode) {
      if (snapshot.couponCode === couponCode) return;
      const next: CartState = { ...snapshot };
      if (couponCode === undefined) {
        delete (next as { couponCode?: string }).couponCode;
      } else {
        (next as { couponCode?: string }).couponCode = couponCode;
      }
      commit(next, { type: "selection_changed", field: "couponCode" });
    },

    setPostalCode(postalCode) {
      if (snapshot.postalCode === postalCode) return;
      const next: CartState = { ...snapshot };
      if (postalCode === undefined) {
        delete (next as { postalCode?: string }).postalCode;
      } else {
        (next as { postalCode?: string }).postalCode = postalCode;
      }
      commit(next, { type: "selection_changed", field: "postalCode" });
    },

    setDeliveryMethod(deliveryMethod) {
      if (snapshot.selectedDeliveryMethod === deliveryMethod) return;
      const next: CartState = { ...snapshot };
      if (deliveryMethod === undefined) {
        delete (next as { selectedDeliveryMethod?: string })
          .selectedDeliveryMethod;
      } else {
        (next as { selectedDeliveryMethod?: string }).selectedDeliveryMethod =
          deliveryMethod;
      }
      commit(next, {
        type: "selection_changed",
        field: "selectedDeliveryMethod",
      });
    },

    setEmail(email) {
      if (snapshot.email === email) return;
      const next: CartState = { ...snapshot };
      if (email === undefined) {
        delete (next as { email?: string }).email;
      } else {
        (next as { email?: string }).email = email;
      }
      commit(next, { type: "selection_changed", field: "email" });
    },

    setGooglePayConfig(config) {
      if (snapshot.googlePayConfig === config) return;
      const next: CartState = { ...snapshot };
      if (config === undefined) {
        delete (next as { googlePayConfig?: GooglePayConfig }).googlePayConfig;
      } else {
        (next as { googlePayConfig?: GooglePayConfig }).googlePayConfig =
          config;
      }
      commit(next, { type: "selection_changed", field: "googlePayConfig" });
    },

    readLocalCartLines() {
      return snapshot.products.map((p) => ({
        id: p.id,
        productID: p.productID,
        quantity: p.quantity,
        ...(p.metadata !== undefined ? { metadata: p.metadata } : {}),
        ...(p.url !== undefined ? { url: p.url } : {}),
      }));
    },

    readLocalCartSignature() {
      const itemsPart = snapshot.products
        .map((p) => `${p.productID}:${p.quantity}`)
        .sort()
        .join(",");
      return [
        itemsPart,
        snapshot.country ?? "",
        snapshot.couponCode ?? "",
        snapshot.selectedDeliveryMethod ?? "",
        snapshot.postalCode ?? "",
      ].join("|");
    },

    buildLocalCartUpload(locale) {
      if (snapshot.products.length === 0) {
        return undefined;
      }
      const resolvedLocale = normalizeLocale(locale) ?? defaultLocale;
      return {
        locale: resolvedLocale,
        items: snapshot.products.map((p) => ({
          id: p.productID,
          quantity: p.quantity,
          ...(p.priceVersion !== undefined
            ? { priceVersion: p.priceVersion }
            : {}),
          ...(p.amount !== undefined ? { amount: p.amount } : {}),
        })),
        ...(snapshot.country != null ? { countries: [snapshot.country] } : {}),
        ...(snapshot.couponCode != null
          ? { couponCode: snapshot.couponCode }
          : {}),
        ...(snapshot.selectedDeliveryMethod != null
          ? { deliveryMethod: snapshot.selectedDeliveryMethod }
          : {}),
      };
    },

    replaceLocalCartLines(lines) {
      const products: CheckoutProduct[] = [];
      for (const line of lines) {
        if (!line.productId || line.quantity <= 0) continue;
        products.push({
          id: createLineId(),
          productID: line.productId,
          quantity: clampQuantity(line.quantity),
        });
      }
      commit(
        { ...snapshot, products },
        { type: "lines_replaced", count: products.length },
      );
    },

    removeLocalCartLines(lines) {
      if (lines.length === 0 || snapshot.products.length === 0) return;
      const toRemove = new Map<string, number>();
      for (const line of lines) {
        if (line.quantity <= 0) continue;
        toRemove.set(line.id, (toRemove.get(line.id) ?? 0) + line.quantity);
      }
      const rest: CheckoutProduct[] = [];
      for (const item of snapshot.products) {
        const key =
          (toRemove.get(item.productID) ?? 0) > 0
            ? item.productID
            : (toRemove.get(item.id) ?? 0) > 0
              ? item.id
              : undefined;
        const remaining = key != null ? (toRemove.get(key) ?? 0) : 0;
        if (key == null || remaining <= 0) {
          rest.push(item);
        } else if (item.quantity > remaining) {
          rest.push({ ...item, quantity: item.quantity - remaining });
          toRemove.set(key, 0);
        } else {
          toRemove.set(key, remaining - item.quantity);
        }
      }
      commit(
        { ...snapshot, products: rest },
        { type: "lines_replaced", count: rest.length },
      );
    },

    appendLocalCartLines(lines) {
      if (lines.length === 0) return;
      const products = snapshot.products.slice();
      for (const line of lines) {
        if (!line.id || line.quantity <= 0) continue;
        const idx = products.findIndex((p) => p.productID === line.id);
        if (idx >= 0) {
          products[idx] = {
            ...products[idx],
            quantity: clampQuantity(products[idx].quantity + line.quantity),
          };
        } else {
          products.push({
            id: createLineId(),
            productID: line.id,
            quantity: clampQuantity(line.quantity),
          });
        }
      }
      commit(
        { ...snapshot, products },
        { type: "lines_replaced", count: products.length },
      );
    },

    destroy() {
      listeners.clear();
      eventListeners.clear();
      detachWindowStorage();
    },
  };
}
