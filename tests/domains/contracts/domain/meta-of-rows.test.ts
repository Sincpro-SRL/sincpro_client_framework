import assert from "node:assert/strict";

import { defineCollection } from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { metaOfRows } from "@sincpro/client-framework/contracts";
import { fieldLabelOf, recordNameOf } from "@sincpro/client-framework/fields";
import { matching } from "@sincpro/criteria";
import { test } from "vitest";

/** Data nobody described: their words, what names one and how they are searched come out of them. */

const DUES = [
  { id: "c-1", concept: "June", unitPrice: 120, paid_at: "2026-06-04" },
  { id: "c-2", concept: "July", unitPrice: 80, paid_at: null },
];

test("a field reads by its name, however it is written", () => {
  const meta = metaOfRows(DUES, "id");
  assert.deepEqual(
    Object.keys(meta.fields).map((name) => fieldLabelOf(meta, name)),
    ["Id", "Concept", "Unit price", "Paid at"],
  );
  assert.equal(meta.fields["unitPrice"]?.type, "integer");
});

test("one is called by the text that names it, and found by any of its texts", () => {
  const meta = metaOfRows(DUES, "id");
  assert.equal(meta.identity, "id");
  assert.equal(recordNameOf(meta, DUES[0]!), "June");

  // With no conventional name, the first text that is not its key.
  assert.equal(metaOfRows([{ code: "bo", country: "Bolivia" }], "code").display, "country");
});

test("rows with nothing declared are searched by what is typed", async () => {
  const dues = defineCollection({ rows: DUES });
  const { meta } = await readCollection(dues, {});
  const { rows } = await readCollection(dues, matching<(typeof DUES)[number]>(meta!, "jul"));
  assert.deepEqual(
    rows.map(({ id }) => id),
    ["c-2"],
  );
});

test("a use case that answers a page with no structure is drawn by what its rows say", async () => {
  const dues = defineCollection({
    search: () => ({ rows: DUES, cursor: "more", count: { value: 40, exact: true } }),
  });
  const page = await readCollection(dues, {});
  assert.equal(page.meta?.identity, "id");
  assert.equal(fieldLabelOf(page.meta, "unitPrice"), "Unit price");
  assert.equal(page.cursor, "more");
});
