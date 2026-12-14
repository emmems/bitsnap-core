import { defineConfig } from "tsup";
import { version } from "./package.json";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "cart/index": "src/cart/index.ts",
    "catalog/index": "src/catalog/index.ts",
    "express/index": "src/express/index.ts",
    "returns/index": "src/returns/index.ts",
    "contact/index": "src/contact/index.ts",
    "consent/index": "src/consent/index.ts",
    "analytics/index": "src/analytics/index.ts",
    "models/index": "src/models/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  splitting: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  minify: true,
  platform: "neutral",
  target: "es2022",
  define: {
    __BITSNAP_CORE_VERSION__: JSON.stringify(version),
  },
});
