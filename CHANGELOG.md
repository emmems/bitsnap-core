# Changelog

All notable changes to `@bitsnap/core` will be documented in this file.

## 0.3.1

### Patch Changes

- Restore the Polish and English descriptions of necessary cookies for the cart, saved choices, security and shop chat when enabled.

## 0.3.0

### Minor Changes

- Center the dismissible consent banner by default on desktop and mobile, keeping the three bottom positions and stored choices.
- Add validated shop branding, category-aware Polish and English copy, per-service cookie details and a direct Bitsnap attribution link on both layers.
- Count an automatic banner impression only after the open cart stops hiding it, unless the visitor has already decided or dismissed it.

## 0.2.1

### Patch Changes

- Update CI and npm publish GitHub Actions workflows to `pnpm/action-setup@v6` with pnpm `11` (matching `pnpm-workspace.yaml`'s pnpm v11 `allowBuilds` configuration) so the `0.2.0` `BearerAuth` changes publish cleanly to npm.

## 0.2.0

### Minor Changes

- Add neutral `BearerAuth` type (`string | ((ctx?: { forceRefresh?: boolean }) => string | Promise<string>)`), re-exported from `@bitsnap/core` and `@bitsnap/core/cart`.
- Support server-side `auth?: BearerAuth` in `checkout.createCheckoutLink` (with `apiKey` kept as a `@deprecated` alias), automatic 1-time retry on HTTP `401` via `auth({ forceRefresh: true })`, case-insensitive `Authorization` header stripping without mutating caller headers, and a non-throwing browser guard returning `Err & { status: "error" }`.

## 0.1.0

### Minor Changes

- Initial release of `@bitsnap/core`:
  - Framework-agnostic, zero-React, zero-Zod, zero-Zustand SDK core.
  - Per-instance `createBitsnap(config)` architecture with custom `StorageAdapter` and SSR-safe defaults.
  - Subpath exports: `.`, `./cart`, `./catalog`, `./express`, `./returns`, `./contact`, `./consent`, `./analytics`, `./models`.
