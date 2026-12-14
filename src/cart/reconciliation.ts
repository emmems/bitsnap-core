import type { StorageAdapter } from "../config";

export const PENDING_ORDER_KEY = "bitsnap-pending-order";
export const PENDING_ORDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const PENDING_ORDER_MIN_ASK_INTERVAL_MS = 60 * 1000;

export type PendingOrderLine = { id: string; quantity: number };

export type PendingOrder = {
  orderId: string;
  projectId: string;
  cartProjectId?: string;
  lines: PendingOrderLine[];
  ts: number;
};

export type OrderStatus =
  | "created"
  | "placed"
  | "paid"
  | "canceled"
  | "unknown";

export type PendingOrderOutcome =
  | "none"
  | "paid"
  | "canceled"
  | "expired"
  | "pending";

export type PendingOrderStorage = StorageAdapter;

export function subtractOrderLines<T extends { id: string; quantity: number }>(
  cart: T[],
  lines: PendingOrderLine[],
): T[] {
  const ordered = new Map<string, number>();
  for (const line of lines) {
    if (line.quantity <= 0) continue;
    ordered.set(line.id, (ordered.get(line.id) ?? 0) + line.quantity);
  }
  const rest: T[] = [];
  for (const item of cart) {
    const remaining = ordered.get(item.id) ?? 0;
    if (remaining <= 0) {
      rest.push(item);
    } else if (item.quantity > remaining) {
      rest.push({ ...item, quantity: item.quantity - remaining });
      ordered.set(item.id, 0);
    } else {
      ordered.set(item.id, remaining - item.quantity);
    }
  }
  return rest;
}

export function throttleOrderStatus(
  fetchStatus: (order: PendingOrder) => Promise<OrderStatus>,
  now: () => number = Date.now,
  minIntervalMs: number = PENDING_ORDER_MIN_ASK_INTERVAL_MS,
): (order: PendingOrder) => Promise<OrderStatus> {
  let last: { key: string; at: number } | undefined;
  return (order) => {
    const key = `${order.orderId}:${order.ts}`;
    const at = now();
    if (last?.key === key && at - last.at < minIntervalMs) {
      return Promise.reject(
        new Error("pending order was asked about recently"),
      );
    }
    last = { key, at };
    return fetchStatus(order);
  };
}

export function parseOrderFromPaymentUrl(
  url: string | undefined,
): { orderId: string; projectId: string } | undefined {
  if (url == null || url.length === 0) {
    return undefined;
  }
  try {
    const path = new URL(url, "https://bitsnap.invalid").pathname;
    const match = /\/payment\/common\/([^/]+)\/([^/]+)\/?$/.exec(path);
    if (match == null) {
      return undefined;
    }
    return {
      projectId: decodeURIComponent(match[1]),
      orderId: decodeURIComponent(match[2]),
    };
  } catch {
    return undefined;
  }
}

export function isManualPaymentUrl(url: string | undefined): boolean {
  if (url == null || url.length === 0) {
    return false;
  }
  try {
    const path = new URL(url, "https://bitsnap.invalid").pathname;
    return /\/payment\/manualPayment\/[^/]+\/[^/]+\/?$/.test(path);
  } catch {
    return false;
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return value != null && value.length > 0 ? value : undefined;
}

export function resolvePendingOrder(
  response: { url: string; orderId?: string; projectId?: string },
  now: number = Date.now(),
  cart: { cartProjectId?: string; lines?: PendingOrderLine[] } = {},
): PendingOrder | undefined {
  if (isManualPaymentUrl(response.url)) {
    return undefined;
  }
  const fromUrl = parseOrderFromPaymentUrl(response.url);
  const orderId = nonEmpty(response.orderId) ?? fromUrl?.orderId;
  const projectId = nonEmpty(response.projectId) ?? fromUrl?.projectId;
  if (orderId == null || projectId == null) {
    return undefined;
  }
  return {
    orderId,
    projectId,
    ...(cart.cartProjectId != null
      ? { cartProjectId: cart.cartProjectId }
      : {}),
    lines: cart.lines ?? [],
    ts: now,
  };
}

function defaultStorage(): PendingOrderStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function savePendingOrder(
  order: PendingOrder,
  storage: PendingOrderStorage | null | undefined = defaultStorage(),
  storageKey: string = PENDING_ORDER_KEY,
): boolean {
  if (storage == null) {
    return false;
  }
  try {
    storage.setItem(storageKey, JSON.stringify(order));
    return true;
  } catch {
    return false;
  }
}

export function rememberPendingOrder(
  response: { url: string; orderId?: string; projectId?: string },
  options: {
    storage?: PendingOrderStorage | null;
    storageKey?: string;
    cartProjectId?: string;
    lines?: PendingOrderLine[];
    now?: number;
  } = {},
): boolean {
  const order = resolvePendingOrder(response, options.now, options);
  return (
    order != null &&
    savePendingOrder(order, options.storage, options.storageKey)
  );
}

export function readPendingOrder(
  storage: PendingOrderStorage | null | undefined = defaultStorage(),
  storageKey: string = PENDING_ORDER_KEY,
): PendingOrder | undefined {
  if (storage == null) {
    return undefined;
  }
  try {
    const raw = storage.getItem(storageKey);
    if (raw == null) {
      return undefined;
    }
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === "object" &&
      value != null &&
      typeof (value as PendingOrder).orderId === "string" &&
      typeof (value as PendingOrder).projectId === "string" &&
      typeof (value as PendingOrder).ts === "number" &&
      (value as PendingOrder).orderId.length > 0
    ) {
      const { orderId, projectId, cartProjectId, ts, lines } =
        value as PendingOrder;
      return {
        orderId,
        projectId,
        ...(typeof cartProjectId === "string" ? { cartProjectId } : {}),
        lines: Array.isArray(lines)
          ? lines.filter(
              (line) =>
                typeof line?.id === "string" &&
                typeof line.quantity === "number",
            )
          : [],
        ts,
      };
    }
  } catch {
    // Broken value is dropped below.
  }
  clearPendingOrder(storage, storageKey);
  return undefined;
}

export function clearPendingOrder(
  storage: PendingOrderStorage | null | undefined = defaultStorage(),
  storageKey: string = PENDING_ORDER_KEY,
): void {
  try {
    storage?.removeItem(storageKey);
  } catch {
    // Storage is not available.
  }
}

function readUnknownStatus(unknown: unknown): string | undefined {
  if (!Array.isArray(unknown)) {
    return undefined;
  }
  for (const field of unknown as {
    no?: number;
    wireType?: number;
    data?: Uint8Array;
  }[]) {
    if (
      field?.no === 3 &&
      field.wireType === 2 &&
      field.data instanceof Uint8Array
    ) {
      let length = 0;
      let offset = 0;
      for (
        let shift = 0;
        offset < field.data.length && shift < 35;
        shift += 7
      ) {
        const byte = field.data[offset++];
        length |= (byte & 0x7f) << shift;
        if ((byte & 0x80) === 0) break;
      }
      if (offset + length !== field.data.length) {
        return undefined;
      }
      try {
        return new TextDecoder().decode(field.data.subarray(offset));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function orderStatusFromResponse(response: {
  details?: { status?: string; $unknown?: unknown };
}): OrderStatus {
  const status =
    response.details?.status ?? readUnknownStatus(response.details?.$unknown);
  return status === "created" ||
    status === "placed" ||
    status === "paid" ||
    status === "canceled"
    ? status
    : "unknown";
}

export async function reconcilePendingOrder(deps: {
  fetchStatus: (order: PendingOrder) => Promise<OrderStatus>;
  removeLines: (lines: PendingOrderLine[]) => Promise<unknown> | unknown;
  projectId?: string;
  storage?: PendingOrderStorage | null;
  storageKey?: string;
  now?: () => number;
}): Promise<PendingOrderOutcome> {
  const storage =
    deps.storage === undefined ? defaultStorage() : deps.storage;
  const storageKey = deps.storageKey ?? PENDING_ORDER_KEY;
  const order = readPendingOrder(storage, storageKey);
  if (order == null) {
    return "none";
  }

  const now = (deps.now ?? Date.now)();
  if (now - order.ts > PENDING_ORDER_MAX_AGE_MS) {
    clearPendingOrder(storage, storageKey);
    return "expired";
  }

  if (
    deps.projectId != null &&
    order.cartProjectId != null &&
    order.cartProjectId !== deps.projectId
  ) {
    return "pending";
  }

  let status: OrderStatus;
  try {
    status = await deps.fetchStatus(order);
  } catch {
    return "pending";
  }

  const current = readPendingOrder(storage, storageKey);
  if (current?.orderId !== order.orderId || current.ts !== order.ts) {
    return "pending";
  }

  if (status === "paid" || status === "placed") {
    try {
      await deps.removeLines(order.lines);
    } catch {
      return "pending";
    }
    clearPendingOrder(storage, storageKey);
    return "paid";
  }

  return "pending";
}
