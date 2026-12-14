import { withClientParam } from "../client-header";
import { normalizeHost, type FetchLike } from "../config";

export type ShopTestimonialProduct = {
  productId: string;
  productName: string;
  productImageUrl?: string;
};

export type ShopTestimonialReply = {
  message: string;
  authorName: string;
  createdAt: string;
  updatedAt?: string;
};

export type ShopTestimonial = {
  id: string;
  customerName: string;
  isAnonymous: boolean;
  photoUrl?: string;
  images: string[];
  rating: number;
  message: string;
  createdAt: string;
  verifiedPurchase: boolean;
  reviewedProducts: ShopTestimonialProduct[];
  reply?: ShopTestimonialReply;
};

export type ShopTestimonialsSummary = {
  count: number;
  averageRating?: number;
  countsByRating: { rating: number; count: number }[];
};

export type ShopTestimonialsResponse = {
  testimonials: ShopTestimonial[];
  totalCount: number;
  summary: ShopTestimonialsSummary;
};

export type ShopTestimonialsQuery = {
  projectID: string;
  host: string;
  limit: number;
  offset: number;
  productID?: string;
  rating?: number;
};

export const DEFAULT_TESTIMONIALS_PAGE_SIZE = 6;
export const MAX_TESTIMONIALS_PAGE_SIZE = 100;

export class ShopTestimonialsError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly retryAfter: number | undefined;

  constructor(
    message: string,
    status?: number,
    code?: string,
    retryAfter?: number,
  ) {
    super(message);
    this.name = "ShopTestimonialsError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function clampTestimonialsPageSize(limit?: number): number {
  if (limit == null || !Number.isFinite(limit)) {
    return DEFAULT_TESTIMONIALS_PAGE_SIZE;
  }
  return Math.min(MAX_TESTIMONIALS_PAGE_SIZE, Math.max(1, Math.floor(limit)));
}

export function normalizeRatingFilter(rating: unknown): number | undefined {
  return typeof rating === "number" &&
    Number.isInteger(rating) &&
    rating >= 1 &&
    rating <= 5
    ? rating
    : undefined;
}

export function normalizeProductFilter(productID: unknown): string | undefined {
  if (typeof productID !== "string") {
    return undefined;
  }
  const trimmed = productID.trim();
  return trimmed.length > 0 && trimmed.length <= 200 ? trimmed : undefined;
}

export function buildShopTestimonialsURL(query: ShopTestimonialsQuery): string {
  const params = new URLSearchParams();
  params.set("limit", String(clampTestimonialsPageSize(query.limit)));
  params.set("offset", String(Math.max(0, Math.floor(query.offset) || 0)));
  const rating = normalizeRatingFilter(query.rating);
  if (rating != null) {
    params.set("rating", String(rating));
  }
  const product = normalizeProductFilter(query.productID);
  if (product != null) {
    params.set("product", product);
  }
  return `${normalizeHost(query.host)}/api/integrations/${encodeURIComponent(
    query.projectID,
  )}/public-commerce/testimonials?${params.toString()}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value != null && !Array.isArray(value);

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

const optionalText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

function imageUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:"
      ? value.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function sanitizeProduct(value: unknown): ShopTestimonialProduct | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const productId = text(value.productId);
  const productName = text(value.productName);
  if (productId === "" && productName === "") {
    return undefined;
  }
  const image = imageUrl(value.productImageUrl);
  return image == null
    ? { productId, productName }
    : { productId, productName, productImageUrl: image };
}

function sanitizeReply(value: unknown): ShopTestimonialReply | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const message = text(value.message);
  if (message.trim() === "") {
    return undefined;
  }
  const reply: ShopTestimonialReply = {
    message,
    authorName: text(value.authorName),
    createdAt: text(value.createdAt),
  };
  const updatedAt = optionalText(value.updatedAt);
  if (updatedAt != null) {
    reply.updatedAt = updatedAt;
  }
  return reply;
}

export function sanitizeShopTestimonial(
  value: unknown,
): ShopTestimonial | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = typeof value.id === "number" ? String(value.id) : text(value.id);
  if (id === "") {
    return undefined;
  }
  const isAnonymous = value.isAnonymous === true;
  const rawRating =
    typeof value.rating === "number" && Number.isFinite(value.rating)
      ? value.rating
      : 0;
  const rating = rawRating >= 1 && rawRating <= 5 ? Math.round(rawRating) : 0;
  const images = Array.isArray(value.images)
    ? value.images.map(imageUrl).filter((url): url is string => url != null)
    : [];
  const reviewedProducts = Array.isArray(value.reviewedProducts)
    ? value.reviewedProducts
        .map(sanitizeProduct)
        .filter((product): product is ShopTestimonialProduct => product != null)
    : [];
  const testimonial: ShopTestimonial = {
    id,
    customerName: isAnonymous ? "" : text(value.customerName),
    isAnonymous,
    images,
    rating,
    message: text(value.message),
    createdAt: text(value.createdAt),
    verifiedPurchase: value.verifiedPurchase === true,
    reviewedProducts,
  };
  const photo = isAnonymous ? undefined : imageUrl(value.photoUrl);
  if (photo != null) {
    testimonial.photoUrl = photo;
  }
  const reply = sanitizeReply(value.reply);
  if (reply != null) {
    testimonial.reply = reply;
  }
  return testimonial;
}

export function sanitizeShopTestimonialsResponse(
  value: unknown,
): ShopTestimonialsResponse | undefined {
  if (!isRecord(value) || !Array.isArray(value.testimonials)) {
    return undefined;
  }
  const testimonials = value.testimonials
    .map(sanitizeShopTestimonial)
    .filter((t): t is ShopTestimonial => t != null);
  const summaryRaw = isRecord(value.summary) ? value.summary : {};
  const totalCount = Math.max(count(value.totalCount), testimonials.length);
  const average = summaryRaw.averageRating;
  const summary: ShopTestimonialsSummary = {
    count: isRecord(value.summary) ? count(summaryRaw.count) : totalCount,
    countsByRating: Array.isArray(summaryRaw.countsByRating)
      ? summaryRaw.countsByRating
          .filter(isRecord)
          .map((entry) => ({
            rating: count(entry.rating),
            count: count(entry.count),
          }))
          .filter((entry) => entry.rating >= 1 && entry.rating <= 5)
      : [],
  };
  if (
    typeof average === "number" &&
    Number.isFinite(average) &&
    average > 0 &&
    average <= 5
  ) {
    summary.averageRating = average;
  }
  return { testimonials, totalCount, summary };
}

async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.error === "string") {
      return body.error;
    }
  } catch {
    // Non-JSON or empty error body.
  }
  return undefined;
}

function retryAfterSeconds(response: Response): number | undefined {
  const raw = response.headers.get("Retry-After");
  if (raw == null) {
    return undefined;
  }
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

export async function fetchShopTestimonials(
  query: ShopTestimonialsQuery,
  options?:
    | AbortSignal
    | { signal?: AbortSignal; fetch?: FetchLike; clientTag?: string },
): Promise<ShopTestimonialsResponse> {
  const opts =
    options instanceof AbortSignal ? { signal: options } : (options ?? {});
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const response = await fetchFn(
    withClientParam(buildShopTestimonialsURL(query), opts.clientTag),
    {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: opts.signal,
    },
  );

  if (!response.ok) {
    const code = await readErrorCode(response);
    throw new ShopTestimonialsError(
      `Could not load reviews (${response.status})`,
      response.status,
      code,
      retryAfterSeconds(response),
    );
  }

  const payload: unknown = await response.json();
  const data = sanitizeShopTestimonialsResponse(payload);
  if (data == null) {
    throw new ShopTestimonialsError("Unexpected reviews response");
  }
  return data;
}
