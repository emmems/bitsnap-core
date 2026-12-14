import { describe, expect, it } from "vitest";
import { createBitsnap } from "../src/index";
import { createCartStore } from "../src/cart/index";
import { createTracker, noopTracker, visitorHeaders } from "../src/analytics/index";
import { loadInpostWidget, loadRevolutCheckout } from "../src/express/index";
import { createReturnsClient, getBrowserSessionStorage, initialReturnsStep, reduceReturnsStep } from "../src/returns/index";

describe("SSR safety in pure Node (no window/document/localStorage)", () => {
  it("confirms Node environment has no DOM globals and does not patch BigInt.prototype.toJSON", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    expect(typeof localStorage).toBe("undefined");
    expect(
      (BigInt.prototype as unknown as { toJSON?: unknown }).toJSON,
    ).toBeUndefined();
  });

  it("creates Bitsnap client and cart store safely without storage", () => {
    const client = createBitsnap({ projectId: "ssr_proj" });
    expect(client.config.storage).toBeNull();

    const serverSnap = client.cart.getServerSnapshot();
    expect(serverSnap.products).toEqual([]);
    expect(client.cart.getServerSnapshot()).toBe(serverSnap);

    // In-memory mutations still work during SSR/tests
    client.cart.addProduct({ productID: "p1", quantity: 1 });
    expect(client.cart.getSnapshot().products).toHaveLength(1);
    expect(client.cart.getServerSnapshot().products).toEqual([]);

    const unsub = client.cart.subscribe(() => {});
    unsub();
    client.destroy();
  });

  it("returns noop tracker and empty visitorHeaders in SSR", () => {
    const tracker = createTracker({ projectKey: "abc123" });
    expect(tracker).toBe(noopTracker);
    expect(() => tracker.page("catalog")).not.toThrow();
    expect(visitorHeaders("abc123")).toEqual({});
  });

  it("returns undefined sessionStorage and works with pure returns state machine in SSR", () => {
    expect(getBrowserSessionStorage()).toBeUndefined();
    const client = createReturnsClient();
    expect(typeof client.listReturnOrders).toBe("function");

    const step0 = initialReturnsStep(false);
    expect(step0).toEqual({ name: "email" });
    const step1 = reduceReturnsStep(step0, { type: "CODE_SENT" });
    expect(step1).toEqual({ name: "code" });
    const step2 = reduceReturnsStep(step1, { type: "AUTHENTICATED" });
    expect(step2).toEqual({ name: "orders" });
  });

  it("rejects browser-only widget loaders cleanly in SSR", async () => {
    await expect(loadInpostWidget("production")).rejects.toThrow(/browser/i);
    await expect(loadRevolutCheckout("prod")).rejects.toThrow(/browser/i);
  });

  it("createCartStore works with default options in SSR", () => {
    const store = createCartStore();
    expect(store.getSnapshot().products).toEqual([]);
    expect(store.getServerSnapshot().products).toEqual([]);
    store.destroy();
  });
});
