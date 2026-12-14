/**
 * Per-instance wallet availability cache & deduplicator for Apple Pay and Google Pay.
 */

export const WALLET_AVAILABILITY_TTL_MS = 10 * 60_000;

export type StoredGooglePayConfig = {
  isAvailable: boolean;
  merchantId: string;
  merchantName: string;
  gateway: string;
  gatewayId: string;
  checkedAt?: number;
  checkedFor?: string;
};

export type OneClickAnswer = {
  applePay: boolean;
  googlePay: boolean;
  googlePayConfig?: {
    gateway: string;
    gatewayMerchantId: string;
    merchantName: string;
    merchantId: string;
  };
};

export type WalletAvailabilityDeps = {
  ask(host: string, projectID: string): Promise<OneClickAnswer>;
  host(): string;
  readStored(): StoredGooglePayConfig | undefined;
  writeStored(config: StoredGooglePayConfig): void;
  now?: () => number;
};

export type WalletAvailability = {
  applePay(projectID: string): Promise<boolean>;
  googlePay(projectID: string): Promise<StoredGooglePayConfig>;
  reset(): void;
};

const NO_GOOGLE_PAY = {
  isAvailable: false,
  gateway: "",
  gatewayId: "",
  merchantName: "",
  merchantId: "",
} as const;

const CONFIG_FIELDS = [
  "isAvailable",
  "merchantId",
  "merchantName",
  "gateway",
  "gatewayId",
  "checkedAt",
  "checkedFor",
] as const;

function sameConfig(
  a: StoredGooglePayConfig | undefined,
  b: StoredGooglePayConfig,
): boolean {
  return a != null && CONFIG_FIELDS.every((field) => a[field] === b[field]);
}

export function createWalletAvailability(
  deps: WalletAvailabilityDeps,
): WalletAvailability {
  const now = deps.now ?? (() => Date.now());
  const answers = new Map<string, { at: number; answer: OneClickAnswer }>();
  const flights = new Map<
    string,
    Promise<{ at: number; answer: OneClickAnswer }>
  >();

  function answerFor(host: string, projectID: string) {
    const key = `${host}|${projectID}`;
    const kept = answers.get(key);
    const at = now();
    if (
      kept != null &&
      at - kept.at >= 0 &&
      at - kept.at < WALLET_AVAILABILITY_TTL_MS
    ) {
      return Promise.resolve(kept);
    }
    let flight = flights.get(key);
    if (flight == null) {
      flight = deps
        .ask(host, projectID)
        .then((answer) => {
          const entry = { at: now(), answer };
          answers.set(key, entry);
          return entry;
        })
        .finally(() => {
          flights.delete(key);
        });
      flights.set(key, flight);
    }
    return flight;
  }

  function storedAnswerIsFresh(stored: StoredGooglePayConfig, key: string) {
    const age = now() - (stored.checkedAt ?? NaN);
    return (
      stored.checkedFor === key &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < WALLET_AVAILABILITY_TTL_MS
    );
  }

  return {
    async applePay(projectID) {
      const { answer } = await answerFor(deps.host(), projectID);
      return answer.applePay === true;
    },

    async googlePay(projectID) {
      const host = deps.host();
      const key = `${host}|${projectID}`;
      const stored = deps.readStored();
      if (stored != null && storedAnswerIsFresh(stored, key)) {
        return stored;
      }
      const { at, answer } = await answerFor(host, projectID);
      const config: StoredGooglePayConfig =
        answer.googlePay === true && answer.googlePayConfig != null
          ? {
              isAvailable: true,
              gateway: answer.googlePayConfig.gateway,
              gatewayId: answer.googlePayConfig.gatewayMerchantId,
              merchantName: answer.googlePayConfig.merchantName,
              merchantId: answer.googlePayConfig.merchantId,
              checkedAt: at,
              checkedFor: key,
            }
          : { ...NO_GOOGLE_PAY, checkedAt: at, checkedFor: key };
      if (!sameConfig(deps.readStored(), config)) {
        try {
          deps.writeStored(config);
        } catch {
          // Storage full — non-fatal.
        }
      }
      return config;
    },

    reset() {
      answers.clear();
      flights.clear();
    },
  };
}
