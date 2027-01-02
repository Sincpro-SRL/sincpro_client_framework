import assert from "node:assert/strict";

import {
  explain,
  operation,
  type OperationTransport,
  TransportError,
} from "@sincpro/client-framework";
import type { Operation } from "@sincpro/client-framework/contracts";
import { withRepeatableReadings } from "@sincpro/client-framework/domains/queries/domain/repeatable";
import { test } from "vitest";

const sale = { entities: ["Sale"], targets: { Sale: "id" } };
const reads = operation({
  identity: "sales.QueryGetSale",
  role: "get",
  query: true,
  ...sale,
});
const writes = operation({
  identity: "sales.CommandPaySale",
  role: "command",
  query: false,
  ...sale,
});

const failing = (error: unknown): OperationTransport =>
  withRepeatableReadings({ call: () => Promise.reject(error) });

const failureOf = (operations: OperationTransport, called: Operation) =>
  operations.call(called, {}).then(
    () => assert.fail("it answered"),
    (error: unknown) => error,
  );

test("with no answer, a reading may be asked again and a write is checked first", async () => {
  const read = explain(await failureOf(failing(new TransportError("/x", null, null)), reads));
  assert.equal(read.retryable, true);
  assert.equal(read.sentence, "Try again in a few minutes.");
  const wrote = explain(
    await failureOf(failing(new TransportError("/x", null, null)), writes),
  );
  assert.equal(wrote.retryable, false);
  assert.match(wrote.sentence, /Read it again before repeating it/);
});

test("a reading that was refused is still refused", async () => {
  const problem = {
    kind: "permission_denied" as const,
    reason: "NOT_YOURS",
    detail: "It is another company's.",
    next_step: "ask_for_access" as const,
    retryable: false,
    errors: [],
    extensions: {},
  };
  const refused = await failureOf(failing(new TransportError("/x", 403, problem)), reads);
  assert.equal(explain(refused).retryable, false);
});
