/**
 * Hand-written zero-zod validators for untrusted cart inputs (`localStorage`,
 * `/countries` responses, `buyProduct`, and `ADD_TO_CART` payloads).
 */

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

type Obj = Record<string, unknown>;

const fail = (path: string, expected: string): never => {
  throw new InvalidInputError(`${path}: expected ${expected}`);
};

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPlainObject = (value: unknown): value is Obj => {
  if (!isObject(value)) return false;
  const constructor = (value as { constructor?: { prototype?: unknown } })
    .constructor;
  if (constructor === undefined) return true;
  const prototype = constructor.prototype;
  return (
    isObject(prototype) &&
    Object.prototype.hasOwnProperty.call(prototype, "isPrototypeOf")
  );
};

const object = (value: unknown, path: string): Obj =>
  isObject(value) ? value : fail(path, "an object");

const string = (value: unknown, path: string): string =>
  typeof value === "string" ? value : fail(path, "a string");

const boolean = (value: unknown, path: string): boolean =>
  typeof value === "boolean" ? value : fail(path, "a boolean");

const number = (value: unknown, path: string): number =>
  typeof value === "number" && Number.isFinite(value)
    ? value
    : fail(path, "a number");

const nonNegativeInteger = (value: unknown, path: string): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fail(path, "a non-negative integer");

function readArray<T>(
  value: unknown,
  path: string,
  read: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value)) return fail(path, "an array");
  const out: T[] = [];
  for (let index = 0; index < value.length; index++) {
    out.push(read(value[index], `${path}[${index}]`));
  }
  return out;
}

function optional<T>(
  source: Obj,
  key: string,
  read: (value: unknown, path: string) => T,
  path: string,
  into: Obj,
): void {
  if (!(key in source)) return;
  const value = source[key];
  into[key] = value === undefined ? undefined : read(value, `${path}.${key}`);
}

function metadataRecord(
  value: unknown,
  path: string,
): Record<string, string | undefined> {
  if (!isPlainObject(value)) return fail(path, "an object of strings");
  const out: Record<string, string | undefined> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return fail(path, "an object with string keys");
    if (key === "__proto__") continue;
    const item = value[key];
    out[key] = item === undefined ? undefined : string(item, `${path}.${key}`);
  }
  return out;
}

// --------------------------------------------------------------- buyProduct

export type BuyProductArgs = {
  productID: string;
  email?: string | undefined;
  name?: string | undefined;
  country?: string | undefined;
  marketingAgreement?: boolean | undefined;
  locale?: string | undefined;
};

export function parseBuyProductArgs(args: unknown): BuyProductArgs {
  const path = "buyProduct";
  const source = object(args, path);
  const out: Obj = { productID: string(source.productID, `${path}.productID`) };
  optional(source, "email", string, path, out);
  optional(source, "name", string, path, out);
  optional(source, "country", string, path, out);
  optional(source, "marketingAgreement", boolean, path, out);
  optional(source, "locale", string, path, out);
  return out as BuyProductArgs;
}

// --------------------------------------------------------------- add to cart

export type AddToCartEvent = {
  id: string;
  isSubscription: boolean;
  quantity: number;
  metadata?: Record<string, string | undefined> | undefined;
  url?: string | undefined;
};

export function parseAddToCartPayload(payload: unknown): AddToCartEvent {
  const path = "addToCart";
  const source = object(payload, path);
  const out: Obj = {
    id: string(source.id, `${path}.id`),
    isSubscription:
      source.isSubscription === undefined
        ? false
        : boolean(source.isSubscription, `${path}.isSubscription`),
    quantity: number(source.quantity, `${path}.quantity`),
  };
  optional(source, "metadata", metadataRecord, path, out);
  optional(source, "url", string, path, out);
  return out as AddToCartEvent;
}

// ---------------------------------------------------------------- countries

export type CountryOption = { name: string; code: string };

export function parseCountryList(value: unknown): CountryOption[] {
  return readArray(value, "countries", (item, path) => {
    const source = object(item, path);
    return {
      name: string(source.name, `${path}.name`),
      code: string(source.code, `${path}.code`),
    };
  });
}

// ------------------------------------------------------------ stored checkout

export type GooglePayConfig = {
  isAvailable: boolean;
  merchantId: string;
  merchantName: string;
  gateway: string;
  gatewayId: string;
  checkedAt?: number | undefined;
  checkedFor?: string | undefined;
};

export type CheckoutProduct = {
  id: string;
  productID: string;
  quantity: number;
  priceVersion?: string | undefined;
  amount?: number | undefined;
  metadata?: Record<string, string | undefined> | undefined;
  url?: string | undefined;
};

export type Checkout = {
  country?: string | undefined;
  couponCode?: string | undefined;
  selectedDeliveryMethod?: string | undefined;
  postalCode?: string | undefined;
  email?: string | undefined;
  products?: CheckoutProduct[] | undefined;
  googlePayConfig?: GooglePayConfig | undefined;
};

function storedProduct(value: unknown, path: string): CheckoutProduct {
  const source = object(value, path);
  const out: Obj = {
    id: string(source.id, `${path}.id`),
    productID: string(source.productID, `${path}.productID`),
    quantity: number(source.quantity, `${path}.quantity`),
  };
  optional(source, "priceVersion", string, path, out);
  optional(source, "amount", nonNegativeInteger, path, out);
  optional(source, "metadata", metadataRecord, path, out);
  optional(source, "url", string, path, out);
  return out as CheckoutProduct;
}

function storedGooglePayConfig(value: unknown, path: string): GooglePayConfig {
  const source = object(value, path);
  const out: Obj = {
    isAvailable: boolean(source.isAvailable, `${path}.isAvailable`),
    merchantId: string(source.merchantId, `${path}.merchantId`),
    merchantName: string(source.merchantName, `${path}.merchantName`),
    gateway: string(source.gateway, `${path}.gateway`),
    gatewayId: string(source.gatewayId, `${path}.gatewayId`),
  };
  for (const [key, read] of [
    ["checkedAt", number],
    ["checkedFor", string],
  ] as const) {
    if (!(key in source)) continue;
    try {
      const stamp = source[key];
      out[key] =
        stamp === undefined ? undefined : read(stamp, `${path}.${key}`);
    } catch {
      out[key] = undefined;
    }
  }
  return out as GooglePayConfig;
}

export function parseStoredCheckout(value: unknown): Checkout {
  const path = "checkout";
  const source = object(value, path);
  const out: Obj = {};
  optional(source, "country", string, path, out);
  optional(source, "couponCode", string, path, out);
  optional(source, "selectedDeliveryMethod", string, path, out);
  optional(source, "postalCode", string, path, out);
  optional(source, "email", string, path, out);
  optional(
    source,
    "products",
    (items, itemsPath) => readArray(items, itemsPath, storedProduct),
    path,
    out,
  );
  optional(source, "googlePayConfig", storedGooglePayConfig, path, out);
  return out as Checkout;
}
