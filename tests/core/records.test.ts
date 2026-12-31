import assert from "node:assert/strict";

import {
  BoundedContext,
  boundedContextOperations,
  type Change,
  configureProcess,
  defineMeta,
  type Entity,
  entityFromService,
  type EntityOperations,
  failureOf,
  Feature,
  field,
  type FieldsOf,
  type Operation,
  processChanges,
  readPage,
  readRecord,
  RecordNotFound,
  type RecordOf,
  type RecordService,
  type RemoteCommand,
} from "@sincpro/client-framework";
import { memoryTracer } from "@sincpro/client-framework/testing";
import { type Bucket, type Criteria, criteria, fromRows, type Page } from "@sincpro/criteria";
import { beforeEach, test } from "vitest";

/** A bank's movement, with something to say by itself: a class, with what it keeps to itself. */
class Movement {
  readonly #balance: number;
  constructor(
    readonly id: number,
    readonly account: string,
    readonly amount: number,
  ) {
    this.#balance = amount * 2;
  }
  get isCredit() {
    return this.amount > 0;
  }
  balance() {
    return this.#balance;
  }
}

const movementMeta = defineMeta({
  aggregate: "Movement",
  identity: "id",
  display: "account",
  search: ["account"],
  fields: {
    id: field.integer({ label: "Number", readonly: true }),
    account: { ...field.text({ label: "Account" }), groupable: true },
    amount: field.number({ label: "Amount" }),
  },
});

type Draft = { account: string; amount: number };

/** The bank's books, held by the application: no contract, no server of ours. */
class BankMovements implements RecordService<Movement, number, Draft> {
  readonly written: { original: Movement | undefined; draft: Readonly<Draft> }[] = [];
  readonly signals: (AbortSignal | undefined)[] = [];
  private rows = [
    new Movement(1, "savings", 100),
    new Movement(2, "savings", -40),
    new Movement(3, "current", 75),
  ];
  async search(asked: Criteria<Movement>, signal?: AbortSignal): Promise<Page<Movement>> {
    this.signals.push(signal);
    return fromRows(this.rows, { identity: "id" }).read(asked);
  }
  async group(asked: Criteria<Movement>): Promise<Page<Bucket<Movement>>> {
    return fromRows(this.rows, { identity: "id" }).group!(asked);
  }
  read(id: number) {
    return this.rows.find((one) => one.id === id);
  }
  write(original: Movement | undefined, draft: Readonly<Draft>) {
    this.written.push({ original, draft });
    const stored = new Movement(
      original?.id ?? this.rows.length + 1,
      draft.account,
      draft.amount,
    );
    this.rows = [...this.rows.filter((one) => one.id !== stored.id), stored];
    return stored;
  }
  remove(id: number) {
    this.rows = this.rows.filter((one) => one.id !== id);
  }
}

function bank(service: RecordService<Movement, number, Draft> = new BankMovements()) {
  const bankBoundedContext = new BoundedContext("bank");
  const movements = entityFromService("bank:movement", service, {
    boundedContext: bankBoundedContext,
    meta: movementMeta,
  });
  return {
    bankBoundedContext,
    movements,
    operations: boundedContextOperations(bankBoundedContext),
  };
}

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("a list, its groups and a record are asked of the application's own service, as use cases", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const { movements, operations } = bank();

  const cheapest = criteria<FieldsOf<Movement>>().order("amount").limit(2);
  const page = await readPage(operations, movements, cheapest);
  assert.deepEqual(
    page.rows.map((one) => one.id),
    [2, 3],
  );
  assert.equal(page.rows[1]?.balance(), 150, "a row is the object the service gave");
  const groups = await readPage(operations, movements, criteria().groupBy("account"));
  assert.equal(groups.rows.length, 2);

  const { record } = await readRecord(operations, movements, "1");
  assert.equal(record.isCredit, true, "handed over as it is, never a copy");
  assert.equal(record.balance(), 200);

  assert.deepEqual(
    tracer.spans.map((span) => span.name),
    ["bank/SearchMovement", "bank/SearchMovement", "bank/ReadMovement"],
  );
});

test("a new record has no key until it is stored; one that is, is written over what is stored", async () => {
  const service = new BankMovements();
  const { movements, operations } = bank(service);
  const { create } = movements.operations.commands!;
  const heard: Change[] = [];
  const stop = processChanges.follow((change) => heard.push(change));

  const made = await operations.call<Movement>(create!, { account: "current", amount: 9 });
  assert.equal(made.id, 4);
  const { record } = await operations.call<{ record: Movement }>(movements.operations.edit!, {
    id: "1",
    values: { amount: 120 },
    action: "save",
  });
  stop();

  assert.equal(record.amount, 120);
  assert.equal(service.written[0]?.original, undefined);
  assert.ok(service.written[1]?.original instanceof Movement);
  assert.deepEqual(service.written[1]?.draft, { id: 1, account: "savings", amount: 120 });
  assert.deepEqual(
    heard.map(({ operation, keys }) => [operation, keys]),
    [
      ["bank.CreateMovement", {}],
      ["bank.EditMovement", { Movement: ["1"] }],
    ],
    "each write told once, by who stored it",
  );
});

test("a rule of the bounded context sees what a screen of the framework writes", async () => {
  const service = new BankMovements();
  const { bankBoundedContext, movements, operations } = bank(service);
  bankBoundedContext.interceptor((command, next, run) => {
    if (run.execution.operation?.role === "edit") throw new Error("the month is closed");
    return next(command);
  });
  await assert.rejects(
    operations.call(movements.operations.edit!, { id: "1", values: { amount: 1 } }),
    /the month is closed/,
  );
  assert.equal(service.written.length, 0);
});

test("what the service does not do is not offered", async () => {
  const { search } = new BankMovements();
  const { movements, operations } = bank({ search: search.bind(new BankMovements()) });
  const { get, edit, delete: remove, commands } = movements.operations;
  assert.deepEqual([get, edit, remove, commands], [undefined, undefined, undefined, {}]);
  assert.equal(movements.meta?.fields["account"]?.groupable, false);
  assert.equal((await readPage(operations, movements, {})).rows.length, 3);

  // A form that only creates: nothing to list, nothing to read back.
  const created = bank({ write: (_original, draft) => new Movement(1, draft.account, 0) });
  assert.equal(created.movements.operations.edit, undefined);
  assert.ok(created.movements.operations.commands?.create);
  await assert.rejects(
    readPage(created.operations, created.movements, {}),
    /bank:movement does not search its records/,
  );
});

test("a record nobody has is a not found, as a server's", async () => {
  const { movements, operations } = bank();
  await assert.rejects(readRecord(operations, movements, "99"), (error: unknown) => {
    assert.ok(error instanceof RecordNotFound);
    assert.equal(failureOf(error).kind, "not_found");
    assert.equal(error.message, "Movement 99 does not exist");
    return true;
  });
});

test("a removal is rehearsed before it runs", async () => {
  const service = new BankMovements();
  const { movements, operations } = bank(service);
  const { delete: remove } = movements.operations;
  assert.deepEqual(await operations.call(remove!, { id: "2", dry_run: true }), {
    text: "2",
    data: {},
  });
  assert.ok(service.read(2));
  await operations.call(remove!, { id: "2" });
  assert.equal(service.read(2), undefined);
});

test("one of them may be a Feature of one's own, and a reading that is not awaited is cancelled", async () => {
  const service = new BankMovements();
  const { bankBoundedContext, movements, operations } = bank(service);
  const screen = new AbortController();
  await readPage(operations, movements, {}, { signal: screen.signal });
  assert.equal(service.signals[0], screen.signal);

  class SearchFromTheFile extends Feature<RemoteCommand, unknown> {
    execute() {
      return { records: [new Movement(7, "file", 0)], cursor: null, count: null };
    }
  }
  bankBoundedContext.feature(movements.operations.search, SearchFromTheFile);
  const page = await readPage(operations, movements, {});
  assert.deepEqual(
    page.rows.map((one) => one.account),
    ["file"],
  );
});

// Never called: each `@ts-expect-error` is a mistake the compiler catches (`make typecheck`).
export function whatAServiceDoesIsInItsType(boundedContext: BoundedContext) {
  type Contact = { id: string; name: string };
  const options = { boundedContext, meta: movementMeta };
  /** A form that saves asks for `edit`, as a screen that only shows asks for `get`. */
  const form = (_entity: Entity<Contact, EntityOperations & { edit: Operation }>) =>
    undefined;
  const viewer = (_entity: Entity<Contact, EntityOperations & { get: Operation }>) =>
    undefined;

  class Reads {
    read(id: string): Contact {
      return { id, name: "Ana" };
    }
  }
  class ReadsAndWrites extends Reads {
    write(original: Contact | undefined, draft: Readonly<Contact>): Contact {
      return { ...original, ...draft };
    }
  }
  const shown = entityFromService("crm:contact", new Reads(), options);
  const written = entityFromService("crm:contact", new ReadsAndWrites(), options);
  viewer(shown);
  viewer(written);
  form(written);
  // @ts-expect-error — a service that only reads has nothing to save with.
  form(shown);
  // @ts-expect-error — its records have the fields its service says, and no other.
  const field: keyof RecordOf<typeof shown.operations> = "phone" satisfies keyof Contact;
  void field;
}
