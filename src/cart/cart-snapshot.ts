import {
  DEFAULT_HOST,
  DEFAULT_LOCALE,
  normalizeHost,
  normalizeLocale,
  type StorageAdapter,
} from "../config";
import type { ProductPricing } from "../models/types";

/**
 * Local snapshot cache of `/products` responses (name, image, unit price,
 * `priceVersion`) so a cart can render immediately before the network answers.
 * Hand-written zero-zod validation, decoupled from global singletons.
 */

export const CART_SNAPSHOT_KEY = "bitsnap-cart-view";
export const CART_SNAPSHOT_VERSION = 1;
export const CART_SNAPSHOT_MAX_ENTRIES = 100;
export const CART_SNAPSHOT_MAX_BYTES = 48 * 1024;
export const CART_SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const MAX_NAME_LENGTH = 200;
const MAX_PRICE_VERSION_LENGTH = 1000;
const MAX_RAW_LENGTH = 2 * CART_SNAPSHOT_MAX_BYTES;
const UNSAFE_PRODUCT_IDS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_URL_LENGTH = 600;
const MAX_SHORT_LENGTH = 64;

export type CartLineDetails = {
  id: string;
  name: string;
  baseName?: string;
  variantName?: string;
  price: number;
  currency: string;
  pricing?: ProductPricing;
  image_url: string | null;
  images?: string[];
  isDeliverable?: boolean;
  availableQuantity?: number;
  priceType?: string;
  recurring?: {
    billingPeriod: string;
    trialDays?: number;
    subscriptionSchedule?: number;
  };
};

export type CartSnapshotEntry = {
  at: number;
  details: CartLineDetails;
  catalogProductID?: string;
};

export type CartSnapshot = Readonly<Record<string, CartSnapshotEntry>>;

export type SnapshotStorage = StorageAdapter;

export type CartSnapshotEnv = {
  projectID: string | undefined;
  host?: string;
  storage?: SnapshotStorage | null;
  storageKey?: string;
  now?: number;
};

export type SnapshotFile = {
  v: 1;
  projectID: string;
  host: string;
  entries: Record<string, CartSnapshotEntry>;
};

export type SnapshotAnswer = {
  productID: string;
  details: CartLineDetails;
  catalogProductID?: string;
};

// ---------------------------------------------------------------- guards

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function truncate(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

function isCurrency(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoundedString(
  value: unknown,
  max: number,
  { allowEmpty = false } = {},
): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    (allowEmpty || value.length > 0)
  );
}

function isImageURL(value: unknown): value is string {
  if (!isBoundedString(value, MAX_URL_LENGTH)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const DISCOUNT_STATUSES = ["ACTIVE", "SCHEDULED", "EXPIRED", "DISABLED"];
const DISCOUNT_TYPES = ["FIXED", "PERCENTAGE"];

function parsePricing(raw: unknown): ProductPricing | undefined {
  if (
    !isRecord(raw) ||
    !isFiniteNumber(raw.regularPrice) ||
    !isFiniteNumber(raw.effectivePrice) ||
    !isCurrency(raw.currency) ||
    !isBoundedString(raw.priceVersion, MAX_PRICE_VERSION_LENGTH)
  ) {
    return undefined;
  }
  const given = raw.referencePrice;
  const reference: Record<string, unknown> =
    isRecord(given) &&
    typeof given.historyAvailable === "boolean" &&
    (given.amount === undefined || isFiniteNumber(given.amount))
      ? given
      : {};
  const historyAvailable = reference.historyAvailable === true;
  if (
    raw.nextPriceChangeAt !== undefined &&
    !isFiniteNumber(raw.nextPriceChangeAt)
  ) {
    return undefined;
  }
  const pricing: ProductPricing = {
    regularPrice: raw.regularPrice,
    effectivePrice: raw.effectivePrice,
    currency: raw.currency,
    referencePrice: {
      windowDays: 30,
      asOf: isFiniteNumber(reference.asOf) ? reference.asOf : 0,
      basis: "observed-history",
      historyAvailable,
    },
    priceVersion: raw.priceVersion,
  };
  if (isFiniteNumber(reference.amount)) {
    pricing.referencePrice.amount = reference.amount;
  }
  if (raw.nextPriceChangeAt !== undefined) {
    pricing.nextPriceChangeAt = raw.nextPriceChangeAt;
  }
  if (raw.discount !== undefined) {
    const discount = raw.discount;
    if (
      !isRecord(discount) ||
      !isBoundedString(discount.id, MAX_NAME_LENGTH) ||
      !DISCOUNT_TYPES.includes(discount.type as string) ||
      !isFiniteNumber(discount.value) ||
      !DISCOUNT_STATUSES.includes(discount.status as string) ||
      (discount.startsAt !== undefined && !isFiniteNumber(discount.startsAt)) ||
      (discount.endsAt !== undefined && !isFiniteNumber(discount.endsAt))
    ) {
      return undefined;
    }
    pricing.discount = {
      id: discount.id,
      type: discount.type as "FIXED" | "PERCENTAGE",
      value: discount.value,
      status: discount.status as "ACTIVE" | "SCHEDULED" | "EXPIRED" | "DISABLED",
    };
    if (discount.startsAt !== undefined) {
      pricing.discount.startsAt = discount.startsAt as number;
    }
    if (discount.endsAt !== undefined) {
      pricing.discount.endsAt = discount.endsAt as number;
    }
  }
  return pricing;
}

function parseDetails(raw: unknown): CartLineDetails | undefined {
  if (
    !isRecord(raw) ||
    !isBoundedString(raw.id, MAX_NAME_LENGTH) ||
    typeof raw.name !== "string" ||
    raw.name.length === 0 ||
    !isFiniteNumber(raw.price) ||
    raw.price < 0 ||
    !isCurrency(raw.currency)
  ) {
    return undefined;
  }
  const details: CartLineDetails = {
    id: raw.id,
    name: truncate(raw.name, MAX_NAME_LENGTH),
    price: raw.price,
    currency: raw.currency,
    image_url: null,
  };

  for (const key of ["baseName", "variantName"] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== "string") {
        return undefined;
      }
      details[key] = truncate(raw[key] as string, MAX_NAME_LENGTH);
    }
  }

  if (isImageURL(raw.image_url)) {
    details.image_url = raw.image_url;
  }
  if (Array.isArray(raw.images) && isImageURL(raw.images[0])) {
    details.images = [raw.images[0]];
  }

  if (raw.isDeliverable !== undefined) {
    if (typeof raw.isDeliverable !== "boolean") {
      return undefined;
    }
    details.isDeliverable = raw.isDeliverable;
  }
  if (raw.availableQuantity !== undefined) {
    if (!isFiniteNumber(raw.availableQuantity)) {
      return undefined;
    }
    details.availableQuantity = raw.availableQuantity;
  }
  if (raw.priceType !== undefined) {
    if (!isBoundedString(raw.priceType, MAX_SHORT_LENGTH)) {
      return undefined;
    }
    details.priceType = raw.priceType;
  }
  if (raw.recurring != null) {
    const recurring = raw.recurring;
    if (
      !isRecord(recurring) ||
      !isBoundedString(recurring.billingPeriod, MAX_SHORT_LENGTH) ||
      (recurring.trialDays !== undefined &&
        !isFiniteNumber(recurring.trialDays)) ||
      (recurring.subscriptionSchedule !== undefined &&
        !isFiniteNumber(recurring.subscriptionSchedule))
    ) {
      return undefined;
    }
    details.recurring = { billingPeriod: recurring.billingPeriod };
    if (recurring.trialDays !== undefined) {
      details.recurring.trialDays = recurring.trialDays as number;
    }
    if (recurring.subscriptionSchedule !== undefined) {
      details.recurring.subscriptionSchedule =
        recurring.subscriptionSchedule as number;
    }
  }
  const pricing = parsePricing(raw.pricing);
  if (pricing != null) {
    details.pricing = pricing;
  }
  return details;
}

function parseEntry(raw: unknown): CartSnapshotEntry | undefined {
  if (!isRecord(raw) || !isFiniteNumber(raw.at) || raw.at < 0) {
    return undefined;
  }
  const details = parseDetails(raw.details);
  if (details == null) {
    return undefined;
  }
  const entry: CartSnapshotEntry = { at: raw.at, details };
  if (raw.catalogProductID !== undefined) {
    if (!isBoundedString(raw.catalogProductID, MAX_NAME_LENGTH)) {
      return undefined;
    }
    entry.catalogProductID = raw.catalogProductID;
  }
  return entry;
}

export function parseSnapshotFile(raw: unknown): SnapshotFile | undefined {
  if (
    !isRecord(raw) ||
    raw.v !== CART_SNAPSHOT_VERSION ||
    typeof raw.projectID !== "string" ||
    typeof raw.host !== "string" ||
    !isRecord(raw.entries)
  ) {
    return undefined;
  }
  const entries: Record<string, CartSnapshotEntry> = {};
  for (const [key, value] of Object.entries(raw.entries)) {
    const separator = key.indexOf("|");
    if (
      separator <= 0 ||
      separator === key.length - 1 ||
      UNSAFE_PRODUCT_IDS.has(key.slice(separator + 1))
    ) {
      continue;
    }
    const entry = parseEntry(value);
    if (entry != null) {
      entries[key] = entry;
    }
  }
  return {
    v: CART_SNAPSHOT_VERSION,
    projectID: raw.projectID,
    host: raw.host,
    entries,
  };
}

function splitKey(key: string): { locale: string; productID: string } {
  const separator = key.indexOf("|");
  return {
    locale: key.slice(0, separator),
    productID: key.slice(separator + 1),
  };
}

export function snapshotEntryKey(
  locale: string | undefined,
  productID: string,
  fallbackLocale: string = DEFAULT_LOCALE,
): string {
  return `${normalizeLocale(locale) ?? normalizeLocale(fallbackLocale) ?? DEFAULT_LOCALE}|${productID}`;
}

export function toLineDetails(source: {
  id: string;
  name: string;
  baseName?: string;
  variantName?: string;
  price: number;
  currency: string;
  pricing?: ProductPricing;
  image_url?: string | null;
  images?: string[];
  isDeliverable?: boolean;
  availableQuantity?: number;
  priceType?: string;
  recurring?: CartLineDetails["recurring"];
}): CartLineDetails {
  const details: CartLineDetails = {
    id: source.id,
    name: source.name,
    price: source.price,
    currency: source.currency,
    image_url: source.image_url ?? null,
  };
  if (source.baseName !== undefined) details.baseName = source.baseName;
  if (source.variantName !== undefined) details.variantName = source.variantName;
  if (source.pricing !== undefined) details.pricing = source.pricing;
  if (source.images !== undefined) details.images = source.images;
  if (source.isDeliverable !== undefined)
    details.isDeliverable = source.isDeliverable;
  if (source.availableQuantity !== undefined)
    details.availableQuantity = source.availableQuantity;
  if (source.priceType !== undefined) details.priceType = source.priceType;
  if (source.recurring != null) details.recurring = source.recurring;
  return details;
}

function serialisedSize(file: SnapshotFile): number {
  return JSON.stringify(file).length;
}

function enforceLimits(file: SnapshotFile): void {
  const byAge = () =>
    Object.keys(file.entries).sort(
      (a, b) => file.entries[a]!.at - file.entries[b]!.at,
    );
  let keys = byAge();
  while (keys.length > CART_SNAPSHOT_MAX_ENTRIES) {
    delete file.entries[keys.shift()!];
  }
  while (keys.length > 0 && serialisedSize(file) > CART_SNAPSHOT_MAX_BYTES) {
    delete file.entries[keys.shift()!];
  }
}

export function isSnapshotPriceExpired(
  details: Pick<CartLineDetails, "pricing">,
  now: number,
): boolean {
  const next = details.pricing?.nextPriceChangeAt;
  return next != null && next * 1000 <= now;
}

export interface CartSnapshotCacheOptions {
  projectId: string;
  host?: string;
  locale?: string;
  storage?: StorageAdapter | null;
  storageKey?: string;
  now?: () => number;
}

export interface CartSnapshotCache {
  read(locale?: string): CartSnapshot;
  write(
    answers: readonly SnapshotAnswer[],
    referencedProductIDs: Iterable<string>,
    locale?: string,
  ): void;
  subscribe(listener: () => void): () => void;
  getVersion(): number;
  reset(): void;
  destroy(): void;
}

/**
 * Per-instance cart snapshot cache. Isolated per `CartSnapshotCache` instance
 * with no shared module-level mutable state.
 */
export function createCartSnapshotCache(
  options: CartSnapshotCacheOptions,
): CartSnapshotCache {
  const projectID = options.projectId;
  const host = normalizeHost(options.host ?? DEFAULT_HOST);
  const defaultLocale = normalizeLocale(options.locale) ?? DEFAULT_LOCALE;
  const storage = options.storage ?? null;
  const storageKey = options.storageKey ?? CART_SNAPSHOT_KEY;
  const nowFn = options.now ?? (() => Date.now());

  let parseCache: { raw: string | null; file: SnapshotFile | undefined } | undefined;
  let memoryFile: SnapshotFile | undefined;
  let version = 0;
  const listeners = new Set<() => void>();
  let storageListenerAttached = false;

  function notify(): void {
    version += 1;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // A listener must not break a snapshot write.
      }
    }
  }

  function handleStorageEvent(event: StorageEvent): void {
    if (event.key === storageKey || event.key === null) {
      parseCache = undefined;
      memoryFile = undefined;
      notify();
    }
  }

  function readFile(): SnapshotFile | undefined {
    let file: SnapshotFile | undefined;
    if (memoryFile != null) {
      file = memoryFile;
    } else if (storage != null) {
      let raw: string | null = null;
      try {
        raw = storage.getItem(storageKey);
      } catch {
        raw = null;
      }
      if (parseCache == null || parseCache.raw !== raw) {
        let parsed: SnapshotFile | undefined;
        if (raw != null && raw.length <= MAX_RAW_LENGTH) {
          try {
            parsed = parseSnapshotFile(JSON.parse(raw));
          } catch {
            parsed = undefined;
          }
        }
        parseCache = { raw, file: parsed };
      }
      file = parseCache.file;
    }
    return file != null && file.projectID === projectID && file.host === host
      ? file
      : undefined;
  }

  function persist(file: SnapshotFile): void {
    try {
      const raw = JSON.stringify(file);
      if (storage == null) {
        memoryFile = file;
        parseCache = undefined;
      } else {
        storage.setItem(storageKey, raw);
        memoryFile = undefined;
        parseCache = { raw, file };
      }
    } catch {
      try {
        storage?.removeItem(storageKey);
      } catch {
        // nothing more to do
      }
      memoryFile = file;
      parseCache = undefined;
    }
    notify();
  }

  function detachWindowListener(): void {
    if (storageListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent);
      storageListenerAttached = false;
    }
  }

  return {
    read(locale) {
      if (!projectID) return {};
      const file = readFile();
      if (file == null) return {};
      const now = nowFn();
      const wanted = normalizeLocale(locale) ?? defaultLocale;
      const result: Record<string, CartSnapshotEntry> = {};
      for (const [key, entry] of Object.entries(file.entries)) {
        const { locale: entryLocale, productID } = splitKey(key);
        if (entryLocale !== wanted || UNSAFE_PRODUCT_IDS.has(productID)) {
          continue;
        }
        const at = Math.min(entry.at, now);
        if (now - at > CART_SNAPSHOT_MAX_AGE_MS) {
          continue;
        }
        result[productID] = { ...entry, at };
      }
      return result;
    },

    write(answers, referencedProductIDs, locale) {
      try {
        if (!projectID) return;
        const now = nowFn();
        const referenced = new Set(referencedProductIDs);
        const current = readFile();
        const file: SnapshotFile = current
          ? { ...current, entries: { ...current.entries } }
          : {
              v: CART_SNAPSHOT_VERSION,
              projectID,
              host,
              entries: {},
            };

        for (const [key, entry] of Object.entries(file.entries)) {
          const { productID } = splitKey(key);
          const at = Math.min(entry.at, now);
          if (
            !referenced.has(productID) ||
            now - at > CART_SNAPSHOT_MAX_AGE_MS
          ) {
            delete file.entries[key];
          } else if (at !== entry.at) {
            file.entries[key] = { ...entry, at };
          }
        }

        const wanted = normalizeLocale(locale) ?? defaultLocale;
        for (const answer of answers) {
          if (
            !referenced.has(answer.productID) ||
            answer.productID.length === 0 ||
            UNSAFE_PRODUCT_IDS.has(answer.productID)
          ) {
            continue;
          }
          const entry = parseEntry({
            at: now,
            details: answer.details,
            catalogProductID: answer.catalogProductID,
          });
          if (entry != null) {
            file.entries[`${wanted}|${answer.productID}`] = entry;
          }
        }

        enforceLimits(file);
        persist(file);
      } catch {
        // A cache must never break the cart.
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      if (
        !storageListenerAttached &&
        storage != null &&
        typeof window !== "undefined"
      ) {
        window.addEventListener("storage", handleStorageEvent);
        storageListenerAttached = true;
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          detachWindowListener();
        }
      };
    },

    getVersion() {
      return version;
    },

    reset() {
      parseCache = undefined;
      memoryFile = undefined;
    },

    destroy() {
      listeners.clear();
      detachWindowListener();
      parseCache = undefined;
      memoryFile = undefined;
    },
  };
}
