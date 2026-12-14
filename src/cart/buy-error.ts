import { Err } from "./err";

const MAX_PLAIN_MESSAGE_LENGTH = 200;

export const ITEM_IDS_NOT_FOUND = "item-ids-not-found";
export const INTERNAL_ERROR = "internal-error";

export type ParsedBuyError = {
  code: string;
  message?: string;
  itemIds?: string[];
  productId?: string;
};

export type BuyErrorData = { message?: string; itemIds?: string[] };

export type BuyErrorTextKey =
  | "noPaymentGateway"
  | "gatewayNotConfigured"
  | "shippingNotConfigured"
  | "mixedRecurring"
  | "currencyUnsupported"
  | "priceChanged"
  | "unavailableProducts"
  | "checkoutFailed";

const BUY_ERROR_TEXT_KEYS: Record<string, BuyErrorTextKey> = {
  "no-payment-gateway": "noPaymentGateway",
  "gateway-not-configured": "gatewayNotConfigured",
  "shipping-not-configured": "shippingNotConfigured",
  "mixed-recurring": "mixedRecurring",
  "currency-unsupported": "currencyUnsupported",
  "price-changed": "priceChanged",
  "product-not-found": "unavailableProducts",
  "product-not-available": "unavailableProducts",
};

const GENERIC_TEXT_CODES = new Set(["internal", "invalid-request"]);
const ITEM_IDS_CODES = new Set(["product-not-available", "product-not-found"]);

export function buyErrorTextKey(code: unknown): BuyErrorTextKey | undefined {
  return typeof code === "string" && Object.hasOwn(BUY_ERROR_TEXT_KEYS, code)
    ? BUY_ERROR_TEXT_KEYS[code]
    : undefined;
}

function looksLikeMarkup(text: string): boolean {
  return /<\/?[a-z!?][^>]*>/i.test(text);
}

function looksLikeCode(text: string): boolean {
  return (
    (/^[A-Za-z][A-Za-z0-9]*(?:[-_.:][A-Za-z0-9]+)*$/.test(text) &&
      !/^[A-Z][a-z]+$/.test(text)) ||
    /^\[object \w+\]$|^(?:undefined|null)$/.test(text)
  );
}

function looksLikeStack(text: string): boolean {
  return /Error:/.test(text) || /\n\s+at /.test(text);
}

function plainMessage(text: string): string | undefined {
  const trimmed = text.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_PLAIN_MESSAGE_LENGTH ||
    /[\r\n]/.test(trimmed) ||
    looksLikeMarkup(trimmed) ||
    looksLikeCode(trimmed) ||
    looksLikeStack(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

type UnwrappedError = { message?: string; code?: string };
const MAX_UNWRAP_DEPTH = 3;

function unwrapMessage(error: unknown, depth = 0): UnwrappedError {
  if (typeof error === "object" && error != null) {
    if (Array.isArray(error) || depth >= MAX_UNWRAP_DEPTH) {
      return {};
    }
    const inner = error as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
    };
    let result = unwrapMessage(inner.error, depth + 1);
    if (result.message == null && inner.message != null) {
      const fromMessage = unwrapMessage(inner.message, depth + 1);
      result = { ...fromMessage, code: result.code ?? fromMessage.code };
    }
    if (typeof inner.code === "string" && inner.code.length > 0) {
      result.code = inner.code;
    }
    return result;
  }
  if (typeof error !== "string") {
    return {};
  }
  try {
    const inner: unknown = JSON.parse(error);
    return typeof inner === "object" && inner != null
      ? unwrapMessage(inner, depth + 1)
      : {};
  } catch {
    // Not JSON: the string itself is the message.
  }
  return { message: plainMessage(error) };
}

export function parseBuyError(bodyText: string): ParsedBuyError {
  let payload: unknown;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return { code: INTERNAL_ERROR, message: plainMessage(bodyText) };
  }

  if (typeof payload === "string") {
    return { code: INTERNAL_ERROR, message: plainMessage(payload) };
  }
  if (typeof payload !== "object" || payload == null) {
    return { code: INTERNAL_ERROR };
  }

  const body = payload as {
    code?: unknown;
    error?: unknown;
    itemIds?: unknown;
    productId?: unknown;
  };
  const { message, code: innerCode } = unwrapMessage(body.error);
  const parsed: ParsedBuyError = {
    code:
      typeof body.code === "string" && body.code.length > 0
        ? body.code
        : (innerCode ?? INTERNAL_ERROR),
    message,
  };
  if (Array.isArray(body.itemIds)) {
    parsed.itemIds = body.itemIds.filter(
      (id): id is string => typeof id === "string",
    );
  }
  if (typeof body.productId === "string" && body.productId.length > 0) {
    parsed.productId = body.productId;
  }
  return parsed;
}

export function buyErrorFromResponse(status: number, bodyText: string): Err {
  const { code, message, itemIds } = parseBuyError(bodyText);
  const hasItemIds = itemIds != null && itemIds.length > 0;
  if (hasItemIds && (code === INTERNAL_ERROR || ITEM_IDS_CODES.has(code))) {
    return Err(ITEM_IDS_NOT_FOUND, "badInput", itemIds);
  }
  const data: BuyErrorData = { message };
  if (hasItemIds) {
    data.itemIds = itemIds;
  }
  return Err(code, status >= 500 ? "internal" : "badInput", data);
}

export function buyErrorText(
  err: { error: unknown; type?: string; data?: unknown },
  getText: (key: BuyErrorTextKey) => string,
): string {
  const key = buyErrorTextKey(err.error);
  if (key != null) {
    return getText(key);
  }
  if (
    err.type === "internal" ||
    (typeof err.error === "string" && GENERIC_TEXT_CODES.has(err.error))
  ) {
    return getText("checkoutFailed");
  }
  const message = (err.data as BuyErrorData | null | undefined)?.message;
  if (typeof message === "string" && message.length > 0) {
    return message;
  }
  return getText("checkoutFailed");
}
