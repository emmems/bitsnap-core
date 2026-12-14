import type { Interceptor, Transport } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  DEFAULT_HOST,
  defaultClientTag,
  normalizeHost,
  type FetchLike,
} from "./config";
import { createClientHeaderInterceptor } from "./client-header";

export interface BitsnapTransportConfig {
  /** Bitsnap API host origin (default: `"https://bitsnap.pl"`). */
  host?: string;
  /** Custom `fetch` implementation. */
  fetch?: FetchLike;
  /** Credentials mode for RPC requests (default: `"omit"`). */
  credentials?: RequestCredentials;
  /** Value for `X-Bitsnap-Client` header. */
  clientTag?: string;
  /** Additional ConnectRPC interceptors. */
  interceptors?: Interceptor[];
  /** Use protobuf binary format (default: `true`). */
  useBinaryFormat?: boolean;
}

/**
 * Creates a per-instance ConnectRPC transport targeting `<host>/api/rpc`.
 * Does not share any global state or monkey-patch `BigInt.prototype.toJSON`.
 */
export function createBitsnapTransport(
  config: BitsnapTransportConfig = {},
): Transport {
  const host = normalizeHost(config.host ?? DEFAULT_HOST);
  const clientTag = config.clientTag?.trim() || defaultClientTag();
  const credentials = config.credentials ?? "omit";
  const customFetch = config.fetch;

  const fetchImpl: typeof globalThis.fetch = (input, init) => {
    const fn = customFetch ?? globalThis.fetch;
    return fn(input, {
      ...init,
      keepalive: false,
      credentials,
    });
  };

  return createConnectTransport({
    baseUrl: `${host}/api/rpc`,
    useBinaryFormat: config.useBinaryFormat ?? true,
    interceptors: [
      createClientHeaderInterceptor(clientTag),
      ...(config.interceptors ?? []),
    ],
    fetch: fetchImpl,
  });
}
