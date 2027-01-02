import assert from "node:assert/strict";

import {
  defineMeta,
  field,
  memoryTransport,
  restOperations,
  restTransport,
} from "@sincpro/client-framework";
import { targeted } from "@sincpro/client-framework/contracts";
import {
  outOfReach,
  proposedOf,
  typedToAsk,
} from "@sincpro/client-framework/domains/records/domain/computed";
import {
  carriedOf,
  withoutBlankLines,
} from "@sincpro/client-framework/domains/records/domain/edit";
import {
  adviceAt,
  canCreate,
  changesOf,
  computedLocally,
  errorAt,
  errorsByField,
  fieldStateOf,
  type FieldStates,
  historyOf,
  linePlacesOf,
  lineStatesOf,
  missingOf,
  needsPreview,
  needsToReach,
  pathOf,
  readRecord,
} from "@sincpro/client-framework/records";
import { installTimeZone } from "@sincpro/client-framework/values";
import { labelOf, type Meta } from "@sincpro/criteria";
import { test, vi } from "vitest";

import { restEntity } from "../../../support/screens/entidad";
import { eventoMeta, servidorVentas } from "../../../support/screens/servidor";
import { facturaMeta, FACTURAS, facturas } from "../../../support/screens/ventas";

const factura = FACTURAS[6]!; // draft, cash

test("a hint is evaluated over what is on screen: card makes its reference required", () => {
  const cash = { ...factura, payment: "cash" };
  const card = { ...factura, payment: "card" };
  assert.deepEqual(fieldStateOf(facturaMeta, "card_reference", cash), {
    readonly: false,
    required: false,
    visible: false,
  });
  assert.equal(fieldStateOf(facturaMeta, "card_reference", card).required, true);
  assert.deepEqual(missingOf(facturaMeta, { ...card, card_reference: "" }), [
    "card_reference",
  ]);
});

test("readonly_when: the payment of a posted invoice is not edited", () => {
  assert.equal(fieldStateOf(facturaMeta, "payment", factura).readonly, false);
  assert.equal(
    fieldStateOf(facturaMeta, "payment", { ...factura, state: "posted" }).readonly,
    true,
  );
});

/** A task: its reason is asked for once it is late, its note is its owner's to write, the place is
 *  shown from the day it starts, and its minutes are not changed once that day is over. */
const taskMeta = defineMeta({
  aggregate: "Task",
  identity: "id",
  fields: {
    id: field.text(),
    due: field.date(),
    starts_at: field.datetime(),
    minutes: {
      ...field.integer(),
      readonly_when: { field: "starts_at", operator: "<", value: { $: "today" } },
    },
    reason: {
      ...field.text(),
      required_when: { field: "due", operator: "<", value: { $: "today" } },
    },
    place: {
      ...field.text(),
      visible_when: { field: "starts_at", operator: "<=", value: { $: "today" } },
    },
    note: {
      ...field.text(),
      readonly_when: {
        field: "owner",
        operator: "!=",
        value: { $: "context", key: "user_id" },
      },
    },
  },
});

test("«today» in a hint is the day it is where the business is, not in Greenwich", () => {
  installTimeZone("America/La_Paz");
  // Ten at night of the 9th in La Paz: the 10th already began in Greenwich.
  vi.useFakeTimers({ now: new Date("2026-03-10T02:00:00Z") });
  try {
    const due = (day: string) => fieldStateOf(taskMeta, "reason", { due: day }).required;
    assert.deepEqual([due("2026-03-08"), due("2026-03-09")], [true, false]);
    // The 9th, there, goes from four in the morning in Greenwich to four of the 10th.
    const starts = (at: string) => fieldStateOf(taskMeta, "place", { starts_at: at }).visible;
    assert.equal(starts("2026-03-09T04:00:00Z"), true);
    assert.equal(starts("2026-03-10T04:00:00Z"), false);
    const over = (at: string) =>
      fieldStateOf(taskMeta, "minutes", { starts_at: at }).readonly;
    assert.deepEqual(
      [over("2026-03-09T03:59:59Z"), over("2026-03-09T04:00:00Z")],
      [true, false],
    );
  } finally {
    vi.useRealTimers();
    installTimeZone(undefined);
  }
});

test("a hint over what only the server knows does not hold here: its word says it", () => {
  assert.equal(fieldStateOf(taskMeta, "note", { owner: "ana" }).readonly, false);
  const said = { note: { readonly: true } };
  assert.equal(fieldStateOf(taskMeta, "note", { owner: "ana" }, said).readonly, true);
});

test("the server's word on a field wins over the hint", () => {
  const state = fieldStateOf(facturaMeta, "card_reference", factura, {
    card_reference: { visible: true, required: true },
  });
  assert.deepEqual(state, { readonly: false, required: true, visible: true });
});

test("only what changed travels", () => {
  assert.deepEqual(changesOf(factura, { notes: "x", payment: factura.payment }), {
    notes: "x",
  });
});

test("a field's error is read from the problem's JSON pointer", () => {
  const errors = errorsByField([
    { pointer: "/card_reference", detail: "Falta." },
    { pointer: "/values/notes/0", detail: "Larga." },
  ]);
  assert.deepEqual(errors, { card_reference: "Falta.", "notes/0": "Larga." });
  // A field is invalid when an error points at it or inside it.
  assert.equal(errorAt(errors, "notes"), "Larga.");
  assert.equal(errorAt(errors, "card_reference"), "Falta.");
  assert.equal(errorAt(errors, "discount"), undefined);
});

test("a line's cell error keeps its whole path, from a pointer written as a fragment", () => {
  // sincpro_framework writes `#/values/lines/1/qty` (RFC 6901 as a URI fragment): the "#" used
  // to leave every error under the key "#", and a cell's error fell on the whole field.
  const errors = errorsByField([
    { pointer: "#/values/lines/1/qty", detail: "La cantidad tiene que ser mayor a cero." },
    { pointer: "#/values/discount", detail: "Hasta 50 %." },
    { pointer: "#/values/lines/1/price", detail: "Bajo el costo." },
  ]);
  assert.deepEqual(errors, {
    "lines/1/qty": "La cantidad tiene que ser mayor a cero.",
    discount: "Hasta 50 %.",
    "lines/1/price": "Bajo el costo.",
  });
  assert.equal((errors as Record<string, string>)["#"], undefined);
  assert.equal(errorAt(errors, "lines"), "La cantidad tiene que ser mayor a cero.");
  assert.equal(errorAt(errors, "lines/1"), "La cantidad tiene que ser mayor a cero.");
  assert.equal(errorAt(errors, "lines/0"), undefined);
  // The first word for a place wins; an escaped "/" in a name is read back.
  assert.deepEqual(
    errorsByField([
      { pointer: "#/values/a~1b", detail: "uno" },
      { pointer: "/a~1b", detail: "dos" },
    ]),
    { "a/b": "uno" },
  );
});

test("a warning lands where an error would, by its path or else its field", () => {
  const advice = [
    { message: "Precio bajo el costo", field: "lines", path: ["lines", 1, "price"] },
    { message: "Descuento alto", field: "discount" },
    { message: "Sobre la factura" },
  ];
  assert.equal(pathOf(["lines", 1, "price"]), pathOf("#/values/lines/1/price"));
  assert.deepEqual(
    adviceAt(advice, "lines/1").map((one) => one.message),
    ["Precio bajo el costo"],
  );
  assert.deepEqual(adviceAt(advice, "lines/0"), []);
  assert.deepEqual(
    adviceAt(advice, "discount").map((one) => one.message),
    ["Descuento alto"],
  );
});

test("each line's states are the server's items, by the line — never a state of the field", () => {
  const fromServer: FieldStates = {
    lines: {
      required: true,
      items: {
        "0192a": { price: { readonly: true } },
        "1": { quantity: { required: true } },
      },
    },
  };
  assert.deepEqual(fieldStateOf(null, "lines", {}, fromServer), {
    readonly: false,
    required: true,
    visible: true,
  });
  // A line with an identity is named by it, wherever it moved; one with none, by its position.
  const named = { id: "0192a", price: "10" };
  assert.deepEqual(lineStatesOf(fromServer, "lines", named, 4, "id"), {
    price: { readonly: true },
  });
  assert.deepEqual(lineStatesOf(fromServer, "lines", { price: "1" }, 1, "id"), {
    quantity: { required: true },
  });
  assert.equal(
    fieldStateOf(null, "price", {}, lineStatesOf(fromServer, "lines", named, 4, "id"))
      .readonly,
    true,
  );
  assert.equal(lineStatesOf(fromServer, "notes", named, 0, "id"), undefined);
});

test("a line is looked for under its identity first, then under its position", () => {
  assert.deepEqual(linePlacesOf("lines", { id: "0192a" }, 2, "id"), [
    "lines/0192a",
    "lines/2",
  ]);
  assert.deepEqual(linePlacesOf("lines", { qty: 1 }, 2, "id"), ["lines/2"]);
});

test("a history reads the event's own label and says the rest with the events' words", () => {
  const [entry] = historyOf(
    [
      {
        id: "e1",
        created_at: "2026-10-31T12:00:00Z",
        entity_type: "Factura",
        entity_id: "F-1",
        label: { default: "Confirmed", es: "Confirmada" },
        from_state: "Borrador",
        to_state: "Publicada",
      },
    ],
    eventoMeta,
    "es",
  );
  assert.deepEqual(entry, {
    id: "e1",
    label: "Confirmada",
    at: "2026-10-31T12:00:00Z",
    detail: "Antes: Borrador · Ahora: Publicada",
  });
});

test("a fact of sincpro_framework 3.37 says who did it, and its envelope stays out of the detail", () => {
  const [entry] = historyOf(
    [
      {
        name: "ventas.v1.deleted",
        id: "e2",
        created_at: "2026-11-16T23:00:00Z",
        entity_type: "Factura",
        entity_id: "F-1",
        entity_display: "F-1",
        actor: "juan",
        label: { default: "Deleted", es: "Se eliminó" },
        to_state: "Anulada",
      },
    ],
    eventoMeta,
    "es",
  );
  assert.deepEqual(entry, {
    id: "e2",
    label: "Se eliminó",
    at: "2026-11-16T23:00:00Z",
    by: "juan",
    detail: "Ahora: Anulada",
    // A deletion is the framework's own fact of a record's life: its colour is known.
    tone: "bad",
  });
});

test("an edit reads as each field before and after, in the words it had then", () => {
  const [entry] = historyOf(
    [
      {
        name: "ddd.entity.v1.updated",
        id: "e3",
        created_at: "2026-11-16T23:00:00Z",
        entity_id: "F-1",
        label: { default: "Updated", es: "Se actualizó" },
        changes: { state: ["draft", "paid"], notes: [null, "Pagada en caja"] },
        field_labels: { notes: { default: "Notes", es: "Notas" } },
      },
    ],
    eventoMeta,
    "es",
    { record: facturaMeta },
  );
  // Field by field, as web-ui's activity draws them: the state by the record's own words, a
  // field with no label then by the model's, and an empty side empty — never a «—».
  assert.deepEqual(entry?.changes, [
    { field: labelOf(facturaMeta, "state", "es"), from: "Borrador", to: "Pagada" },
    { field: "Notas", from: null, to: "Pagada en caja" },
  ]);
  // Nothing of the edit is repeated as text, and its envelope is never JSON.
  assert.equal(entry?.detail, undefined);
  assert.equal(entry?.tone, undefined);
});

test("a fact's own fields read as its model writes them, never as they travel", () => {
  const paid = defineMeta({
    aggregate: "PaymentApproved",
    identity: "id",
    fields: {
      id: field.text(),
      amount: field.number({ exact: true, label: { es: "Monto" } }),
      paid_on: field.date({ label: { es: "Pagado el" } }),
      method: field.choice(["cash", "card"], {
        label: { es: "Medio" },
        labels: { cash: { es: "Efectivo" } },
      }),
    },
  });
  const [entry] = historyOf(
    [
      {
        name: "sales.payment.v1.approved",
        id: "e10",
        created_at: "2026-11-17T06:00:00Z",
        entity_id: "P-1",
        label: { default: "Approved", es: "Se aprobó" },
        amount: "1150.50",
        paid_on: "2026-11-16",
        method: "cash",
        // What its model does not know: a boolean is still a word, a list what is in it.
        urgent: true,
        checks: ["stock", null, { rule: "limit" }],
        notes: [],
      },
    ],
    null,
    "es",
    { events: { "sales.payment.v1.approved": paid } },
  );
  assert.equal(
    entry?.detail,
    [
      "Monto: 1150,50",
      "Pagado el: 16/11/2026",
      "Medio: Efectivo",
      "urgent: yes",
      'checks: stock, {"rule":"limit"}',
    ].join(" · "),
  );
});

test("a fact's own fields are named by its event's definition, by the fact's name", () => {
  // What `eventMetasOf(contract)` gives (client-framework): one definition per event.
  const closed = defineMeta({
    aggregate: "IssueClosed",
    identity: "id",
    fields: {
      id: field.text(),
      reason: field.text({ label: { default: "Reason", es: "Motivo" } }),
    },
  });
  const [entry] = historyOf(
    [
      {
        name: "project.issue.v1.closed",
        id: "e9",
        created_at: "2026-11-17T06:00:00Z",
        entity_id: "I-1",
        label: { default: "Closed", es: "Se cerró" },
        reason: "Duplicada",
      },
    ],
    eventoMeta,
    "es",
    { events: { "project.issue.v1.closed": closed } },
  );
  assert.equal(entry?.detail, "Motivo: Duplicada");
});

test("each kind of fact takes the colour the application gave its name", () => {
  const rows = [
    { name: "shop.pagos.v1.pago_aprobado", id: "a", created_at: "", entity_id: "P" },
    { name: "shop.pagos.v2.pago_rechazado", id: "b", created_at: "", entity_id: "P" },
    { name: "ddd.entity.v1.archived", id: "c", created_at: "", entity_id: "P" },
  ];
  const tones = historyOf(rows, eventoMeta, "es", {
    tones: { pago_aprobado: "good", "shop.pagos.v2.pago_rechazado": "bad" },
  }).map((entry) => entry.tone);
  assert.deepEqual(tones, ["good", "bad", "warn"]);
});

test("a fact without a label reads as a change, never as its id", () => {
  const [entry] = historyOf(
    [{ id: "01a18fc5-9e", created_at: "2026-10-31T12:00:00Z", entity_id: "F-1" }],
    eventoMeta,
    "es",
  );
  assert.equal(entry?.label, "Change recorded");
});

test("a Command runs dry first, then for real; a stale save is a 409", async () => {
  const servidor = servidorVentas();
  const operations = restOperations(
    memoryTransport(servidor.tables, { handle: servidor.handle }),
  );
  const cancel = facturas.record.commands.anular!;
  const rehearsal = await operations.call<{ text: string }>(
    cancel,
    targeted(facturas.name, cancel, "F-2026-0002", { dry_run: true }),
  );
  assert.match(rehearsal.text, /queda anulada/);
  const one = await readRecord(facturas.record, "F-2026-0002", { operations });
  assert.notEqual(one.record.state, "cancelled");

  const edit = facturas.record.save;
  await assert.rejects(
    operations.call(
      edit,
      targeted(facturas.name, edit, "F-2026-0002", { notes: "x", version: -1 }),
    ),
    (error: { status?: number; problem?: { kind?: string } }) =>
      error.status === 409 && error.problem?.kind === "conflict",
  );
});

test("a write travels as JSON with its method", async () => {
  const calls: { method?: string; body?: string; type?: string }[] = [];
  const transport = restTransport({
    fetch: (async (_url: string, init?: RequestInit) => {
      calls.push({
        method: init?.method,
        body: String(init?.body),
        type: (init?.headers as Record<string, string>)["Content-Type"],
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  await transport.send("POST", "/facturas/F-1/confirm", { dry_run: true });
  assert.deepEqual(calls, [
    { method: "POST", body: '{"dry_run":true}', type: "application/json" },
  ]);
});

test("a change asks the server only when the model says it reaches something", () => {
  const said = defineMeta({
    aggregate: "Sale",
    identity: "id",
    fields: {
      id: field.text(),
      lines: field.text(),
      total: field.text(),
      note: field.text(),
    },
  });
  said.fields.lines!.affects = ["total"];
  said.fields.total!.judged_by = ["total_positive"];
  const silent = defineMeta({
    aggregate: "Note",
    identity: "id",
    fields: { id: field.text(), note: field.text() },
  });

  assert.equal(needsPreview(said, "lines"), true);
  assert.equal(needsPreview(said, "total"), true);
  assert.equal(needsPreview(said, "note"), false, "it reaches nothing");
  assert.equal(
    needsPreview(silent, "note"),
    true,
    "a model that says nothing is always asked",
  );
  assert.equal(needsPreview(null, "note"), true);
});

test("what a change moves is computed here when every reach has a formula", () => {
  const sale = defineMeta({
    aggregate: "Sale",
    identity: "id",
    fields: {
      id: field.text(),
      subtotal: field.text(),
      discount: field.text(),
      total: field.text(),
      note: field.text(),
    },
  });
  sale.fields.discount!.affects = ["total"];
  sale.fields.total!.computes = {
    op: "-",
    args: [
      { $: "field", name: "subtotal" },
      { op: "*", args: [{ $: "field", name: "discount" }, "1.13"] },
    ],
  };
  sale.fields.note!.affects = ["subtotal"];

  assert.deepEqual(
    computedLocally(sale, { subtotal: "25.30", discount: "1.5" }, "discount"),
    {
      total: "23.605",
    },
  );
  assert.equal(computedLocally(sale, {}, "note"), undefined, "subtotal has no formula");
  assert.equal(computedLocally(sale, {}, "id"), undefined, "it reaches nothing");
});

test("a new record can be stored by create, or by Edit under the key the client mints", () => {
  const byId = { identity: "id" } as Meta;
  const byNumber = { identity: "number" } as Meta;
  const create = restEntity("x:x", { list: "/x", create: "POST /x" });
  const edit = restEntity("x:y", { list: "/y", edit: "PUT /y/{id}/edit" });
  const neither = restEntity("x:z", { list: "/z" });
  assert.equal(canCreate(create.record, byNumber), true);
  // `Edit` names a record by `id`: a model keyed by `id` creates through it…
  assert.equal(canCreate(edit.record, byId), true);
  // …one keyed by another field (the server's to give) does not.
  assert.equal(canCreate(edit.record, byNumber), false);
  assert.equal(canCreate(neither.record, byId), false);
});

test("what the next stage asks for is read from the hints, filled or not", () => {
  const delivered = { field: "state", operator: "=", value: "delivered" } as const;
  const sale = defineMeta({
    aggregate: "Sale",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      customer: field.text({ required: true }),
      state: field.text({ required: true }),
      // Locked once delivered: that is why it has to be there BEFORE.
      delivery_date: field.date({ requiredWhen: delivered, readonlyWhen: delivered }),
      received_by: field.text({ requiredWhen: delivered }),
      // Asked for there, and not shown there: nobody could fill it.
      reason: field.text({
        requiredWhen: delivered,
        visibleWhen: { field: "state", operator: "=", value: "refused" },
      }),
    },
  });
  const now = { id: "1", customer: "Globex", state: "sent", delivery_date: "2026-11-02" };
  assert.deepEqual(needsToReach(sale, now, { state: "delivered" }), [
    { name: "delivery_date", done: true },
    { name: "received_by", done: false },
  ]);
  // Already there, or going somewhere that asks for nothing.
  assert.deepEqual(
    needsToReach(sale, { ...now, state: "delivered" }, { state: "delivered" }),
    [],
  );
  assert.deepEqual(needsToReach(sale, now, { state: "cancelled" }), []);
  assert.deepEqual(needsToReach(undefined, now, { state: "delivered" }), []);
});

test("what a preview does not speak of stays: a note does not move the total", () => {
  const order = defineMeta({
    aggregate: "Order",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      product: { ...field.text(), affects: ["price", "total"] },
      price: { ...field.text(), affects: ["total"] },
      total: field.text({ readonly: true }),
      note: { ...field.text(), judged_by: ["short"] },
    },
  });
  const computed = { price: "10", total: "20" };
  assert.deepEqual(outOfReach(order, ["note"], computed), computed);
  assert.deepEqual(outOfReach(order, ["price"], computed), { price: "10" });
  assert.deepEqual(outOfReach(order, ["product"], computed), {});
  // A model that does not say what its fields reach: the answer is the whole form's.
  const silent = defineMeta({
    aggregate: "Note",
    identity: "id",
    fields: { id: field.text() },
  });
  assert.deepEqual(outOfReach(silent, ["id"], computed), {});
  // The form shows the proposed price; the total is the server's alone.
  assert.deepEqual(proposedOf(order, computed), { price: "10" });
  // The price was typed over the product's: asked with it, the product would propose again.
  assert.deepEqual(typedToAsk(order, { product: "Toner", price: "8" }), ["price"]);
  assert.deepEqual(typedToAsk(order, { product: "Toner", note: "x" }), ["product", "note"]);
});

test("the next one of a pile carries what was asked for, never which one the last is", () => {
  const lineMeta = defineMeta({
    aggregate: "ExpenseLine",
    identity: "id",
    fields: { id: field.text({ readonly: true }), concept: field.text() },
  });
  const expenseMeta = defineMeta({
    aggregate: "Expense",
    identity: "code",
    fields: {
      code: field.text(),
      supplier_id: field.text(),
      total: field.number({ readonly: true }),
      version: field.integer(),
      lines: field.one2many("ExpenseLine", {
        identifiedBy: "expense_id",
        definition: lineMeta,
      }),
    },
  });
  // The application hands the whole record on: `(expense) => expense`.
  assert.deepEqual(
    carriedOf(expenseMeta, {
      code: "E-7",
      supplier_id: "s1",
      total: "120.00",
      version: 3,
      lines: [{ id: "l1", concept: "Peaje" }],
    }),
    { supplier_id: "s1", lines: [{ concept: "Peaje" }] },
  );
  assert.deepEqual(carriedOf(null, { id: "7", supplier_id: "s1" }), { supplier_id: "s1" });
});

test("a line nobody wrote in is not a line: it is left out of what is saved", () => {
  const lineMeta = defineMeta({
    aggregate: "SaleLine",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      product: field.text({ required: true }),
      quantity: field.integer({ default: 1 }),
      price: field.number({ exact: true, default: "0" }),
      amount: field.number({ exact: true, readonly: true }),
      labels: field.many2many("Label", { identifiedBy: "line_id" }),
      sale_id: field.text(),
    },
  });
  const saleMeta = defineMeta({
    aggregate: "Sale",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      note: field.text(),
      lines: field.one2many("SaleLine", { identifiedBy: "sale_id", definition: lineMeta }),
    },
  });
  const coffee = { product: "Coffee", quantity: 2, price: "45.50" };
  // As `Tab` opened it, and as a preview computed it.
  const opened = { quantity: 1, price: "0" };
  const computed = {
    product: "",
    quantity: 1,
    price: "0.00",
    amount: "0.00",
    version: 0,
    sale_id: "made-up",
  };
  assert.deepEqual(withoutBlankLines(saleMeta, { lines: [coffee, opened, computed] }), {
    lines: [coffee],
  });
  // One that says something stays, whatever it is, and so does one that is stored.
  const lines = [
    { quantity: 3, price: "0" },
    { id: "L-1", quantity: 1, price: "0" },
    { product: "0", quantity: 1, price: "0" }, // a product called so, not a figure
    { quantity: 1, price: "0", labels: [{ id: "T-1" }] }, // of a column the application draws
    "up-1", // a file is its key alone
  ];
  const values = { note: "", lines };
  assert.equal(withoutBlankLines(saleMeta, values), values);
});
