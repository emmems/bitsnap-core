import type {
  ProductBadgeKey,
  ProductBadgeTone,
  PublicListBadge,
  PublicListProduct,
} from "../models/types";

export type { ProductBadgeKey, ProductBadgeTone, PublicListBadge };

const TONES: readonly string[] = ["neutral", "info", "new", "sale", "warning"];

export function sanitizeBadges(value: unknown): PublicListBadge[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const badges: PublicListBadge[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry == null) {
      continue;
    }
    const { key, label, tone, kind } = entry as Record<string, unknown>;
    if (typeof key !== "string" || key === "" || typeof label !== "string") {
      continue;
    }
    const text = label.trim();
    if (text === "") {
      continue;
    }
    badges.push({
      key,
      label: text,
      tone: TONES.includes(tone as string)
        ? (tone as ProductBadgeTone)
        : "neutral",
      kind: typeof kind === "string" && kind !== "" ? kind : "auto",
    });
  }
  return badges.length > 0 ? badges : undefined;
}

export function discountPercent(price: number, compareAtPrice: number): number {
  return Math.floor(((compareAtPrice - price) * 100) / compareAtPrice);
}

export function cardBadges(
  product: Pick<PublicListProduct, "badges">,
  compareShown: boolean,
): PublicListBadge[] {
  const badges = sanitizeBadges(product.badges) ?? [];
  return compareShown ? badges : badges.filter((badge) => badge.key !== "sale");
}
