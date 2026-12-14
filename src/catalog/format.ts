import { DEFAULT_LOCALE } from "../config";
import type { PublicListProduct } from "../models/types";

function createFormatter(
  locale: string,
  currency: string,
): Intl.NumberFormat | undefined {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
    });
  } catch {
    return undefined;
  }
}

export function formatProductPrice(
  amount: number,
  currency: string,
  locale: string = DEFAULT_LOCALE,
): string {
  const value = amount / 100;
  const formatter =
    createFormatter(locale, currency) ??
    createFormatter(DEFAULT_LOCALE, currency);

  return formatter != null
    ? formatter.format(value)
    : `${value.toFixed(2)} ${currency}`;
}

export type ProductCardPrice =
  | { kind: "quote" }
  | {
      kind: "price";
      price: string;
      from: boolean;
      compareAtPrice: string | null;
    };

export function productCardPrice(
  product: Pick<
    PublicListProduct,
    | "price"
    | "currency"
    | "compareAtPrice"
    | "priceFrom"
    | "quoteOnly"
    | "quoteShowsPrice"
  >,
  locale: string = DEFAULT_LOCALE,
): ProductCardPrice {
  const quoteOnly = product.quoteOnly === true;
  if (quoteOnly && product.quoteShowsPrice !== true) {
    return { kind: "quote" };
  }
  return {
    kind: "price",
    price: formatProductPrice(product.price, product.currency, locale),
    from: product.priceFrom,
    compareAtPrice:
      !quoteOnly &&
      product.compareAtPrice != null &&
      product.compareAtPrice > product.price
        ? formatProductPrice(product.compareAtPrice, product.currency, locale)
        : null,
  };
}
