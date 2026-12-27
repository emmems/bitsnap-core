# Changelog

All notable changes to `@bitsnap/core` will be documented in this file.

## 0.4.1

### Patch Changes

- Bring the analytics contract level with the Bitsnap collector. The browser tracker drops events it does not know, so the shop search (`shop_search_performed`, `shop_search_zero_results`, `shop_search_result_clicked`) and the quote configurators (`quote_*`) of shops hosted by Bitsnap were never sent. The page type `site` is accepted too.

## 0.4.0

### Minor Changes

- Make "Accept all" the clear main button of the consent banner: "Reject all" is now outlined and stands to the left of the filled "Accept all", and "Settings" is an underlined text button. "Reject all" keeps the same size, font, row and layer, and full text contrast. In the settings layer only the order changes.
- Keep "Reject all" and "Accept all" side by side at normal text size, also on 320 px screens. With much larger text they stack without breaking words.
- Add `ConsentConfig.equalButtons`. With `true`, "Reject all" in the first layer is filled exactly like "Accept all"; absent or `false` keeps it outlined. It works in the project's remote config and in the page options, which win. Some EU authorities (Austria, Italy, France) want equal buttons, and this option gives them.
- Visitors who already chose are not asked again, neither after the upgrade nor when `equalButtons` changes.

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
