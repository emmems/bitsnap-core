import { withClientParam } from "../client-header";
import { DEFAULT_HOST, normalizeHost, type FetchLike } from "../config";
import {
  PRODUCT_SORT_KEYS,
  type ProductListResponse,
  type ProductSortKey,
  type PublicCategory,
  type PublicCategoryListResponse,
  type PublicCategoryRef,
  type PublicListProduct,
} from "../models/types";
import { sanitizeBadges } from "./badges";

export { PRODUCT_SORT_KEYS };
export type {
  ProductSortKey,
  PublicCategory,
  PublicCategoryRef,
  PublicListProduct,
};
export type ProductListData = ProductListResponse;
export type PublicCategoryList = PublicCategoryListResponse;

export type PublicCategoryInit = Omit<
  PublicCategory,
  "imageUrl" | "descriptionHtml"
> &
  Partial<Pick<PublicCategory, "imageUrl" | "descriptionHtml">>;

const SORT_KEY_SET: ReadonlySet<string> = new Set<string>(PRODUCT_SORT_KEYS);

export function isProductSortKey(value: unknown): value is ProductSortKey {
  return typeof value === "string" && SORT_KEY_SET.has(value);
}

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 48;
export const MAX_CATEGORY_SLUGS = 10;
export const MAX_CATEGORY_SLUG_LENGTH = 80;

// eslint-disable-next-line no-control-regex
const CATEGORY_CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

export type ProductListQuery = {
  projectID: string;
  host: string;
  locale?: string;
  search?: string;
  limit: number;
  offset: number;
  rating?: boolean;
  category?: string | readonly string[];
  sort?: ProductSortKey;
};

export type CategoriesQuery = {
  projectID: string;
  host?: string;
};

export class ProductListError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "ProductListError";
    this.status = status;
    this.code = code;
  }
}

export function clampPageSize(pageSize?: number): number {
  if (pageSize == null || !Number.isFinite(pageSize)) {
    return DEFAULT_PAGE_SIZE;
  }
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(pageSize)));
}

export function pageCountFor(totalCount: number, pageSize: number): number {
  return Math.max(1, Math.ceil(totalCount / pageSize));
}

export function parseCategorySlugs(
  category: string | readonly string[] | undefined,
): string[] {
  if (category == null) {
    return [];
  }
  const values = typeof category === "string" ? [category] : category;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") {
      continue;
    }
    for (const part of value.split(",")) {
      const slug = part.trim().toLowerCase();
      if (
        slug.length === 0 ||
        slug.length > MAX_CATEGORY_SLUG_LENGTH ||
        CATEGORY_CONTROL_CHARS.test(slug) ||
        seen.has(slug)
      ) {
        continue;
      }
      seen.add(slug);
      result.push(slug);
      if (result.length >= MAX_CATEGORY_SLUGS) {
        return result.sort();
      }
    }
  }
  return result.sort();
}

export function normalizeCategoryParam(
  category: string | readonly string[] | undefined,
): string | undefined {
  const slugs = parseCategorySlugs(category);
  return slugs.length > 0 ? slugs.join(",") : undefined;
}

export function normalizeSortParam(
  sort: string | undefined,
): ProductSortKey | undefined {
  if (typeof sort !== "string") {
    return undefined;
  }
  const trimmed = sort.trim();
  return isProductSortKey(trimmed) ? trimmed : undefined;
}

export function buildProductListURL(query: ProductListQuery): string {
  const params = new URLSearchParams();
  params.set("limit", String(query.limit));
  params.set("offset", String(query.offset));
  if (query.locale) {
    params.set("locale", query.locale);
  }
  const search = query.search?.trim();
  if (search) {
    params.set("search", search);
  }
  if (query.rating === true) {
    params.set("rating", "1");
  }
  const category = normalizeCategoryParam(query.category);
  if (category != null) {
    params.set("category", category);
  }
  const sort = normalizeSortParam(query.sort);
  if (sort != null) {
    params.set("sort", sort);
  }

  const host = normalizeHost(query.host);
  return `${host}/api/integrations/${encodeURIComponent(
    query.projectID,
  )}/public-commerce/product-list?${params.toString()}`;
}

export function buildCategoriesURL(query: CategoriesQuery): string {
  const host = normalizeHost(query.host ?? DEFAULT_HOST);
  return `${host}/api/integrations/${encodeURIComponent(
    query.projectID,
  )}/public-commerce/categories`;
}

export function sanitizeCategoryRefs(
  value: unknown,
): PublicCategoryRef[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const valid: PublicCategoryRef[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry == null) {
      continue;
    }
    const { id, slug, name } = entry as Record<string, unknown>;
    if (
      typeof id === "string" &&
      id.length > 0 &&
      typeof slug === "string" &&
      slug.length > 0 &&
      typeof name === "string" &&
      name.length > 0
    ) {
      valid.push({ id, slug, name });
    }
  }
  return valid.length > 0 ? valid : undefined;
}

function sanitizeProductItem(item: PublicListProduct): PublicListProduct {
  if (typeof item !== "object" || item == null) {
    return item;
  }
  const raw = item as Record<string, unknown>;
  const copy: Record<string, unknown> = { ...raw };
  for (const [field, sanitize] of [
    ["categories", sanitizeCategoryRefs],
    ["badges", sanitizeBadges],
  ] as const) {
    if (!(field in raw)) {
      continue;
    }
    const value = sanitize(raw[field]);
    if (value != null) {
      copy[field] = value;
    } else {
      delete copy[field];
    }
  }
  return copy as PublicListProduct;
}

export function httpsUrlOrNull(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function sanitizeCategoryList(
  value: unknown,
): PublicCategoryList | undefined {
  if (
    typeof value !== "object" ||
    value == null ||
    !Array.isArray((value as { items?: unknown }).items)
  ) {
    return undefined;
  }
  const items: PublicCategory[] = [];
  for (const entry of (value as { items: unknown[] }).items) {
    if (typeof entry !== "object" || entry == null) {
      continue;
    }
    const raw = entry as Record<string, unknown>;
    if (
      typeof raw.id !== "string" ||
      raw.id.length === 0 ||
      typeof raw.slug !== "string" ||
      raw.slug.length === 0 ||
      typeof raw.name !== "string" ||
      raw.name.length === 0
    ) {
      continue;
    }
    const description =
      typeof raw.description === "string" ? raw.description : null;
    const defaultSort = isProductSortKey(raw.defaultSort)
      ? raw.defaultSort
      : "newest";
    const productCount =
      typeof raw.productCount === "number" &&
      Number.isFinite(raw.productCount) &&
      raw.productCount >= 0
        ? Math.floor(raw.productCount)
        : 0;
    items.push({
      id: raw.id,
      slug: raw.slug,
      name: raw.name,
      description,
      defaultSort,
      productCount,
      imageUrl: httpsUrlOrNull(raw.imageUrl),
      descriptionHtml:
        typeof raw.descriptionHtml === "string" ? raw.descriptionHtml : null,
    });
  }
  return { items };
}

function isProductListData(value: unknown): value is ProductListData {
  return (
    typeof value === "object" &&
    value != null &&
    Array.isArray((value as ProductListData).items) &&
    typeof (value as ProductListData).totalCount === "number"
  );
}

async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body != null &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Non-JSON or empty error body.
  }
  return undefined;
}

export type CatalogFetchOptions = {
  signal?: AbortSignal;
  fetch?: FetchLike;
  clientTag?: string;
};

export async function fetchProductList(
  query: ProductListQuery,
  options?: AbortSignal | CatalogFetchOptions,
): Promise<ProductListData> {
  const opts: CatalogFetchOptions =
    options instanceof AbortSignal ? { signal: options } : (options ?? {});
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const response = await fetchFn(
    withClientParam(buildProductListURL(query), opts.clientTag),
    {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: opts.signal,
    },
  );

  if (!response.ok) {
    const code = await readErrorCode(response);
    throw new ProductListError(
      `Could not load products (${response.status})`,
      response.status,
      code,
    );
  }

  const payload: unknown = await response.json();
  if (!isProductListData(payload)) {
    throw new ProductListError("Unexpected product list response");
  }

  const needsSanitizing = payload.items.some(
    (item) =>
      typeof item === "object" &&
      item != null &&
      ("categories" in item || "badges" in item),
  );
  if (!needsSanitizing) {
    return payload;
  }

  return {
    ...payload,
    items: payload.items.map(sanitizeProductItem),
  };
}

export async function fetchCategories(
  query: CategoriesQuery,
  options?: AbortSignal | CatalogFetchOptions,
): Promise<PublicCategoryList> {
  const opts: CatalogFetchOptions =
    options instanceof AbortSignal ? { signal: options } : (options ?? {});
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const response = await fetchFn(
    withClientParam(buildCategoriesURL(query), opts.clientTag),
    {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: opts.signal,
    },
  );

  if (!response.ok) {
    const code = await readErrorCode(response);
    throw new ProductListError(
      `Could not load categories (${response.status})`,
      response.status,
      code,
    );
  }

  const payload: unknown = await response.json();
  const sanitized = sanitizeCategoryList(payload);
  if (sanitized == null) {
    throw new ProductListError("Unexpected categories response");
  }

  return sanitized;
}
