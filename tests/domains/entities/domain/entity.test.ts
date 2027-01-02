import assert from "node:assert/strict";

import {
  type ClientContract,
  defineCollection,
  defineEntity,
  defineRecord,
  type Entity,
  type MetaOf,
  operation,
  type RecordOf,
  type ResourceRef,
} from "@sincpro/client-framework";
import { isCollectionDefinition } from "@sincpro/client-framework/collections";
import { metasOf, targeted } from "@sincpro/client-framework/contracts";
import {
  ARCHIVED_PARAM,
  archivedOfRef,
  openedBy,
  PICK_PARAM,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
} from "@sincpro/client-framework/entities";
import { isRecordDefinition } from "@sincpro/client-framework/records";
import type { Expression } from "@sincpro/criteria";
import { test } from "vitest";

import contract from "../../../support/forge-contract/project.contract.json";
import { operations } from "../../../support/forge-contract/project/adapters/generated/client";
import {
  issueEntity,
  projectEntity,
} from "../../../support/forge-contract/project/adapters/generated/entities";

type Payment = { id: string; member_id: string; amount: string };

/** An operation as a contract writes it, with no wire: an entity never needs one. */
function of<I, O>(identity: string, role: string, entities: string[], targets = {}) {
  return operation<I, O>({ identity, role, query: role !== "command", entities, targets });
}

/** What a contract says of a payment: typed by the record, with nothing of it known yet. */
const paymentMeta = {
  identity: "id",
  fields: {},
} as unknown as MetaOf<Payment>;

const paymentOperations = {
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
  refund: of<{ payment_id: string; reason: string }, null>(
    "members.CommandRefundPayment",
    "command",
    ["Payment"],
    { Payment: "payment_id" },
  ),
};

const payments = defineEntity({
  name: "Payment",
  boundedContext: "members",
  meta: paymentMeta,
  collection: { search: paymentOperations.search },
  record: {
    get: paymentOperations.get,
    commands: { refund: paymentOperations.refund },
  },
});

test("an entity is a name over who answers for many of them, and for one: no route, no verb", () => {
  assert.equal(payments.key, "members:payment");
  assert.equal(payments.name, "Payment");
  assert.equal(payments.boundedContext, "members");
  assert.equal(payments.collection.search, paymentOperations.search);
  assert.equal(payments.record.get, paymentOperations.get);
  assert.equal(payments.record.commands.refund.identity, "members.CommandRefundPayment");
  assert.equal(payments.record.drafts, false);
  assert.deepEqual(payments.summary, {});
  assert.doesNotMatch(JSON.stringify(payments), /"path"|"method"/);
});

test("its collection and its record are of it: its name, its key and its structure", () => {
  for (const part of [payments.collection, payments.record]) {
    assert.equal(part.key, "members:payment");
    assert.equal(part.name, "Payment");
    assert.equal(part.meta, paymentMeta);
  }
  // Defined apart, they are the same ones: nothing of how they answer changes.
  const own = defineCollection({ meta: paymentMeta, search: paymentOperations.search });
  const named = defineEntity({
    name: "Payment",
    boundedContext: { name: "members" },
    meta: paymentMeta,
    collection: own,
  });
  assert.equal(named.collection.search, own.search);
  assert.equal(named.key, "members:payment");
  // Nobody opens one of them, and asking for it does not compile.
  const nobody: undefined = named.record;
  assert.equal(nobody, undefined);
});

test("what tells one from another is one field for all of it, and what each part says counts", () => {
  type Invoice = { number: string; customer: string; photo: string };
  const described = { name: "Invoice", boundedContext: "sales" } as const;
  const numbered = { identity: "number", fields: {} } as unknown as MetaOf<Invoice>;
  const invoices = defineCollection<Invoice>({ rows: [] });
  const invoice = defineRecord<Invoice>({ identity: "number", summary: { image: "photo" } });

  // Said by one of them, it is of the others: the usual one is what nobody said.
  const named = defineEntity({ ...described, collection: invoices, record: invoice });
  for (const part of [named, named.collection, named.record]) {
    assert.equal(part.identity, "number");
    assert.deepEqual(part.summary, { image: "photo" });
  }
  assert.equal(
    defineEntity({ ...described, meta: numbered, collection: invoices }).collection.identity,
    "number",
  );

  const byCustomer = defineCollection<Invoice>({ rows: [], identity: "customer" });
  assert.throws(
    () => defineEntity({ ...described, meta: numbered, collection: byCustomer }),
    /"sales:invoice" is identified by "number" and by "customer": by one/,
  );
  assert.throws(
    () => defineEntity({ ...described, collection: byCustomer, record: invoice }),
    /by "customer" and by "number"/,
  );
});

test("what was told of a record is a definition once it is defined, whatever it was told", () => {
  const told = { key: "post", drafts: true, get: paymentOperations.get };
  const { record } = defineEntity({
    name: "Post",
    boundedContext: "blog",
    record: told,
  });
  assert.deepEqual(record.commands, {});
  assert.equal(record.drafts, true);
  assert.equal(isRecordDefinition(told), false);
  assert.equal(isRecordDefinition(record), true);
  // One in hand may have fields called so: it is what is shown, and nobody answers for it.
  assert.equal(isRecordDefinition({ key: "post-1", drafts: 3, summary: "On doors" }), false);
  assert.equal(isCollectionDefinition({ key: "account-1", opening: "120.00" }), false);
});

test("a structure with a name is an entity: nobody lists it nor opens it", () => {
  const named = defineEntity({
    name: "Payment",
    boundedContext: "members",
    meta: paymentMeta,
  });
  assert.equal(named.collection, undefined);
  assert.equal(named.record, undefined);
  assert.deepEqual(named.ref("p1"), { domain: "members", kind: "payment", id: "p1" });
});

test("a command's record goes in the field its operation's targets name for it", () => {
  const { refund } = paymentOperations;
  assert.deepEqual(targeted("Payment", refund, "p 1", { reason: "duplicado" }), {
    reason: "duplicado",
    payment_id: "p 1",
  });
  // Nobody said its name, and the operation names one record: it is that one.
  assert.deepEqual(targeted(undefined, refund, "p 1"), { payment_id: "p 1" });
  // Without an id — a command that creates —, or without a target, as given.
  assert.deepEqual(targeted("Payment", refund, undefined, { reason: "x" }), { reason: "x" });
  assert.deepEqual(targeted("Payment", paymentOperations.search, "p1", { q: "a" }), {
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
  assert.deepEqual(targeted("Payment", archive, "p1"), { payment_ids: ["p1"] });
});

test("the generated entities say who answers for many, and who for one", () => {
  assert.equal(
    issueEntity.collection.search,
    operations.CommandListIssues,
    "what is listed is the collection's",
  );
  assert.equal(issueEntity.record.commands.send, operations.CommandSendIssue);
  // Opening an issue names none — it is not there yet —, and it is on a project: each one's.
  assert.equal(issueEntity.collection.commands.open, operations.CommandOpenIssue);
  assert.equal(projectEntity.record.commands.openIssue, operations.CommandOpenIssue);
  // Edited through `Edit`, a project is read with the caller's draft.
  assert.equal(projectEntity.record.drafts, true);
  assert.equal(projectEntity.record.save, operations.CommandEditProject);
  assert.equal(issueEntity.record.drafts, false);
});

test("a generated entity carries its model, the contract's: a face that imports it draws it", () => {
  const models = metasOf(contract as unknown as ClientContract, "project");
  assert.deepEqual(issueEntity.meta, models[issueEntity.key]);
  assert.deepEqual(projectEntity.meta, models[projectEntity.key]);
  assert.equal(issueEntity.meta?.aggregate, "Issue");
  // Defined without one, an entity has none: a screen's store says what it knows.
  const bare = defineEntity({ name: "Payment", boundedContext: "members" });
  assert.equal(bare.meta, undefined);
});

test("an entity is opened by its name, which takes no space nor a colon", () => {
  const named = (name: string) => defineEntity({ name, boundedContext: "members" });
  assert.equal(named("ProjectEvent").key, "members:project_event");
  assert.throws(() => named("Late payment"), /neither takes spaces nor ":"/);
  assert.throws(() => named("members:payment"), /neither takes spaces nor ":"/);
});

test("what a reference opens is a record, or a new one with what it starts with", () => {
  assert.equal(openedBy(payments.ref("p1")), "p1");
  assert.deepEqual(openedBy(payments.newRef({ amount: "5" })), { new: { amount: "5" } });
  assert.deepEqual(openedBy(payments.newRef()), { new: {} });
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

test("a cut of the archived ones opens the list on them", () => {
  const cut = { field: "member_id", operator: "=", value: "m-1" } as const;
  assert.equal(archivedOfRef(payments.listRef(cut, "María", "only")), "only");
  assert.equal(archivedOfRef(payments.listRef(cut, "María")), undefined);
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

test("an entity keeps the type of its records, and any of them is an entity", () => {
  const record: RecordOf<typeof payments> = { id: "p1", member_id: "m", amount: "1" };
  // Typed as a payment, not AnyRecord: its amount is text, with no cast.
  const amount: string = record.amount;
  assert.equal(amount, "1");
  const loose: Entity = payments;
  assert.equal(loose.listRef({ field: "anything", operator: "=", value: 1 }).kind, "payment");
});

test("a write cannot be installed as an automatic read", () => {
  const charge = operation({
    identity: "members.Charge",
    role: "command",
    query: false,
    entities: ["Payment"],
    targets: {},
  });
  // A write must not run while mounting a list, nor while opening a record.
  assert.throws(
    () => defineCollection({ search: charge }),
    /members.Charge writes: a collection is searched by a query/,
  );
  assert.throws(
    () => defineRecord({ get: charge }),
    /members.Charge writes: a record is read by a query/,
  );
});
