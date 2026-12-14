import { createClient, type Client, type Transport } from "@connectrpc/connect";
import { ReturnsService } from "../models/proto/public/v1/returns_pb";
import {
  createBitsnapTransport,
  type BitsnapTransportConfig,
} from "../transport";

export type ReturnsClient = Client<typeof ReturnsService>;

/**
 * Creates a typed ConnectRPC client for `ReturnsService` using either an
 * existing `Transport` or transport config options.
 */
export function createReturnsClient(
  transportOrConfig?: Transport | BitsnapTransportConfig,
): ReturnsClient {
  const transport: Transport =
    transportOrConfig != null &&
    "unary" in transportOrConfig &&
    typeof transportOrConfig.unary === "function"
      ? (transportOrConfig as Transport)
      : createBitsnapTransport(
          transportOrConfig as BitsnapTransportConfig | undefined,
        );
  return createClient(ReturnsService, transport);
}
