import { TransportError } from "@sincpro/client-framework";
import { retryKeys } from "@sincpro/client-framework/server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

describe("the key of a gesture", () => {
  it("is the same while nobody knows whether it ran, and another once it is answered", () => {
    const keys = retryKeys();
    const first = keys.keyFor({ amount: 10 });
    keys.settle(new TransportError("/payments", null, null));
    expect(keys.keyFor({ amount: 10 })).toBe(first);

    keys.settle(null);
    expect(keys.keyFor({ amount: 10 })).not.toBe(first);
  });

  it("is made where the page is not served over https", () => {
    // On `http` and an address of the local network, a browser offers no `randomUUID`.
    const { crypto } = globalThis;
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes),
    });

    const [one, other] = [retryKeys(), retryKeys()];
    expect(one.keyFor({ amount: 10 })).not.toBe(other.keyFor({ amount: 10 }));
  });
});
