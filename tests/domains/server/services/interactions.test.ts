/**
 * An interaction driven from a client: each member a typed function, the id and the version sent
 * by themselves, a conflict read again before it is said, and who else is here.
 */

import assert from "node:assert/strict";

import {
  operation,
  type OperationTransport,
  TransportError,
} from "@sincpro/client-framework";
import { interactionSession } from "@sincpro/client-framework/server";
import { test } from "vitest";

type Sent = { identity: string; input: Record<string, unknown> };

function transport(answers: Record<string, unknown>): {
  operations: OperationTransport;
  sent: Sent[];
} {
  const sent: Sent[] = [];
  const operations = {
    call: async (op: { identity: string }, input: Record<string, unknown>) => {
      sent.push({ identity: op.identity, input });
      const answer = answers[op.identity];
      if (answer instanceof Error) throw answer;
      return answer ?? null;
    },
  } as unknown as OperationTransport;
  return { operations, sent };
}

const op = (identity: string, query = false) =>
  operation<{ id?: string; version?: number; seats?: number }, unknown>({
    identity,
    role: "command",
    query,
    entities: [],
    targets: {},
  });

const purchase = {
  start: op("sales.BuyTicketStart"),
  read: op("sales.BuyTicketRead", true),
  pick_seats: op("sales.PickSeats"),
  quote: op("sales.Quote", true),
  heartbeat: op("sales.BuyTicketHeartbeat"),
  presence: op("sales.BuyTicketPresence", true),
  list: op("sales.BuyTicketList", true),
};

const envelope = (version: number, seats: number, result: unknown = null) => ({
  id: "fila-3",
  version,
  topic: "interaction:sales.BuyTicket:9f2c:fila-3",
  state: { seats },
  result,
  allowed: ["pick_seats"],
});

test("each member is a function: the id start answered and the version each write read go by themselves", async () => {
  const { operations, sent } = transport({
    "sales.BuyTicketStart": envelope(1, 0),
    "sales.PickSeats": envelope(2, 2, "ok"),
    "sales.Quote": envelope(2, 2, 120),
  });
  const seen: number[] = [];
  const session = interactionSession(operations, purchase, (now) =>
    seen.push(now.version ?? 0),
  );

  await assert.rejects(session.pick_seats({ seats: 2 }), /start or read one first/);
  await session.start({ id: "fila-3" });
  await session.pick_seats({ seats: 2 });
  await session.quote();

  assert.deepEqual(
    sent.map((one) => one.input),
    [{ id: "fila-3" }, { seats: 2, id: "fila-3", version: 1 }, { id: "fila-3" }],
  );
  assert.deepEqual(session.snapshot().state, { seats: 2 });
  assert.deepEqual(session.snapshot().allowed, ["pick_seats"]);
  assert.equal(session.snapshot().topic, "interaction:sales.BuyTicket:9f2c:fila-3");
  assert.deepEqual(seen, [1, 2, 2]);
});

test("read with an id joins one another client opened; a write another client won is read again, then said", async () => {
  const { operations, sent } = transport({
    "sales.BuyTicketRead": envelope(3, 5),
    "sales.PickSeats": new TransportError("/sales/pick-seats", 409, null),
  });
  const session = interactionSession(operations, purchase);

  await session.read({ id: "fila-3" });
  await assert.rejects(session.pick_seats({ seats: 2 }), TransportError);

  assert.deepEqual(sent[0]!.input, { id: "fila-3" });
  assert.deepEqual(sent.at(-1), { identity: "sales.BuyTicketRead", input: { id: "fila-3" } });
  assert.equal(session.snapshot().version, 3);
});

test("a beat says what this client is doing and reads who else is; a group may not take the session's names", async () => {
  const { operations, sent } = transport({
    "sales.BuyTicketStart": envelope(1, 0),
    "sales.BuyTicketHeartbeat": envelope(1, 0),
    "sales.BuyTicketPresence": envelope(1, 0, [
      { client_id: "pc", user: "ana", activity: "seats", at: "2026-12-08T10:00:00Z" },
    ]),
  });
  const session = interactionSession(operations, purchase);
  await session.start();

  const present = await session.beat("phone", "pay");

  assert.deepEqual(sent[1]!.input, { id: "fila-3", client_id: "phone", activity: "pay" });
  assert.deepEqual(
    present.map((one) => one.activity),
    ["seats"],
  );
  assert.throws(
    () => interactionSession(operations, { ...purchase, beat: op("sales.Beat") }),
    /session keeps those names/,
  );
});
