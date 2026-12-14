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
| `@bitsnap/core` | `createBitsnap`, `BitsnapConfig`, `StorageAdapter`, transport factory, and core client |
| `@bitsnap/core/cart` | Cart store (`createCartStore`), hand-written zero-zod validators, snapshot cache, checkout, order reconciliation, Apple Pay & Google Pay helpers |
| `@bitsnap/core/catalog` | Product list & category fetchers, per-instance hydration with in-flight deduplication, price formatting, shop testimonials & Google reviews |
| `@bitsnap/core/express` | Express checkout client, cart session, InPost Pay widget helpers, Revolut Pay SDK loader, delivery quotes |
| `@bitsnap/core/returns` | Returns RPC client (`createReturnsClient`), pure state machine, session storage, idempotency & selection helpers |
| `@bitsnap/core/contact` | Contact form config & inquiry submission (`getContactForm`, `submitInquiry`) |
| `@bitsnap/core/consent` | Cookie consent controller, cookie helpers, Google Consent Mode v2, localized texts |
| `@bitsnap/core/analytics` | Privacy-first event tracker, wire contract, visitor cookie helpers, automatic SPA page views |
| `@bitsnap/core/models` | Public TypeScript models & generated public protobuf definitions (`public.v1`, `common.v1`) |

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
