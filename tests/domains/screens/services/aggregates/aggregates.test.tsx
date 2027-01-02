import assert from "node:assert/strict";

import {
  configureProcess,
  defineRecord,
  memoryTransport,
  type RecordDefinition,
  restOperations,
} from "@sincpro/client-framework";
import { ENGLISH_CLIENT_COPY } from "@sincpro/client-framework/fields";
import {
  aggregateNameOf,
  type Aggregates,
  type AggregatesAnswer,
  AggregatesProvider,
  GlobalContext,
  missingOfAggregates,
  type RecordReading,
  refusalOfAggregates,
  useAggregate,
  useAggregates,
  useAggregatesContext,
  useGlobalContext,
  useJoinedAggregate,
  useRecord,
} from "@sincpro/client-framework/react";
import type {
  AbsentRecord,
  AggregateReading,
  AggregateReadings,
  BoundCommands,
} from "@sincpro/client-framework/screens";
import { memoryLogger } from "@sincpro/client-framework/testing";
import type { AnyRecord } from "@sincpro/criteria";
import { act, type ReactNode, StrictMode } from "react";
import { beforeEach, expectTypeOf, test } from "vitest";

import { installDocument } from "../../../../support/screens/document";
import { metasOfTables } from "../../../../support/screens/entidad";
import {
  type Entrega,
  entregas,
  type Factura,
  facturas,
  servidorDeLaVenta,
  VENTA,
  type Venta,
  VENTA_SIN_FACTURA,
  ventas,
} from "../../../../support/screens/venta";

/** Several aggregates under one hook: which ones, one save for all, and what a refusal leaves. */

type Records = { venta: typeof ventas.record; factura: typeof facturas.record };

beforeEach(() => void configureProcess({ logger: { engine: memoryLogger() } }));

type Asked = { reads: string[]; down: Set<string> };

/** The service, the screen under test and how to wait for what it asked. */
async function mounted(screen: ReactNode, server = servidorDeLaVenta()) {
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const transport = memoryTransport(server.tables, { handle: server.handle });
  const rest = restOperations(transport);
  const asked: Asked = { reads: [], down: new Set() };
  const operations: typeof rest = {
    ...rest,
    call: (operation, input, options) => {
      const id = String((input as AnyRecord | undefined)?.["id"] ?? "");
      if (operation.query) asked.reads.push(id);
      if (operation.query && asked.down.has(id))
        return Promise.reject(new Error("no network"));
      return rest.call(operation, input, options);
    },
  };
  const draw = (children: ReactNode) =>
    act(() =>
      root.render(
        <StrictMode>
          <GlobalContext operations={operations} metas={metasOfTables(server.tables)}>
            {children}
          </GlobalContext>
        </StrictMode>,
      ),
    );
  await draw(screen);
  const rest_ = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));
  await rest_();
  return { server, asked, draw, rest: rest_, close: () => act(() => root.unmount()) };
}

/** A sale and its invoice, read off it; both new while the sale is. */
function screenOfTheSale(seen: { now?: Aggregates<Records>; told: string[] }) {
  return function Screen({ id, children }: { id: string | null; children?: ReactNode }) {
    const aggregates = useAggregates<Records>(
      {
        venta: { record: ventas.record, opened: id === "" ? { new: {} } : id },
        factura: {
          record: facturas.record,
          opened: ({ venta }) => (venta.isNew ? { new: {} } : venta.record?.factura_id),
          foreignKeys: ({ venta }) => ({ venta_id: venta.id }),
        },
      },
      { onSaved: ({ venta }) => seen.told.push(venta.id) },
    );
    seen.now = aggregates;
    return <AggregatesProvider aggregates={aggregates}>{children}</AggregatesProvider>;
  };
}

async function sale(
  id: string | null,
  children?: ReactNode,
  server?: Parameters<typeof mounted>[1],
) {
  const seen: { now?: Aggregates<Records>; told: string[] } = { told: [] };
  const Screen = screenOfTheSale(seen);
  const screen = await mounted(<Screen id={id}>{children}</Screen>, server);
  const now = () => seen.now!;
  const type = (which: keyof Records, field: string, value: unknown) => {
    const { edit }: Pick<RecordReading<object>, "edit"> = now().records[which];
    return act(() => edit.set(field, value));
  };
  // Never awaited inside `act`: it draws nothing until it ends, and a save that creates waits for
  // the record it created to be on screen.
  const save = async () => {
    const answers: AggregatesAnswer[] = [];
    await act(
      () =>
        void now()
          .save()
          .then((left) => answers.push(left)),
    );
    for (let turn = 0; turn < 20 && answers.length === 0; turn += 1) await screen.rest();
    await screen.rest();
    assert.equal(answers.length, 1, "the save never answered");
    return answers[0]!;
  };
  const opens = (other: string | null) => screen.draw(<Screen id={other}>{children}</Screen>);
  return { ...screen, now, type, save, opens, told: seen.told };
}

const keysOf = (readings: readonly RecordReading<AnyRecord>[]) =>
  readings.map((one) => one.definition.key);

test("one read off another waits for it, and there may be none", async () => {
  const screen = await sale(VENTA);
  assert.equal(screen.now().records.venta.record?.cliente, "Globex Bolivia");
  assert.equal(screen.now().records.factura.record?.nit, "1023456");

  await screen.opens(VENTA_SIN_FACTURA);
  await screen.rest();
  const { factura, venta } = screen.now().records;
  assert.equal(venta.record?.cliente, "Initech");
  assert.deepEqual(
    [factura.status, factura.isNew, factura.edit.writable],
    ["absent", false, false],
  );
  await screen.close();
});

test("two that hang off the same one are asked for at once", async () => {
  const server = servidorDeLaVenta();
  let statuses: string[] = [];
  function Screen() {
    const { records } = useAggregates({
      venta: { record: ventas.record, opened: VENTA },
      factura: { record: facturas.record, opened: ({ venta }) => venta.record?.factura_id },
      entrega: {
        record: entregas.record,
        opened: ({ venta }) => (venta.record ? "E-1" : null),
      },
    });
    // The invoice is still being read when the delivery is asked for.
    if (records.entrega.status === "loading" && records.venta.status === "ready")
      statuses = [records.factura.status];
    return null;
  }
  const { asked, close } = await mounted(<Screen />, server);
  assert.deepEqual(statuses, ["loading"]);
  assert.deepEqual([...new Set(asked.reads)], [VENTA, "F-118", "E-1"]);
  await close();
});

test("one save stores what is unsaved, in the order they are written", async () => {
  const screen = await sale(VENTA);
  assert.equal(screen.now().unsaved, false);
  await screen.type("factura", "vence", "20 de enero");
  await screen.type("venta", "cliente", "Globex SA");
  assert.deepEqual([screen.now().unsaved, screen.now().changes], [true, 2]);

  const left = await screen.save();
  assert.deepEqual(screen.server.escritos, ["guardar ventas", "guardar facturas"]);
  assert.deepEqual(keysOf(left.saved), [ventas.key, facturas.key]);
  assert.deepEqual([left.isComplete, left.refused], [true, null]);
  assert.deepEqual([screen.now().unsaved, screen.now().isSaving], [false, false]);
  assert.deepEqual(screen.told, [VENTA]);

  // Only what was typed travels.
  await screen.type("factura", "vence", "30 de enero");
  await screen.save();
  assert.deepEqual(screen.server.escritos.slice(2), ["guardar facturas"]);
  await screen.close();
});

test("one refused stops there: what was stored stays, and pressed again only the rest goes", async () => {
  const screen = await sale(VENTA);
  await screen.type("venta", "cliente", "Globex SA");
  await screen.type("factura", "nit", "10X");
  const left = await screen.save();
  assert.deepEqual(keysOf(left.saved), [ventas.key]);
  assert.equal(left.refused?.definition.key, facturas.key);
  assert.deepEqual([left.isComplete, screen.now().answer?.isComplete], [false, false]);
  assert.equal(left.refused?.edit.errors["nit"], "El NIT lleva solo números.");
  assert.deepEqual(screen.told, []);
  const { venta, factura } = screen.now().records;
  assert.equal(venta.edit.dirty, false);
  assert.equal(factura.edit.values["nit"], "10X");
  assert.equal(factura.edit.errors["nit"], "El NIT lleva solo números.");

  await screen.type("factura", "nit", "1024");
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["guardar ventas", "guardar facturas"]);
  assert.deepEqual(screen.told, [VENTA]);
  await screen.close();
});

test("nothing travels while a required field of any of them is empty", async () => {
  const screen = await sale(VENTA);
  await screen.type("venta", "vendedor", "Luis");
  await screen.type("factura", "nit", "");
  assert.deepEqual(
    screen.now().missing.map(({ reading, fields }) => [reading.definition.key, fields]),
    [[facturas.key, ["nit"]]],
  );
  const left = await screen.save();
  assert.deepEqual([left.saved.length, left.refused?.definition.key], [0, facturas.key]);
  assert.deepEqual(screen.server.escritos, []);
  await screen.close();
});

test("two are created at once: the one that points goes after, with the other's key", async () => {
  const screen = await sale("");
  assert.deepEqual(
    [screen.now().records.venta.isNew, screen.now().records.factura.isNew],
    [true, true],
  );
  await screen.type("factura", "nit", "777");
  // The sale it points at goes too, and it still lacks its customer; its own key is nobody's to type.
  assert.deepEqual(
    screen.now().missing.map(({ fields }) => fields),
    [["cliente"]],
  );
  await screen.type("venta", "cliente", "Umbrella");
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["crear ventas", "crear facturas"]);
  const [creada] = screen.server.rows["ventas"]!.slice(-1);
  const [suya] = screen.server.rows["facturas"]!.slice(-1) as unknown as Factura[];
  assert.equal(suya!.venta_id, creada!.id);
  // The sale does not know its invoice — this service never says it —, and both stay on screen.
  const { venta, factura } = screen.now().records;
  assert.deepEqual([venta.id, factura.id], [creada!.id, suya!.id]);
  assert.deepEqual(screen.told, [creada!.id]);

  await screen.type("factura", "vence", "mañana");
  await screen.save();
  assert.deepEqual(screen.server.escritos.slice(2), ["guardar facturas"]);
  await screen.close();
});

test("the second one refused, the first is never created twice", async () => {
  const screen = await sale("");
  await screen.type("venta", "cliente", "Umbrella");
  await screen.type("factura", "nit", "X");
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["crear ventas"]);
  // Its sale is stored now, which changes which invoice it asks for: what was typed stays.
  assert.equal(screen.now().records.factura.edit.values["nit"], "X");
  await screen.type("factura", "nit", "9");
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["crear ventas", "crear facturas"]);
  await screen.close();
});

test("pressed twice it is one save", async () => {
  const screen = await sale("");
  await screen.type("venta", "cliente", "Umbrella");
  let same = false;
  await act(() => {
    const { save } = screen.now();
    same = save() === screen.now().save();
  });
  await screen.save();
  assert.equal(same, true);
  assert.deepEqual(screen.server.escritos, ["crear ventas"]);
  await screen.close();
});

test("a key the new one takes from the others is asked of nobody", async () => {
  const screen = await sale("");
  const { state, missing } = screen.now().records.factura.edit;
  assert.deepEqual([state("venta_id").visible, state("nit").visible], [false, true]);
  assert.deepEqual(missing, ["nit"]);
  await screen.close();
});

test("one use case stores them all: both or neither, and what was typed is not lost", async () => {
  const server = servidorDeLaVenta();
  const seen: { now?: Aggregates<Records> } = {};
  function Screen() {
    const { operations } = useGlobalContext();
    seen.now = useAggregates<Records>(
      {
        venta: { record: ventas.record, opened: VENTA },
        factura: { record: facturas.record, opened: ({ venta }) => venta.record?.factura_id },
      },
      {
        store: ({ venta, factura }) =>
          operations.call(ventas.record.commands.corregir, {
            id: venta.id,
            cliente: venta.edit.values["cliente"],
            nit: factura.edit.values["nit"],
          }) as Promise<object>,
      },
    );
    return null;
  }
  const { rest, close } = await mounted(<Screen />, server);
  const now = () => seen.now!;
  await act(() => now().records.venta.edit.set("cliente", "Globex SA"));
  await act(() => now().records.factura.edit.set("nit", "10X"));
  await act(() => void now().save());
  await rest();
  await rest();
  assert.deepEqual(server.escritos, []);
  assert.equal(now().answer?.isComplete, false);
  assert.match(String(now().answer?.failure), /422|nit/i);
  // None was stored, and no form says what was refused of a field: the sentence does.
  assert.equal(
    refusalOfAggregates(now()),
    "Not saved: Venta 0042, Factura 118. El NIT lleva solo números.",
  );
  assert.deepEqual(
    [now().records.venta.edit.values["cliente"], now().records.factura.edit.values["nit"]],
    ["Globex SA", "10X"],
  );

  await act(() => now().records.factura.edit.set("nit", "2048"));
  await act(() => void now().save());
  await rest();
  await rest();
  assert.deepEqual(server.escritos, ["corregir ventas y facturas"]);
  assert.deepEqual([now().answer?.isComplete, now().unsaved], [true, false]);
  const { venta, factura } = now().records;
  assert.deepEqual([venta.record?.cliente, factura.record?.nit], ["Globex SA", "2048"]);
  await close();
});

test("what a save left undone is one sentence: what it stored, what it did not and why", async () => {
  const screen = await sale(VENTA);
  const said = () => refusalOfAggregates(screen.now());
  assert.equal(said(), null);
  await screen.type("venta", "cliente", "Globex SA");
  await screen.type("factura", "nit", "10X");
  await screen.save();
  const stored = "Saved: Venta 0042. Not saved: Factura 118.";
  assert.equal(said(), `${stored} NIT: El NIT lleva solo números.`);

  // Written again, it is not what it was refused for any more; and it is still not stored.
  await screen.type("factura", "nit", "1024");
  assert.equal(said(), stored);
  // Taken back in its own form, there is nothing left undone.
  await act(() => screen.now().records.factura.edit.discard());
  assert.equal(said(), null);

  await screen.type("factura", "vence", "mañana");
  await screen.save();
  assert.equal(said(), null);
  await screen.close();
});

test("one that somebody stored first says so, and what was typed stays", async () => {
  const screen = await sale(VENTA);
  await screen.type("factura", "vence", "mañana");
  screen.server.otroEscribe("facturas", "F-118", { nit: "99" });
  await screen.save();
  assert.equal(
    refusalOfAggregates(screen.now()),
    `Not saved: Factura 118. ${ENGLISH_CLIENT_COPY.record.conflict}`,
  );
  assert.equal(screen.now().records.factura.edit.values["vence"], "mañana");
  await screen.close();
});

test("what a save waits for says whose it is, only when it stores more than one", async () => {
  const screen = await sale(VENTA);
  await screen.type("factura", "nit", "");
  assert.deepEqual(missingOfAggregates(screen.now()), ["NIT"]);
  await screen.type("venta", "cliente", "");
  assert.deepEqual(missingOfAggregates(screen.now()), [
    "Cliente (Venta 0042)",
    "NIT (Factura 118)",
  ]);
  // It is said beside the save, which waits for it: nothing was refused.
  await screen.save();
  assert.equal(refusalOfAggregates(screen.now()), null);
  await screen.close();
});

test("a record of several is called by what it is and which one", async () => {
  type Visit = { id: string; place: string };
  const visits: Record<string, RecordDefinition<Visit>> = {
    named: defineRecord<Visit>({ name: "Visit", get: (id) => ({ id, place: "Oruro" }) }),
    nameless: defineRecord<Visit>({ get: (id) => ({ id, place: "Oruro" }) }),
  };
  const names: Record<string, string> = {};
  function Screen() {
    const { records } = useAggregates({
      sale: { record: ventas.record, opened: VENTA },
      invoice: { record: facturas.record, opened: { new: {} } },
      visit: { record: visits["named"]!, opened: "v-1" },
      another: { record: visits["nameless"]!, opened: "v-2" },
      fresh: { record: visits["nameless"]!, opened: { new: {} } },
    });
    for (const [name, one] of Object.entries(records))
      if (one.status === "ready") names[name] = aggregateNameOf(one);
    return null;
  }
  const { close } = await mounted(<Screen />);
  assert.deepEqual(names, {
    // It already says what it is: once.
    sale: "Venta 0042",
    invoice: "Factura",
    visit: "Visit",
    // Nobody said what it is: its key, and nothing of one that has none.
    another: "v-2",
    fresh: "",
  });
  await close();
});

test("a function that reads nobody is the screen's own: another opened starts over", async () => {
  const seen: { now?: Aggregates<Pick<Records, "venta">> } = {};
  function Screen({ id }: { id: string }) {
    seen.now = useAggregates({ venta: { record: ventas.record, opened: () => id } });
    return null;
  }
  const { draw, rest, close } = await mounted(<Screen id={VENTA} />);
  await act(() => seen.now!.records.venta.edit.set("cliente", "Umbrella"));
  assert.equal(seen.now!.unsaved, true);
  await draw(<Screen id={VENTA_SIN_FACTURA} />);
  await rest();
  const { venta } = seen.now!.records;
  assert.deepEqual([venta.id, venta.record?.cliente], [VENTA_SIN_FACTURA, "Initech"]);
  assert.equal(seen.now!.unsaved, false);
  await close();
});

test("a new one nobody typed in is not stored", async () => {
  const screen = await sale("");
  await screen.type("venta", "cliente", "Umbrella");
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["crear ventas"]);
  assert.equal(screen.now().records.factura.status, "absent");
  await screen.close();
});

test("another sale opened starts its invoice over; the same one read again keeps what was typed", async () => {
  const screen = await sale(VENTA);
  await screen.type("factura", "vence", "nunca");
  // Somebody took the invoice away from the sale: what is being typed is not thrown away for it.
  screen.server.otroEscribe("ventas", VENTA, { factura_id: null });
  await act(() => screen.now().records.venta.reload());
  await screen.rest();
  assert.equal(screen.now().records.venta.record?.factura_id, null);
  assert.equal(screen.now().records.factura.edit.values["vence"], "nunca");
  await act(() => screen.now().discard());
  await screen.rest();
  assert.equal(screen.now().records.factura.status, "absent");

  screen.server.otroEscribe("ventas", VENTA, { factura_id: "F-118" });
  await act(() => screen.now().reload());
  await screen.rest();
  await screen.type("factura", "vence", "nunca");
  await screen.opens(VENTA_SIN_FACTURA);
  await screen.rest();
  assert.equal(screen.now().records.factura.status, "absent");
  assert.equal(screen.now().unsaved, false);
  await screen.close();
});

test("one that could not be read says so in whatever hangs off it, and is tried again from there", async () => {
  const seen: { now?: Aggregates<Records>; told: string[] } = { told: [] };
  const Screen = screenOfTheSale(seen);
  const { asked, draw, rest, close } = await mounted(null);
  asked.down.add(VENTA);
  await draw(<Screen id={VENTA} />);
  await rest();
  const { venta, factura } = seen.now!.records;
  assert.deepEqual([venta.status, factura.status], ["failed", "failed"]);
  assert.equal(factura.error, venta.error);
  asked.down.clear();
  await act(() => factura.reload());
  await rest();
  assert.equal(seen.now!.records.factura.record?.nit, "1023456");
  await close();
});

test("a record a block reads by itself enters the save, and leaves with the block", async () => {
  const seen: { entrega?: RecordReading<Entrega>; govern?: Aggregates } = {};
  function Delivery() {
    const entrega = useRecord(entregas.record, "E-2");
    useJoinedAggregate(entrega);
    seen.entrega = entrega;
    seen.govern = useAggregatesContext();
    return null;
  }
  const screen = await sale(VENTA, <Delivery />);
  await act(() => seen.entrega!.edit.set("destino", "Potosí"));
  assert.deepEqual([screen.now().unsaved, screen.now().changes], [true, 1]);
  await screen.type("venta", "cliente", "Globex SA");
  assert.equal(seen.govern!.unsaved, true);
  await screen.save();
  assert.deepEqual(screen.server.escritos, ["guardar ventas", "guardar entregas"]);

  await act(() => seen.entrega!.edit.set("destino", "Tarija"));
  assert.equal(screen.now().unsaved, true);
  await act(() => screen.now().discard());
  assert.equal(seen.entrega!.edit.dirty, false);
  assert.equal(screen.now().unsaved, false);
  await screen.close();
});

test("a section finds its aggregate by entity; two of one entity are told apart by name", async () => {
  const seen: AggregateReading<Venta>[] = [];
  const failures: string[] = [];
  function Section() {
    seen.push(useAggregate(ventas.record, "nueva"));
    return null;
  }
  function Failing({ record }: { record: RecordDefinition }) {
    try {
      useAggregate(record);
    } catch (error) {
      failures.push((error as Error).message);
    }
    return null;
  }
  function Screen() {
    const aggregates = useAggregates({
      original: { record: ventas.record, opened: VENTA },
      nueva: { record: ventas.record, opened: VENTA_SIN_FACTURA },
    });
    return (
      <AggregatesProvider aggregates={aggregates}>
        <Section />
        <Failing record={ventas.record as RecordDefinition} />
        <Failing record={entregas.record as RecordDefinition} />
      </AggregatesProvider>
    );
  }
  const { close } = await mounted(<Screen />);
  assert.equal(seen.at(-1)?.record?.cliente, "Initech");
  const said = failures.join("\n");
  assert.match(said, /say which one — "original" or "nueva"/);
  assert.match(said, /no "logistica:entrega" among .*original \(comercial:venta\)/);
  await close();
});

test("reading one that is not written before it is said at once", async () => {
  const failures: string[] = [];
  function Screen() {
    try {
      useAggregates({
        factura: { record: facturas.record, opened: ({ venta }) => venta.record?.factura_id },
        venta: { record: ventas.record, opened: VENTA },
      });
    } catch (error) {
      failures.push((error as Error).message);
    }
    return null;
  }
  const { close } = await mounted(<Screen />);
  assert.match(failures[0]!, /"factura" reads "venta", which is not written before it/);
  await close();
});

test("the types follow the entities, with nothing annotated", () => {
  const useDeclared = () =>
    useAggregates(
      {
        venta: { record: ventas.record, opened: VENTA },
        factura: {
          record: facturas.record,
          opened: ({ venta }) => {
            expectTypeOf(venta.record).toEqualTypeOf<Venta | null>();
            return venta.record?.factura_id;
          },
          foreignKeys: ({ venta }) => ({ venta_id: venta.id }),
        },
      },
      {
        onSaved: (records) =>
          expectTypeOf(records).toEqualTypeOf<AggregateReadings<Records>>(),
      },
    );
  expectTypeOf(useDeclared).returns.toEqualTypeOf<Aggregates<Records>>();

  // What may be done with each one is the one it was defined with, here and in a section of its own.
  type Commands = BoundCommands<typeof ventas.record.commands>;
  const useSale = () => useDeclared().records.venta.commands;
  expectTypeOf(useSale).returns.toEqualTypeOf<Commands>();
  const useSection = () => useAggregate(ventas.record).commands;
  expectTypeOf(useSection).returns.toEqualTypeOf<Commands>();
  // @ts-expect-error — nothing of a sale is called that
  const useMistaken = () => useDeclared().records.venta.commands.corregri;
  expectTypeOf(useMistaken).toBeFunction();

  // A record that may not be there says so, and one that is always asked for does not.
  const useMaybe = <T extends AnyRecord>(record: RecordDefinition<T>, id: string | null) =>
    useRecord(record, id);
  expectTypeOf(useMaybe<Venta>).returns.toEqualTypeOf<
    RecordReading<Venta> | AbsentRecord<Venta>
  >();
  const useAlways = () => useRecord(ventas.record, VENTA);
  expectTypeOf(useAlways).returns.toEqualTypeOf<
    RecordReading<Venta, typeof ventas.record.commands>
  >();
});
