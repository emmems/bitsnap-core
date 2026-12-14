import { describe, expect, it, vi } from "vitest";
import {
  createBitsnap,
  createMemoryStorage,
  DEFAULT_HOST,
  DEFAULT_LOCALE,
} from "../src/index";

describe("createBitsnap multi-instance isolation", () => {
  it("isolates cart state, snapshot cache, and transport across instances", async () => {
    const fetchA = vi.fn(async (_input: string | URL | Request) =>
      new Response(JSON.stringify({ items: [], totalCount: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const fetchB = vi.fn(async (_input: string | URL | Request) =>
      new Response(JSON.stringify({ items: [], totalCount: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const storageA = createMemoryStorage();
    const storageB = createMemoryStorage();

    const clientA = createBitsnap({
      projectId: "proj_A",
      host: "https://shop-a.example.com",
      locale: "pl",
      storage: storageA,
      fetch: fetchA,
    });

    const clientB = createBitsnap({
      projectId: "proj_B",
      host: "https://shop-b.example.com",
      locale: "en",
      storage: storageB,
      fetch: fetchB,
    });

    expect(clientA.transport).not.toBe(clientB.transport);
    expect(clientA.config.projectId).toBe("proj_A");
    expect(clientB.config.projectId).toBe("proj_B");
    expect(clientA.config.locale).toBe("pl-PL");
    expect(clientB.config.locale).toBe("en-US");

    // Mutate cart A — cart B must remain empty
    clientA.cart.addProduct({ productID: "prod_a1", quantity: 2 });
    clientA.cart.setCountry("PL");
    clientA.cart.setCouponCode("SAVE10");

    expect(clientA.cart.getSnapshot().products).toHaveLength(1);
    expect(clientA.cart.getSnapshot().country).toBe("PL");
    expect(clientB.cart.getSnapshot().products).toHaveLength(0);
    expect(clientB.cart.getSnapshot().country).toBeUndefined();

    // Mutate snapshot cache A — snapshot cache B must not see it
    clientA.snapshotCache.write(
      [
        {
          productID: "prod_a1",
          details: {
            id: "prod_a1",
            name: "Product A",
            price: 1999,
            currency: "PLN",
            image_url: null,
          },
        },
      ],
      ["prod_a1"],
    );

    expect(clientA.snapshotCache.read()["prod_a1"]?.details.name).toBe(
      "Product A",
    );
    expect(clientB.snapshotCache.read()["prod_a1"]).toBeUndefined();

    // Catalog fetches use each instance's own fetch and host
    await clientA.catalog.listProducts({ limit: 12, offset: 0 });
    await clientB.catalog.listProducts({ limit: 12, offset: 0 });

    expect(fetchA).toHaveBeenCalledTimes(1);
    expect(fetchB).toHaveBeenCalledTimes(1);
    expect(String(fetchA.mock.calls[0]?.[0])).toContain(
      "https://shop-a.example.com/api/integrations/proj_A/",
    );
    expect(String(fetchB.mock.calls[0]?.[0])).toContain(
      "https://shop-b.example.com/api/integrations/proj_B/",
    );

    clientA.destroy();
    clientB.destroy();
  });

  it("throws when projectId is empty", () => {
    expect(() => createBitsnap({ projectId: "" })).toThrow(
      /projectId is required/,
    );
  });

  it("isolates two instances sharing the same StorageAdapter via storageKeyPrefix", async () => {
    const sharedStorage = createMemoryStorage();
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          url: "https://bitsnap.pl/payment/common/proj_shared/ord_1",
          orderId: "ord_1",
          projectId: "proj_shared",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const tenantA = createBitsnap({
      projectId: "proj_shared",
      storage: sharedStorage,
      storageKeyPrefix: "tenantA:",
      fetch: mockFetch,
    });
    const tenantB = createBitsnap({
      projectId: "proj_shared",
      storage: sharedStorage,
      storageKeyPrefix: "tenantB:",
      fetch: mockFetch,
    });

    // Cart isolation
    tenantA.cart.addProduct({ productID: "p1", quantity: 2 });
    tenantB.cart.addProduct({ productID: "p2", quantity: 5 });

    expect(sharedStorage.getItem("tenantA:checkout")).toContain("p1");
    expect(sharedStorage.getItem("tenantB:checkout")).toContain("p2");
    expect(sharedStorage.getItem("checkout")).toBeNull();

    // Snapshot cache isolation
    tenantA.snapshotCache.write(
      [
        {
          productID: "p1",
          details: {
            id: "p1",
            name: "Tenant A Item",
            price: 1000,
            currency: "PLN",
            image_url: null,
          },
        },
      ],
      ["p1"],
    );
    expect(tenantA.snapshotCache.read()["p1"]?.details.name).toBe(
      "Tenant A Item",
    );
    expect(tenantB.snapshotCache.read()["p1"]).toBeUndefined();
    expect(sharedStorage.getItem("tenantA:bitsnap-cart-view")).not.toBeNull();
    expect(sharedStorage.getItem("tenantB:bitsnap-cart-view")).toBeNull();
    expect(sharedStorage.getItem("bitsnap-cart-view")).toBeNull();

    // Pending order isolation
    await tenantA.checkout.createCheckoutSession({
      items: [{ id: "p1", quantity: 2 }],
    });
    expect(
      sharedStorage.getItem("tenantA:bitsnap-pending-order"),
    ).toContain("ord_1");
    expect(sharedStorage.getItem("tenantB:bitsnap-pending-order")).toBeNull();
    expect(sharedStorage.getItem("bitsnap-pending-order")).toBeNull();

    // Rehydration of tenantB reads only tenantB's cart
    const rehydratedB = createBitsnap({
      projectId: "proj_shared",
      storage: sharedStorage,
      storageKeyPrefix: "tenantB:",
    });
    expect(rehydratedB.cart.getSnapshot().products.map((p) => p.productID)).toEqual([
      "p2",
    ]);

    tenantA.destroy();
    tenantB.destroy();
    rehydratedB.destroy();
  });

  it("uses sensible defaults for host and locale", () => {
    const client = createBitsnap({ projectId: "proj_default" });
    expect(client.config.host).toBe(DEFAULT_HOST);
    expect(client.config.locale).toBe(DEFAULT_LOCALE);
    client.destroy();
  });
});
