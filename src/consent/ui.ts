import { onColor, readableColors } from "./contrast";
import { DEFAULT_TEXTS, UI_LABELS } from "./texts";
import { PALETTE, STYLES } from "./styles";
import {
  CONSENT_CATEGORIES,
  type ConsentCategory,
  type ConsentChoices,
  type ConsentConfig,
  type ConsentLocale,
  type ConsentTexts,
} from "./types";

export type UIOptions = {
  doc: Document;
  config: ConsentConfig;
  texts: ConsentTexts;
  locale: ConsentLocale;
  /** Current choice, used to preset the toggles. */
  getChoices(): ConsentChoices | null;
  /** Whether a valid choice exists, i.e. closing the settings must not bring back the banner. */
  hasChoice(): boolean;
  onAcceptAll(): void;
  onRejectAll(): void;
  onSave(choices: ConsentChoices): void;
};

export type ConsentUI = {
  inset(): number;
  /** `focus` moves keyboard focus into the banner; leave it off when the banner opens on page load. */
  showBanner(focus?: boolean): void;
  /** Once, for the current automatic banner only. A dismissal cancels it. */
  whenBannerVisible(callback: () => void): void;
  showSettings(): void;
  hide(): void;
  destroy(): void;
};

const WORDMARK =
  '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="15" height="12" viewBox="0 0 35 28" fill="none"><path d="M2 2V26M2 2H12A4 4 0 0 1 16 6V10A4 4 0 0 1 12 14H2M12 14A4 4 0 0 1 16 18V22A4 4 0 0 1 12 26H2" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><g fill="currentColor"><circle cx="22.5" cy="5.6" r="2.5"/><circle cx="22.5" cy="14" r="2.5"/><circle cx="22.5" cy="22.4" r="2.5"/><circle cx="27.5" cy="9.8" r="2.5"/><circle cx="27.5" cy="18.2" r="2.5"/><circle cx="32.5" cy="14" r="2.5"/></g></svg>';

const CLOSE_ICON =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';

const FOCUSABLE = "button:not([disabled]),input:not([disabled]),a[href],summary";

/**
 * How long the exit animation runs. The banner and the settings layer fade
 * out before they disappear, so the page does not blink.
 */
export const EXIT_ANIMATION_MS = 200;

/** A running exit animation: the node, its listener and its fallback timer. */
type Exit = {
  node: HTMLElement;
  listener: (event: Event) => void;
  timer: number | undefined;
};

export function createUI(options: UIOptions): ConsentUI {
  const { doc, config, texts, locale } = options;
  const labels = UI_LABELS[locale];
  let host: HTMLElement | null = null;
  let shadow: ShadowRoot | null = null;
  let root: HTMLElement;
  let banner: HTMLElement;
  let overlay: HTMLElement;
  let dialog: HTMLElement;
  let settingsButton: HTMLButtonElement;
  let layer: "none" | "banner" | "settings" = "none";
  let opener: HTMLElement | null = null;
  let fromBanner = false;
  const logos: HTMLImageElement[] = [];
  let media: MediaQueryList | null = null;
  let cartObserver: MutationObserver | null = null;
  let impression: (() => void) | undefined;
  const toggles = new Map<ConsentCategory, HTMLInputElement>();
  /** The exit animations running right now; at most one per node. */
  const exits: Exit[] = [];

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Record<string, string> = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    for (const key of Object.keys(props)) {
      if (key === "class") node.className = props[key];
      else node.setAttribute(key, props[key]);
    }
    for (const child of children) node.append(child);
    return node;
  }

  function button(cls: string, text: string, onClick: () => void) {
    const node = el("button", { type: "button", class: cls }, text);
    node.addEventListener("click", onClick);
    return node;
  }

  function footer(): HTMLElement {
    const foot = el("div", { class: "foot" });
    if (config.privacyPolicyUrl) {
      foot.append(el("a", {
        class: "privacy", href: config.privacyPolicyUrl, target: "_blank", rel: "noopener noreferrer",
      }, labels.privacy));
    }
    const link = el("a", {
      class: "powered", href: "https://bitsnap.pl/", target: "_blank", rel: "noopener noreferrer",
    });
    link.insertAdjacentHTML("beforeend", WORDMARK);
    link.append(el("span", {}, texts.poweredBy + " ", el("b", {}, "Bitsnap")));
    foot.append(link);
    return foot;
  }

  function header(close: () => void): HTMLElement {
    const head = el("div", { class: "head" });
    const brand = config.branding;
    if (brand?.logoUrl || brand?.darkLogoUrl) {
      const logo = el("img", { alt: "", referrerpolicy: "no-referrer" });
      logo.addEventListener("error", () => { logo.hidden = true; });
      logos.push(logo);
      head.append(logo);
    }
    if (brand?.name) head.append(el("span", { class: "brand" }, brand.name));
    const dismiss = button("x", "", close);
    dismiss.setAttribute("aria-label", texts.close);
    dismiss.insertAdjacentHTML("beforeend", CLOSE_ICON);
    head.append(dismiss);
    return head;
  }

  /** Reject, Accept, then the layer's own button. `rejectClass` is all that `equalButtons` changes. */
  function actions(last: HTMLButtonElement, rejectClass = "btn alt"): HTMLElement {
    return el("div", { class: "actions" },
      button(rejectClass, texts.rejectAll, options.onRejectAll),
      button("btn", texts.acceptAll, options.onAcceptAll),
      last,
    );
  }

  function buildBanner() {
    settingsButton = button("link-btn", texts.settings, () => showSettings());
    banner = el(
      "div",
      {
        class: `banner ${config.position === "bottom" ? "bottom" : `card ${config.position}`}`,
        // Not modal: the page stays usable, so it is a live region, not a dialog.
        role: "region",
        "aria-live": "polite",
        "aria-labelledby": "t",
        "aria-describedby": "d",
        tabindex: "-1",
      },
      el(
        "div",
        { class: "inner" },
        header(hide),
        el("div", { class: "text" },
          el("div", { class: "title", id: "t" }, texts.title),
          el("p", { class: "desc", id: "d" }, texts.description),
        ),
        actions(settingsButton, config.equalButtons ? "btn" : undefined),
        footer(),
      ),
    );
  }

  function category(id: ConsentCategory | "necessary"): HTMLElement {
    const title = el("span", { class: "cat-title", id: `l-${id}` }, texts[`${id}Title`]);
    const row = el(id === "necessary" ? "div" : "label", { class: "row" }, title);
    if (id === "necessary") {
      row.append(el("span", { class: "always" }, labels.always));
    } else {
      const input = el("input", {
        type: "checkbox", role: "switch", "aria-labelledby": `l-${id}`, "aria-describedby": `p-${id}`,
      });
      toggles.set(id, input);
      row.append(el("span", { class: "switch" }, input, el("span", { class: "track" })));
    }
    const node = el("div", { class: "cat" }, row, el("p", { id: `p-${id}` }, texts[`${id}Description`]));
    for (const service of config.services) {
      if (service.category !== id) continue;
      if (service.cookies?.length) {
        node.append(el("details", {}, el("summary", {}, service.name),
          el("p", {}, "Cookies: ", service.cookies.join(", "))));
      } else {
        node.append(el("p", { class: "svc" }, service.name));
      }
    }
    return node;
  }

  function buildSettings() {
    const body = el("div", { class: "d-body" }, category("necessary"));
    for (const id of CONSENT_CATEGORIES) {
      if (config.categories[id]) body.append(category(id));
    }
    const heading = texts.settings !== DEFAULT_TEXTS[locale].settings
      ? texts.settings
      : locale === "pl" ? "Ustawienia cookies" : "Cookie settings";
    dialog = el(
      "div",
      { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "st", tabindex: "-1" },
      header(closeSettings),
      el("div", { class: "title", id: "st" }, heading),
      body,
      el("div", { class: "d-foot" }, actions(button("btn", texts.save, () => options.onSave(readToggles()))), footer()),
    );
    overlay = el("div", { class: "overlay" }, dialog);
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) closeSettings();
    });
  }

  function readToggles(): ConsentChoices {
    const choices = { analytics: false, marketing: false, preferences: false };
    toggles.forEach((input, key) => (choices[key] = input.checked));
    return choices;
  }

  function applyTheme() {
    const brand = config.branding;
    const brandDark = brand?.dark ?? (brand?.background ? onColor(brand.background) === "#ffffff" : undefined);
    const dark = config.theme === "auto" ? brandDark ?? !!media?.matches : config.theme === "dark";
    root.setAttribute("data-theme", dark ? "dark" : "light");
    // A forced light/dark theme should not inherit the opposite surface.
    const surface = brandDark === undefined || dark === brandDark ? brand : undefined;
    const colors = readableColors(PALETTE[dark ? "dark" : "light"], {
      ...surface,
      accentColor: brand ? brand.accentColor : config.accentColor,
    });
    for (const [name, value] of Object.entries(colors)) root.style.setProperty("--" + name, value);
    if (brand?.radiusPx !== undefined) root.style.setProperty("--radius", brand.radiusPx + "px");
    const logoUrl = dark ? brand?.darkLogoUrl ?? brand?.logoUrl : brand?.logoUrl ?? brand?.darkLogoUrl;
    for (const logo of logos) {
      if (logoUrl && logo.src !== logoUrl) {
        logo.hidden = false;
        logo.src = logoUrl;
      }
    }
  }

  function ensure() {
    if (host) return;
    host = el("div", { id: "bitsnap-consent", "data-bitsnap-consent-host": "" });
    shadow = host.attachShadow({ mode: "open" });
    shadow.append(el("style", {}, STYLES));
    root = el("div", { class: "root", lang: locale });
    buildBanner();
    buildSettings();
    banner.hidden = true;
    overlay.hidden = true;
    root.append(banner, overlay);
    shadow.append(root);
    if (typeof doc.defaultView?.matchMedia === "function") {
      media = doc.defaultView.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener?.("change", applyTheme);
    }
    applyTheme();
    watchCart();
    doc.body.append(host);
  }

  /**
   * The cart sets `data-bitsnap-cart-open` on `<html>` while it is open
   * (`CART_OPEN_ATTRIBUTE` in `components/checkout/CartFrame.tsx`; this module
   * must not import the cart, so the literal is repeated). CSS in the shadow
   * root cannot see `<html>`, so the attribute is mirrored onto `.root`, where
   * a rule hides the banner (it would cover the cart's checkout button, and
   * the cart's focus trap makes it unreachable anyway).
   */
  function watchCart() {
    const html = doc.documentElement;
    const mirror = () => {
      if (html.hasAttribute("data-bitsnap-cart-open")) root.setAttribute("data-cart-open", "");
      else {
        root.removeAttribute("data-cart-open");
        reportVisible();
      }
    };
    mirror();
    const Observer = doc.defaultView?.MutationObserver;
    if (typeof Observer !== "function") return;
    cartObserver = new Observer(mirror);
    cartObserver.observe(html, { attributes: true, attributeFilter: ["data-bitsnap-cart-open"] });
  }

  function reportVisible() {
    if (!impression || layer !== "banner" || root.hasAttribute("data-cart-open")) return;
    const callback = impression;
    impression = undefined;
    callback();
  }

  function whenBannerVisible(callback: () => void) {
    if (layer !== "banner") return;
    impression = callback;
    reportVisible();
  }

  function focusables(): HTMLElement[] {
    return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
  }

  /** Whether the visitor asked for less motion: the layers then come and go at once. */
  function reducedMotion(): boolean {
    try {
      return doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    } catch {
      return false;
    }
  }

  /** Stops a running exit animation; the node stays where it is. */
  function stopExit(node: HTMLElement) {
    const index = exits.findIndex((exit) => exit.node === node);
    if (index === -1) return;
    const [exit] = exits.splice(index, 1);
    exit.node.removeEventListener("animationend", exit.listener);
    if (exit.timer !== undefined) doc.defaultView?.clearTimeout(exit.timer);
    exit.node.classList.remove("closing");
  }

  /** Hides the node at once, without an animation. */
  function hideNow(node: HTMLElement) {
    stopExit(node);
    node.hidden = true;
  }

  /**
   * Fades the node out and hides it when the animation ends. The timer is the
   * fallback for a browser that sends no event (a hidden tab, a reduced
   * motion setting): the layer always disappears.
   */
  function exitTo(node: HTMLElement) {
    stopExit(node);
    if (node.hidden) return;
    if (reducedMotion()) {
      node.hidden = true;
      return;
    }
    node.classList.add("closing");
    const listener = (event: Event) => {
      // Another animation of a child ends first; only our own counts.
      if (event.target !== node) return;
      finish();
    };
    const timer = doc.defaultView?.setTimeout(finish, EXIT_ANIMATION_MS + 120);
    function finish() {
      stopExit(node);
      node.hidden = true;
    }
    node.addEventListener("animationend", listener);
    exits.push({ node, listener, timer });
  }

  /** Shows the node and plays the entrance animation again. */
  function enter(node: HTMLElement) {
    stopExit(node);
    node.hidden = false;
    // The class has to leave and come back, or the animation does not restart.
    node.classList.remove("enter");
    void node.offsetWidth;
    node.classList.add("enter");
  }

  function onKeydown(event: KeyboardEvent) {
    if (layer === "banner") {
      // The cart owns Escape while it is open. Never consume a host page's key event.
      if (event.key === "Escape" && !root.hasAttribute("data-cart-open")) hide();
      return;
    }
    if (layer !== "settings") return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusables();
    if (items.length === 0) return;
    const active = shadow?.activeElement as HTMLElement | null;
    const first = items[0];
    const last = items[items.length - 1];
    const outside = !active || !dialog.contains(active);
    if (event.shiftKey && (outside || active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (outside || active === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  function showBanner(focus = false) {
    try {
      ensure();
      layer = "banner";
      doc.addEventListener("keydown", onKeydown, true);
      hideNow(overlay);
      enter(banner);
      if (focus) banner.focus({ preventScroll: true });
    } catch {
      // never throw into the host page
    }
  }

  function showSettings() {
    try {
      ensure();
      if (layer !== "settings") {
        fromBanner = layer === "banner";
        const active = doc.activeElement as HTMLElement | null;
        opener = active && active !== host && active !== doc.body ? active : null;
      }
      const current = options.getChoices();
      toggles.forEach((input, key) => (input.checked = !!current?.[key]));
      impression = undefined;
      layer = "settings";
      hideNow(banner);
      enter(overlay);
      enter(dialog);
      doc.addEventListener("keydown", onKeydown, true);
      dialog.focus({ preventScroll: true });
    } catch {
      // never throw into the host page
    }
  }

  function closeSettings() {
    if (layer !== "settings") return;
    doc.removeEventListener("keydown", onKeydown, true);
    exitTo(overlay);
    if (options.hasChoice() || !fromBanner) {
      layer = "none";
      opener?.focus?.({ preventScroll: true });
    } else {
      layer = "banner";
      doc.addEventListener("keydown", onKeydown, true);
      enter(banner);
      settingsButton.focus({ preventScroll: true });
    }
  }

  function hide() {
    impression = undefined;
    if (!host) return;
    doc.removeEventListener("keydown", onKeydown, true);
    const wasSettings = layer === "settings";
    layer = "none";
    exitTo(banner);
    exitTo(overlay);
    if (wasSettings) opener?.focus?.({ preventScroll: true });
  }

  function destroy() {
    impression = undefined;
    doc.removeEventListener("keydown", onKeydown, true);
    media?.removeEventListener?.("change", applyTheme);
    cartObserver?.disconnect();
    cartObserver = null;
    while (exits.length > 0) stopExit(exits[0]!.node);
    host?.remove();
    host = null;
    shadow = null;
    layer = "none";
  }

  function inset() {
    if (layer !== "banner" || config.position === "center" || root.hasAttribute("data-cart-open")) return 0;
    return banner.getBoundingClientRect().height;
  }

  return { showBanner, showSettings, whenBannerVisible, hide, destroy, inset };
}
