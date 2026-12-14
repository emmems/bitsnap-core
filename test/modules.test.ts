import { create } from "@bufbuild/protobuf";
import { describe, expect, it, vi } from "vitest";
import { createBitsnap, createMemoryStorage } from "../src/index";
import { formatProductPrice, productCardPrice } from "../src/catalog/index";
import { mergeConfig, toConsentModeUpdate } from "../src/consent/index";
import { getContactForm } from "../src/contact/index";
import { PublicApiProto, ReturnsProto } from "../src/models/index";

describe("subpath modules smoke & behavior", () => {
  it("deduplicates concurrent catalog listProducts requests per instance", async () => {
    let calls = 0;
    const mockFetch = vi.fn(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return new Response(JSON.stringify({ items: [], totalCount: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = createBitsnap({
      projectId: "proj_cat",
      fetch: mockFetch,
    });

    const [r1, r2] = await Promise.all([
      client.catalog.listProducts({ limit: 24, offset: 0 }),
      client.catalog.listProducts({ limit: 24, offset: 0 }),
    ]);

    expect(calls).toBe(1);
    expect(r1).toEqual({ items: [], totalCount: 0 });
    expect(r2).toEqual({ items: [], totalCount: 0 });
    client.destroy();
  });

  it("formats catalog prices and quote cards", () => {
    expect(formatProductPrice(9900, "PLN", "pl-PL")).toContain("99");
    expect(
      productCardPrice({
        price: 0,
        currency: "PLN",
        compareAtPrice: null,
        priceFrom: false,
        quoteOnly: true,
        quoteShowsPrice: false,
      }),
    ).toEqual({ kind: "quote" });
  });

  it("fetches contact form config cleanly with custom fetch", async () => {
    const res = await getContactForm({
      projectID: "proj_contact",
      host: "https://bitsnap.pl",
      fetch: async () =>
        new Response(
          JSON.stringify({
            formId: "f1",
            enabled: true,
            locale: "pl",
            fields: [
              { key: "email", type: "email", required: true },
              { key: "message", type: "textarea", required: true },
            ],
            consent: null,
            texts: { promise: null, success: "Sent!" },
            captcha: { required: false, action: "contact_submit" },
            askAboutProduct: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.formId).toBe("f1");
    }
  });

  it("maps consent choices to Google Consent Mode v2 update", () => {
    const cfg = mergeConfig({ theme: "dark" });
    expect(cfg.theme).toBe("dark");
    const gcm = toConsentModeUpdate({
      analytics: true,
      marketing: false,
      preferences: true,
    });
    expect(gcm.analytics_storage).toBe("granted");
    expect(gcm.ad_storage).toBe("denied");
    expect(gcm.personalization_storage).toBe("granted");
  });

  it("creates public protobuf messages cleanly without dashboard proto deps", () => {
    const orderReq = create(PublicApiProto.GetOrderRequestSchema, {
      id: "ord_123",
      projectId: "proj_1",
    });
    expect(orderReq.id).toBe("ord_123");

    const returnsReq = create(ReturnsProto.StartReturnSessionRequestSchema, {
      projectId: "proj_1",
      email: "buyer@example.com",
    });
    expect(returnsReq.email).toBe("buyer@example.com");
  });

  it("creates checkout session and remembers pending order", async () => {
    const storage = createMemoryStorage();
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          url: "https://bitsnap.pl/payment/common/proj_c/ord_999",
          sessionID: "sess_1",
          orderId: "ord_999",
          projectId: "proj_c",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = createBitsnap({
      projectId: "proj_c",
      storage,
      fetch: mockFetch,
    });

    const result = await client.checkout.createCheckoutSession({
      items: [{ id: "prod_1", quantity: 1 }],
    });

    expect("url" in result && result.url).toBe(
      "https://bitsnap.pl/payment/common/proj_c/ord_999",
    );
    expect(storage.getItem("bitsnap-pending-order")).toContain("ord_999");
    client.destroy();
  });
});
