import assert from "node:assert/strict";

import { defineMeta, defineRecord, field, TransportError } from "@sincpro/client-framework";
import { fieldsOfRecord, readField, useRecord } from "@sincpro/client-framework/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/** What one field of a form says, with nobody drawing it: what a browser and a phone both read. */
const visitMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    place: field.text({ label: "Place", required: true }),
    receipt: field.embedded(
      defineMeta({
        identity: "number",
        fields: { number: field.text({ label: "Number" }), amount: field.number() },
      }),
    ),
  },
});

test("a field says its value, its hints and what was refused of it, by its name or by its path", async () => {
  const { container } = installDocument();
  const visit = defineRecord({
    meta: visitMeta,
    get: (id) => ({ id, place: "Shop", receipt: { number: "R-1", amount: 10 } }),
    save: () => {
      throw new TransportError("/visits", 422, {
        kind: "invalid",
        title: "Invalid",
        status: 422,
        errors: [{ pointer: "/receipt/number", detail: "It is taken" }],
      } as never);
    },
  });
  let now!: ReturnType<typeof useRecord<Record<string, unknown>>>;
  function Screen() {
    now = useRecord(visit, "v-1") as never;
    return null;
  }
  const root = createRoot(container());
  const after = async (gesture: () => unknown) => {
    await act(async () => void (await gesture()));
    await act(() => new Promise<void>((done) => setTimeout(done, 5)));
  };
  await after(() => root.render(<Screen />));
  const say = (name: string) => readField(fieldsOfRecord(now), name);

  assert.equal(say("place").value, "Shop");
  assert.equal(say("place").isRequired, true);
  assert.equal(say("id").isReadonly, true);
  assert.equal(say("receipt.number").value, "R-1");
  assert.equal(say("place").ownerId, "v-1");

  await after(() => say("receipt.number").set("receipt.number", "R-2"));
  assert.deepEqual(now.edit.values["receipt"], { number: "R-2", amount: 10 });
  await after(() => now.edit.save());
  assert.equal(say("receipt.number").error, "It is taken");
  assert.equal(say("receipt").error, "It is taken");
  assert.equal(say("place").error, undefined);
  await after(() => root.unmount());
});
