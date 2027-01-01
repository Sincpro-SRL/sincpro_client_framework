import assert from "node:assert/strict";

import {
  answeredByStore,
  BoundedContext,
  boundedContextOperations,
  configureProcess,
  defineMeta,
  Feature,
  field,
  memoryStore,
  operation,
  ownEntity,
  type RecordStore,
  type RemoteCommand,
} from "@sincpro/client-framework";
import {
  GlobalContext,
  type Listing,
  type RecordReading,
  useListing,
  useRecord,
} from "@sincpro/client-framework/react";
import { canCreate, defineAction } from "@sincpro/client-framework/records";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act, type ReactNode } from "react";
import { beforeEach, test } from "vitest";

import { installDocument } from "../support/screens/document";

/**
 * An entity no server knows, used as one a contract brings: the till's ticket, kept by the device under
 * a key that is not called `id`. The same hooks, the same conflict, the same action.
 */
type Ticket = {
  uuid: string;
  number: string;
  total: string;
  state: "open" | "closed";
  version: number;
};
const ticketMeta = defineMeta({
  aggregate: "Ticket",
  identity: "uuid",
  display: "number",
  search: ["number"],
  fields: {
    uuid: field.text({ readonly: true }),
    number: field.text({ label: "Number" }),
    total: field.number({ label: "Total", exact: true }),
    state: field.choice(["open", "closed"], { label: "State", default: "open" }),
    version: field.integer({ readonly: true }),
  },
});
const closeTicket = operation<{ ticket_id: string }, { closed: string }>({
  identity: "register.CloseTicket",
  role: "command",
  query: false,
  entities: ["Ticket"],
  targets: { Ticket: "ticket_id" },
});
const tickets = ownEntity<Ticket>("register:ticket", {
  meta: ticketMeta,
  commands: { close: closeTicket },
});
const ticket = (number: string, total: string, state: Ticket["state"] = "open"): Ticket => ({
  uuid: `t-${number}`,
  number,
  total,
  state,
  version: 1,
});

beforeEach(() => configureProcess({ logger: { engine: memoryLogger() } }));

function newRegister() {
  const store = memoryStore<Ticket>(ticketMeta, [
    ticket("1", "60.00"),
    ticket("2", "20.00", "closed"),
    ticket("3", "90.00"),
  ]);
  const register = new BoundedContext("register").extend(answeredByStore(tickets, store));
  return { store, register, operations: boundedContextOperations(register) };
}

const settled = () => act(() => new Promise((done) => setTimeout(done, 5)));
async function mounted(
  operations: ReturnType<typeof newRegister>["operations"],
  of: ReactNode,
) {
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  await act(async () =>
    root.render(<GlobalContext operations={operations}>{of}</GlobalContext>),
  );
  await settled();
  return () => act(() => root.unmount());
}

test("its list is searched, filtered, ordered and read again when one is stored", async () => {
  const { operations } = newRegister();
  let listing!: Listing<Ticket>;
  let reading!: RecordReading<Ticket>;
  function Screen() {
    listing = useListing(tickets, {
      criteria: {
        selection: { field: "state", operator: "=", value: "open" },
        order: [{ field: "total", descending: true }],
      },
    });
    reading = useRecord(tickets, "t-1");
    return null;
  }
  const leave = await mounted(operations, <Screen />);
  assert.deepEqual(
    listing.rows.map((one) => one.number),
    ["3", "1"],
  );
  assert.equal(listing.count?.value, 2);

  await act(async () => reading.edit.set("total", "100.00"));
  await act(async () => assert.equal(await reading.edit.save(), true));
  await settled();
  assert.equal(reading.record?.total, "100.00");
  assert.equal(reading.record?.version, 2);
  assert.deepEqual(
    listing.rows.map((one) => one.number),
    ["1", "3"],
    "the list heard it, and is in its order",
  );
  await leave();
});

test("a new one is born here under its own key, and one that is taken away is gone", async () => {
  const { store, register, operations } = newRegister();
  assert.equal(canCreate(tickets, ticketMeta), true);
  let reading!: RecordReading<Ticket>;
  function Screen() {
    reading = useRecord(tickets, "");
    return null;
  }
  const leave = await mounted(operations, <Screen />);
  await act(async () => {
    reading.edit.set("number", "4");
    reading.edit.set("total", "15.00");
  });
  await act(async () => assert.equal(await reading.edit.save(), true));
  await settled();
  const born = store.rows.find((one) => one.number === "4");
  assert.equal(reading.id, born?.uuid);
  assert.equal(born?.state, "open", "what its model starts it with");
  await leave();

  const key = born?.uuid ?? "";
  await operations.call(tickets.operations.delete!, { uuid: key });
  assert.equal(store.rows.length, 3);
  await assert.rejects(operations.call(tickets.operations.get, { uuid: key }), {
    name: "RecordNotKept",
  });
  assert.ok(register);
});

test("somebody else's write opens the same conflict a server's does", async () => {
  const { store, operations } = newRegister();
  let reading!: RecordReading<Ticket>;
  function Screen() {
    reading = useRecord(tickets, "t-1");
    return null;
  }
  const leave = await mounted(operations, <Screen />);
  await act(async () => reading.edit.set("total", "1.00"));
  // Another window of the same till.
  await store.save!({ key: "t-1", values: { total: "77.00" }, version: 1 });
  await act(async () => assert.equal(await reading.edit.save(), false));
  assert.equal(reading.edit.conflict, true);
  assert.equal(store.rows[0]?.total, "77.00", "nothing was written over it");
  await leave();
});

test("a rule of the area is a use case of its operation, and what is done to one is its action", async () => {
  const { store, register, operations } = newRegister();
  class TicketIsClosed extends Error {
    static readonly failureKind = "domain";
  }
  register.feature(
    closeTicket,
    class CloseTicket extends Feature<RemoteCommand<{ ticket_id: string }>, unknown> {
      async execute({ ticket_id: key }: RemoteCommand<{ ticket_id: string }>) {
        const kept = store.rows.find((one) => one.uuid === key);
        if (kept?.state === "closed") throw new TicketIsClosed(`${kept.number} is closed`);
        await store.save!({ key, values: { state: "closed" } });
        return { closed: key };
      }
    },
    { name: "CloseTicket" },
  );
  const close = defineAction(tickets, {
    id: "register.close",
    label: "Close",
    command: closeTicket,
    when: { field: "state", operator: "=", value: "open" },
  });
  const [open, closed] = store.rows;
  assert.equal(close.isOfferedOn(open!, ticketMeta), true);
  assert.equal(close.isOfferedOn(closed!, ticketMeta), false);
  await operations.call(close.operation, close.inputFor(open!, ticketMeta));
  assert.equal(store.rows[0]?.state, "closed");
  await assert.rejects(operations.call(closeTicket, { ticket_id: "t-2" }), TicketIsClosed);
});

test("it groups when its store does, and says what its store lacks", async () => {
  const { operations, store } = newRegister();
  const grouped = await operations.call<{
    groups: { count: number }[];
    groups_count: number;
  }>(tickets.operations.search, {
    criteria: { grouping: { group_by: [{ field: "state" }] } },
  });
  assert.equal(grouped.groups.length, 2);

  const readAlone: RecordStore<Ticket> = { read: store.read };
  assert.throws(
    () => answeredByStore(tickets, readAlone),
    /is edited and its store has no `save`/,
  );
  const shown = ownEntity<Ticket>("register:shown", { meta: ticketMeta, readOnly: true });
  const showing = new BoundedContext("showing").extend(answeredByStore(shown, readAlone));
  assert.equal(shown.operations.edit, undefined);
  assert.equal(canCreate(shown, ticketMeta), false);
  await assert.rejects(
    boundedContextOperations(showing).call(shown.operations.search, {
      criteria: { grouping: { group_by: [{ field: "state" }] } },
    }),
    /is grouped and its store has no `group`/,
  );
});
