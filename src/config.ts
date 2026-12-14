import { SDK_NAME, SDK_VERSION } from "./version";

export const DEFAULT_HOST = "https://bitsnap.pl";
export const DEFAULT_LOCALE = "pl-PL";

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/**
 * Minimal synchronous key-value storage interface (subset of Web Storage).
 * Supply a custom adapter for tests, SSR isolation, or non-browser runtimes.
 */
export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BitsnapConfig {
  /** Public hashed Bitsnap project ID. */
  projectId: string;
  /** Bitsnap API host origin (default: `"https://bitsnap.pl"`). Pass `""` for same-origin. */
  host?: string;
  /** BCP 47 locale tag (default: `"pl-PL"`). */
  locale?: string;
  /**
   * Storage adapter for cart, snapshots, pending orders, and express sessions.
   * Defaults to a safe `localStorage` wrapper that is a no-op in SSR or when storage is blocked.
   * Pass `null` to disable persistence (in-memory only).
   */
  storage?: StorageAdapter | null;
  /**
   * Optional prefix prepended to storage keys (`"checkout"`, `"bitsnap-cart-view"`,
   * and `"bitsnap-pending-order"`) so multiple instances on the same origin or
   * sharing a `StorageAdapter` stay isolated. Defaults to `""` (unprefixed keys
   * for backward compatibility with `bitsnap-react`).
   */
  storageKeyPrefix?: string;
  /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
  fetch?: FetchLike;
  /** Credentials mode for ConnectRPC requests (default: `"omit"`). */
  credentials?: RequestCredentials;
  /** Client identifier sent in `X-Bitsnap-Client` and `bs_client` (default: `"bitsnap-core@<version>"`). */
  clientTag?: string;
  /** Optional clock function for deterministic testing (default: `Date.now`). */
  now?: () => number;
}

export interface ResolvedBitsnapConfig {
  readonly projectId: string;
  readonly host: string;
  readonly locale: string;
  readonly storage: StorageAdapter | null;
  readonly storageKeyPrefix: string;
  readonly fetch: FetchLike;
  readonly credentials: RequestCredentials;
  readonly clientTag: string;
  readonly now: () => number;
}

/** Strips trailing slashes from a host origin. */
export function normalizeHost(host: string): string {
  return host.replace(/\/+$/, "");
}

/**
 * Canonical BCP 47 locale tag (`"en"` -> `"en-US"`, `"pl"` -> `"pl-PL"`).
 * Returns `undefined` for empty input.
 */
export function normalizeLocale(locale?: string): string | undefined {
  const value = locale?.trim();
  if (!value) {
    return undefined;
  }
  let canonical = value;
  try {
    canonical = Intl.getCanonicalLocales(value)[0] ?? value;
  } catch {
    // Keep the trimmed value if Intl rejects it.
  }
  const lower = canonical.toLowerCase();
  return lower === "en" ? "en-US" : lower === "pl" ? DEFAULT_LOCALE : canonical;
}

/** In-memory `StorageAdapter` (useful for tests, SSR, and isolated instances). */
export function createMemoryStorage(
  initial?: Record<string, string>,
): StorageAdapter {
  const map = new Map<string, string>(
    initial != null ? Object.entries(initial) : undefined,
  );
  return {
    getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

/** No-op `StorageAdapter` used in SSR or when persistence is disabled. */
export const noopStorage: StorageAdapter = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

/** Prepends `prefix` to a storage key when non-empty. */
export function prefixStorageKey(
  prefix: string | undefined,
  key: string,
): string {
  return prefix ? `${prefix}${key}` : key;
}

const browserStorageAreas = new WeakMap<StorageAdapter, Storage>();

/**
 * Returns the underlying browser `Storage` (`localStorage` / `sessionStorage`)
 * when `adapter` is one directly or was created by `createBrowserStorage()`,
 * or `null` for custom/in-memory adapters.
 */
export function resolveBrowserStorageArea(
  adapter: StorageAdapter | null | undefined,
): Storage | null {
  if (adapter == null || typeof window === "undefined") {
    return null;
  }
  const mapped = browserStorageAreas.get(adapter);
  if (mapped != null) {
    return mapped;
  }
  try {
    if (adapter === window.localStorage) return window.localStorage;
  } catch {
    // Storage access blocked.
  }
  try {
    if (adapter === window.sessionStorage) return window.sessionStorage;
  } catch {
    // Storage access blocked.
  }
  return null;
}

/**
 * Safe wrapper around `window.localStorage` (or `sessionStorage`).
 * Returns `null` in SSR (`typeof window === "undefined"`) or when access throws.
 */
export function createBrowserStorage(
  kind: "local" | "session" = "local",
): StorageAdapter | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    const target =
      kind === "session" ? window.sessionStorage : window.localStorage;
    if (target == null) {
      return null;
    }
    const adapter: StorageAdapter = {
      getItem(key) {
        try {
          return target.getItem(key);
        } catch {
          return null;
        }
      },
      setItem(key, value) {
        try {
          target.setItem(key, value);
        } catch {
          // Quota exceeded or storage blocked.
        }
      },
      removeItem(key) {
        try {
          target.removeItem(key);
        } catch {
          // Storage blocked.
        }
      },
    };
    browserStorageAreas.set(adapter, target);
    return adapter;
  } catch {
    return null;
  }
}

export function defaultClientTag(): string {
  return `${SDK_NAME}@${SDK_VERSION}`;
}

export function resolveConfig(config: BitsnapConfig): ResolvedBitsnapConfig {
  const projectId = config.projectId?.trim() ?? "";
  if (!projectId) {
    throw new Error("BitsnapConfig.projectId is required");
  }

  const resolvedFetch: FetchLike =
    config.fetch ??
    ((input, init) => {
      if (typeof globalThis.fetch !== "function") {
        return Promise.reject(
          new Error("No global fetch implementation available"),
        );
      }
      return globalThis.fetch(input, init);
    });

  return {
    projectId,
    host: normalizeHost(config.host ?? DEFAULT_HOST),
    locale: normalizeLocale(config.locale) ?? DEFAULT_LOCALE,
    storage:
      config.storage === undefined
        ? createBrowserStorage("local")
        : config.storage,
    storageKeyPrefix: config.storageKeyPrefix ?? "",
    fetch: resolvedFetch,
    credentials: config.credentials ?? "omit",
    clientTag: config.clientTag?.trim() || defaultClientTag(),
    now: config.now ?? (() => Date.now()),
  };
}
