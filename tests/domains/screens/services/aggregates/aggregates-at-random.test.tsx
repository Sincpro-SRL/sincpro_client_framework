import assert from "node:assert/strict";

import {
  configureProcess,
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  type Aggregates,
  type AggregatesAnswer,
  GlobalContext,
  type RecordReading,
  useAggregates,
} from "@sincpro/client-framework/react";
import { memoryLogger } from "@sincpro/client-framework/testing";
import type { AnyRecord } from "@sincpro/criteria";
import { beforeEach, test } from "vitest";

import { installDocument } from "../../../../support/screens/document";
import { metasOfTables } from "../../../../support/screens/entidad";
import { numbersOf } from "../../../../support/screens/random";
import {
  type Factura,
  facturas,
  servidorDeLaVenta,
  VENTA,
  VENTA_SIN_FACTURA,
  ventas,
} from "../../../../support/screens/venta";

/**
 * A sale and its invoice under many gestures in no order: typed into, saved — while more is typed —,
 * refused, written by somebody else, discarded, read again, another sale opened. Whatever the order,
 * nothing typed is lost unless it is let go, nothing is created twice, a save always answers, and the
 * invoice on screen is the one of the sale on screen.
 */

type Records = { venta: typeof ventas.record; factura: typeof facturas.record };
type Which = keyof Records;

beforeEach(() => void configureProcess({ logger: { engine: memoryLogger() } }));

/** Drawn as in a browser, with no `act`: what is pressed lands between two answers. */
const soon = () => new Promise<void>((done) => setTimeout(done, 2));

async function walk(seed: number, steps: number) {
  const next = numbersOf(seed);
  const of = <V,>(options: readonly V[]): V => options[Math.floor(next() * options.length)]!;
  const number = () => Math.floor(next() * 1_000_000);
  const server = servidorDeLaVenta();
  const { container } = installDocument();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const rest = restOperations(
    memoryTransport(server.tables, { handle: server.handle, latency: 1 }),
  );
  const operations: OperationTransport = rest;
  const metas = metasOfTables(server.tables);
  const seen: { now?: Aggregates<Records> } = {};
  const told: string[] = [];

  function Screen({ id }: { id: string | null }) {
    seen.now = useAggregates<Records>(
      {
        venta: { record: ventas.record, opened: id === "" ? NEW_SALE : id },
        factura: {
          record: facturas.record,
          opened: ({ venta }) => (venta.isNew ? { new: {} } : venta.record?.factura_id),
          foreignKeys: ({ venta }) => ({ venta_id: venta.id }),
        },
      },
      { onSaved: ({ venta }) => void told.push(venta.id) },
    );
    return null;
  }

  const history: string[] = [];
  const now = () => seen.now!;
  const settle = async () => {
    for (let turn = 0; turn < 60; turn += 1) {
      await soon();
      const { records, isSaving } = now();
      const isLoading = Object.values(records).some(({ status }) => status === "loading");
      if (turn > 2 && !isSaving && !isLoading) return;
    }
    assert.fail(`${seed}: it never settled after ${history.join(" · ")}`);
  };
  const open = async (id: string | null) => {
    root.render(
      <GlobalContext operations={operations} metas={metas}>
        <Screen id={id} />
      </GlobalContext>,
    );
    await soon();
  };

  /** What was typed and nobody let go of, by aggregate. */
  const typed: Record<Which, Record<string, string>> = { venta: {}, factura: {} };
  const forget = () => {
    typed.venta = {};
    typed.factura = {};
  };
  // Half of them start with two that do not exist yet: creating both takes several gestures in a row.
  let sale: string | null = seed % 2 === 0 ? "" : VENTA;
  let created = { ventas: 0, facturas: 0 };
  const stored = (kind: "ventas" | "facturas") => server.rows[kind]!.length;
  const type = async (which: Which) => {
    const reading = now().records[which];
    if (reading.status !== "ready") return;
    // What a new one is waited for comes first, as whoever fills a form does.
    const { missing } = reading.edit;
    const field =
      missing.length > 0
        ? of(missing)
        : of(which === "venta" ? ["cliente", "vendedor"] : ["nit", "vence"]);
    const value = field === "nit" && of([true, false, false]) ? "10X" : String(number());
    history.push(`${which}.${field} = ${value}`);
    typed[which][field] = value;
    const { edit }: Pick<RecordReading<object>, "edit"> = now().records[which];
    edit.set(field, value);
    await soon();
  };

  const gestures: Record<string, () => Promise<void>> = {
    type: () => type(of<Which>(["venta", "factura"])),
    save: async () => {
      history.push("save");
      const answers: AggregatesAnswer[] = [];
      const sent = structuredClone(typed);
      const pressedOn = { sale, id: now().records.venta.id, told: told.length };
      void now()
        .save()
        .then((left) => answers.push(left));
      // While it is on its way a person goes on: more is typed, or let go, or another one opened.
      const meanwhile = of([
        "nothing",
        "nothing",
        "type",
        "type",
        "discard",
        "reload",
        "open",
      ]);
      if (meanwhile !== "nothing") await gestures[meanwhile]!();
      await settle();
      assert.equal(answers.length, 1, `${seed}: the save never answered`);
      const [left] = answers as [AggregatesAnswer];
      for (const id of told.slice(pressedOn.told))
        if (pressedOn.id !== "")
          assert.equal(
            id,
            pressedOn.id,
            `${seed}: told of another sale — ${history.join(" · ")}`,
          );
      created = { ventas: stored("ventas"), facturas: stored("facturas") };
      // Another one was opened, or it was let go: what was stored of it is not on this screen.
      if (sale !== pressedOn.sale || meanwhile === "discard") return;
      const names = { "comercial:venta": "venta", "facturacion:factura": "factura" } as const;
      for (const one of left.saved) {
        const which = names[one.definition.key as keyof typeof names];
        const kind = which === "venta" ? "ventas" : "facturas";
        const row = server.rows[kind]!.find(({ id }) => id === one.id) as unknown as Record<
          string,
          unknown
        >;
        // Typed again before its turn came, the last word is the one that travelled.
        for (const [field, value] of Object.entries(typed[which]))
          if (row[field] === value) delete typed[which][field];
          else
            assert.notEqual(
              sent[which][field],
              value,
              `${seed}: ${which}.${field} is not stored`,
            );
      }
      if (left.isComplete)
        assert.equal(left.refused, null, `${seed}: complete, and one refused`);
    },
    discard: async () => {
      history.push("discard");
      forget();
      now().discard();
      await soon();
    },
    reload: async () => {
      history.push("reload");
      now().reload();
      await soon();
    },
    takeTheirs: async () => {
      for (const which of ["venta", "factura"] as const) {
        const { edit } = now().records[which];
        if (!edit.conflict) continue;
        history.push(`take their ${which}`);
        typed[which] = {};
        edit.takeTheirs();
      }
      await soon();
    },
    somebodyElse: async () => {
      const [kind, id] = of([
        ["ventas", VENTA],
        ["facturas", "F-118"],
      ] as const);
      history.push(`somebody writes ${id}`);
      server.otroEscribe(kind, id, kind === "ventas" ? { total: number() } : { cobrado: 1 });
    },
    open: async () => {
      const next = of([VENTA, VENTA_SIN_FACTURA, "", null]);
      history.push(`open ${next === "" ? "a new one" : String(next)}`);
      if (next === sale) return;
      forget();
      sale = next;
      await open(next);
      assert.equal(
        now().answer,
        undefined,
        `${seed}: what the sale before left — ${history.join(" · ")}`,
      );
    },
  };

  await open(sale);
  await settle();
  for (let step = 0; step < steps; step += 1) {
    await gestures[
      of([
        "type",
        "type",
        "type",
        "save",
        "save",
        "discard",
        "reload",
        "takeTheirs",
        "somebodyElse",
        "open",
      ])
    ]!();
    await settle();
    const said = `${seed}: after ${history.slice(-12).join(" · ")}`;
    const { records, unsaved } = now();
    for (const which of ["venta", "factura"] as const) {
      const values: AnyRecord = records[which].edit.values;
      for (const [field, value] of Object.entries(typed[which]))
        assert.equal(values[field], value, `${said}: ${which}.${field}`);
    }
    const isTyped = Object.values(typed).some((fields) => Object.keys(fields).length > 0);
    if (isTyped) assert.equal(unsaved, true, `${said}: it says nothing is unsaved`);
    const { venta, factura } = records;
    if (venta.status === "ready" && factura.status === "ready" && !factura.isNew)
      assert.equal(factura.record.venta_id, venta.id, `${said}: another sale's invoice`);
    if (sale === null) assert.equal(venta.status, "absent", said);
    for (const kind of ["ventas", "facturas"] as const) {
      const ids = server.rows[kind]!.map(({ id }) => id);
      assert.equal(new Set(ids).size, ids.length, `${said}: ${kind} repeated`);
      assert.equal(stored(kind), created[kind] === 0 ? ids.length : created[kind], said);
    }
    for (const one of server.rows["facturas"] as unknown as Factura[])
      assert.ok(
        server.rows["ventas"]!.some(({ id }) => id === one.venta_id),
        `${said}: an invoice of no sale`,
      );
  }
  root.unmount();
  return { told, written: server.escritos };
}

/** One for as long as it is open: another object would be the same new one anyway. */
const NEW_SALE = { new: {} };

const SEEDS = Number(process.env["AGGREGATES_SEEDS"] ?? 16);
const FIRST = Number(process.env["AGGREGATES_FIRST"] ?? 1);

test("whatever the order of the gestures, nothing typed is lost and nothing is created twice", async () => {
  const written = new Set<string>();
  let told = 0;
  for (let seed = FIRST; seed < FIRST + SEEDS; seed += 1) {
    const walked = await walk(seed, 40);
    told += walked.told.length;
    for (const one of walked.written) written.add(one);
  }
  // The walks reach what they are about: stored, created, and told.
  assert.deepEqual([...written].sort(), [
    "crear facturas",
    "crear ventas",
    "guardar facturas",
    "guardar ventas",
  ]);
  assert.ok(told > 0);
}, 60_000);
