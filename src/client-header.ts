import type { Interceptor } from "@connectrpc/connect";
import { defaultClientTag } from "./config";

export const CLIENT_HEADER_NAME = "X-Bitsnap-Client";
export const CLIENT_QUERY_PARAM = "bs_client";

/**
 * Headers object containing `X-Bitsnap-Client`.
 * Use on requests that already trigger a CORS preflight (JSON POST, Connect RPC).
 * For simple cross-origin GETs, use `withClientParam` instead.
 */
export function createClientHeaders(
  clientTag: string = defaultClientTag(),
): Record<string, string> {
  return {
    [CLIENT_HEADER_NAME]: clientTag,
  };
}

/** Connect interceptor adding `X-Bitsnap-Client` to every RPC call. */
export function createClientHeaderInterceptor(
  clientTag: string = defaultClientTag(),
): Interceptor {
  return (next) => (req) => {
    req.header.set(CLIENT_HEADER_NAME, clientTag);
    return next(req);
  };
}

/** Appends `bs_client=<pkg>@<ver>` to a URL for preflight-free simple GETs. */
export function withClientParam(
  url: string,
  clientTag: string = defaultClientTag(),
): string {
  const hash = url.indexOf("#");
  const base = hash === -1 ? url : url.slice(0, hash);
  const fragment = hash === -1 ? "" : url.slice(hash);
  const separator = base.includes("?") ? (/[?&]$/.test(base) ? "" : "&") : "?";
  return `${base}${separator}${CLIENT_QUERY_PARAM}=${encodeURIComponent(clientTag)}${fragment}`;
}
