import { Code, ConnectError } from "@connectrpc/connect";

export const SESSION_EXPIRED = "SESSION_EXPIRED";

export type ReturnsErrorTextKey =
  | "errorInvalidEmail"
  | "errorInvalidCode"
  | "errorSessionExpired"
  | "errorOrderNotFound"
  | "errorReturnNotFound"
  | "errorQuantityUnavailable"
  | "errorItemNotReturnable"
  | "errorReturnsDisabled"
  | "errorRateLimited"
  | "errorIdempotencyConflict"
  | "errorDeliveryFailed"
  | "errorNetwork"
  | "errorGeneric";

const ERROR_TEXT_KEYS: Record<string, ReturnsErrorTextKey> = {
  INVALID_EMAIL: "errorInvalidEmail",
  INVALID_OR_EXPIRED_CODE: "errorInvalidCode",
  SESSION_EXPIRED: "errorSessionExpired",
  ORDER_NOT_FOUND: "errorOrderNotFound",
  RETURN_NOT_FOUND: "errorReturnNotFound",
  QUANTITY_UNAVAILABLE: "errorQuantityUnavailable",
  ITEM_NOT_RETURNABLE: "errorItemNotReturnable",
  INVALID_RETURN_ITEMS: "errorItemNotReturnable",
  RETURNS_DISABLED: "errorReturnsDisabled",
  SUBMISSION_RATE_LIMITED: "errorRateLimited",
  IDEMPOTENCY_CONFLICT: "errorIdempotencyConflict",
  VERIFICATION_DELIVERY_FAILED: "errorDeliveryFailed",
};

export function getReturnsErrorCode(error: unknown): string | undefined {
  if (error == null || typeof error !== "object") {
    return undefined;
  }

  const { rawMessage, message } = error as {
    rawMessage?: unknown;
    message?: unknown;
  };

  if (typeof rawMessage === "string" && rawMessage.length > 0) {
    return rawMessage;
  }

  if (typeof message === "string") {
    return Object.keys(ERROR_TEXT_KEYS).find((code) => message.includes(code));
  }

  return undefined;
}

export function isSessionExpiredError(error: unknown): boolean {
  return getReturnsErrorCode(error) === SESSION_EXPIRED;
}

function isNetworkConnectError(error: unknown): boolean {
  const connectErr = ConnectError.from(error);
  return (
    connectErr.code === Code.Unavailable ||
    connectErr.code === Code.DeadlineExceeded ||
    (connectErr.code === Code.Unknown &&
      error instanceof TypeError &&
      /fetch|network/i.test(error.message))
  );
}

export function mapReturnsError(error: unknown): ReturnsErrorTextKey {
  const code = getReturnsErrorCode(error);
  const mapped = code != null ? ERROR_TEXT_KEYS[code] : undefined;
  if (mapped != null) {
    return mapped;
  }

  if (error != null && typeof error === "object") {
    if (ConnectError.from(error).code === Code.ResourceExhausted) {
      return "errorRateLimited";
    }
    if (isNetworkConnectError(error)) {
      return "errorNetwork";
    }
  }

  return "errorGeneric";
}
