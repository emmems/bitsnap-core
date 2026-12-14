import { createClient, type Transport } from "@connectrpc/connect";
import type { ResolvedBitsnapConfig } from "../../config";
import {
  OneClickAuthorizePaymentRequest_Gateway,
  PublicApiService,
  type GetPreOrderDetailsResponse,
  type OneClickAuthorizePaymentResponse,
} from "../../models/proto/public/v1/public_api_pb";
import { round } from "../round";

export interface ApplePayLineItemInput {
  productID: string;
  quantity: number;
  metadata?: Record<string, string | undefined>;
}

export interface ApplePayPreview {
  countryCode: string;
  currencyCode: string;
  totalAmount: string;
  raw: GetPreOrderDetailsResponse;
}

export interface ApplePayPaymentRequestPayload {
  countryCode: string;
  currencyCode: string;
  supportedNetworks: string[];
  merchantCapabilities: string[];
  total: {
    label: string;
    amount: string;
    type?: "final" | "pending";
  };
  requiredBillingContactFields?: string[];
  requiredShippingContactFields?: string[];
  shippingMethods?: Array<{
    identifier: string;
    label: string;
    detail: string;
    amount: string;
  }>;
}

export interface ApplePayAuthorizeInput {
  paymentData: string;
  paymentMethod: string;
  transactionIdentifier: string;
  items: ApplePayLineItemInput[];
  countryCode?: string;
  postCode?: string;
  couponCode?: string;
  email?: string;
  selectedDeliveryMethod?: string;
  phone?: string;
  shippingAddress?: {
    name?: string;
    street?: string;
    city?: string;
    postalCode?: string;
    country?: string;
  };
  billingAddress?: {
    name?: string;
    street?: string;
    city?: string;
    postalCode?: string;
    country?: string;
  };
  metadata?: string;
}

/** Returns `true` when the browser exposes `ApplePaySession.canMakePayments()`. */
export function isApplePayBrowserSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const sessionCtor = (
    window as unknown as {
      ApplePaySession?: { canMakePayments?: () => boolean };
    }
  ).ApplePaySession;
  try {
    return (
      typeof sessionCtor?.canMakePayments === "function" &&
      sessionCtor.canMakePayments() === true
    );
  } catch {
    return false;
  }
}

/** Builds an `ApplePayPaymentRequest`-compatible object from a pre-order response. */
export function buildApplePayPaymentRequest(args: {
  result: GetPreOrderDetailsResponse;
  totalLabel: string;
  requiresShipping: boolean;
}): ApplePayPaymentRequestPayload | undefined {
  if (args.result.totalAmount == null) {
    return undefined;
  }
  return {
    countryCode: args.result.country || "PL",
    currencyCode: args.result.currency || "PLN",
    supportedNetworks: ["visa", "masterCard", "amex"],
    merchantCapabilities: ["supports3DS"],
    total: {
      label: args.totalLabel,
      amount: `${round(args.result.totalAmount / 100, 2)}`,
      type: "final",
    },
    requiredBillingContactFields: ["postalAddress", "name"],
    requiredShippingContactFields: args.requiresShipping
      ? ["postalAddress", "name", "email", "phone"]
      : ["email", "name"],
    ...(args.requiresShipping
      ? {
          shippingMethods: args.result.methods.map((method) => ({
            identifier: method.id,
            label: method.name,
            detail: method.description ?? "",
            amount: `${round(method.amount / 100, 2)}`,
          })),
        }
      : {}),
  };
}

export interface ApplePayOrchestrator {
  isBrowserSupported(): boolean;
  getPreview(args: {
    items: ApplePayLineItemInput[];
    countryCode?: string;
    postCode?: string;
    couponCode?: string;
    selectedDeliveryMethod?: string;
    email?: string;
  }): Promise<ApplePayPreview | undefined>;
  validateMerchant(validationURL: string): Promise<unknown>;
  authorizePayment(
    input: ApplePayAuthorizeInput,
  ): Promise<OneClickAuthorizePaymentResponse>;
}

/**
 * Pure TypeScript Apple Pay orchestration backed by per-instance `PublicApiService`.
 */
export function createApplePayOrchestrator(
  config: ResolvedBitsnapConfig,
  transport: Transport,
): ApplePayOrchestrator {
  const client = createClient(PublicApiService, transport);

  return {
    isBrowserSupported: isApplePayBrowserSupported,

    async getPreview(args) {
      const response = await client.getPreOrderDetails({
        projectId: config.projectId,
        items: args.items.map((item) => ({
          id: item.productID,
          quantity: item.quantity,
        })),
        ...(args.countryCode != null ? { countryCode: args.countryCode } : {}),
        ...(args.postCode != null ? { postCode: args.postCode } : {}),
        ...(args.couponCode != null ? { couponCode: args.couponCode } : {}),
        ...(args.selectedDeliveryMethod != null
          ? { selectedDeliveryMethod: args.selectedDeliveryMethod }
          : {}),
        ...(args.email != null ? { email: args.email } : {}),
      });
      if (response.totalAmount == null) {
        return undefined;
      }
      return {
        countryCode: response.country || "PL",
        currencyCode: response.currency || "PLN",
        totalAmount: `${round(response.totalAmount / 100, 2)}`,
        raw: response,
      };
    },

    async validateMerchant(validationURL) {
      const res = await client.applePayValidateMerchant({
        projectId: config.projectId,
        validationUrl: validationURL,
      });
      return JSON.parse(res.merchantSession);
    },

    authorizePayment(input) {
      return client.authorizeOneClickPayment({
        gateway: OneClickAuthorizePaymentRequest_Gateway.APPLE_PAY,
        paymentData: input.paymentData,
        paymentMethod: input.paymentMethod,
        transactionIdentifier: input.transactionIdentifier,
        order: {
          projectId: config.projectId,
          items: input.items.map((item) => ({
            id: item.productID,
            quantity: item.quantity,
          })),
          ...(input.countryCode != null
            ? { countryCode: input.countryCode }
            : {}),
          ...(input.postCode != null ? { postCode: input.postCode } : {}),
          ...(input.couponCode != null ? { couponCode: input.couponCode } : {}),
          ...(input.email != null ? { email: input.email } : {}),
          ...(input.selectedDeliveryMethod != null
            ? { selectedDeliveryMethod: input.selectedDeliveryMethod }
            : {}),
          ...(input.phone != null ? { phone: input.phone } : {}),
        },
        ...(input.shippingAddress != null
          ? { shippingAddress: input.shippingAddress }
          : {}),
        ...(input.billingAddress != null
          ? { billingAddress: input.billingAddress }
          : {}),
        ...(input.metadata != null ? { metadata: input.metadata } : {}),
      });
    },
  };
}
