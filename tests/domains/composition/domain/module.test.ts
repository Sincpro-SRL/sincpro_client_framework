import assert from "node:assert/strict";

import { BoundedContext, configureProcess, entity, records } from "@sincpro/client-framework";
import {
  type ApplicationModule,
  defineAction,
  extensionPoint,
  joinedModules,
} from "@sincpro/client-framework/records";
import { memoryLogger } from "@sincpro/client-framework/testing";
import type { Meta } from "@sincpro/criteria";
import { beforeEach, test } from "vitest";

import { DUE_META, dues, operations } from "../../../support/dues";

beforeEach(() => configureProcess());

/** What a platform draws: here, a name. */
type View = { title: string };
const home = extensionPoint<{ label?: string }>("home");
const members = records(entity("members:member", { model: "Member" }), {
  search: operations.search,
});

test("a module comes whole: who answers it, what it shows, what it lets a person do and what it adds", () => {
  const membersBoundedContext = new BoundedContext("members");
  const block = home.add({ id: "payments.dues" });
  const charge = defineAction(dues, {
    id: "payments.charge",
    label: "Charge",
    command: operations.charge,
  });
  const payments: ApplicationModule<View> = {
    name: "payments",
    boundedContexts: [new BoundedContext("payments"), membersBoundedContext],
    entities: [dues],
    views: [{ title: "Dues" }],
    metas: { [dues.key]: DUE_META },
    actions: [charge],
    additions: [block],
  };
  const people: ApplicationModule<View> = {
    name: "members",
    boundedContexts: [membersBoundedContext],
    entities: [members, dues],
    views: [{ title: "Members" }],
    metas: { [members.key]: { fields: {} } as unknown as Meta },
  };
  const joined = joinedModules([people, payments, people]);
  assert.deepEqual(joined.entities, [members, dues]);
  assert.deepEqual(joined.views, [{ title: "Members" }, { title: "Dues" }]);
  assert.deepEqual(
    joined.boundedContexts.map(({ name }) => name),
    ["members", "payments"],
    "two modules may share one: it answers once",
  );
  assert.deepEqual(Object.keys(joined.metas).sort(), [members.key, dues.key].sort());
  assert.deepEqual(joined.actions, [charge]);
  assert.deepEqual(joined.additions, [block]);
});

test("two that bear one name are an error, and so are two actions of one entity", () => {
  const charge = () =>
    defineAction(dues, {
      id: "payments.charge",
      label: "Charge",
      command: operations.charge,
    });
  assert.throws(
    () => joinedModules([{ name: "payments" }, { name: "payments" }]),
    /named "payments"/,
  );
  assert.throws(
    () =>
      joinedModules([
        { name: "payments", actions: [charge()] },
        { name: "cash", actions: [charge()] },
      ]),
    /payments\.charge.*own id/,
  );
});

test("a view that is one more way of looking at another's record is joined to its place", () => {
  const journal = home.add({ id: "accounting.journal-entry" });
  const joined = joinedModules([
    {
      name: "accounting",
      views: [{ title: "Journal entry", addition: journal }, { title: "Ledger" }],
    },
  ]);
  assert.deepEqual(joined.additions, [journal]);
  assert.equal(joined.views.length, 2);
});

test("a misspelt neighbour is said in the log, and the piece is drawn all the same", () => {
  const lines = memoryLogger();
  configureProcess({ logger: { engine: lines } });
  const joined = joinedModules([
    { name: "members" },
    {
      name: "billing",
      additions: [home.add({ id: "billing.dues", after: "members.greting" })],
    },
  ]);
  assert.equal(joined.additions.length, 1);
  assert.match(lines.records[0]?.message ?? "", /members\.greting/);
});
