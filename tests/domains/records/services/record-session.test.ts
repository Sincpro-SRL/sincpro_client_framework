import {
  defineMeta,
  field,
  type OperationTransport,
  TransportError,
} from "@sincpro/client-framework";
import { metaStore } from "@sincpro/client-framework/contracts";
import { RecordSession } from "@sincpro/client-framework/records";
import { retryKeys } from "@sincpro/client-framework/server";
import type { AnyRecord } from "@sincpro/criteria";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { restEntity } from "../../../support/screens/entidad";

/**
 * A record's session with nobody drawing it: what a screen does — open, read, type, press — is
 * called by hand, and the server answers when the scene says.
 *
 * Context: `recordAtRandom.test.tsx` plays the same machine through `useRecord`; what is here is
 * what those sequences found, told as one scene each.
 */
type Person = { id: string; name: string; photo: string; version: number };

const personMeta = defineMeta({
  aggregate: "Person",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    name: field.text(),
    photo: field.text(),
    version: field.integer({ readonly: true }),
  },
});
const people = restEntity<Person>("people:session", {
  list: "/people",
  edit: "PUT /people/{id}",
  drafts: true,
});

/** A service of one record, that notes what it is sent. */
function openPerson(onEdit?: (input: AnyRecord) => void) {
  const stored: Person = { id: "A", name: "", photo: "", version: 1 };
  const edits: AnyRecord[] = [];
  const operations = {
    call: async (called: { role: string }, input: AnyRecord) => {
      if (called.role !== "edit")
        return { person: stored, draft: { version: 3, origin_version: 1 } };
      edits.push(input);
      onEdit?.(input);
      return { person: { ...stored, ...(input["values"] as AnyRecord) }, draft: null };
    },
  } as unknown as OperationTransport;
  const metas = metaStore();
  metas.set(people.key, personMeta);
  const source = { definition: people.record, operations, metas };
  const session = new RecordSession<Person>({
    source,
    given: "A",
    start: undefined,
    retries: retryKeys(),
  });
  // What `useRecord` does from its effect: each round is a reading.
  let round = -1;
  const readEachRound = () => {
    if (session.snapshot().round === round) return;
    round = session.snapshot().round;
    session.read();
  };
  session.subscribe(readEachRound);
  readEachRound();
  return { session, edits, savesSent: () => edits.filter((one) => one["action"] === "save") };
}

const settled = () => new Promise((done) => setTimeout(done));

test("a save pressed again while the first one waits for a file is the same save", async () => {
  const { session, savesSent } = openPerson();
  await settled();
  // The draft it came with is dropped: a write of its own, read back while the save waits.
  session.discard();
  let land = (_isThere: boolean) => {};
  session.hold(new Promise<boolean>((answer) => (land = answer)), "photo");
  session.set("name", "Ana");
  const first = session.save();
  await settled();
  expect(session.snapshot().isSaving, "it waits: the button is still off").toBe(true);

  const second = session.save();
  session.set("photo", "up-1");
  land(true);
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(savesSent()).toHaveLength(1);
  expect(savesSent()[0]?.["values"]).toEqual({ name: "Ana", photo: "up-1" });
});

test("what was asked for a record that is not on screen any more lands nowhere", async () => {
  const { session } = openPerson();
  await settled();
  session.set("name", "Ana");
  const saving = session.save();
  session.close();
  const before = session.snapshot();
  expect(await saving).toBe(true);
  session.set("name", "Eva");
  expect(session.snapshot()).toBe(before);
});

test("the snapshot is the same object until something changes", async () => {
  const { session } = openPerson();
  await settled();
  const { values } = session.snapshot();
  expect(session.snapshot()).toBe(session.snapshot());
  session.notSent("photo", false);
  expect(session.snapshot().values).toBe(values);
});

test("a refused save leaves what is said of each line on that line", async () => {
  vi.useFakeTimers();
  const saleMeta = defineMeta({
    aggregate: "Sale",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      total: field.number({ exact: true, readonly: true }),
      lines: {
        ...field.one2many("SaleLine", {
          identifiedBy: "sale_id",
          definition: defineMeta({
            aggregate: "SaleLine",
            identity: "id",
            fields: { id: field.text({ readonly: true }), product: field.text() },
          }),
        }),
        affects: ["total"],
      },
    },
  });
  const sales = restEntity("sales:session", {
    list: "/sales",
    edit: "PUT /sales/{id}",
    preview: "POST /sales/preview",
  });
  /** It warns of the coffee, wherever it is, and stores nothing. */
  const operations = {
    call: async (called: { role: string }, input: AnyRecord) => {
      if (called.role !== "preview") throw new TransportError("/sales", 422, null, "No.");
      const { lines } = input["values"] as { lines: { product?: string }[] };
      const at = lines.findIndex((line) => line.product === "Coffee");
      return {
        values: {},
        states: { lines: { items: { [at]: { product: { readonly: true } } } } },
        warnings: [{ message: "No stock.", path: ["lines", at, "product"] }],
      };
    },
  } as unknown as OperationTransport;
  const metas = metaStore();
  metas.set(sales.key, saleMeta);
  const source = { definition: sales.record, operations, metas };
  const session = new RecordSession<AnyRecord>({
    source,
    given: "",
    start: undefined,
    retries: retryKeys(),
  });
  session.read();
  const said = () => {
    const { advice, states } = session.snapshot();
    return [advice.map((one) => one.path?.[1]), Object.keys(states["lines"]?.items ?? {})];
  };
  session.set("lines", [{}, { product: "Coffee" }, { product: "Bread" }]);
  await vi.advanceTimersByTimeAsync(400);
  expect(said()).toEqual([[1], ["1"]]);

  // The empty line goes with the save: the coffee is the first one now.
  const saving = session.save();
  await vi.advanceTimersByTimeAsync(0);
  expect(await saving).toBe(false);
  expect(session.snapshot().typed["lines"]).toHaveLength(2);
  expect(said(), "of the bread, nothing").toEqual([[], []]);
  await vi.advanceTimersByTimeAsync(400);
  expect(said()).toEqual([[0], ["0"]]);
  vi.useRealTimers();
});

describe("what a change makes of the rest of the record", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  type Line = { id?: string; quantity: number; price: string; subtotal?: string };
  const lineMeta = defineMeta({
    aggregate: "OrderLine",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      quantity: field.integer(),
      price: field.number({ exact: true }),
      subtotal: field.number({ exact: true, readonly: true }),
    },
  });
  /** As sincpro_framework publishes it: the total has a formula, the price of a product has none. */
  const orderMeta = defineMeta({
    aggregate: "Order",
    identity: "id",
    fields: {
      id: field.text({ readonly: true }),
      product: { ...field.text(), affects: ["price", "amount"] },
      quantity: { ...field.integer(), affects: ["amount"] },
      price: { ...field.number({ exact: true }), affects: ["amount"] },
      amount: {
        ...field.number({ exact: true, readonly: true }),
        computes: {
          op: "*",
          args: [
            { $: "field", name: "quantity" },
            { $: "field", name: "price" },
          ],
        },
      },
      lines: {
        ...field.one2many("OrderLine", { identifiedBy: "order_id" }),
        definition: lineMeta,
        affects: ["total"],
      },
      discount: {
        ...field.number({ exact: true }),
        default: "0.00",
        affects: ["total"],
      },
      total: {
        ...field.number({ exact: true, readonly: true }),
        computes: {
          op: "-",
          args: [
            { op: "sum", of: "lines", each: { $: "field", name: "subtotal" }, from: "0" },
            { $: "field", name: "discount" },
          ],
        },
      },
      version: field.integer({ readonly: true }),
    },
  });
  const orders = restEntity("orders:session", {
    list: "/orders",
    edit: "PUT /orders/{id}",
    preview: "POST /orders/preview",
  });
  const LINES: Line[] = [
    { id: "l1", quantity: 2, price: "10.00", subtotal: "20.00" },
    { id: "l2", quantity: 1, price: "5.50", subtotal: "5.50" },
  ];
  const page = (items: readonly Line[]) => ({
    items,
    count: { value: items.length, exact: true },
    cursor: null,
  });

  /** An order on screen, what the server is asked of it, and an answer when the scene says. */
  function openOrder(stored: AnyRecord | null) {
    const asked: { input: AnyRecord; answer: (values: AnyRecord) => Promise<void> }[] = [];
    const operations = {
      call: (called: { role: string }, input: AnyRecord) =>
        called.role === "preview"
          ? new Promise((resolve) => {
              asked.push({
                input,
                answer: async (values) => {
                  resolve({ values, states: {}, warnings: [] });
                  await vi.advanceTimersByTimeAsync(0);
                },
              });
            })
          : Promise.resolve({ order: stored }),
    } as unknown as OperationTransport;
    const metas = metaStore();
    metas.set(orders.key, orderMeta);
    const source = { definition: orders.record, operations, metas };
    const session = new RecordSession<AnyRecord>({
      source,
      given: stored === null ? "" : "o1",
      start: undefined,
      retries: retryKeys(),
      ...(stored === null
        ? {}
        : { read: { record: stored, meta: orderMeta, draft: null } as never }),
    });
    session.read();
    return {
      session,
      asked,
      paused: () => vi.advanceTimersByTimeAsync(300),
      onScreen: (name: string) => session.snapshot().values[name],
    };
  }
  const order = { id: "o1", discount: "1.00", total: "24.50", version: 1 };

  test("a total of lines that are not in hand is the server's to say", async () => {
    const { session, asked, paused, onScreen } = openOrder(order);
    session.set("discount", "2.00");
    expect(onScreen("total"), "never of the discount alone").toBe("24.50");
    await paused();
    expect(asked.map(({ input }) => [input["changed"], input["values"]])).toEqual([
      [["discount"], { discount: "2.00" }],
    ]);
    await asked[0]!.answer({ total: "23.50" });
    expect(onScreen("total")).toBe("23.50");
  });

  test("nor can the first page of many lines say it", async () => {
    const lines = { ...page(LINES), count: { value: 300, exact: true }, cursor: "l2" };
    const { session, asked, paused, onScreen } = openOrder({ ...order, lines });
    session.set("discount", "2.00");
    await paused();
    expect(asked).toHaveLength(1);
    expect(onScreen("total")).toBe("24.50");
  });

  test("with its lines in hand it is computed here, as a list or as the page they come in", async () => {
    for (const lines of [LINES, page(LINES)]) {
      const { session, asked, paused, onScreen } = openOrder({ ...order, lines });
      session.set("discount", "2.00");
      expect(onScreen("total")).toBe("23.50");
      await paused();
      expect(asked).toEqual([]);
    }
  });

  test("a new record has no line yet: its total is computed here", async () => {
    const { session, asked, paused, onScreen } = openOrder(null);
    session.set("discount", "2.00");
    expect(onScreen("total")).toBe("-2.00");
    await paused();
    expect(asked).toEqual([]);
  });

  test("what is computed here is not written over by an answer about before", async () => {
    const { session, asked, paused, onScreen } = openOrder({
      ...order,
      quantity: 1,
      price: "4.00",
      amount: "4.00",
    });
    session.set("product", "toner");
    await paused();
    // Its price travels while the quantity is typed.
    session.set("quantity", 3);
    expect(onScreen("amount")).toBe("12.00");
    await asked[0]!.answer({ price: "10.00", amount: "10.00" });
    expect(onScreen("amount"), "one of the ten it answered").toBe("12.00");
    await paused();
    expect(asked[1]?.input).toMatchObject({
      changed: ["product"],
      values: { product: "toner", quantity: 3 },
    });
    await asked[1]!.answer({ price: "10.00", amount: "30.00" });
    expect([onScreen("price"), onScreen("amount")]).toEqual(["10.00", "30.00"]);
  });

  test("what is computed here reads what the server proposed, as the form shows it", async () => {
    const { session, asked, paused, onScreen } = openOrder({
      ...order,
      quantity: 1,
      price: "4.00",
      amount: "4.00",
    });
    session.set("product", "toner");
    await paused();
    await asked[0]!.answer({ price: "10.00", amount: "10.00" });
    session.set("quantity", 3);
    expect([onScreen("price"), onScreen("amount")]).toEqual(["10.00", "30.00"]);
    session.set("price", "9.00");
    expect(onScreen("amount")).toBe("27.00");
    await paused();
    expect(asked).toHaveLength(1);
  });

  test("a change that moves nothing does not hold back the answer on its way", async () => {
    const { session, asked, paused, onScreen } = openOrder({ ...order, quantity: 1 });
    session.set("product", "toner");
    await paused();
    session.set("version", 1);
    await asked[0]!.answer({ price: "10.00", amount: "10.00" });
    expect(onScreen("price")).toBe("10.00");
    await paused();
    expect(asked).toHaveLength(1);
  });

  test("the lines the server computed are on screen, whatever they come in", async () => {
    for (const written of [(lines: Line[]) => lines, page]) {
      const { session, asked, paused, onScreen } = openOrder({
        ...order,
        lines: written(LINES),
      });
      session.set("lines", [{ ...LINES[0]!, quantity: 5 }, LINES[1]!]);
      await paused();
      const computed = [{ ...LINES[0]!, quantity: 5, subtotal: "50.00" }, LINES[1]!];
      await asked[0]!.answer({ lines: written(computed), total: "54.50" });
      expect(onScreen("lines")).toEqual(computed);
      expect(onScreen("total")).toBe("54.50");
    }
  });
});

/** What whoever stores it says when somebody stored it first. */
class StaleAggregate extends Error {
  static readonly failureKind = "conflict";
}

test("a local conflict keeps the draft just like a remote refusal", async () => {
  const { session, savesSent } = openPerson(() => {
    throw new StaleAggregate("changed elsewhere");
  });
  await settled();
  session.set("name", "Ana");
  expect(await session.save()).toBe(false);
  expect(savesSent()).toHaveLength(1);
  expect(session.snapshot()).toMatchObject({
    conflict: true,
    isSaving: false,
    failure: null,
    typed: { name: "Ana" },
  });
});

test("in a conflict `reload` drops nothing: their version is taken by its name", async () => {
  const { session } = openPerson(() => {
    throw new StaleAggregate("changed elsewhere");
  });
  await settled();
  session.set("name", "Ana");
  await session.save();
  session.reload();
  await settled();
  expect(session.snapshot()).toMatchObject({ conflict: true, typed: { name: "Ana" } });

  session.takeTheirs();
  expect(session.snapshot(), "at once").toMatchObject({ conflict: false, typed: {} });
  await settled();
  expect(session.snapshot().reading).toMatchObject({ status: "ready", record: { name: "" } });

  session.set("name", "Eva");
  session.takeTheirs();
  await settled();
  expect(session.snapshot().typed, "there is nothing to settle").toEqual({ name: "Eva" });
});

test("a save pressed while it is read again waits for what that brings", async () => {
  const { session, savesSent } = openPerson();
  await settled();
  session.set("name", "Ana");
  session.reload();
  const pressed = session.save();
  expect(savesSent()).toHaveLength(0);
  await settled();
  expect(await pressed).toBe(true);
  expect(savesSent()).toHaveLength(1);
  expect(savesSent()[0]?.["values"]).toMatchObject({ name: "Ana" });
});
