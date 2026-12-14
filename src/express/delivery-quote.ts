import { createClient, type Transport } from "@connectrpc/connect";
import type { FetchLike as ConfigFetchLike } from "../config";
import { PublicApiService } from "../models/proto/public/v1/public_api_pb";
import { createBitsnapTransport } from "../transport";
import type { FetchLike as ExpressFetchLike } from "./client";
import type { ExpressCartUpload, ExpressDeliveryOption } from "./contracts";

type DeliveryQuoteFetch = ConfigFetchLike | ExpressFetchLike;

function adaptFetch(fetchFn: DeliveryQuoteFetch): ConfigFetchLike {
  return (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return (fetchFn as ExpressFetchLike)(url, init);
  };
}

export type ExpressDeliveryQuote = {
  delivery: ExpressDeliveryOption[];
  deliveryMethod?: string;
};

export type ExpressSelectionHints = {
  postalCode?: string;
  selectedDeliveryMethod?: string;
};

export interface DeliveryQuoteCache {
  key(
    host: string,
    projectID: string,
    upload: ExpressCartUpload,
    selection?: ExpressSelectionHints,
  ): string;
  read(
    host: string,
    projectID: string,
    upload: ExpressCartUpload,
    selection?: ExpressSelectionHints,
  ): ExpressDeliveryQuote | undefined;
  remember(
    host: string,
    projectID: string,
    upload: ExpressCartUpload,
    quote: ExpressDeliveryQuote,
    selection?: ExpressSelectionHints,
  ): void;
  clear(): void;
}

const QUOTE_TTL_MS = 5 * 60 * 1000;

export function deliveryQuoteKey(
  host: string,
  projectID: string,
  upload: ExpressCartUpload,
  selection?: ExpressSelectionHints,
): string {
  return [
    host,
    projectID,
    upload.items
      .map((item) => `${item.id}:${item.quantity}`)
      .sort()
      .join(","),
    (upload.countries ?? []).slice().sort().join(","),
    upload.couponCode ?? "",
    upload.deliveryMethod ?? "",
    selection?.postalCode ?? "",
  ].join("|");
}

export function createDeliveryQuoteCache(
  now: () => number = Date.now,
): DeliveryQuoteCache {
  const quotes = new Map<string, { quote: ExpressDeliveryQuote; at: number }>();

  return {
    key: deliveryQuoteKey,

    read(host, projectID, upload, selection) {
      const k = deliveryQuoteKey(host, projectID, upload, selection);
      const entry = quotes.get(k);
      if (entry == null) return undefined;
      if (now() - entry.at > QUOTE_TTL_MS) {
        quotes.delete(k);
        return undefined;
      }
      return entry.quote;
    },

    remember(host, projectID, upload, quote, selection) {
      quotes.set(deliveryQuoteKey(host, projectID, upload, selection), {
        quote,
        at: now(),
      });
    },

    clear() {
      quotes.clear();
    },
  };
}

export function withDeliveryQuote(
  upload: ExpressCartUpload,
  quote: ExpressDeliveryQuote | undefined,
): ExpressCartUpload {
  if (quote == null || quote.delivery.length === 0) {
    return upload;
  }
  return {
    ...upload,
    delivery:
      upload.delivery != null && upload.delivery.length > 0
        ? upload.delivery
        : quote.delivery,
    ...(upload.deliveryMethod == null && quote.deliveryMethod != null
      ? { deliveryMethod: quote.deliveryMethod }
      : {}),
  };
}

export async function loadDeliveryQuote(args: {
  host: string;
  projectID: string;
  upload: ExpressCartUpload;
  selection?: ExpressSelectionHints;
  transport?: Transport;
  fetch?: DeliveryQuoteFetch;
  clientTag?: string;
  cache?: DeliveryQuoteCache;
}): Promise<ExpressDeliveryQuote | undefined> {
  if (args.upload.items.length === 0) {
    return { delivery: [] };
  }
  const selection = args.selection ?? {};
  const transport =
    args.transport ??
    createBitsnapTransport({
      host: args.host,
      ...(args.fetch != null ? { fetch: adaptFetch(args.fetch) } : {}),
      ...(args.clientTag != null ? { clientTag: args.clientTag } : {}),
    });
  const client = createClient(PublicApiService, transport);
  try {
    const response = await client.getPreOrderDetails({
      projectId: args.projectID,
      items: args.upload.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
      })),
      ...(args.upload.countries?.[0] != null
        ? { countryCode: args.upload.countries[0] }
        : {}),
      ...(args.upload.couponCode != null
        ? { couponCode: args.upload.couponCode }
        : {}),
      ...(args.upload.deliveryMethod != null
        ? { selectedDeliveryMethod: args.upload.deliveryMethod }
        : selection.selectedDeliveryMethod != null
          ? { selectedDeliveryMethod: selection.selectedDeliveryMethod }
          : {}),
      ...(selection.postalCode != null ? { postCode: selection.postalCode } : {}),
    });
    const delivery = response.methods.map((method) => ({
      name: method.id,
      ...(method.description != null ? { desc: method.description } : {}),
      min: method.minDays ?? 1,
      max: method.maxDays ?? 14,
      price: method.amount / 100,
    }));
    const deliveryMethod =
      response.selectedDeliveryMethod ?? delivery[0]?.name ?? undefined;
    const quote: ExpressDeliveryQuote = {
      delivery,
      ...(deliveryMethod != null ? { deliveryMethod } : {}),
    };
    args.cache?.remember(
      args.host,
      args.projectID,
      args.upload,
      quote,
      selection,
    );
    return quote;
  } catch (error) {
    console.warn("cannot resolve the express delivery quote", error);
    return undefined;
  }
}

export type PreparedExpressUpload =
  | { ok: true; upload: ExpressCartUpload; quote: ExpressDeliveryQuote }
  | { ok: false; message: string };

export async function prepareExpressCartUpload(args: {
  host: string;
  projectID: string;
  upload: ExpressCartUpload;
  selection?: ExpressSelectionHints;
  transport?: Transport;
  fetch?: DeliveryQuoteFetch;
  clientTag?: string;
  cache?: DeliveryQuoteCache;
}): Promise<PreparedExpressUpload> {
  if (args.upload.delivery != null && args.upload.delivery.length > 0) {
    return {
      ok: true,
      upload: args.upload,
      quote: {
        delivery: args.upload.delivery,
        ...(args.upload.deliveryMethod != null
          ? { deliveryMethod: args.upload.deliveryMethod }
          : {}),
      },
    };
  }
  const cached = args.cache?.read(
    args.host,
    args.projectID,
    args.upload,
    args.selection,
  );
  if (cached != null) {
    return {
      ok: true,
      upload: withDeliveryQuote(args.upload, cached),
      quote: cached,
    };
  }
  const quote = await loadDeliveryQuote(args);
  if (quote == null) {
    return {
      ok: false,
      message:
        "The delivery quote for this cart is not available. Use the regular checkout.",
    };
  }
  return { ok: true, upload: withDeliveryQuote(args.upload, quote), quote };
}
