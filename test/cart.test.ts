import { describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../src/config";
import {
  createCartSnapshotCache,
  createCartStore,
  InvalidInputError,
  isSnapshotPriceExpired,
  parseAddToCartPayload,
  parseBuyProductArgs,
  parseCountryList,
  parseStoredCheckout,
  subtractOrderLines,
  type CartEvent,
} from "../src/cart/index";

describe("createCartStore", () => {
  it("maintains referential stability for useSyncExternalStore", () => {
    const store = createCartStore({ storage: createMemoryStorage() });

    const snap1 = store.getSnapshot();
    const snap2 = store.getSnapshot();
    expect(snap1).toBe(snap2);

    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    // No-op mutation does not notify or change reference
    store.setCountry(undefined);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(snap1);

    // Real mutation produces a new reference and notifies
    store.addProduct({ productID: "p1", quantity: 2 });
    const snap3 = store.getSnapshot();
    expect(snap3).not.toBe(snap1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(snap3);

    unsub();
    store.destroy();
  });

  it("supports full cart mutations, selection setters, and onEvent hooks", () => {
    const storage = createMemoryStorage();
    const store = createCartStore({ storage, locale: "en" });
    const events: CartEvent[] = [];
    const off = store.onEvent((e) => events.push(e));

    const added = store.addProduct({
      productID: "prod_1",
      quantity: 2,
      url: "https://shop.example.com/p/1",
    });
    expect(added.quantity).toBe(2);
    expect(added.url).toBe("https://shop.example.com/p/1");

    // Adding same productID merges quantities
    store.addProduct({ productID: "prod_1", quantity: 3 });
    expect(store.getSnapshot().products).toHaveLength(1);
    expect(store.getSnapshot().products[0]?.quantity).toBe(5);

    // Update quantity
    expect(store.updateQuantity(added.id, 4)).toBe(true);
    expect(store.getSnapshot().products[0]?.quantity).toBe(4);

    // Selection fields
    store.setCountry("DE");
    store.setCouponCode("SUMMER");
    store.setPostalCode("10115");
    store.setDeliveryMethod("dhl");
    store.setEmail("buyer@example.com");

    const snap = store.getSnapshot();
    expect(snap.country).toBe("DE");
    expect(snap.couponCode).toBe("SUMMER");
    expect(snap.postalCode).toBe("10115");
    expect(snap.selectedDeliveryMethod).toBe("dhl");
    expect(snap.email).toBe("buyer@example.com");

    // Express-sync helpers
    expect(store.readLocalCartLines()).toHaveLength(1);
    expect(store.readLocalCartSignature()).toContain("prod_1:4");
    const upload = store.buildLocalCartUpload();
    expect(upload).toEqual({
      locale: "en-US",
      items: [{ id: "prod_1", quantity: 4 }],
      countries: ["DE"],
      couponCode: "SUMMER",
      deliveryMethod: "dhl",
    });

    store.appendLocalCartLines([{ id: "prod_2", quantity: 1 }]);
    expect(store.getSnapshot().products).toHaveLength(2);

    store.removeLocalCartLines([{ id: "prod_1", quantity: 4 }]);
    expect(store.getSnapshot().products.map((p) => p.productID)).toEqual([
      "prod_2",
    ]);

    store.replaceLocalCartLines([{ productId: "prod_3", quantity: 3 }]);
    expect(store.getSnapshot().products.map((p) => p.productID)).toEqual([
      "prod_3",
    ]);

    // Remove & clear
    expect(store.removeProduct("prod_3")).toBe(true);
    expect(store.getSnapshot().products).toHaveLength(0);

    store.addProduct({ productID: "prod_4", quantity: 1 });
    store.clear();
    expect(store.getSnapshot().products).toHaveLength(0);

    expect(events.map((e) => e.type)).toContain("product_added");
    expect(events.map((e) => e.type)).toContain("quantity_updated");
    expect(events.map((e) => e.type)).toContain("selection_changed");
    expect(events.map((e) => e.type)).toContain("lines_replaced");
    expect(events.map((e) => e.type)).toContain("product_removed");
    expect(events.map((e) => e.type)).toContain("cart_cleared");

    // Persisted in storage and readable by a fresh store
    const rehydrated = createCartStore({ storage });
    expect(rehydrated.getSnapshot().country).toBe("DE");
    expect(rehydrated.getSnapshot().email).toBe("buyer@example.com");

    off();
    store.destroy();
    rehydrated.destroy();
  });

  it("decrements remaining quantity across duplicate productID lines in removeLocalCartLines and subtractOrderLines", () => {
    const store = createCartStore({ storage: createMemoryStorage() });

    store.addProduct({
      productID: "prod_dup",
      quantity: 1,
      amount: 1000,
      metadata: { note: "first" },
    });
    store.addProduct({
      productID: "prod_dup",
      quantity: 2,
      amount: 2000,
      metadata: { note: "second" },
    });
    expect(store.getSnapshot().products).toHaveLength(2);

    // Removing quantity 1 must only remove 1 unit total (first line), leaving the second line intact
    store.removeLocalCartLines([{ id: "prod_dup", quantity: 1 }]);
    const remaining = store.getSnapshot().products;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.amount).toBe(2000);
    expect(remaining[0]?.quantity).toBe(2);

    // Same guarantee for subtractOrderLines when multiple lines share an id
    const subtracted = subtractOrderLines(
      [
        { id: "prod_dup", quantity: 1, tag: "a" },
        { id: "prod_dup", quantity: 2, tag: "b" },
      ],
      [{ id: "prod_dup", quantity: 1 }],
    );
    expect(subtracted).toEqual([{ id: "prod_dup", quantity: 2, tag: "b" }]);

    // Removing across boundary (2 units across lines of qty 1 and qty 2) leaves 1 unit on the second line
    const subtractedAcross = subtractOrderLines(
      [
        { id: "prod_dup", quantity: 1, tag: "a" },
        { id: "prod_dup", quantity: 2, tag: "b" },
      ],
      [{ id: "prod_dup", quantity: 2 }],
    );
    expect(subtractedAcross).toEqual([
      { id: "prod_dup", quantity: 1, tag: "b" },
    ]);

    store.destroy();
  });
});

describe("validate.ts (zero-zod validators)", () => {
  it("parses valid payloads and drops unknown keys", () => {
    expect(
      parseBuyProductArgs({ productID: "p1", email: "a@b.pl", extra: 123 }),
    ).toEqual({ productID: "p1", email: "a@b.pl" });

    expect(parseAddToCartPayload({ id: "p1", quantity: 2 })).toEqual({
      id: "p1",
      isSubscription: false,
      quantity: 2,
    });

    expect(parseCountryList([{ name: "Poland", code: "PL", x: 1 }])).toEqual([
      { name: "Poland", code: "PL" },
    ]);

    expect(
      parseStoredCheckout({
        country: "PL",
        products: [{ id: "l1", productID: "p1", quantity: 1 }],
        unknown: true,
      }),
    ).toEqual({
      country: "PL",
      products: [{ id: "l1", productID: "p1", quantity: 1 }],
    });
  });

  it("throws InvalidInputError on malformed inputs", () => {
    expect(() => parseBuyProductArgs({ productID: 123 })).toThrow(
      InvalidInputError,
    );
    expect(() => parseAddToCartPayload({ id: "p1", quantity: NaN })).toThrow(
      InvalidInputError,
    );
    expect(() => parseCountryList("not-array")).toThrow(InvalidInputError);
    expect(() =>
      parseStoredCheckout({ products: [{ id: "l1", productID: "p1", quantity: 1, amount: -5 }] }),
    ).toThrow(InvalidInputError);
  });
});

describe("cart-snapshot.ts", () => {
  it("writes, reads, prunes unreferenced entries, and detects expired prices", () => {
    let now = 1_700_000_000_000;
    const storage = createMemoryStorage();
    const cache = createCartSnapshotCache({
      projectId: "proj_snap",
      host: "https://bitsnap.pl",
      locale: "pl",
      storage,
      now: () => now,
    });

    cache.write(
      [
        {
          productID: "p1",
          details: {
            id: "p1",
            name: "Course",
            price: 9900,
            currency: "PLN",
            image_url: "https://cdn.bitsnap.pl/img.png",
            pricing: {
              regularPrice: 12000,
              effectivePrice: 9900,
              currency: "PLN",
              referencePrice: {
                windowDays: 30,
                asOf: 1_700_000_000,
                basis: "observed-history",
                historyAvailable: true,
              },
              priceVersion: "v1",
              nextPriceChangeAt: 1_700_003_600,
            },
          },
        },
      ],
      ["p1"],
    );

    const read = cache.read();
    expect(read["p1"]?.details.name).toBe("Course");
    expect(isSnapshotPriceExpired(read["p1"]!.details, now)).toBe(false);
    expect(
      isSnapshotPriceExpired(read["p1"]!.details, 1_700_003_600 * 1000),
    ).toBe(true);

    // Pruning when p1 is no longer referenced
    cache.write([], []);
    expect(cache.read()["p1"]).toBeUndefined();

    cache.destroy();
  });
});
