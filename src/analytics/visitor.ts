import { domainCandidates, domainsToExpire } from "../consent/cookie";
import { isBitsnapHost } from "../consent/hosts";
import { clientIdCookieName } from "./contract";
import { randomBytes } from "./random";

/** The part of `window.BitsnapConsent` (`bitsnap-react/consent`) the tracker reads. */
export type ConsentLike = {
  /** Absent on a consent script older than 1.9.0, which never counts as the project's banner. */
  scope?: "global" | "project";
  projectKey?: string | null;
  get(): { c: { analytics?: boolean } } | null;
  /** Also true for a refusal made on an older banner version, which `get()` no longer returns. */
  denied?(category: "analytics"): boolean;
  ready?: Promise<unknown>;
  /** From 1.42.1: the project's config switched the banner off, so it never shows. */
  off?(): boolean;
};

/** Sent to the Bitsnap server on the requests that create a checkout or payment link. */
export const VISITOR_HEADER = "X-Bitsnap-Visitor";
/**
 * Value of `X-Bitsnap-Visitor` when the page has a consent source (the Bitsnap banner of
 * the project, or the seller's own consent tool) and analytics is not granted: the server
 * then skips the daily visitor id it would otherwise compute from the IP and User-Agent.
 * A Bitsnap server older than 1.42.0 reads it as a malformed client id and ignores it.
 */
export const NO_ANALYTICS_CONSENT = "denied";

/** Where the analytics consent of a page comes from. */
export type ConsentSource = "bitsnap" | "external";

/** Page-wide state shared by every bitsnap-react bundle on the page (the embed script and the React SDK). */
type ConsentRegistry = {
  /** Projects whose Bitsnap banner the page shows, declared up front so that a banner loading late still counts. */
  bitsnap: Record<string, true>;
  /** Set once the seller's own consent tool is connected: `analytics` is `undefined` until it reports a choice. */
  external?: { analytics?: boolean };
};

const REGISTRY_KEY = "__bitsnapConsentSources";
/** Dispatched on `window` when the seller's consent tool reports a choice. */
export const EXTERNAL_CONSENT_EVENT = "bitsnap:analytics-consent";

function registry(win: Window): ConsentRegistry {
  const holder = win as unknown as Record<string, ConsentRegistry | undefined>;
  let current = holder[REGISTRY_KEY];
  if (!current || typeof current !== "object" || typeof current.bitsnap !== "object") {
    current = { bitsnap: {} };
    holder[REGISTRY_KEY] = current;
  }
  return current;
}

/** Declares that the page shows the Bitsnap consent banner of `projectKey` (`data-consent-source="bitsnap"`). */
export function declareBitsnapConsent(win: Window, projectKey: string): void {
  try {
    registry(win).bitsnap[projectKey] = true;
  } catch {}
}

/**
 * Connects the seller's own consent tool: from now on it is the page's consent source and
 * nothing is sent until it reports that analytics is granted.
 */
export function connectExternalConsent(win: Window): void {
  try {
    const state = registry(win);
    state.external ??= {};
  } catch {}
}

/** Records the choice of the seller's consent tool (also a later change or withdrawal). */
export function setExternalAnalyticsConsent(win: Window, granted: boolean): void {
  try {
    registry(win).external = { analytics: granted === true };
    win.dispatchEvent(new (win as unknown as typeof globalThis).CustomEvent(EXTERNAL_CONSENT_EVENT, { detail: { analytics: granted === true } }));
  } catch {}
}

/** The seller's consent tool, when connected: `analytics` is `undefined` until it reports a choice. */
export function externalConsent(win: Window): { analytics?: boolean } | null {
  try {
    return registry(win).external ?? null;
  } catch {
    return null;
  }
}

/**
 * The consent source that speaks for `projectKey` on this page, or `null` when there is none
 * (then the tracker measures without consent, as it always did). The seller's own consent
 * tool wins over a Bitsnap banner; a banner of another project or scope is not a source.
 */
export function consentSourceOf(win: Window, projectKey: string): ConsentSource | null {
  try {
    if (externalConsent(win)) return "external";
    const api = consentApi(win);
    if (!registry(win).bitsnap[projectKey] && !(api && consentBelongsTo(win, projectKey))) return null;
    // A banner that its project's config switched off never shows, so it is no source: the
    // page is measured as one without a banner (otherwise its events would wait forever).
    if (api && bannerSpeaksFor(win, projectKey) && api.off?.() === true) return null;
    return "bitsnap";
  } catch {
    return null;
  }
}
// 390 days, under the 13 months CNIL allows. Set once, never extended.
const MAX_AGE_SECONDS = 390 * 24 * 60 * 60;
const VISITOR_ID_RE = /^[A-Za-z0-9_-]{22}$/;

export function consentApi(win: Window): ConsentLike | undefined {
  return (win as unknown as { BitsnapConsent?: ConsentLike }).BitsnapConsent;
}

function readCookie(doc: Document, name: string): string | null {
  for (const part of doc.cookie.split(";")) {
    const index = part.indexOf("=");
    if (index !== -1 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/**
 * Whether the page's consent banner speaks for `projectKey`: a project-scope banner of that
 * key, or a site-scope banner on a merchant's own site. On bitsnap.pl a site-scope choice is
 * bitsnap's own, so only a project-scope one counts.
 */
export function consentBelongsTo(win: Window, projectKey: string): boolean {
  try {
    const api = consentApi(win);
    if (!api) return false;
    if (api.scope === "project") return api.projectKey === projectKey;
    const onBitsnap = isBitsnapHost(win.location.hostname);
    if (api.scope === "global") return !onBitsnap;
    // A consent script from before the scope info: it cannot be told apart from another project's banner.
    return false;
  } catch {
    return false;
  }
}

/**
 * Whether the page's Bitsnap banner decides for `projectKey`: it belongs to the project
 * (`consentBelongsTo`), or the page declared the Bitsnap banner as this tracker's source and
 * the banner is site-wide (bitsnap.pl's own banner for its marketing statistics). A declared
 * source never adopts the project banner of another project.
 */
export function bannerSpeaksFor(win: Window, projectKey: string): boolean {
  try {
    if (consentBelongsTo(win, projectKey)) return true;
    return !!registry(win).bitsnap[projectKey] && consentApi(win)?.scope === "global";
  } catch {
    return false;
  }
}

/**
 * `true` only while the seller's connected consent tool grants analytics, or (without one)
 * a banner that speaks for `projectKey` holds a valid choice that grants `analytics`.
 */
export function analyticsGranted(win: Window, projectKey: string): boolean {
  try {
    const external = externalConsent(win);
    if (external) return external.analytics === true;
    return consentApi(win)?.get()?.c.analytics === true && bannerSpeaksFor(win, projectKey);
  } catch {
    return false;
  }
}

/** 16 random bytes as 22 base64url characters. */
export function newVisitorId(): string {
  let binary = "";
  randomBytes(16).forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Value of the `bs_vid_<projectKey>` cookie, whatever it holds; `null` when it is absent. */
function rawVisitorCookie(doc: Document, projectKey: string): string | null {
  try {
    return readCookie(doc, clientIdCookieName(projectKey));
  } catch {
    return null;
  }
}

/** The project's client id from its first-party cookie (`bs_vid_<projectKey>`), or `null` if absent or malformed. */
export function readVisitorCookie(doc: Document, projectKey: string): string | null {
  const value = rawVisitorCookie(doc, projectKey);
  return value !== null && VISITOR_ID_RE.test(value) ? value : null;
}

/**
 * Sets the cookie on the widest registrable domain the browser accepts
 * (shortest suffix with two labels first, so `shop.example.co.uk` skips the
 * refused `co.uk`), host-only where no domain sticks (localhost, IP hosts) or
 * the host sits on a root shared by sellers (`*.bitsnap.site`).
 */
export function writeVisitorCookie(win: Window, projectKey: string, id: string): void {
  try {
    const doc = win.document;
    const base =
      `${clientIdCookieName(projectKey)}=${id}; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax` +
      (win.location.protocol === "https:" ? "; Secure" : "");
    for (const domain of domainCandidates(win.location.hostname).reverse()) {
      doc.cookie = `${base}; Domain=${domain}`;
      if (readVisitorCookie(doc, projectKey) === id) return;
    }
    doc.cookie = base;
  } catch {
    // cookies blocked (sandboxed frame)
  }
}

/** Expires the cookie on the host and on every parent domain it may have been set on. */
export function deleteVisitorCookie(win: Window, projectKey: string): void {
  try {
    const doc = win.document;
    // Present under any value: a malformed one must go too.
    if (rawVisitorCookie(doc, projectKey) === null) return;
    const base =
      `${clientIdCookieName(projectKey)}=; Max-Age=0; Path=/; SameSite=Lax` +
      (win.location.protocol === "https:" ? "; Secure" : "");
    doc.cookie = base;
    // The full chain, `Domain=bitsnap.site` included: another seller's page may have put the cookie
    // there, and expiring with an empty value never sets anything on a shared root.
    for (const domain of domainsToExpire(win.location.hostname)) doc.cookie = `${base}; Domain=${domain}`;
  } catch {
    // best effort
  }
}

/**
 * The project's client id to send, or `null`: analytics consent is granted,
 * Global Privacy Control is off, the browser is not automated and the cookie exists.
 */
export function readVisitorId(win: Window, projectKey: string): string | null {
  try {
    const nav = win.navigator as { globalPrivacyControl?: boolean; webdriver?: boolean } | undefined;
    if (nav?.globalPrivacyControl === true || nav?.webdriver === true) return null;
    return analyticsGranted(win, projectKey) ? readVisitorCookie(win.document, projectKey) : null;
  } catch {
    return null;
  }
}
