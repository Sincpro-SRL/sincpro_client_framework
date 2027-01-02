import assert from "node:assert/strict";

import {
  apiOf,
  BoundedContext,
  Command,
  configureProcess,
  Feature,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework";
import type { OperationOptions, RemoteOperation } from "@sincpro/client-framework/contracts";
import { memoryTracer } from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

import {
  type Api,
  api,
  clientOf,
} from "../../../support/forge-contract/project/adapters/generated/client";

beforeEach(() => configureProcess({ logger: { engine: false } }));

type Called = { identity: string; input: unknown; options: OperationOptions | undefined };

function recording(answer: unknown = {}): { wire: OperationTransport; called: Called[] } {
  const called: Called[] = [];
  const wire: OperationTransport = {
    async call<T>(one: RemoteOperation, input: unknown, options?: OperationOptions) {
      called.push({ identity: one.identity, input, options });
      return answer as T;
    },
  };
  return { wire, called };
}

const ping = operation<{ text: string } | undefined, { echoed: string }>({
  identity: "chat.CommandPing",
  role: "command",
  query: false,
  entities: [],
  targets: {},
});

const say = operation<{ room_id: string; text: string }, null>({
  identity: "chat.CommandSay",
  role: "command",
  query: false,
  entities: ["Room"],
  targets: { Room: "room_id" },
});

test("a description is its API: each operation a method, grouped as described", async () => {
  const { wire, called } = recording();
  const chat = apiOf({ room: { say }, ping }, wire);
  await chat.room.say({ room_id: "r1", text: "hola" });
  await chat.ping();
  assert.deepEqual(
    called.map(({ identity, input }) => ({ identity, input })),
    [
      { identity: "chat.CommandSay", input: { room_id: "r1", text: "hola" } },
      // Nothing of it required: called with no input, it sends an empty one.
      { identity: "chat.CommandPing", input: {} },
    ],
  );
});

test("an override receives the original and stands in for it; the rest stay as described", async () => {
  const { wire, called } = recording({ echoed: "server" });
  const asked: unknown[] = [];
  const chat = apiOf({ room: { say }, ping }, wire, {
    ping: (original) => async (input, options) => {
      asked.push(input);
      return input?.text === "local" ? { echoed: "local" } : original(input, options);
    },
  });
  assert.deepEqual(await chat.ping({ text: "local" }), { echoed: "local" });
  assert.deepEqual(await chat.ping({ text: "remote" }), { echoed: "server" });
  await chat.room.say({ room_id: "r1", text: "hola" });
  assert.deepEqual(asked, [{ text: "local" }, { text: "remote" }]);
  assert.deepEqual(
    called.map(({ identity }) => identity),
    ["chat.CommandPing", "chat.CommandSay"],
  );
});

test("a method says which operation it is, an override too, and its function stays the application's", async () => {
  const { wire } = recording({ echoed: "server" });
  const shared = async () => ({ echoed: "here" });
  const chat = apiOf({ room: { say }, ping, again: ping }, wire, {
    ping: () => shared,
    again: (original) => original,
  });
  assert.equal(chat.room.say.operation, say);
  assert.equal(chat.ping.operation, ping);
  assert.equal(chat.again.operation, ping);
  assert.equal("operation" in shared, false);
  assert.deepEqual(await chat.ping(), { echoed: "here" });
  assert.equal(clientOf(wire).issue.cancel.operation, api.issue.cancel);
});

test("a generated client takes overrides too, and the original it hands over carries the run", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const { wire, called } = recording({ issue_id: "acme-3", run_id: "r-1", status: "queued" });
  const overridden: string[] = [];
  const client = clientOf(wire, {
    issue: {
      send: (original) => (input, options) => {
        overridden.push(input.issue_id);
        return original(input, options);
      },
    },
  });
  class CommandNotify extends Command<unknown> {}
  class Notify extends Feature<CommandNotify, unknown> {
    declare readonly client: Api;
    execute(): Promise<unknown> {
      return this.client.issue.send({ issue_id: "acme-3", message: "hola" });
    }
  }
  const project = new BoundedContext<{ client: Api }>("project");
  project.addDependency("client", client).feature(CommandNotify)(Notify);
  await project.execute(new CommandNotify());
  const span = tracer.spans[0];
  assert.deepEqual(overridden, ["acme-3"]);
  assert.equal(
    called[0]?.options?.headers?.["traceparent"],
    `00-${span?.traceId}-${span?.spanId}-01`,
  );
});

test("the generated API is the description the contract wrote, grouped by entity", () => {
  assert.equal(api.issue.send.identity, "sincpro-forge-project.CommandSendIssue");
  assert.equal(api.project.edit.mints, "id");
});

// Never called: what the compiler refuses is the contract, checked by `make typecheck`.
async function typedAsTheContract(client: Api) {
  // @ts-expect-error — no such method on an issue
  void client.issue.sendIssue;
  // @ts-expect-error — sending needs its message
  await client.issue.send({ issue_id: "i1" });
  const answer = await client.issue.send({ issue_id: "i1", message: "m" });
  const run: string = answer.run_id;
  clientOf(recording().wire, {
    // @ts-expect-error — an override answers what the method answers
    issue: { send: () => async () => 42 },
  });
  return run;
}
void typedAsTheContract;
