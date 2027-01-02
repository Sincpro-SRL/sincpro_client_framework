import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  configureProcess,
  defineMeta,
  Feature,
  field,
  memoryTransport,
  TransportError,
} from "@sincpro/client-framework";
import {
  CONTEXT_HEADER,
  plainCodec,
  processContext,
} from "@sincpro/client-framework/context";
import { assignableValues } from "@sincpro/client-framework/server";
import { memoryTracer } from "@sincpro/client-framework/testing";
import { installTimeZone } from "@sincpro/client-framework/values";
import {
  type Criteria,
  criteria,
  InvalidCriteria,
  measure,
  plain,
  ProgrammingError,
} from "@sincpro/criteria";
import { test } from "vitest";

import { FACTURAS, VENTAS } from "../../../support/ventas";

const transport = memoryTransport(VENTAS);

test("a page comes back the size asked, with the total and the definition", async () => {
  const page = await transport.list("/facturas", plain(criteria().limit(10)));
  assert.equal(page.rows.length, 10);
  assert.equal(page.count?.value, FACTURAS.length);
  assert.equal(page.meta?.aggregate, "Factura");
  assert.notEqual(page.cursor, null);
});

test("a search read over GET is observed as `list` is: its route and its criteria apart", async () => {
  const asked: { route: string; criteria: unknown }[] = [];
  const observed = memoryTransport(VENTAS, {
    observe: (route, criteria) => void asked.push({ route, criteria }),
  });
  const question = plain(criteria().limit(3));
  await observed.list("/facturas?company=acme", question);
  await observed.read!(
    `/facturas?company=acme&criteria=${encodeURIComponent(JSON.stringify(question))}`,
  );
  assert.deepEqual(asked, [
    { route: "/facturas?company=acme", criteria: question },
    { route: "/facturas?company=acme", criteria: question },
  ]);
});

test("a record read over GET brings the caller's draft by the record's route", async () => {
  const asked: string[] = [];
  const drafting = memoryTransport(VENTAS, {
    draft: (route) => {
      asked.push(route);
      return { version: 2, origin_version: 1 };
    },
  });
  const id = FACTURAS[0]!["number"] as string;
  const answer = await drafting.read!<{ draft: unknown }>(`/facturas/${id}?draft=true`);
  assert.deepEqual(answer.draft, { version: 2, origin_version: 1 });
  assert.deepEqual(asked, [`/facturas/${id}`]);
});

test("filters and orders with the server's semantics", async () => {
  const page = await transport.list(
    "/facturas",
    plain(criteria().selection(["state", "=", "paid"]).order("-amount_total").limit(100)),
  );
  assert.ok(page.rows.length > 0);
  assert.ok(page.rows.every((row) => row["state"] === "paid"));
  const totals = page.rows.map((row) => Number(row["amount_total"]));
  assert.deepEqual(
    totals,
    [...totals].sort((a, b) => b - a),
  );
});

test("a condition the model cannot answer is dropped and reported, never thrown", async () => {
  const page = await transport.list(
    "/facturas",
    plain(criteria().selection(["nope", "=", 1])),
  );
  assert.deepEqual(
    page.dropped.map((d) => d.field),
    ["nope"],
  );
});

test("relations come back in the rows: a many2one expanded, a one2many as a page", async () => {
  const page = await transport.list("/facturas", plain(criteria().limit(1)));
  const [row] = page.rows;
  assert.equal(typeof row?.["customer"], "object");
  assert.ok("items" in (row?.["lines"] as object));
});

test("one record by the route <list>/<id>, with its definition", async () => {
  const one = await transport.one<{ number: string }>("/facturas/F-2026-0003");
  assert.equal(one.record.number, "F-2026-0003");
  assert.equal(one.meta?.aggregate, "Factura");
});

test("a record that does not exist is a not_found refusal", async () => {
  await assert.rejects(transport.one("/facturas/F-0"), (error: unknown) => {
    assert.ok(error instanceof TransportError);
    assert.equal(error.status, 404);
    assert.equal(error.problem?.kind, "not_found");
    return true;
  });
});

test("a refusal is answered the way the server would, with its problem", async () => {
  const refusing = memoryTransport(VENTAS, {
    refuse: () => ({
      kind: "permission_denied",
      reason: "MISSING_PERMISSION",
      next_step: "ask_for_access",
      retryable: false,
      errors: [],
      extensions: {},
      status: 403,
      guidance: "Pedí acceso a ventas.",
    }),
  });
  await assert.rejects(refusing.list("/facturas", {}), (error: unknown) => {
    assert.ok(error instanceof TransportError);
    assert.equal(error.status, 403);
    return true;
  });
});

test("what it answers is a copy, as over a wire: the server changing a row does not reach it", async () => {
  const rows = [{ id: "a", version: 1 }];
  const meta = (await memoryTransport(VENTAS).list("/clientes", {})).meta!;
  const local = memoryTransport({
    "/x": { meta: { ...meta, identity: "id", get_id: "id" }, rows },
  });
  const one = await local.one<{ version: number }>("/x/a");
  rows[0]!.version = 2;
  assert.equal(one.record.version, 1);
});

test("a Command that answers nothing resolves null, as REST's 204 — again under the same key", async () => {
  let runs = 0;
  const silent = memoryTransport(VENTAS, {
    handle: () => {
      runs += 1;
    },
  });
  assert.equal(await silent.send("DELETE", "/facturas/F-1", { dry_run: false }), null);
  const key = { idempotencyKey: "k-1" };
  assert.equal(await silent.send("POST", "/facturas/F-1/archive", {}, undefined, key), null);
  assert.equal(await silent.send("POST", "/facturas/F-1/archive", {}, undefined, key), null);
  assert.equal(runs, 2);
});

/** A banner with its pictures — lines a form edits whole — as a hand-written definition. */
const bannerMeta = defineMeta({
  aggregate: "Banner",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    version: field.integer({ readonly: true }),
    created_at: field.datetime({ readonly: true }),
    updated_at: field.datetime({ readonly: true }),
    title: field.text(),
    pictures: field.one2many("Picture", { identifiedBy: "banner_id" }),
  },
});

/** What an `Edit` refusal says: its status, kind and where it points. */
function refusedAt(pointer: string) {
  return (error: unknown) => {
    assert.ok(error instanceof TransportError);
    assert.equal(error.status, 422);
    assert.equal(error.problem?.kind, "invalid");
    assert.equal(error.problem?.reason, "INVALID_VALUE");
    assert.equal(error.problem?.errors[0]?.pointer, pointer);
    return true;
  };
}

test("an Edit's values: the framework's echo is left out, never assigned and never refused", () => {
  const read = {
    id: "b1",
    version: 3,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-02T10:00:00Z",
    title: "Rebajas",
    pictures: [{ id: "p1", version: 2, created_at: "2026-11-01T10:00:00Z", url: "a.png" }],
  };
  assert.deepEqual(
    assignableValues("/banners/b1/edit", read, { id: "b1", meta: bannerMeta }),
    {
      title: "Rebajas",
      // A line keeps the id that names it; the rest of its echo goes.
      pictures: [{ id: "p1", url: "a.png" }],
    },
  );
  // Without a definition the same echo goes; nothing is checked against it.
  assert.deepEqual(assignableValues("/x", { version: 1, anything: 2 }), { anything: 2 });
  assert.deepEqual(assignableValues("/x", undefined), {});
  // What the framework's mixins write is echo too: a trash's stamp, who created and changed it.
  assert.deepEqual(
    assignableValues("/x", {
      archived_at: null,
      created_by: "u1",
      updated_by: "u2",
      title: "t",
    }),
    { title: "t" },
  );
  // A project's own framework base names its own echo.
  assert.deepEqual(
    assignableValues(
      "/x",
      { stamped: 1, version: 2, title: "t" },
      { framework: ["stamped"] },
    ),
    { version: 2, title: "t" },
  );
});

test("an Edit's values of another record are refused, pointing at its identity", () => {
  assert.throws(
    () =>
      assignableValues(
        "/banners/b1/edit",
        { id: "b2", title: "x" },
        { id: "b1", meta: bannerMeta },
      ),
    refusedAt("#/values/id"),
  );
  // The record's own id, and no id at all, are its echo.
  assert.deepEqual(assignableValues("/b", { id: "b1", title: "x" }, { id: "b1" }), {
    title: "x",
  });
  assert.deepEqual(assignableValues("/b", { title: "x" }, { id: "b1" }), { title: "x" });
});

test("a relation read as a page is refused: written back it would remove what it did not bring", () => {
  const page = (over: object) => ({
    title: "x",
    pictures: {
      items: [{ id: "p1", url: "a.png" }],
      count: { value: 1, exact: true },
      ...over,
    },
  });
  for (const over of [{ cursor: "eyJ…" }, { count: { value: 40, exact: false } }])
    assert.throws(
      () => assignableValues("/banners/b1/edit", page(over), { id: "b1", meta: bannerMeta }),
      refusedAt("#/values/pictures"),
    );
  // Whole, it is its records; an exact count above them is a record the form removed.
  assert.deepEqual(
    assignableValues("/b", page({ count: { value: 2, exact: true }, cursor: null }), {
      meta: bannerMeta,
    }),
    { title: "x", pictures: [{ id: "p1", url: "a.png" }] },
  );
  // Inside a line, the refusal points at the line by its id, by its position without one.
  const nested = (line: object) => ({ pictures: [line] });
  const cut = { items: [], cursor: "c" };
  assert.throws(
    () => assignableValues("/b", nested({ id: "p1", tags: cut })),
    refusedAt("#/values/pictures/p1/tags"),
  );
  assert.throws(
    () => assignableValues("/b", nested({ tags: cut })),
    refusedAt("#/values/pictures/0/tags"),
  );
  assert.throws(
    () => assignableValues("/b", { pictures: { items: "p1" } }),
    refusedAt("#/values/pictures"),
  );
});

test("a name the definition does not declare is refused, and values that are no fields too", () => {
  assert.throws(
    () => assignableValues("/b", { title: "x", subtitle: "y" }, { meta: bannerMeta }),
    refusedAt("#/values/subtitle"),
  );
  assert.throws(() => assignableValues("/b", ["title"]), refusedAt("#/values"));
});

test("a memory server's Edit refuses what the real one refuses, and saves what it takes", async () => {
  const rows = [{ id: "b1", version: 1, title: "Rebajas", pictures: [] }];
  const transport = memoryTransport(
    { "/banners": { meta: bannerMeta, rows } },
    {
      handle(_method, route, body) {
        const sent = body as { id: string; values?: Record<string, unknown> };
        const values = assignableValues(route, sent.values, {
          id: sent.id,
          meta: bannerMeta,
        });
        Object.assign(
          rows.find((one) => one.id === sent.id)!,
          values,
        );
      },
    },
  );
  const read = (await transport.one<Record<string, unknown>>("/banners/b1")).record;
  const edit = (values: object) =>
    transport.send("PUT", "/banners/b1/edit", { id: "b1", values, action: "save" });
  // The record whole, as the form read it: its echo and all.
  assert.equal(await edit({ ...read, title: "Liquidación" }), null);
  assert.equal(rows[0]?.title, "Liquidación");
  assert.equal(rows[0]?.version, 1);
  await assert.rejects(edit({ ...read, id: "b2" }), refusedAt("#/values/id"));
});

const orders = [
  {
    id: "o1",
    placed_at: "2026-12-01T02:00:00.000Z",
    due_on: "2026-12-01",
    state: null,
    price: 10,
    total: 10,
  },
  {
    id: "o2",
    placed_at: "2026-12-15T00:00:00.000Z",
    due_on: "2026-12-31",
    state: "open",
    price: 20,
    total: 20,
  },
  {
    id: "o3",
    placed_at: "2026-11-10T00:00:00.000Z",
    due_on: null,
    state: "open",
    price: 30,
    total: 30,
  },
];

const orderMeta = defineMeta({
  aggregate: "Order",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    placed_at: field.datetime({ nullable: true }),
    due_on: field.date({ nullable: true }),
    state: field.text({ nullable: true }),
    customer: field.many2one("Customer", { identifiedBy: "customer_id" }),
    price: { ...field.number(), aggregates: [] },
    total: { ...field.number(), aggregates: ["sum"] },
  },
});

const ordersAt = () => memoryTransport({ "/orders": { meta: orderMeta, rows: orders } });

type Group = {
  value: unknown;
  count: number;
  criteria: Criteria & { selection?: { all?: { value: string }[] } };
};

test("a date-time is cut on the run's zone, and a date stays on its day", async () => {
  installTimeZone("America/La_Paz");
  try {
    const transport = ordersAt();
    const byMonth = (
      await transport.list("/orders", plain(criteria().groupBy(["placed_at", "month"])))
    ).rows as Group[];
    assert.deepEqual(
      byMonth.map((one) => [one.value, one.count]),
      [
        ["2026-11", 2],
        ["2026-12", 1],
      ],
    );
    const opened = await transport.list("/orders", byMonth[0]!.criteria);
    assert.deepEqual(
      (opened.rows as { id: string }[]).map((row) => row.id),
      ["o1", "o3"],
    );

    const hours = (
      await transport.list(
        "/orders",
        plain(criteria().groupBy({ field: "placed_at", part: "hour" })),
      )
    ).rows as Group[];
    assert.equal(hours.find((one) => one.value === 22)?.count, 1);

    const days = (
      await transport.list("/orders", plain(criteria().groupBy(["due_on", "month"])))
    ).rows as Group[];
    assert.deepEqual(
      days.map((one) => [one.value, one.count]),
      [
        ["2026-12", 2],
        [null, 1],
      ],
    );
    assert.deepEqual(
      days[0]?.criteria.selection?.all?.map((one) => one.value),
      ["2026-12-01", "2027-01-01"],
    );

    // The run named Madrid. La Paz is installed, and the cut follows the header.
    configureProcess({ tracer: memoryTracer() });
    processContext.set({ timezone: "Europe/Madrid" });
    class CommandListOrders extends Command<[unknown, number][]> {}
    class ListOrders extends Feature<CommandListOrders, [unknown, number][]> {
      declare readonly transport: ReturnType<typeof memoryTransport>;
      async execute(): Promise<[unknown, number][]> {
        const grouped = await this.transport.list(
          "/orders",
          plain(criteria().groupBy(["placed_at", "month"])),
        );
        return (grouped.rows as Group[]).map((one): [unknown, number] => [
          one.value,
          one.count,
        ]);
      }
    }
    const bus = new BoundedContext<{ transport: ReturnType<typeof memoryTransport> }>(
      "orders",
    );
    bus.addDependency("transport", transport).feature(CommandListOrders)(ListOrders);
    assert.deepEqual(await bus.execute(new CommandListOrders()), [
      ["2026-11", 1],
      ["2026-12", 2],
    ]);
  } finally {
    installTimeZone(undefined);
    configureProcess();
  }
});

test("a day asked of a date-time is the one of the run's zone", async () => {
  const transport = ordersAt();
  const since = plain(criteria().selection(["placed_at", ">=", "2026-12-01"]).order("id"));
  const placed = async (timezone?: string): Promise<unknown[]> => {
    const headers = { [CONTEXT_HEADER]: plainCodec.dumps({ timezone }) };
    const page = await transport.list("/orders", since, undefined, { headers });
    return page.rows.map((row) => row["id"]);
  };
  installTimeZone("America/La_Paz");
  try {
    assert.deepEqual(await placed(), ["o2"], "02:00Z is still the 30th in La Paz");
    assert.deepEqual(await placed("Europe/Madrid"), ["o1", "o2"]);
  } finally {
    installTimeZone(undefined);
  }
});

test("a search that groups brings beside its groups the first records of each one", async () => {
  const transport = ordersAt();
  const question = plain(criteria().groupBy("state").order("-placed_at").limit(1));
  const answered = (await transport.read!(
    `/orders?criteria=${encodeURIComponent(JSON.stringify(question))}`,
  )) as { records: { id: string }[]; groups: Group[]; count: unknown; cursor: unknown };
  assert.deepEqual(
    answered.groups.map((one) => [one.value, one.count]),
    [
      ["open", 2],
      [null, 1],
    ],
  );
  assert.deepEqual(
    answered.records.map((one) => one.id),
    ["o1", "o2"],
  );
  assert.deepEqual(answered.count, { value: 2, exact: true });
  assert.equal(answered.cursor, null);
});

test("the empty group is last ascending and first when the field is descending", async () => {
  const transport = ordersAt();
  const values = async (asking: Parameters<typeof plain>[0]) =>
    ((await transport.list("/orders", plain(asking))).rows as { value: unknown }[]).map(
      (one) => one.value,
    );
  assert.deepEqual(await values(criteria().groupBy("state")), ["open", null]);
  assert.deepEqual(await values(criteria().groupBy("state").orderGroups("-state")), [
    null,
    "open",
  ]);
});

test("a path, a relation and a fold outside the field's aggregates are refused by name", async () => {
  const transport = ordersAt();
  const refused = async (asking: Parameters<typeof plain>[0], error: RegExp) => {
    await assert.rejects(transport.list("/orders", plain(asking)), (caught: unknown) =>
      error.test((caught as Error).message),
    );
  };
  await refused(criteria().groupBy("customer"), /'customer'/);
  await assert.rejects(
    transport.list("/orders", plain(criteria().groupBy("customer"))),
    ProgrammingError,
  );
  await refused(criteria().groupBy("customer.country"), /'customer\.country'/);
  await assert.rejects(
    transport.list("/orders", { grouping: { group_by: [{ field: "customer." }] } }),
    (caught: unknown) =>
      caught instanceof InvalidCriteria && /'customer\.'/.test(caught.message),
  );
  await assert.rejects(
    transport.list(
      "/orders",
      plain(
        criteria()
          .groupBy("state")
          .measures({ bill: measure.sum("price") }),
      ),
    ),
    (caught: unknown) =>
      caught instanceof InvalidCriteria &&
      caught.message === "'sum' does not fold 'price': its type folds nothing",
  );
  await assert.rejects(
    transport.list(
      "/orders",
      plain(
        criteria()
          .groupBy("state")
          .measures({ bill: measure.avg("total") }),
      ),
    ),
    (caught: unknown) =>
      caught instanceof InvalidCriteria && /'avg' does not fold 'total'/.test(caught.message),
  );
});

const bannerSlideMeta = defineMeta({
  aggregate: "BannerSlide",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    archived_at: field.datetime({ readonly: true, nullable: true }),
  },
});

const papelera = memoryTransport({
  "/banners": {
    meta: defineMeta({
      aggregate: "Banner",
      identity: "id",
      fields: {
        id: field.text({ readonly: true }),
        title: field.text(),
        archived_at: field.datetime({ readonly: true, nullable: true }),
        slides: field.one2many("BannerSlide", {
          identifiedBy: "banner_id",
          definition: bannerSlideMeta,
        }),
      },
    }),
    rows: [
      {
        id: "b1",
        title: "Vigente",
        archived_at: null,
        slides: [{ id: "s1", archived_at: "2026-11-02T00:00:00Z" }],
      },
      {
        id: "b2",
        title: "Archivado",
        archived_at: "2026-11-01T00:00:00Z",
        slides: [{ id: "s2", archived_at: "2026-11-01T00:00:00Z" }],
      },
    ],
  },
});

test("an archivable table is read as the backend reads it: archived decides, a read by key finds it", async () => {
  const titles = async (asked: Criteria) =>
    (await papelera.list("/banners", asked)).rows.map((row) => row["title"]);
  assert.deepEqual(await titles({}), ["Vigente"]);
  assert.deepEqual(await titles({ archived: "only" }), ["Archivado"]);
  assert.deepEqual(await titles({ archived: "included" }), ["Vigente", "Archivado"]);
  // Unset, a selection that names archived_at decides — the trash as it used to be asked.
  assert.deepEqual(
    await titles({ selection: { field: "archived_at", operator: "is null", value: false } }),
    ["Archivado"],
  );
  assert.equal(
    (await papelera.one<{ title: string }>("/banners/b2")).record.title,
    "Archivado",
  );
});

test("only a condition on the record's own archived_at turns the default off, as Node.conditions() reads it", async () => {
  const titles = async (asked: Criteria) =>
    (await papelera.list("/banners", asked)).rows.map((row) => row["title"]);
  // A through names the slide's archived_at, not the banner's: the banners stay the live ones.
  const withAnArchivedSlide: Criteria = {
    selection: {
      through: "slides",
      selection: { field: "archived_at", operator: "is null", value: false },
    },
  };
  assert.deepEqual(await titles(withAnArchivedSlide), ["Vigente"]);
  // A value that reads "archived_at" names no field.
  const notThatTitle: Criteria = {
    selection: { negate: { field: "title", operator: "=", value: "archived_at" } },
  };
  assert.deepEqual(await titles(notThatTitle), ["Vigente"]);
});
