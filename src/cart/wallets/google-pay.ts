import { createClient, type Transport } from "@connectrpc/connect";
import { DEFAULT_LOCALE, type ResolvedBitsnapConfig } from "../../config";
import {
  OneClickAuthorizePaymentRequest_Gateway,
  PublicApiService,
  type GetPreOrderDetailsResponse,
  type OneClickAuthorizePaymentResponse,
} from "../../models/proto/public/v1/public_api_pb";
import type { SingleProduct } from "../../models/types";
import { formatCurrency, round } from "../round";
import type { Checkout, GooglePayConfig } from "../validate";

export type GooglePayCallbackIntent = "SHIPPING_ADDRESS" | "SHIPPING_OPTION";

export type GooglePayDisplayItem = {
  label: string;
  price: string;
  type: "LINE_ITEM" | "SHIPPING_OPTION" | "DISCOUNT" | "SUBTOTAL";
  status: "FINAL" | "PENDING";
};

export type GooglePayPaymentDataRequest = {
  apiVersion: 2;
  apiVersionMinor: 0;
  callbackIntents: GooglePayCallbackIntent[];
  allowedPaymentMethods: Array<{
    type: "CARD";
    parameters: {
      allowedAuthMethods: Array<"PAN_ONLY" | "CRYPTOGRAM_3DS">;
      allowedCardNetworks: Array<"MASTERCARD" | "VISA">;
    };
    tokenizationSpecification: {
      type: "PAYMENT_GATEWAY";
      parameters: {
        gateway: string;
        gatewayMerchantId: string;
      };
    };
  }>;
  emailRequired: boolean;
  shippingAddressParameters: {
    phoneNumberRequired: boolean;
  };
  shippingAddressRequired: boolean;
  shippingOptionRequired: boolean;
  shippingOptionParameters?: {
    shippingOptions: Array<{
      id: string;
      label: string;
      description: string;
    }>;
    defaultSelectedOptionId?: string;
  };
  merchantInfo: {
    merchantId: string;
    merchantName: string;
  };
  transactionInfo: {
    totalPriceStatus: "FINAL";
    totalPriceLabel: string;
    totalPrice: string;
    currencyCode: string;
    countryCode: string;
    checkoutOption: "COMPLETE_IMMEDIATE_PURCHASE";
    displayItems: GooglePayDisplayItem[];
  };
};

export function mapGooglePayDisplayItems(
  items: {
    id: string;
    productID: string;
    quantity: number;
    metadata?: Record<string, string | undefined>;
    details?: SingleProduct;
  }[],
  methods: GetPreOrderDetailsResponse["methods"],
  deliveryMethod?: string,
  couponCode?: string,
  couponValue?: number,
  couponLabel: string = "Coupon",
): GooglePayDisplayItem[] {
  const displayItems: GooglePayDisplayItem[] = [];

  let subtotalAmount = 0;
  for (const item of items) {
    if (item.details == null) {
      continue;
    }
    const unitPrice = item.details.pricing?.effectivePrice ?? item.details.price;
    subtotalAmount += unitPrice * item.quantity;
    displayItems.push({
      label: `${item.details.name} x ${item.quantity}`,
      price: `${round(unitPrice / 100, 2)}`,
      type: "LINE_ITEM",
      status: "FINAL",
    });
  }

  const selectedDeliveryMethod = methods.find(
    (method) => method.id === deliveryMethod,
  );
  if (selectedDeliveryMethod != null) {
    displayItems.push({
      label: selectedDeliveryMethod.name,
      price: `${round(selectedDeliveryMethod.amount / 100, 2)}`,
      type: "SHIPPING_OPTION",
      status: "FINAL",
    });
  }

  if (couponCode != null && couponValue != null) {
    displayItems.push({
      label: `${couponLabel} ${couponCode}`,
      price: `${round(couponValue / 100, 2)}`,
      type: "DISCOUNT",
      status: "FINAL",
    });
  }

  if (subtotalAmount > 0) {
    displayItems.push({
      label: "Subtotal",
      price: `${round(subtotalAmount / 100, 2)}`,
      type: "SUBTOTAL",
      status: "FINAL",
    });
  }

  return displayItems;
}

export function mapGooglePayConfiguration(args: {
  items: {
    id: string;
    productID: string;
    quantity: number;
    metadata?: Record<string, string | undefined>;
    details?: SingleProduct;
  }[];
  googlePayConfig: GooglePayConfig;
  checkout: Checkout;
  result: GetPreOrderDetailsResponse;
  cartRequiresShipping: boolean;
  locale?: string;
  totalPriceLabel?: string;
  couponLabel?: string;
}): GooglePayPaymentDataRequest | undefined {
  const { items, googlePayConfig, checkout, result, cartRequiresShipping } =
    args;
  const locale = args.locale ?? DEFAULT_LOCALE;
  if (result.totalAmount == null) {
    return undefined;
  }

  const intents: GooglePayCallbackIntent[] = [];
  if (cartRequiresShipping) {
    intents.push("SHIPPING_ADDRESS", "SHIPPING_OPTION");
  }

  return {
    apiVersion: 2,
    apiVersionMinor: 0,
    callbackIntents: intents,
    allowedPaymentMethods: [
      {
        type: "CARD",
        parameters: {
          allowedAuthMethods: ["PAN_ONLY", "CRYPTOGRAM_3DS"],
          allowedCardNetworks: ["MASTERCARD", "VISA"],
        },
        tokenizationSpecification: {
          type: "PAYMENT_GATEWAY",
          parameters: {
            gateway: googlePayConfig.gateway,
            gatewayMerchantId: googlePayConfig.gatewayId,
          },
        },
      },
    ],
    emailRequired: true,
    shippingAddressParameters: {
      phoneNumberRequired: cartRequiresShipping,
    },
    shippingAddressRequired: cartRequiresShipping,
    shippingOptionRequired: cartRequiresShipping,
    shippingOptionParameters: cartRequiresShipping
      ? {
          shippingOptions: result.methods.slice(0, 5).map((method) => ({
            id: method.id,
            label: `${method.name} - ${formatCurrency(method.amount, result.currency, locale)}`,
            description: method.description ?? "",
          })),
          defaultSelectedOptionId: result.selectedDeliveryMethod,
        }
      : undefined,
    merchantInfo: {
      merchantId: String(googlePayConfig.merchantId),
      merchantName: googlePayConfig.merchantName,
    },
    transactionInfo: {
      totalPriceStatus: "FINAL",
      totalPriceLabel: args.totalPriceLabel ?? "Payment for cart",
      totalPrice: `${round(result.totalAmount / 100, 2)}`,
      currencyCode: result.currency,
      countryCode: result.country,
      checkoutOption: "COMPLETE_IMMEDIATE_PURCHASE",
      displayItems: mapGooglePayDisplayItems(
        items,
        result.methods,
        result.selectedDeliveryMethod ??
          (result.methods.length > 0 ? result.methods[0].id : undefined),
        checkout.couponCode,
        result.couponValue,
        args.couponLabel ?? "Coupon",
      ),
    },
  };
}

export interface GooglePayAuthorizeInput {
  paymentData: string;
  paymentMethod: string;
  transactionIdentifier: string;
  items: Array<{ productID: string; quantity: number }>;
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

export interface GooglePayOrchestrator {
  getPreOrderDetails(args: {
    items: Array<{ productID: string; quantity: number }>;
    countryCode?: string;
    postCode?: string;
    couponCode?: string;
    selectedDeliveryMethod?: string;
    email?: string;
  }): Promise<GetPreOrderDetailsResponse>;
  authorizePayment(
    input: GooglePayAuthorizeInput,
  ): Promise<OneClickAuthorizePaymentResponse>;
}

/**
 * Pure TypeScript Google Pay orchestration backed by per-instance `PublicApiService`.
 */
export function createGooglePayOrchestrator(
  config: ResolvedBitsnapConfig,
  transport: Transport,
): GooglePayOrchestrator {
  const client = createClient(PublicApiService, transport);

  return {
    getPreOrderDetails(args) {
      return client.getPreOrderDetails({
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
    },

    authorizePayment(input) {
      return client.authorizeOneClickPayment({
        gateway: OneClickAuthorizePaymentRequest_Gateway.GOOGLE_PAY,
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
