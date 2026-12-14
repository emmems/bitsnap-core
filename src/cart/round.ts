export function round(num: number, numberOfDecimals: number = 2): number {
  return Number(
    +(
      Math.round(Number(num + "e+" + numberOfDecimals)) +
      "e-" +
      numberOfDecimals
    ),
  );
}

/**
 * Formats minor units as a currency amount (`amount / 100`).
 */
export function formatCurrency(
  amount: number,
  currency: string,
  locale?: string,
): string {
  const browserLanguage =
    typeof navigator === "undefined" ? "pl-PL" : navigator.language;
  const options: Intl.NumberFormatOptions = {
    style: "currency",
    currency,
    currencyDisplay: "symbol",
  };
  let formatter: Intl.NumberFormat;
  try {
    formatter = Intl.NumberFormat(locale?.trim() || browserLanguage, options);
  } catch (error) {
    if (!(error instanceof RangeError) || locale == null) {
      throw error;
    }
    formatter = Intl.NumberFormat(browserLanguage, options);
  }

  return formatter.format(amount / 100);
}

export function formatPriceWithoutCurrency(
  amount: number,
  currency: string,
  locale?: string,
): string {
  const language =
    locale?.trim() ||
    (typeof navigator !== "undefined" ? navigator.language : "pl");
  const result = new Intl.NumberFormat(language, {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(amount / 100)
    .filter((x) => x.type !== "currency")
    .filter((x) => x.type !== "literal" || x.value.trim().length !== 0)
    .map((x) => x.value)
    .join("");

  return result.replace(/(\.00)(?=\D*$)/, "");
}
