// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createConsent, type BitsnapConsentApi, type ConsentOptions } from "../src/consent";

const cart = "data-bitsnap-cart-open";
const instances: BitsnapConsentApi[] = [];
const events: string[] = [];
const shadow = () => document.querySelector("#bitsnap-consent")!.shadowRoot!;
const find = (selector: string) => shadow().querySelector<HTMLElement>(selector)!;

async function mount(projectKey: string, options: ConsentOptions = {}, remote: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.body) events.push(JSON.parse(String(init.body)).action);
    return Response.json({ enabled: true, config: {
      version: 3, theme: "dark", branding: { name: "Shop", dark: true },
      services: [{ category: "marketing", name: "Meta Pixel", cookies: ["_fbp"] }],
      ...remote,
    } });
  }));
  const api = createConsent({ projectKey, scope: "project", ...options });
  instances.push(api);
  await api.ready;
  return api;
}

afterEach(() => {
  for (const api of instances.splice(0)) api.destroy();
  document.documentElement.removeAttribute(cart);
  document.body.replaceChildren();
  events.length = 0;
  vi.unstubAllGlobals();
});

describe("automatic consent banner", () => {
  it("counts the impression only when the cart releases the banner, once per page", async () => {
    document.documentElement.setAttribute(cart, "");
    const api = await mount("defer");
    expect(events).toEqual([]);
    expect(find(".root").hasAttribute("data-cart-open")).toBe(true);
    for (let i = 0; i < 2; i++) {
      document.documentElement.removeAttribute(cart);
      await Promise.resolve();
      expect(events).toEqual(["shown"]);
      document.documentElement.setAttribute(cart, "");
      await Promise.resolve();
    }
    api.destroy();
    document.documentElement.removeAttribute(cart);
    await mount("defer");
    expect(events).toEqual(["shown"]);
  });

  it.each(["close", "rejectAll", "destroy"] as const)("cancels the hidden impression on %s", async (action) => {
    document.documentElement.setAttribute(cart, "");
    const api = await mount(action);
    api[action]();
    document.documentElement.removeAttribute(cart);
    await Promise.resolve();
    expect(events).toEqual(action === "rejectAll" ? ["reject_all"] : []);
  });

  it("ignores Escape while the cart is open, then dismisses without opting in", async () => {
    document.documentElement.setAttribute(cart, "");
    const api = await mount("esc");
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    escape();
    expect(find(".banner").classList.contains("closing")).toBe(false);
    document.documentElement.removeAttribute(cart);
    await Promise.resolve();
    escape();
    expect(find(".banner").classList.contains("closing")).toBe(true);
    expect(api.get()).toBeNull();
    expect(events).toEqual(["shown"]);
  });

  it("uses the active brand, keeps the page usable and restores only saved switches", async () => {
    const api = await mount("product", {
      locale: "pl", config: { branding: { name: "Product", dark: false, radiusPx: 0 } },
    });
    expect(find(".banner.center").getAttribute("role")).toBe("region");
    expect(api.inset?.()).toBe(0);
    expect(find(".root").dataset.theme).toBe("light");
    expect(find(".brand").textContent).toBe("Product");
    expect(find(".root").style.getPropertyValue("--radius")).toBe("0px");
    for (const layer of [".banner", ".dialog"]) {
      const link = find(layer + " a.powered") as HTMLAnchorElement;
      expect(link.href).toBe("https://bitsnap.pl/");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.target).toBe("_blank");
      expect(link.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
      expect(link.textContent).toBe("Powered by Bitsnap");
    }
    find(".banner .x").click();
    expect(api.get()).toBeNull();
    api.open();
    expect(shadow().activeElement).toBe(find(".dialog"));
    expect(find(".always").textContent).toBe("Zawsze aktywne");
    expect(find("details").textContent).toContain("_fbp");
    const switches = [...shadow().querySelectorAll<HTMLInputElement>("input")];
    expect(switches.map((item) => item.checked)).toEqual([false, false]);
    switches[1].click();
    find(".dialog .btn:last-child").click();
    expect(api.get()?.c).toEqual({ analytics: false, marketing: true, preferences: false });
    api.open();
    expect(switches.map((item) => item.checked)).toEqual([false, true]);
    find(".dialog .alt").click();
    expect(events).toEqual(["shown", "custom", "withdraw"]);
    api.destroy();
    const reloaded = await mount("product", { position: "bottom", config: { useBranding: false } });
    expect(document.querySelector("#bitsnap-consent")).toBeNull();
    expect(reloaded.denied("marketing")).toBe(true);
    reloaded.open();
    expect(find(".brand")).toBeNull();
    expect(events).toEqual(["shown", "custom", "withdraw"]);
  });

  it("ignores a saved custom accent when the active shop theme provides no accent", async () => {
    const config = { accentColor: "#eeaa44" };
    const branded = await mount("branded", { config });
    expect(find(".root").style.getPropertyValue("--accent")).toBe("#8ab4ff");
    branded.destroy();
    await mount("custom", { config: { ...config, useBranding: false } });
    expect(find(".root").style.getPropertyValue("--accent")).toBe(config.accentColor);
  });

  it("keeps preview local and uses explicit theme overrides", async () => {
    const api = await mount("preview", {
      preview: true, theme: "dark",
      config: { branding: { dark: false, background: "#ffffff", darkLogoUrl: "https://shop.example/dark.png" } },
    });
    expect(find(".root").dataset.theme).toBe("dark");
    expect(find(".root").style.getPropertyValue("--bg")).not.toBe("#ffffff");
    expect(find(".head img").getAttribute("src")).toBe("https://shop.example/dark.png");
    find(".banner .btn:not(.alt)").click();
    expect(api.get()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  const row = (layer: string) =>
    [...shadow().querySelectorAll(layer + " .actions > button")].map((b) => [b.className, b.textContent]);
  const outlined = [["btn alt", "Reject all"], ["btn", "Accept all"], ["link-btn", "Settings"]];
  const equal = [["btn", "Reject all"], ["btn", "Accept all"], ["link-btn", "Settings"]];

  // [remote config, page config, first layer]. The page wins, as it does for `accentColor`.
  it.each([
    [undefined, undefined, outlined],
    [false, undefined, outlined],
    [true, undefined, equal],
    [undefined, true, equal],
    [true, false, outlined],
    [false, true, equal],
    ["true", undefined, outlined],
    [true, "false", equal],
  ])("puts Reject before Accept (equalButtons: remote %s, page %s)", async (remote, page, first) => {
    const config = page === undefined ? {} : { equalButtons: page as boolean };
    const api = await mount("order", { locale: "en", config }, remote === undefined ? {} : { equalButtons: remote });
    expect(row(".banner")).toEqual(first);
    api.open();
    expect(row(".dialog")).toEqual([["btn alt", "Reject all"], ["btn", "Accept all"], ["btn", "Save choices"]]);
  });

  it.each([
    ["Reject all", { analytics: false, marketing: false, preferences: false }],
    ["Accept all", { analytics: true, marketing: true, preferences: false }],
  ])("stores the choice of %s with equal buttons, and never asks again when the option changes", async (text, choice) => {
    const key = "equal" + text.slice(0, 6);
    const api = await mount(key, { locale: "en" }, { equalButtons: true });
    [...shadow().querySelectorAll<HTMLElement>(".banner .btn")].find((b) => b.textContent === text)!.click();
    expect(api.get()?.c).toEqual(choice);
    api.destroy();
    for (const remote of [{ equalButtons: false }, {}, { equalButtons: true }]) {
      const again = await mount(key, { locale: "en" }, remote);
      expect(document.querySelector("#bitsnap-consent")).toBeNull();
      expect(again.get()?.c).toEqual(choice);
      again.destroy();
    }
  });

  it("builds the banner only once a slow remote config has arrived, also when the page asks for it early", async () => {
    let answer!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) =>
      init?.body ? Promise.resolve(new Response()) : new Promise<Response>((resolve) => { answer = resolve; })));
    const api = createConsent({ projectKey: "slow", scope: "project", locale: "en" });
    instances.push(api);
    api.reset();
    api.open();
    await Promise.resolve();
    expect(document.querySelector("#bitsnap-consent")).toBeNull();
    answer(Response.json({ enabled: true, config: { version: 3, equalButtons: true } }));
    await api.ready;
    expect(row(".banner")).toEqual(equal);
  });
});
