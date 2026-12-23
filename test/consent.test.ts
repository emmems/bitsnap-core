import { describe, expect, it } from "vitest";
import { defaultConfig, mergeConfig, mergeTexts } from "../src/consent";
import { contrastRatio, readableColors } from "../src/consent/contrast";
import { PALETTE, STYLES } from "../src/consent/styles";

describe("consent appearance", () => {
  it("uses center by default and preserves explicit positions and the decision version", () => {
    expect(defaultConfig()).toMatchObject({ position: "center", useBranding: true, version: 1 });
    expect(mergeConfig({ position: "unknown" as never }).position).toBe("center");
    for (const position of ["bottom", "bottom-left", "bottom-right", "center"] as const) {
      expect(mergeConfig({ version: 7 }, { position })).toMatchObject({ position, version: 7 });
    }
  });

  it("replaces the whole shop appearance with the active product unless branding is off", () => {
    const shop = { branding: { logoUrl: "https://shop.example/shop.png", name: "Shop", accentColor: "#abc" } };
    const product = { branding: { name: "Product", radiusPx: 0, dark: false } };
    expect(mergeConfig(shop).branding).toEqual(shop.branding);
    expect(mergeConfig(shop, product).branding).toEqual(product.branding);
    const custom = mergeConfig({ ...shop, useBranding: false, theme: "dark", accentColor: "#219" }, product);
    expect(custom.branding).toBeUndefined();
    expect(custom).toMatchObject({ theme: "dark", accentColor: "#219", useBranding: false });
  });

  it("limits branding to safe tokens even if an embed bypasses type checks", () => {
    const branding = {
      name: "  Demo ", logoUrl: "https://shop.example/logo.png", darkLogoUrl: "data:image/svg+xml,x",
      accentColor: "#abcdef; background:url(...)", text: "#fff", background: "#003042",
      customCss: "display:none", border: "rgb(0,0,0)", radiusPx: 2000, dark: true,
    };
    expect(mergeConfig({ branding }).branding).toEqual({
      name: "Demo", logoUrl: branding.logoUrl, text: "#fff", background: "#003042", radiusPx: 32, dark: true,
    });
    for (const logoUrl of ["http://plain.example/x", "javascript:void()", "https://a:b@host.test", "/path", "bad"]) {
      expect(mergeConfig({ branding: { logoUrl, radiusPx: NaN } }).branding).toEqual({});
    }
  });

  it("guards text, control and focus contrast on arbitrary shop surfaces", () => {
    for (const theme of [PALETTE.light, PALETTE.dark]) {
      for (const background of ["#fff", "#000", "#777", "#123a79", "#fada01"]) {
        for (const accentColor of [background, "#777", "#fff", "#000", "#ffeb3b"]) {
          const colors = readableColors(theme, { background, accentColor, text: background });
          for (const text of [colors.fg, colors.muted, colors.link]) {
            expect(contrastRatio(text, background)).toBeGreaterThanOrEqual(4.5);
          }
          for (const control of [colors.accent, colors.focus, colors.off]) {
            expect(contrastRatio(control, background)).toBeGreaterThanOrEqual(3);
          }
          expect(contrastRatio(colors["on-accent"], colors.accent)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("consent buttons", () => {
  it("keeps equalButtons off by default, takes only booleans, and lets a later layer win", () => {
    expect(defaultConfig().equalButtons).toBeUndefined();
    expect(mergeConfig({ equalButtons: true }).equalButtons).toBe(true);
    expect(mergeConfig({ equalButtons: true }, {}, null).equalButtons).toBe(true);
    expect(mergeConfig({ equalButtons: true }, { equalButtons: false }).equalButtons).toBe(false);
    expect(mergeConfig({ equalButtons: false }, { equalButtons: true }).equalButtons).toBe(true);
    for (const bad of ["true", "false", 1, 0, null, {}]) {
      expect(mergeConfig({ equalButtons: true }, { equalButtons: bad as never }).equalButtons).toBe(true);
      expect(mergeConfig({ equalButtons: bad as never }).equalButtons).toBeUndefined();
    }
  });

  it("outlines Reject after the fill rule, and lays the row out as a grid", () => {
    const fill = STYLES.indexOf(".btn{background:var(--accent);color:var(--on-accent)}");
    const outline = STYLES.indexOf(".alt,.dialog .btn:not(:last-child){border-color:var(--off);background:transparent;color:var(--fg)}");
    expect(fill).toBeGreaterThan(-1);
    expect(outline).toBeGreaterThan(fill);
    expect(STYLES).toContain(".actions{grid-area:actions;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(8.5em,calc(50% - 4px))),1fr));gap:8px}");
    expect(STYLES).toContain(".actions>:last-child{grid-column:1/-1}");
    expect(STYLES).toMatch(/@media\(min-width:641px\)\{\s*\.bottom \.actions\{grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,8\.5em\),1fr\)\)\}\s*\.bottom \.actions>:last-child\{grid-column:auto\}/);
    expect(STYLES).not.toMatch(/\.link-btn:hover\{[^}]*box-shadow/);
  });

  it.each(["light", "dark"] as const)("passes contrast with the default %s colours", (theme) => {
    const p = PALETTE[theme];
    const c = readableColors(p, {});
    const { bg } = p;
    expect(c).toMatchObject({ fg: p.fg, off: p.off, accent: p.accent }); // nothing had to be corrected
    for (const text of [c.fg, c.muted, c.link]) expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c["on-accent"], c.accent)).toBeGreaterThanOrEqual(4.5);
    for (const control of [c.accent, c.off, c.focus]) expect(contrastRatio(control, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe("consent copy", () => {
  it.each([
    ["pl", ["koszyk", "zapamiętanie Twojego wyboru", "bezpieczeństwo", "czat ze sklepem, jeśli jest włączony"]],
    ["en", ["the cart", "remembering your choice", "security", "shop chat when enabled"]],
  ] as const)("discloses essential features including conditional shop chat in %s", (locale, features) => {
    const { necessaryDescription } = mergeTexts(locale);
    for (const feature of features) expect(necessaryDescription).toContain(feature);
  });

  it.each(["pl", "en"] as const)("names only the offered purposes in %s", (locale) => {
    for (const analytics of [true, false]) {
      for (const marketing of [true, false]) {
        for (const preferences of [true, false]) {
          const choices = { analytics, marketing, preferences };
          const { description } = mergeTexts(locale, undefined, choices);
          expect(/reklam|ads/.test(description)).toBe(marketing);
          expect(/analizujemy|analyze/.test(description)).toBe(analytics);
          expect(/ustawienia|preferences/.test(description)).toBe(preferences);
          expect(description).not.toContain("undefined");
          const custom = { [locale]: { title: "Headline", description: "Custom" } };
          expect(mergeTexts(locale, custom, choices)).toMatchObject(custom[locale]);
        }
      }
    }
  });
});
