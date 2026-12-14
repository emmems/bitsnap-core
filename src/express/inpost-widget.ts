/**
 * Loader and host binding helpers for the official InPost Pay widget.
 * Loads the official script in the browser without any npm dependency on
 * `@inpost-pay/widget`, and is SSR-safe.
 */

export type InPostWidgetBasketEvent =
  | "basketDeleted"
  | "basketProductChanged"
  | "orderCreated";

export type InPostWidgetInitOptions = {
  merchantClientId: string;
  basketBindingApiKey: string | Promise<string> | undefined;
  unboundWidgetClicked?: (productId?: string) => Promise<string>;
  addToBasketClicked?: (productId?: string) => Promise<void>;
  handleBasketEvent?: (
    event: InPostWidgetBasketEvent,
  ) => boolean | Promise<boolean>;
  apiBaseUrl?: string;
  webView?: boolean;
  language?: string;
  features?: {
    backendDrivenContentEnabled?: boolean;
    isWidgetSplitBoundEnabled?: boolean;
  };
};

export type InPostPayWidgetInstance = {
  refresh: (options?: Partial<InPostWidgetInitOptions>) => void;
  rerender: () => void;
};

export type InPostWidgetNamespace = {
  init: (options: InPostWidgetInitOptions) => InPostPayWidgetInstance;
};

type InpostGlobalWindow = Window & {
  InPostPayWidget?: InPostWidgetNamespace;
  __INPOST_PAY_WIDGET__?: InPostPayWidgetInstance;
  __bitsnapInpostOwner?: {
    projectID: string;
    host: string;
    merchantClientId: string;
  };
};

function inpostWindow(): InpostGlobalWindow | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as InpostGlobalWindow);
}

export const INPOST_IZI_BUTTON_TAG = "inpost-izi-button";
export const INPOST_THANK_YOU_TAG = "inpost-thank-you";

export const INPOST_BINDING_PLACES = [
  "PRODUCT_CARD",
  "BASKET_SUMMARY",
  "MINICART_PAGE",
  "CHECKOUT_PAGE",
  "ORDER_CREATE",
  "THANK_YOU_PAGE",
] as const;
export type InPostBindingPlace = (typeof INPOST_BINDING_PLACES)[number];

export function inpostLanguage(locale: string | undefined): "pl" | "en" {
  return locale != null && /^pl\b/i.test(locale) ? "pl" : "en";
}

export const INPOST_SANDBOX_API_BASE_URL =
  "https://sandbox-inpostpay-widget-api.inpost.pl";

export const INPOST_PRODUCTION_API_BASE_URL =
  "https://inpostpay-widget-api.inpost.pl";

export const INPOST_WIDGET_SCRIPT_URL = {
  test: "https://sandbox-inpostpay-widget-v2.inpost.pl/inpostpay.widget.v2.js",
  production: "https://inpostpay-widget-v2.inpost.pl/inpostpay.widget.v2.js",
} as const;

export const INPOST_WIDGET_API_BASE_URL = {
  test: INPOST_SANDBOX_API_BASE_URL,
  production: INPOST_PRODUCTION_API_BASE_URL,
} as const;

export type InPostWidgetEnvironment = "test" | "production";

export type InPostPublicConfig = {
  merchantClientId: string;
  environment: InPostWidgetEnvironment;
  apiBaseUrl: string;
  scriptUrl: string;
  basketBindingApiKey?: string;
  basketId?: string;
};

function widgetEnvironment(
  value: string | undefined,
  fallback: InPostWidgetEnvironment | undefined,
): InPostWidgetEnvironment {
  if (value === "test" || value === "production") {
    return value;
  }
  if (value === "prod" || value === "live") {
    return "production";
  }
  return fallback ?? "production";
}

function isSandboxURL(value: string): boolean {
  return value.includes("sandbox");
}

export function readInpostPublicConfig(
  config: Record<string, string> | undefined,
  fallbackEnvironment?: InPostWidgetEnvironment,
): InPostPublicConfig | undefined {
  if (config == null) {
    return undefined;
  }
  const merchantClientId = config.merchantClientId;
  if (merchantClientId == null || merchantClientId.length === 0) {
    return undefined;
  }
  const environment =
    fallbackEnvironment ?? widgetEnvironment(config.environment, undefined);
  const requestedApiBaseUrl = config.widgetApiBaseUrl ?? config.apiBaseUrl;
  const requestedScriptUrl = config.widgetScriptUrl;
  const apiBaseUrl =
    environment === "test"
      ? requestedApiBaseUrl != null && isSandboxURL(requestedApiBaseUrl)
        ? requestedApiBaseUrl
        : INPOST_WIDGET_API_BASE_URL.test
      : requestedApiBaseUrl != null && !isSandboxURL(requestedApiBaseUrl)
        ? requestedApiBaseUrl
        : INPOST_WIDGET_API_BASE_URL.production;
  const scriptUrl =
    environment === "test"
      ? requestedScriptUrl != null && isSandboxURL(requestedScriptUrl)
        ? requestedScriptUrl
        : INPOST_WIDGET_SCRIPT_URL.test
      : requestedScriptUrl != null && !isSandboxURL(requestedScriptUrl)
        ? requestedScriptUrl
        : INPOST_WIDGET_SCRIPT_URL.production;
  return {
    merchantClientId,
    environment,
    apiBaseUrl,
    scriptUrl,
    ...(config.basketBindingApiKey != null &&
    config.basketBindingApiKey.length > 0
      ? { basketBindingApiKey: config.basketBindingApiKey }
      : {}),
    ...(config.basketId != null && config.basketId.length > 0
      ? { basketId: config.basketId }
      : {}),
  };
}

const widgetLoaders = new Map<string, Promise<InPostWidgetNamespace>>();

export function resetInpostWidgetLoader(): void {
  widgetLoaders.clear();
  const win = inpostWindow();
  if (win != null) {
    delete win.__bitsnapInpostOwner;
  }
}

/**
 * Loads the InPost Pay widget script once per script URL in the browser.
 * Rejects on the server or on timeout/load error.
 */
export function loadInpostWidget(
  environment: InPostWidgetEnvironment = "production",
  options: {
    scriptUrl?: string;
    document?: Document;
    timeoutMs?: number;
  } = {},
): Promise<InPostWidgetNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("InPost Pay needs a browser."));
  }
  const alreadyLoaded = inpostWindow()?.InPostPayWidget;
  if (alreadyLoaded != null) {
    return Promise.resolve(alreadyLoaded);
  }

  const src = options.scriptUrl ?? INPOST_WIDGET_SCRIPT_URL[environment];
  const cached = widgetLoaders.get(src);
  if (cached != null) {
    return cached;
  }

  const doc = options.document ?? document;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const scriptId = `bitsnap-inpost-widget-${environment}`;

  const promise = new Promise<InPostWidgetNamespace>((resolve, reject) => {
    let settled = false;
    let script = doc.getElementById(scriptId) as HTMLScriptElement | null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer != null) clearTimeout(timer);
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
    };
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      cb();
    };
    const onLoad = () => {
      finish(() => {
        const ns = inpostWindow()?.InPostPayWidget;
        if (ns != null) {
          resolve(ns);
        } else {
          reject(new Error("The InPost Pay widget exposed no init function."));
        }
      });
    };
    const onError = () => {
      finish(() => reject(new Error("InPost Pay widget could not be loaded.")));
    };

    if (script == null) {
      script = doc.createElement("script");
      script.id = scriptId;
      script.src = src;
      script.async = true;
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
      doc.head.appendChild(script);
    } else {
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
    }

    timer = setTimeout(() => {
      finish(() => reject(new Error("InPost Pay widget timed out.")));
    }, timeoutMs);
  });

  widgetLoaders.set(src, promise);
  promise.catch(() => widgetLoaders.delete(src));
  return promise;
}

export function initInpostWidget(args: {
  namespace: InPostWidgetNamespace;
  options: InPostWidgetInitOptions;
  owner: { projectID: string; host: string; merchantClientId: string };
  warn?: (message: string) => void;
}): InPostPayWidgetInstance | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  const win = window as InpostGlobalWindow;
  const currentOwner = win.__bitsnapInpostOwner;
  const existing = win.__INPOST_PAY_WIDGET__;
  if (existing != null) {
    const sameOwner =
      currentOwner != null &&
      currentOwner.projectID === args.owner.projectID &&
      currentOwner.host === args.owner.host &&
      currentOwner.merchantClientId === args.owner.merchantClientId;
    if (!sameOwner) {
      if (hasInpostElements()) {
        args.warn?.(
          "InPost Pay already runs for another project on this page; mount one InPost Pay button per page.",
        );
        return undefined;
      }
      delete win.__INPOST_PAY_WIDGET__;
      delete win.__bitsnapInpostOwner;
    } else {
      existing.refresh(args.options);
      return existing;
    }
  }
  const widget = args.namespace.init(args.options);
  win.__INPOST_PAY_WIDGET__ = widget;
  win.__bitsnapInpostOwner = args.owner;
  return widget;
}

function hasInpostElements(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  return (
    document.querySelector(
      `${INPOST_IZI_BUTTON_TAG}, ${INPOST_THANK_YOU_TAG}`,
    ) != null
  );
}

export function inpostIziButtonAttributes(args: {
  bindingPlace: InPostBindingPlace;
  productId?: string;
  variation?: string;
}): Record<string, string> {
  return {
    binding_place: args.bindingPlace,
    ...(args.productId != null ? { "data-product-id": args.productId } : {}),
    ...(args.variation != null ? { variation: args.variation } : {}),
  };
}
