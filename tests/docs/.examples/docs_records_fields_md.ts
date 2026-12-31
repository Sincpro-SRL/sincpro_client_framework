import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import {
  fieldKindOf,
  fieldLabelOf,
  installClientCopy,
  installCurrency,
  installRegion,
  SPANISH_CLIENT_COPY_TU,
  textOf,
} from "@sincpro/client-framework/records";

const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    amount: field.number({ exact: true, label: "Amount", widget: "money" }),
    due_date: field.date({ label: "Due date" }),
    is_paid: field.boolean({ label: "Paid" }),
  },
});

installRegion("es-BO");
installCurrency("BOB");
installClientCopy(SPANISH_CLIENT_COPY_TU);

assert.equal(fieldLabelOf(dueMeta, "amount"), "Amount");
assert.equal(textOf(dueMeta, "amount", "1150.5", "es")?.replace(/\s/g, " "), "Bs 1.150,50");
assert.equal(textOf(dueMeta, "due_date", "2026-12-31", "es"), "31/12/2026");
assert.equal(textOf(dueMeta, "is_paid", true, "es"), "sí");
assert.deepEqual(fieldKindOf(dueMeta, "is_paid"), { kind: "boolean" });

installRegion(undefined);
installCurrency(undefined);
installClientCopy({});
