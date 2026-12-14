import { DEFAULT_HOST, type FetchLike } from "../config";

export type PaymentMethod = "online" | "manual" | "cod";
export type ManualAccountType = "bankTransfer" | "blik";

export type PaymentLogo = {
  id: string;
  src: string;
  alt: string;
  width: number;
  height: number;
  chip?: boolean;
};

export type PaymentMethodChoice = {
  methods: PaymentMethod[];
  manualAccountTypes: ManualAccountType[];
  logos?: Partial<Record<PaymentMethod, PaymentLogo[]>>;
};

export const MAX_LOGOS_PER_METHOD = 6;
export const PAYMENT_METHODS_TIMEOUT_MS = 5000;

const METHODS: readonly PaymentMethod[] = ["online", "manual", "cod"];
const ACCOUNT_TYPES: readonly ManualAccountType[] = ["bankTransfer", "blik"];

function uniqueKnown<T extends string>(
  value: unknown,
  known: readonly T[],
): T[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: T[] = [];
  for (const item of value) {
    if (known.includes(item as T) && !result.includes(item as T)) {
      result.push(item as T);
    }
  }
  return result;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function paymentLogoOrigins(endpoint?: string): string[] {
  const origins = [new URL(DEFAULT_HOST).origin];
  if (endpoint) {
    try {
      const origin = new URL(endpoint).origin;
      if (origin !== "null") {
        origins.unshift(origin);
      }
    } catch {
      // Relative or bad endpoint adds nothing.
    }
  }
  return [...new Set(origins)];
}

function logoUrl(
  value: unknown,
  origins: readonly string[],
): string | undefined {
  if (typeof value !== "string" || value.length > 2048) {
    return undefined;
  }
  try {
    const url = new URL(value);
    if (url.username || url.password || !origins.includes(url.origin)) {
      return undefined;
    }
    const allowed =
      url.protocol === "https:" ||
      (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
    return allowed ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const isSize = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

function parseLogo(
  value: unknown,
  origins: readonly string[],
): PaymentLogo | null {
  if (typeof value !== "object" || value == null) {
    return null;
  }
  const { id, src, alt, width, height, chip } = value as Record<
    string,
    unknown
  >;
  if (typeof id !== "string" || !id || typeof alt !== "string") {
    return null;
  }
  const href = logoUrl(src, origins);
  if (href == null || !isSize(width) || !isSize(height)) {
    return null;
  }
  return chip === true
    ? { id, src: href, alt, width, height, chip }
    : { id, src: href, alt, width, height };
}

function parseLogos(
  value: unknown,
  origins: readonly string[],
): PaymentMethodChoice["logos"] {
  if (typeof value !== "object" || value == null || Array.isArray(value)) {
    return undefined;
  }
  const result: Partial<Record<PaymentMethod, PaymentLogo[]>> = {};
  for (const method of METHODS) {
    const list = (value as Record<string, unknown>)[method];
    if (!Array.isArray(list)) {
      continue;
    }
    const logos: PaymentLogo[] = [];
    for (const item of list) {
      const logo = parseLogo(item, origins);
      if (logo && !logos.some((other) => other.id === logo.id)) {
        logos.push(logo);
      }
      if (logos.length === MAX_LOGOS_PER_METHOD) {
        break;
      }
    }
    if (logos.length) {
      result[method] = logos;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

export function parsePaymentMethodChoice(
  body: unknown,
  logoOrigins: readonly string[] = paymentLogoOrigins(),
): PaymentMethodChoice | null {
  if (typeof body !== "object" || body == null) {
    return null;
  }
  const choice = (body as { choice?: unknown }).choice;
  if (typeof choice !== "object" || choice == null) {
    return null;
  }
  const methods = uniqueKnown(
    (choice as { methods?: unknown }).methods,
    METHODS,
  );
  if (methods.length < 2) {
    return null;
  }
  const manualAccountTypes = uniqueKnown(
    (choice as { manualAccountTypes?: unknown }).manualAccountTypes,
    ACCOUNT_TYPES,
  );
  const logos = parseLogos((choice as { logos?: unknown }).logos, logoOrigins);
  return logos
    ? { methods, manualAccountTypes, logos }
    : { methods, manualAccountTypes };
}

export function paymentLogoUrls(
  choice: PaymentMethodChoice | null | undefined,
): string[] {
  const urls = new Set<string>();
  for (const list of Object.values(choice?.logos ?? {})) {
    for (const logo of list ?? []) {
      urls.add(logo.src);
    }
  }
  return [...urls];
}

export function preloadPaymentLogos(
  choice: PaymentMethodChoice | null | undefined,
  seen: Set<string> = new Set(),
): void {
  if (typeof Image === "undefined") {
    return;
  }
  for (const src of paymentLogoUrls(choice)) {
    if (seen.has(src)) {
      continue;
    }
    seen.add(src);
    const image = new Image();
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.src = src;
  }
}

export function withoutCod(
  choice: PaymentMethodChoice | null,
): PaymentMethodChoice | null {
  if (choice == null) {
    return null;
  }
  const methods = choice.methods.filter((method) => method !== "cod");
  return methods.length < 2 ? null : { ...choice, methods };
}

export function effectivePaymentMethod(
  choice: PaymentMethodChoice,
  selected: PaymentMethod | undefined,
): PaymentMethod {
  return selected != null && choice.methods.includes(selected)
    ? selected
    : choice.methods[0];
}

export type ManualPaymentTitleKey =
  | "paymentMethodManualBlik"
  | "paymentMethodManualTransfer"
  | "paymentMethodManualBoth";

export function manualPaymentTitleKey(
  types: ManualAccountType[],
): ManualPaymentTitleKey {
  const hasBank = types.includes("bankTransfer");
  const hasBlik = types.includes("blik");
  if (hasBlik && !hasBank) {
    return "paymentMethodManualBlik";
  }
  if (hasBank && !hasBlik) {
    return "paymentMethodManualTransfer";
  }
  return "paymentMethodManualBoth";
}

export async function fetchPaymentMethodChoice(
  url: string,
  init: { headers: Record<string, string>; body: string; fetch?: FetchLike },
  timeoutMs: number = PAYMENT_METHODS_TIMEOUT_MS,
): Promise<PaymentMethodChoice | null> {
  const controller =
    typeof AbortController === "undefined" ? undefined : new AbortController();
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  const fetchFn = init.fetch ?? globalThis.fetch;
  try {
    const response = await fetchFn(url, {
      method: "POST",
      headers: init.headers,
      body: init.body,
      signal: controller?.signal,
    });
    if (!response.ok) {
      return null;
    }
    return parsePaymentMethodChoice(
      await response.json(),
      paymentLogoOrigins(url),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
