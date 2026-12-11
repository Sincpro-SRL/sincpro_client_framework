import assert from "node:assert/strict";

import {
  Decimal,
  entityRefOf,
  isEntityId,
  Money,
  newEntityId,
  parseEntityRef,
} from "@sincpro/client-framework";

assert.equal(0.1 + 0.2 === 0.3, false);
assert.equal(Decimal.of("0.1").plus("0.2").toString(), "0.3");

const line = new Money("10.50", "BOB").times(3);
assert.equal(JSON.stringify(line), JSON.stringify({ amount: "31.50", currency: "BOB" }));
assert.throws(() => line.plus(new Money("1", "USD")));

const id = newEntityId();
assert.ok(isEntityId(id));
const ref = entityRefOf({ boundedContext: "billing", entity: "Invoice", key: id });
assert.deepEqual(parseEntityRef(ref), {
  boundedContext: "billing",
  entity: "Invoice",
  key: id,
});
