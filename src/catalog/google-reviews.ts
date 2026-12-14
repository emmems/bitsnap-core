import { withClientParam } from "../client-header";
import { normalizeHost, type FetchLike } from "../config";

export type GoogleReviewReply = {
  comment: string;
  updateTime: string;
};

export type GoogleReview = {
  reviewID: string;
  authorName: string;
  authorPhotoUrl: string | null;
  isAnonymous: boolean;
  starRating: number;
  comment: string;
  createTime: string;
  updateTime: string;
  reply: GoogleReviewReply | null;
};

export type GoogleReviewsData = {
  locationTitle: string;
  mapsUri: string | null;
  averageRating: number | null;
  totalReviewCount: number | null;
  fetchedAt: string;
  reviews: GoogleReview[];
};

export type GoogleReviewsResponse = {
  googleReviews: GoogleReviewsData | null;
};

export type GoogleReviewsQuery = {
  projectID: string;
  host: string;
  limit?: number;
};

export const DEFAULT_GOOGLE_REVIEWS_LIMIT = 10;
export const MAX_GOOGLE_REVIEWS_LIMIT = 50;

export class GoogleReviewsError extends Error {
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
    this.name = "GoogleReviewsError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function clampGoogleReviewsLimit(limit?: number): number {
  if (limit == null || !Number.isFinite(limit)) {
    return DEFAULT_GOOGLE_REVIEWS_LIMIT;
  }
  return Math.min(MAX_GOOGLE_REVIEWS_LIMIT, Math.max(1, Math.floor(limit)));
}

export function buildGoogleReviewsURL(query: GoogleReviewsQuery): string {
  const params = new URLSearchParams();
  params.set("limit", String(clampGoogleReviewsLimit(query.limit)));
  return `${normalizeHost(query.host)}/api/integrations/${encodeURIComponent(
    query.projectID,
  )}/public-commerce/google-reviews?${params.toString()}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value != null && !Array.isArray(value);

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    return new URL(value.trim()).protocol === "https:" ? value.trim() : null;
  } catch {
    return null;
  }
}

function sanitizeReply(value: unknown): GoogleReviewReply | null {
  if (!isRecord(value)) {
    return null;
  }
  const comment = text(value.comment);
  return comment.trim() === ""
    ? null
    : { comment, updateTime: text(value.updateTime) };
}

export function sanitizeGoogleReview(
  value: unknown,
): GoogleReview | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const reviewID = text(value.reviewID);
  if (reviewID === "") {
    return undefined;
  }
  const isAnonymous = value.isAnonymous === true;
  const raw =
    typeof value.starRating === "number" && Number.isFinite(value.starRating)
      ? value.starRating
      : 0;
  return {
    reviewID,
    authorName: isAnonymous ? "" : text(value.authorName),
    authorPhotoUrl: isAnonymous ? null : httpsUrl(value.authorPhotoUrl),
    isAnonymous,
    starRating: raw >= 1 && raw <= 5 ? Math.round(raw) : 0,
    comment: text(value.comment),
    createTime: text(value.createTime),
    updateTime: text(value.updateTime),
    reply: sanitizeReply(value.reply),
  };
}

export function sanitizeGoogleReviews(
  value: unknown,
): GoogleReviewsData | null {
  if (!isRecord(value) || !Array.isArray(value.reviews)) {
    return null;
  }
  const average = value.averageRating;
  const total = value.totalReviewCount;
  return {
    locationTitle: text(value.locationTitle),
    mapsUri: httpsUrl(value.mapsUri),
    averageRating:
      typeof average === "number" &&
      Number.isFinite(average) &&
      average > 0 &&
      average <= 5
        ? average
        : null,
    totalReviewCount:
      typeof total === "number" && Number.isFinite(total) && total >= 0
        ? Math.floor(total)
        : null,
    fetchedAt: text(value.fetchedAt),
    reviews: value.reviews
      .map(sanitizeGoogleReview)
      .filter((review): review is GoogleReview => review != null),
  };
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

export async function fetchGoogleReviews(
  query: GoogleReviewsQuery,
  options?:
    | AbortSignal
    | { signal?: AbortSignal; fetch?: FetchLike; clientTag?: string },
): Promise<GoogleReviewsData | null> {
  const opts =
    options instanceof AbortSignal ? { signal: options } : (options ?? {});
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const response = await fetchFn(
    withClientParam(buildGoogleReviewsURL(query), opts.clientTag),
    {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: opts.signal,
    },
  );

  if (!response.ok) {
    const code = await readErrorCode(response);
    throw new GoogleReviewsError(
      `Could not load Google reviews (${response.status})`,
      response.status,
      code,
      retryAfterSeconds(response),
    );
  }

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !("googleReviews" in payload)) {
    throw new GoogleReviewsError("Unexpected Google reviews response");
  }
  return sanitizeGoogleReviews(payload.googleReviews);
}
