import assert from "node:assert/strict";

import { BoundedContext, Command, failureOf, servicesWith } from "@sincpro/client-framework";

class Throttled extends Error {
  readonly failureKind = "unavailable";
  readonly retryAfter = 30;
}

const throttled = failureOf(new Throttled("slow down"));
assert.equal(throttled.kind, "unavailable");
assert.equal(throttled.retryable, true);
assert.equal(throttled.retryAfter, 30);

class PriceNotFound extends Error {}

class CommandTotal extends Command<number> {
  constructor(readonly sku: string) {
    super();
  }
}

const { Feature } = servicesWith<object>();
const sales = new BoundedContext<object>("sales");

class Total extends Feature<CommandTotal, number> {
  execute(): number {
    throw new PriceNotFound("no price");
  }
}
sales.feature(CommandTotal, { name: "Total" })(Total);
sales.addFeatureErrorHandler((error) => {
  if (error instanceof PriceNotFound) return 0;
  throw error;
});

assert.equal(await sales.execute(new CommandTotal("x")), 0);
