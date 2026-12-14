/**
 * Public TypeScript domain models for Bitsnap (zero-zod).
 */

export type BaselinkerFields = {
  storageID?: string;
};

export type Metadata = Record<string, unknown>;

export type ProductPricing = {
  regularPrice: number;
  effectivePrice: number;
  currency: string;
  discount?: {
    id: string;
    type: "FIXED" | "PERCENTAGE";
    value: number;
    status: "ACTIVE" | "SCHEDULED" | "EXPIRED" | "DISABLED";
    startsAt?: number;
    endsAt?: number;
  };
  referencePrice: {
    amount?: number;
    windowDays: 30;
    asOf: number;
    basis: "observed-history";
    historyAvailable: boolean;
  };
  priceVersion: string;
  nextPriceChangeAt?: number;
};

export type BillingPeriod =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "semi-annually"
  | "annually";

export type Recurring = {
  billingPeriod: BillingPeriod | (string & {});
  trialDays?: number;
  subscriptionSchedule?: number;
};

export type Variant = {
  id: string;
  name: string;
  price: number;
  currency: string;
  metadata?: Metadata;
  images: string[];
  availableQuantity?: number;
  isDeliverable?: boolean;
  estimatedDeliveryAt?: number;
  pricing?: ProductPricing;
};

export type Additional = {
  sku?: string;
  baselinkerFields?: BaselinkerFields;
  isPresale?: boolean;
  isTicket?: boolean;
  showProductInPublicList?: boolean;
};

export type PublicCategoryRef = {
  id: string;
  slug: string;
  name: string;
};

export const PRODUCT_SORT_KEYS = [
  "manual",
  "newest",
  "updated",
  "name_asc",
  "name_desc",
  "price_asc",
  "price_desc",
  "bestselling",
] as const;

export type ProductSortKey = (typeof PRODUCT_SORT_KEYS)[number];

export type PublicCategory = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  defaultSort: ProductSortKey;
  productCount: number;
  imageUrl: string | null;
  descriptionHtml: string | null;
};

export type PublicCategoryListResponse = {
  items: PublicCategory[];
};

export type Item = {
  id: string;
  ownerID?: string;
  name: string;
  description?: string | null;
  createdAt?: number;
  updatedAt?: number;
  price: number;
  currency: string;
  metadata?: Metadata;
  image_url: string;
  images: string[];
  isDeliverable?: boolean;
  availableQuantity?: number;
  additional?: Additional;
  variants?: Variant[];
  estimatedDeliveryAt?: number;
  pricing?: ProductPricing;
  categories?: PublicCategoryRef[];
};

export interface SingleProductVariant {
  id: string;
  name: string;
  price: number;
  pricing?: ProductPricing;
  currency: string;
  metadata?: unknown;
  images?: string[];
  availableQuantity?: number;
  isDeliverable?: boolean;
}

export interface SingleProduct {
  id: string;
  ownerID: string;
  name: string;
  baseName?: string;
  variantName?: string;
  description: string | null;
  price: number;
  pricing?: ProductPricing;
  currency: string;
  metadata: unknown;
  image_url: string | null;
  images?: string[];
  availableQuantity?: number;
  isDeliverable?: boolean;
  tax?: number;
  variants?: SingleProductVariant[];
  additional?: {
    sku?: string;
    baselinkerFields?: {
      storageID?: string;
    };
    isTicket?: boolean;
    showProductInPublicList?: boolean;
  };
  isPublished?: boolean;
  priceType?: string;
  recurring?: Recurring;
  createdAt?: number | null;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export type PublicListProductImage = {
  url: string;
  thumbnailUrl: string | null;
};

export type PublicListProductRating = {
  average: number;
  count: number;
};

export const PRODUCT_BADGE_TONES = [
  "neutral",
  "info",
  "new",
  "sale",
  "warning",
] as const;

export type ProductBadgeTone = (typeof PRODUCT_BADGE_TONES)[number];

export type ProductBadgeKey =
  | "sale"
  | "sold_out"
  | "coming_soon"
  | "last_pieces"
  | "new";

export type PublicListBadge = {
  key: ProductBadgeKey | (string & {});
  label: string;
  tone: ProductBadgeTone;
  kind: "auto" | "manual" | (string & {});
};

export type PublicListProduct = {
  id: string;
  cartItemId?: string;
  uniqueSlug: string;
  name: string;
  shortDescription: string | null;
  image: PublicListProductImage | null;
  price: number;
  currency: string;
  compareAtPrice: number | null;
  priceFrom: boolean;
  variantCount: number;
  isRecurring: boolean;
  available: boolean;
  addToCart: boolean;
  has3d?: boolean;
  quoteOnly?: boolean;
  quoteShowsPrice?: boolean;
  rating?: PublicListProductRating;
  categories?: PublicCategoryRef[];
  badges?: PublicListBadge[];
};

export type ProductListResponse = {
  items: PublicListProduct[];
  totalCount: number;
};

export type LinkAddress = {
  name?: string | undefined;
  line1?: string | undefined;
  line2?: string | undefined;
  city?: string | undefined;
  zipCode?: string | undefined;
  country?: string | undefined;
};

export type LinkBillingAddress = {
  nip?: string | undefined;
  name?: string | undefined;
  line1?: string | undefined;
  line2?: string | undefined;
  city?: string | undefined;
  zipCode?: string | undefined;
};

export type CheckoutAgreement = {
  id?: string | undefined;
  name: string;
  description?: string | undefined;
  required: boolean;
  answer?: boolean | undefined;
};

export type LinkRequest = {
  locale?: string | undefined;
  askForAddress?: boolean | undefined;
  askForPhone?: boolean | undefined;
  askForNote?: boolean | undefined;
  askForNip?: boolean | undefined;
  delivery?:
    | {
        name: string;
        desc?: string | undefined;
        min: number;
        max: number;
        price: number;
      }[]
    | undefined;
  deliveryMethod?: string | undefined;
  details?:
    | {
        email?: string | undefined;
        name?: string | undefined;
        lastName?: string | undefined;
        phone?: string | undefined;
        address?: LinkAddress | undefined;
        billingAddress?: LinkBillingAddress | undefined;
      }
    | undefined;
  countries?: string[] | undefined;
  items: {
    id: string;
    quantity: number;
    priceVersion?: string | undefined;
    amount?: number | undefined;
    name?: string | undefined;
    description?: string | undefined;
    imageURL?: string | undefined;
    price?: number | undefined;
    currency?: string | undefined;
    recurring?:
      | {
          billingPeriod: BillingPeriod | (string & {});
          trialDays?: number | undefined;
          subscriptionSchedule?: number | undefined;
        }
      | undefined;
  }[];
  metadata?: Record<string, string> | undefined;
  additionalAgreements?: CheckoutAgreement[] | undefined;
  blikCode?: string | undefined;
  paymentMethod?: "online" | "manual" | "cod" | undefined;
  couponCode?: string | undefined;
  redirect?:
    | {
        successURL?: string | undefined;
        cancelURL?: string | undefined;
      }
    | undefined;
};
