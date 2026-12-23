# @bitsnap/core

Framework-agnostic, zero-React, SSR-safe TypeScript SDK core for [Bitsnap](https://bitsnap.pl).

- **Zero React / Zero Zod / Zero Zustand** — only `@bufbuild/protobuf`, `@connectrpc/connect`, and `@connectrpc/connect-web`.
- **Instanced & Multi-tenant** — `createBitsnap(config)` keeps all state, storage, caches, and ConnectRPC transports per instance. No global singletons, no `BigInt.prototype.toJSON` monkey-patching.
- **SSR-Safe** — safely importable and callable in Node.js, Edge runtimes, Astro, Next.js, Remix, and SvelteKit without `window`, `document`, or `localStorage`.
- **Tree-shakeable Subpath Exports** — import only the modules you need (`@bitsnap/core/cart`, `@bitsnap/core/catalog`, `@bitsnap/core/express`, `@bitsnap/core/returns`, `@bitsnap/core/contact`, `@bitsnap/core/consent`, `@bitsnap/core/analytics`, `@bitsnap/core/models`).

## Installation

```bash
pnpm add @bitsnap/core
# or
npm install @bitsnap/core
# or
bun add @bitsnap/core
```

## Quick Start

```ts
import { createBitsnap } from "@bitsnap/core";

const bitsnap = createBitsnap({
  projectId: "your-project-id",
  locale: "pl-PL",
});

// Cart mutations
bitsnap.cart.addProduct({ productID: "prod_123", quantity: 1 });
const snapshot = bitsnap.cart.getSnapshot();

// Catalog
const products = await bitsnap.catalog.listProducts({ limit: 24, offset: 0 });

// Checkout
const session = await bitsnap.checkout.createCheckoutSession({
  items: snapshot.products.map((p) => ({
    id: p.productID,
    quantity: p.quantity,
  })),
});
```

## Subpath Exports

| Subpath | Description |
| --- | --- |
| `@bitsnap/core` | `createBitsnap`, `BitsnapConfig`, `BearerAuth`, `StorageAdapter`, transport factory, and core client |
| `@bitsnap/core/cart` | Cart store (`createCartStore`), hand-written zero-zod validators, snapshot cache, checkout (`BearerAuth`), order reconciliation, Apple Pay & Google Pay helpers |
| `@bitsnap/core/catalog` | Product list & category fetchers, per-instance hydration with in-flight deduplication, price formatting, shop testimonials & Google reviews |
| `@bitsnap/core/express` | Express checkout client, cart session, InPost Pay widget helpers, Revolut Pay SDK loader, delivery quotes |
| `@bitsnap/core/returns` | Returns RPC client (`createReturnsClient`), pure state machine, session storage, idempotency & selection helpers |
| `@bitsnap/core/contact` | Contact form config & inquiry submission (`getContactForm`, `submitInquiry`) |
| `@bitsnap/core/consent` | Cookie consent controller, cookie helpers, Google Consent Mode v2, localized texts |
| `@bitsnap/core/analytics` | Privacy-first event tracker, wire contract, visitor cookie helpers, automatic SPA page views |
| `@bitsnap/core/models` | Public TypeScript models & generated public protobuf definitions (`public.v1`, `common.v1`) |

## Authentication: Storefront vs Server-Side `createCheckoutLink`

`@bitsnap/core` is a **zero-secret, browser- and SSR-neutral** storefront SDK:

- **In the browser (storefront):** pass only your public `projectId`. Cart, catalog, express checkout, returns, contact, consent, analytics, and standard checkout (`createCheckoutSession` / unauthenticated `createCheckoutLink`) require **no API key and no OAuth secret**.
- **On the server (authenticated `createCheckoutLink`):** when creating checkout links with server-only overrides (such as custom prices or `ipAddress`), pass `auth?: BearerAuth` using an OAuth 2.1 access token (`bsat_…`) or token provider from [`bitsnap-js/oauth`](https://github.com/emmems/bitsnap-js):

```ts
import { createBitsnap, type BearerAuth } from "@bitsnap/core";
import { createClientCredentialsProvider } from "bitsnap-js/oauth";

// Server-side only — never bundle clientSecret or API keys into browser code
const oauth = createClientCredentialsProvider({
  clientId: process.env.BITSNAP_CLIENT_ID!,
  clientSecret: process.env.BITSNAP_CLIENT_SECRET!,
  scopes: ["checkout:create"],
});

const auth: BearerAuth = oauth.getAccessToken;
const bitsnap = createBitsnap({ projectId: process.env.BITSNAP_PROJECT_ID! });

const result = await bitsnap.checkout.createCheckoutLink({
  items: [{ id: "prod_123", quantity: 1 }],
  auth,
});

if (result.status === "ok") {
  console.log(result.redirectURL);
}
```

When `auth` is a function, `createCheckoutLink` automatically retries once on HTTP `401` by calling `auth({ forceRefresh: true })`. Passing credentials (`auth` or the deprecated `apiKey` alias) in a browser runtime is blocked and returns `{ status: "error", ERR: true, ... }` without throwing. For full server-to-server `/api/v1` and OAuth M2M operations, use [`bitsnap-js`](https://github.com/emmems/bitsnap-js).

## Consent Banner Buttons

In the first layer "Reject all" is outlined and "Accept all" is filled. Both have the same size and stand in the same row. Some EU authorities (Austria, Italy, France) want equal buttons. Set `equalButtons` to get them:

```ts
import { createConsent } from "@bitsnap/core/consent";

createConsent({ projectKey: "your-project-id", config: { equalButtons: true } });
```

`equalButtons: true` fills "Reject all" exactly like "Accept all". The settings layer does not change: the two buttons are already equal there. The option can also come from the project's remote config; the page's `config` wins, so `false` switches it off. Changing it never asks visitors for consent again.

## SSR Safety & Custom `StorageAdapter`

By default, `@bitsnap/core` uses a safe `localStorage` adapter that gracefully becomes a no-op during server-side rendering (`typeof window === "undefined"`) or when storage is blocked.

You can pass a custom `StorageAdapter` (for example, an in-memory map for tests, `sessionStorage`, or a React Native / custom persistence layer):

```ts
import { createBitsnap, createMemoryStorage } from "@bitsnap/core";

const shopA = createBitsnap({
  projectId: "proj_a",
  storage: createMemoryStorage(),
});

const shopB = createBitsnap({
  projectId: "proj_b",
  storage: createMemoryStorage(),
});
```

### Multi-tenant Storage Key Scoping (`storageKeyPrefix`)

By default, `createBitsnap` uses unprefixed storage keys (`"checkout"`, `"bitsnap-cart-view"`, and `"bitsnap-pending-order"`) for backward compatibility with `bitsnap-react`. When running multiple instances on the same origin (or sharing a single `StorageAdapter`), set `storageKeyPrefix` to scope each tenant's keys cleanly:

```ts
const tenantA = createBitsnap({
  projectId: "proj_a",
  storageKeyPrefix: "tenant-a:",
});

const tenantB = createBitsnap({
  projectId: "proj_b",
  storageKeyPrefix: "tenant-b:",
});
```

### React `useSyncExternalStore` Integration

`cart.getSnapshot()`, `cart.getServerSnapshot()`, and `cart.subscribe(listener)` are designed to plug directly into React's `useSyncExternalStore` (or any framework's external store primitive):

```ts
const state = useSyncExternalStore(
  bitsnap.cart.subscribe,
  bitsnap.cart.getSnapshot,
  bitsnap.cart.getServerSnapshot,
);
```

## Related Packages

- [`bitsnap-react`](https://github.com/emmems/bitsnap-react) — Prebuilt React UI components (cart drawer, product list, returns widget, customer panel, 3D viewer)
- [`bitsnap-js`](https://github.com/emmems/bitsnap-js) — Server-side / JavaScript API SDK for Bitsnap

## License

MIT © Bitsnap
