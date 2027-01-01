import assert from "node:assert/strict";

import {
  ARCHIVED_PARAM,
  archivedOfRef,
  type ClientContract,
  entity,
  metasOf,
  operation,
  PICK_PARAM,
  type RecordOf,
  type Records,
  records,
  type ResourceRef,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
  targeted,
} from "@sincpro/client-framework";
import type { Expression } from "@sincpro/criteria";
import { test } from "vitest";

import contract from "../../../support/forge-contract/project.contract.json";
import {
  issues,
  projects,
} from "../../../support/forge-contract/project/adapters/generated/entities";

type Payment = { id: string; member_id: string; amount: string };

/** An operation as a contract writes it, with no wire: an entity never needs one. */
function of<I, O>(identity: string, role: string, entities: string[], targets = {}) {
  return operation<I, O>({ identity, role, query: role !== "command", entities, targets });
}

const payments = records(entity<Payment>("members:payment", { model: "Payment" }), {
  search: of<undefined, { payments: Payment[]; count?: unknown }>(
    "members.QueryListPayments",
    "search",
    ["Payment"],
  ),
  get: of<{ id: string }, { payment: Payment }>(
    "members.QueryGetPayment",
    "get",
    ["Payment"],
    {
      Payment: "id",
    },
  ),
  commands: {
    refund: of<{ payment_id: string; reason: string }, null>(
      "members.CommandRefundPayment",
      "command",
      ["Payment"],
      { Payment: "payment_id" },
    ),
  },
});

test("an entity is an index over its operations: no route, no verb", () => {
  assert.equal(payments.key, "members:payment");
  assert.equal(payments.model, "Payment");
  assert.equal(payments.operations.search.identity, "members.QueryListPayments");
  assert.equal(payments.operations.get?.role, "get");
  assert.equal(payments.operations.commands.refund.identity, "members.CommandRefundPayment");
  assert.equal(payments.drafts, false);
  assert.deepEqual(payments.summary, {});
  assert.doesNotMatch(JSON.stringify(payments.operations), /"path"|"method"/);
});

test("a Command's record goes in the field its operation's targets name for the model", () => {
  const refund = payments.operations.commands.refund;
  assert.deepEqual(targeted(payments, refund, "p 1", { reason: "duplicado" }), {
    reason: "duplicado",
    payment_id: "p 1",
  });
  // Without an id — a Command that creates —, or without a target, as given.
  assert.deepEqual(targeted(payments, refund, undefined, { reason: "x" }), { reason: "x" });
  assert.deepEqual(targeted(payments, payments.operations.search, "p1", { q: "a" }), {
    q: "a",
  });
});

test("a target that holds many keys gets the record's id as a list of one", () => {
  const archive = operation<{ payment_ids: string[] }, null>({
    identity: "members.CommandArchivePayments",
    role: "command",
    query: false,
    entities: ["Payment"],
    targets: { Payment: "payment_ids" },
    many: ["Payment"],
  });
  assert.deepEqual(targeted(payments, archive, "p1"), { payment_ids: ["p1"] });
});

test("the generated entities index the client's own operations, by role and by name", () => {
  assert.equal(issues.operations.search.identity, "sincpro-forge-project.CommandListIssues");
  assert.equal(
    issues.operations.commands.send.identity,
    "sincpro-forge-project.CommandSendIssue",
  );
  // A Command of two entities is each one's: opening an issue is the project's too.
  assert.equal(issues.operations.commands.open, projects.operations.commands.openIssue);
  // Edited through `Edit`, a project is read with the caller's draft.
  assert.equal(projects.drafts, true);
  assert.equal(projects.operations.edit?.mints, "id");
  assert.equal(issues.drafts, false);
});

test("grouping a search leaves the declared record type intact", () => {
  type Answer = {
    payments: Payment[];
    groups?: { key: unknown; count: number }[] | null;
    groups_count?: number | null;
    count?: unknown;
  };
  const grouped = records(entity<Payment>("members:payment", { model: "Payment" }), {
    search: of<undefined, Answer>("members.QueryListPayments", "search", ["Payment"]),
  });
  const record: RecordOf<typeof grouped> = {
    id: "p1",
    member_id: "m",
    amount: "1",
  };
  // Typed as a payment, not AnyRecord: its amount is text, with no cast.
  const amount: string = record.amount;
  assert.equal(amount, "1");
  assert.equal(grouped.model, "Payment");
});

test("a generated entity carries its model, the contract's: a face that imports it draws it", () => {
  const models = metasOf(contract as unknown as ClientContract, "project");
  assert.deepEqual(issues.meta, models[issues.key]);
  assert.deepEqual(projects.meta, models[projects.key]);
  assert.equal(issues.meta?.aggregate, "Issue");
  // Declared by hand without one, an entity has none: a screen's store says what it knows.
  assert.equal(payments.meta, undefined);
});

test("an entity key is domain:kind, said when it is declared", () => {
  assert.throws(
    () =>
      records(entity<Payment>("payment", { model: "Payment" }), {
        search: payments.operations.search,
      }),
    /entity key "payment" is not domain:kind/,
  );
});

test("a chooser carries the picker's cut, and reads it back as the expression it was", () => {
  const cut: Expression = { field: "id", operator: "not in", value: ["C-001", "C-004"] };
  const ref = payments.chooserRef("Glo", cut);
  assert.equal(ref.params?.[SCOPE_PARAM], JSON.stringify(cut));
  assert.deepEqual(scopeOfRef(ref), cut);
  assert.equal(scopeOfRef(payments.chooserRef("Glo")), undefined);
});

test("a chooser carries which archived records it offers apart from the cut, as a criteria does", () => {
  const ref = payments.chooserRef(undefined, undefined, "only");
  assert.equal(ref.params?.[ARCHIVED_PARAM], "only");
  assert.equal(archivedOfRef(ref), "only");
  assert.equal(scopeOfRef(ref), undefined);
  assert.equal(archivedOfRef(payments.chooserRef("Glo")), undefined);
  // Typed in an address bar: a value the engine does not know is none, never an error.
  assert.equal(archivedOfRef({ params: { [ARCHIVED_PARAM]: "deleted" } }), undefined);
});

test("a cut typed in an address bar that does not read is no cut, never an error", () => {
  assert.equal(scopeOfRef({ params: { [SCOPE_PARAM]: "{not json" } }), undefined);
  assert.equal(scopeOfRef({ params: { [SCOPE_PARAM]: '{"name":"Globex"}' } }), undefined);
});

test("a list opened under a cut carries the cut and whose it is, and reads both back", () => {
  const cut = { field: "member_id", operator: "=", value: "m-1" } as const;
  const ref: ResourceRef = payments.listRef(cut, "María");
  // It is the list, never a chooser: no row answers anyone.
  assert.equal(ref.params?.[PICK_PARAM], undefined);
  assert.equal(ref.id, undefined);
  assert.deepEqual(ref, {
    domain: "members",
    kind: "payment",
    params: { [SCOPE_PARAM]: JSON.stringify(cut), [SCOPE_NAME_PARAM]: "María" },
  });
  assert.equal(SCOPE_NAME_PARAM, "of");
  assert.deepEqual(scopeOfRef(ref), cut);
  assert.equal(scopeNameOf(ref), "María");
});

test("a cut without a name says nothing of whose it is", () => {
  const cut = { field: "member_id", operator: "=", value: "m-1" } as const;
  for (const ref of [
    payments.listRef(cut),
    payments.listRef(cut, ""),
    payments.listRef(cut, " "),
  ]) {
    assert.equal(SCOPE_NAME_PARAM in (ref.params ?? {}), false);
    assert.equal(scopeNameOf(ref), undefined);
  }
  assert.equal(scopeNameOf({ params: { [SCOPE_NAME_PARAM]: "" } }), undefined);
  assert.equal(scopeNameOf({}), undefined);
});

test("records keep the model type when composed with operations", () => {
  const record: RecordOf<typeof payments> = {
    id: "p1",
    member_id: "m",
    amount: "1",
  };
  // @ts-expect-error — a cut over a field a payment does not have
  const wrong = payments.listRef({ field: "nope", operator: "=", value: 1 });
  const loose: Records = payments;
  assert.equal(record.id, "p1");
  assert.equal(wrong.kind, "payment");
  assert.equal(loose.listRef({ field: "anything", operator: "=", value: 1 }).kind, "payment");
});

test("a write cannot be installed as an automatic read", () => {
  const model = entity<Payment>("members:payment", { model: "Payment" });
  const charge = operation({
    identity: "members.Charge",
    role: "command",
    query: false,
    entities: ["Payment"],
    targets: {},
  });
  assert.throws(
    // @ts-expect-error A write must not run while mounting a list.
    () => records(model, { search: charge }),
    /search must be a query/,
  );
  assert.throws(
    // @ts-expect-error A write must not run while opening a detail.
    () => records(model, { get: charge }),
    /get must be a query/,
  );
  // @ts-expect-error Metadata belongs to the definition, not a capability.
  records(model, { search: payments.operations.search, meta: {} });
});
