export { createConsent } from "./controller";
export { defaultConfig, mergeConfig, fetchRemoteConfig, safeColor, safeUrl } from "./config";
export { mergeTexts, resolveLocale, DEFAULT_TEXTS, UI_LABELS } from "./texts";
export { toConsentModeUpdate, createConsentMode, shouldUseConsentMode, GCM_DEFAULT } from "./gcm";
export {
  cookieName,
  domainCandidates,
  domainsToExpire,
  encodeState,
  parseCookie,
  readConsent,
  writeConsent,
  clearConsent,
  deleteServiceCookies,
} from "./cookie";
export { isBitsnapHost, isSharedCookieHost, normalizeHost } from "./hosts";
export { activateScripts } from "./activate";
export type * from "./types";
