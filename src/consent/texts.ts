import type { ConsentChoices, ConsentLocale, ConsentTexts } from "./types";

/** Standalone embeds may have no cart. A storefront may supply more specific copy. */
function description(locale: ConsentLocale, categories: ConsentChoices): string {
  const pl = locale === "pl";
  const essential = pl ? "Niezbędne cookies zapewniają działanie strony." : "Essential cookies keep this site working.";
  const purposes: string[] = [];
  if (categories.analytics) purposes.push(pl ? "analizujemy ruch na stronie" : "analyze site traffic");
  if (categories.preferences) purposes.push(pl ? "zapamiętujemy Twoje ustawienia" : "remember your preferences");
  if (categories.marketing) {
    purposes.push(pl ? "dopasowujemy reklamy do Twoich zainteresowań" : "tailor ads to your interests");
    purposes.push(pl ? "mierzymy ich skuteczność" : "measure their effectiveness");
  }
  if (!purposes.length) return essential;
  const last = purposes.pop();
  const join = pl ? " i " : " and ";
  const actions = purposes.length ? purposes.join(", ") + join + last : last;
  return essential + (pl ? " Za Twoją zgodą " : " With your consent, we ") + actions + ".";
}

const standard = { analytics: true, marketing: true, preferences: false };

export const DEFAULT_TEXTS: Record<ConsentLocale, ConsentTexts> = {
  pl: {
    title: "Jakich cookies możemy używać?",
    description: description("pl", standard),
    acceptAll: "Akceptuj wszystkie",
    rejectAll: "Odrzuć wszystkie",
    settings: "Ustawienia",
    save: "Zapisz wybór",
    close: "Zamknij",
    necessaryTitle: "Niezbędne",
    necessaryDescription:
      "Potrzebne do działania strony: koszyk, zapamiętanie Twojego wyboru, bezpieczeństwo i czat ze sklepem, jeśli jest włączony. Nie można ich wyłączyć.",
    analyticsTitle: "Statystyki",
    analyticsDescription:
      "Pomagają nam zrozumieć, jak korzystasz ze strony.",
    marketingTitle: "Marketing",
    marketingDescription:
      "Pozwala dopasować reklamy i mierzyć ich skuteczność.",
    preferencesTitle: "Preferencje",
    preferencesDescription:
      "Zapamiętują Twoje ustawienia, na przykład język czy wygląd strony.",
    poweredBy: "Powered by",
  },
  en: {
    title: "Which cookies can we use?",
    description: description("en", standard),
    acceptAll: "Accept all",
    rejectAll: "Reject all",
    settings: "Settings",
    save: "Save choices",
    close: "Close",
    necessaryTitle: "Necessary",
    necessaryDescription:
      "Needed for the site to work: the cart, remembering your choice, security, and shop chat when enabled. They cannot be turned off.",
    analyticsTitle: "Analytics",
    analyticsDescription:
      "Help us understand how visitors use the site, so we can improve it.",
    marketingTitle: "Marketing",
    marketingDescription:
      "Measure how well ads work and show you offers that match your interests.",
    preferencesTitle: "Preferences",
    preferencesDescription:
      "Remember your settings, such as language or how the site looks.",
    poweredBy: "Powered by",
  },
};

/** Fixed interface labels that are not part of the configurable texts. */
export const UI_LABELS: Record<
  ConsentLocale,
  { privacy: string; services: string; always: string }
> = {
  pl: {
    privacy: "Polityka prywatności",
    services: "Usługi",
    always: "Zawsze aktywne",
  },
  en: { privacy: "Privacy policy", services: "Services", always: "Always on" },
};

export function resolveLocale(
  preference: "auto" | ConsentLocale | undefined,
  navigatorLanguage?: string,
): ConsentLocale {
  if (preference === "pl" || preference === "en") return preference;
  return /^pl\b/i.test(navigatorLanguage ?? "") ? "pl" : "en";
}

/** Built-in texts for the locale, with the (non-empty) overrides of the config on top. */
export function mergeTexts(
  locale: ConsentLocale,
  overrides?: Partial<Record<ConsentLocale, Partial<ConsentTexts>>>,
  categories?: ConsentChoices,
): ConsentTexts {
  const merged = { ...DEFAULT_TEXTS[locale] };
  if (categories) merged.description = description(locale, categories);
  const own = overrides?.[locale];
  if (own) {
    for (const key of Object.keys(merged) as (keyof ConsentTexts)[]) {
      const value = own[key];
      if (typeof value === "string" && value.trim() !== "") merged[key] = value;
    }
  }
  return merged;
}
