import type { ResolvedBitsnapConfig } from "../config";
import type { ProductSortKey } from "../models/types";
import {
  buildCategoriesURL,
  buildProductListURL,
  clampPageSize,
  fetchCategories,
  fetchProductList,
  type ProductListData,
  type PublicCategoryList,
} from "./fetch";
import {
  buildGoogleReviewsURL,
  fetchGoogleReviews,
  type GoogleReviewsData,
} from "./google-reviews";
import {
  buildShopTestimonialsURL,
  clampTestimonialsPageSize,
  fetchShopTestimonials,
  type ShopTestimonialsResponse,
} from "./testimonials";

export interface ListProductsParams {
  locale?: string;
  search?: string;
  limit?: number;
  offset?: number;
  rating?: boolean;
  category?: string | readonly string[];
  sort?: ProductSortKey;
  signal?: AbortSignal;
}

export interface ListTestimonialsParams {
  limit?: number;
  offset?: number;
  productID?: string;
  rating?: number;
  signal?: AbortSignal;
}

export interface CatalogClient {
  listProducts(params?: ListProductsParams): Promise<ProductListData>;
  listCategories(signal?: AbortSignal): Promise<PublicCategoryList>;
  getTestimonials(
    params?: ListTestimonialsParams,
  ): Promise<ShopTestimonialsResponse>;
  getGoogleReviews(options?: {
    limit?: number;
    signal?: AbortSignal;
  }): Promise<GoogleReviewsData | null>;
  /** Clears any cached hydration data. */
  clearCache(): void;
}

/**
 * Per-instance catalog client with in-flight request deduplication.
 * Requests with identical URLs (and no custom AbortSignal) share one network call.
 */
export function createCatalogClient(
  config: ResolvedBitsnapConfig,
): CatalogClient {
  const inflight = new Map<string, Promise<unknown>>();

  function dedupe<T>(
    key: string,
    signal: AbortSignal | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (signal != null) {
      return fn();
    }
    const existing = inflight.get(key) as Promise<T> | undefined;
    if (existing != null) {
      return existing;
    }
    const promise = fn().finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, promise);
    return promise;
  }

  return {
    listProducts(params = {}) {
      const query = {
        projectID: config.projectId,
        host: config.host,
        locale: params.locale ?? config.locale,
        search: params.search,
        limit: clampPageSize(params.limit),
        offset: Math.max(0, Math.floor(params.offset ?? 0)),
        rating: params.rating,
        category: params.category,
        sort: params.sort,
      };
      const key = `products:${buildProductListURL(query)}`;
      return dedupe(key, params.signal, () =>
        fetchProductList(query, {
          signal: params.signal,
          fetch: config.fetch,
          clientTag: config.clientTag,
        }),
      );
    },

    listCategories(signal) {
      const query = { projectID: config.projectId, host: config.host };
      const key = `categories:${buildCategoriesURL(query)}`;
      return dedupe(key, signal, () =>
        fetchCategories(query, {
          signal,
          fetch: config.fetch,
          clientTag: config.clientTag,
        }),
      );
    },

    getTestimonials(params = {}) {
      const query = {
        projectID: config.projectId,
        host: config.host,
        limit: clampTestimonialsPageSize(params.limit),
        offset: Math.max(0, Math.floor(params.offset ?? 0)),
        productID: params.productID,
        rating: params.rating,
      };
      const key = `testimonials:${buildShopTestimonialsURL(query)}`;
      return dedupe(key, params.signal, () =>
        fetchShopTestimonials(query, {
          signal: params.signal,
          fetch: config.fetch,
          clientTag: config.clientTag,
        }),
      );
    },

    getGoogleReviews(options = {}) {
      const query = {
        projectID: config.projectId,
        host: config.host,
        limit: options.limit,
      };
      const key = `google-reviews:${buildGoogleReviewsURL(query)}`;
      return dedupe(key, options.signal, () =>
        fetchGoogleReviews(query, {
          signal: options.signal,
          fetch: config.fetch,
          clientTag: config.clientTag,
        }),
      );
    },

    clearCache() {
      inflight.clear();
    },
  };
}
