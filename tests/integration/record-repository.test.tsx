import assert from "node:assert/strict";

import {
  AnsweredByRepository,
  BoundedContext,
  configureProcess,
  defineMeta,
  entity,
  field,
  MemoryRepository,
  type RecordChange,
  type RecordOf,
  type RecordRepository,
  records,
  type RemoteCommand,
} from "@sincpro/client-framework";
import {
  GlobalContext,
  type Listing,
  type RecordLifecycleActions,
  type RecordReading,
  useListing,
  useRecord,
  useRecordLifecycle,
} from "@sincpro/client-framework/react";
import { memoryTracer } from "@sincpro/client-framework/testing";
import type { Criteria } from "@sincpro/criteria";
import { act, type ReactNode } from "react";
import { beforeEach, test } from "vitest";

import { installDocument } from "../support/screens/document";

interface Due {
  id: string;
  concept: string;
  amount: string;
  version: number;
}
const meta = defineMeta({
  aggregate: "Due",
  identity: "id",
  display: "concept",
  fields: {
    id: field.text({ readonly: true }),
    concept: field.text({ required: true }),
    amount: field.text(),
    version: field.integer({ readonly: true }),
  },
});
const dueEntity = entity<Due>("payments:due", { model: "Due", meta });
const january: Due = { id: "c-1", concept: "January", amount: "60.00", version: 1 };
const february: Due = { id: "c-2", concept: "February", amount: "45.00", version: 1 };

let tracer = memoryTracer();
beforeEach(() => {
  tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
});

/** `Screen` mounted with nobody else to answer it, and what waits for its answers. */
async function mounted(Screen: () => ReactNode) {
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  await act(async () =>
    root.render(
      <GlobalContext>
        <Screen />
      </GlobalContext>,
    ),
  );
  const settle = () =>
    act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
  await settle();
  return { settle, unmount: () => act(async () => root.unmount()) };
}

test("a list and a form work over a class of one's own, with nobody else to answer", async () => {
  const repository = new MemoryRepository(dueEntity, [january, february]);
  const dues = records(dueEntity, repository);
  let listing!: Listing<RecordOf<typeof dues>>;
  let due!: RecordReading<RecordOf<typeof dues>>;
  const screen = await mounted(() => {
    listing = useListing(dues);
    due = useRecord(dues, "c-1");
    return null;
  });

  assert.deepEqual(
    listing.rows.map((row) => row.concept),
    ["January", "February"],
  );
  assert.equal(listing.rows[0], january, "the very instance the repository handed");
  assert.equal(due.record, january);
  assert.equal(due.edit.keep, undefined, "it keeps no drafts, and none is offered");

  await act(async () => due.edit.set("concept", "January 2027"));
  await act(async () => void (await due.edit.save()));
  await screen.settle();

  assert.equal(repository.rows[0]?.concept, "January 2027");
  assert.equal(repository.rows[0]?.version, 2);
  assert.equal(due.record?.concept, "January 2027");
  assert.equal(listing.rows[0]?.concept, "January 2027", "the list heard what was stored");
  const run = tracer.spans.map((span) => span.name);
  for (const useCase of ["payments/SearchDue", "payments/GetDue", "payments/SaveDue"])
    assert.ok(run.includes(useCase), `${useCase} is a use case of the area`);
  await screen.unmount();
});

test("a record of a class is handed with its methods, and is of that class once stored", () => {
  class DueWithFee implements Due {
    constructor(
      readonly id: string,
      readonly concept: string,
      readonly amount: string,
      readonly version: number,
    ) {}
    get withFee() {
      return (Number(this.amount) * 1.03).toFixed(2);
    }
  }
  const repository = new MemoryRepository(
    entity<DueWithFee>("payments:due", { model: "Due", meta }),
    [new DueWithFee("c-1", "January", "60.00", 1)],
  );
  const original = repository.get("c-1");
  assert.ok(original instanceof DueWithFee);
  const stored = repository.save({ key: "c-1", original, values: { amount: "100.00" } });
  assert.ok(stored instanceof DueWithFee);
  assert.deepEqual([stored.withFee, stored.version], ["103.00", 2]);
});

test("a new one is made with the key its repository gives it, and one is taken away", async () => {
  const repository = new MemoryRepository(dueEntity, [january]);
  const dues = records(dueEntity, repository);
  let due!: RecordReading<RecordOf<typeof dues>>;
  let lifecycle!: RecordLifecycleActions;
  const screen = await mounted(() => {
    due = useRecord(dues, "");
    lifecycle = useRecordLifecycle(due);
    return null;
  });

  await act(async () => due.edit.set("concept", "March"));
  await act(async () => void (await due.edit.save()));
  await screen.settle();
  const made = repository.rows[1];
  assert.equal(made?.concept, "March");
  assert.equal(due.record?.id, made?.id);

  // A repository is not asked what a deletion would do: the person is told which one goes.
  await act(async () => void (await lifecycle.delete?.rehearse?.()));
  assert.equal(lifecycle.delete?.rehearsal?.text, "«March» will be deleted.");
  assert.equal(lifecycle.delete?.error, null);
  assert.equal(repository.rows.length, 2, "nothing is touched until it is confirmed");
  await act(async () => void (await lifecycle.delete?.run()));
  assert.deepEqual(repository.rows, [january]);
  await screen.unmount();
});

test("what somebody else stored meanwhile opens the conflict, and what was typed stays", async () => {
  const repository = new MemoryRepository(dueEntity, [january]);
  const dues = records(dueEntity, repository);
  let due!: RecordReading<RecordOf<typeof dues>>;
  const screen = await mounted(() => {
    due = useRecord(dues, "c-1");
    return null;
  });

  await act(async () => due.edit.set("concept", "Mine"));
  repository.save({ key: "c-1", original: january, values: { concept: "Theirs" } });
  await act(async () => void (await due.edit.save()));

  assert.equal(due.edit.conflict, true);
  assert.equal(due.edit.values["concept"], "Mine");
  assert.equal(repository.rows[0]?.concept, "Theirs");
  await screen.unmount();
});

test("a repository is offered for what it has: one that only reads gives a form nobody saves", async () => {
  class PublishedDues implements RecordRepository<Due> {
    async get(key: string) {
      return key === "c-1" ? january : null;
    }
  }
  const dues = records(dueEntity, new PublishedDues());
  assert.deepEqual(Object.keys(dues.operations).sort(), ["commands", "get"]);
  // @ts-expect-error It has no `search`, and its type says so.
  void dues.operations.search;
  // @ts-expect-error A list needs records that are searched: nobody finds it out on the screen.
  void (() => useListing(dues));
  let due!: RecordReading<RecordOf<typeof dues>>;
  let nobody!: RecordReading<RecordOf<typeof dues>>;
  const screen = await mounted(() => {
    due = useRecord(dues, "c-1");
    nobody = useRecord(dues, "c-9");
    return null;
  });

  assert.equal(due.record?.concept, "January");
  assert.equal(due.edit.writable, false);
  assert.equal(nobody.status, "failed");
  assert.match(String(nobody.error), /payments:due c-9 is not there/);
  await screen.unmount();
});

test("the key is handed as the repository holds it, and zero opens its record", async () => {
  interface Installment {
    number: number;
    concept: string;
  }
  const installmentEntity = entity<Installment>("payments:installment", {
    model: "Installment",
    meta: defineMeta({
      aggregate: "Installment",
      identity: "number",
      fields: { number: field.integer(), concept: field.text() },
    }),
  });
  const asked: unknown[] = [];
  class CountedInstallments implements RecordRepository<Installment, number> {
    get(key: number) {
      asked.push(key);
      return key === 0 ? { number: 0, concept: "January" } : null;
    }
    save({ key, original, values }: RecordChange<Installment, number>) {
      asked.push(key);
      return { ...original, ...values };
    }
  }
  const installments = records(installmentEntity, new CountedInstallments());
  let installment!: RecordReading<RecordOf<typeof installments>>;
  const screen = await mounted(() => {
    installment = useRecord(installments, "0");
    return null;
  });

  assert.equal(installment.record?.concept, "January");
  await act(async () => installment.edit.set("concept", "First"));
  await act(async () => void (await installment.edit.save()));
  assert.deepEqual(asked.slice(0, 2), [0, 0]);
  await screen.unmount();
});

test("a rule of the area is a use case over one of its operations, and the screen is the same", async () => {
  class CashIsClosed extends Error {
    static readonly failureKind = "domain";
  }
  const repository = new MemoryRepository(dueEntity, [january]);
  const cash = { isOpen: false };
  const paymentsBoundedContext = new BoundedContext<{ cash: typeof cash }>(
    "payments",
  ).addDependency("cash", cash);
  const dues = records(dueEntity, repository, { boundedContext: paymentsBoundedContext });
  paymentsBoundedContext.feature(
    dues.operations.edit,
    class SaveDue extends AnsweredByRepository<RecordChange<Due>, Due> {
      declare readonly cash: { isOpen: boolean };
      override async execute(change: RemoteCommand<RecordChange<Due>, Due>): Promise<Due> {
        if (!this.cash.isOpen) throw new CashIsClosed("The cash register is closed");
        return super.execute(change);
      }
    },
  );
  let due!: RecordReading<RecordOf<typeof dues>>;
  const screen = await mounted(() => {
    due = useRecord(dues, "c-1");
    return null;
  });

  await act(async () => due.edit.set("amount", "50.00"));
  await act(async () => void (await due.edit.save()));
  assert.match(String(due.edit.failure), /The cash register is closed/);
  assert.equal(repository.rows[0]?.amount, "60.00");

  cash.isOpen = true;
  await act(async () => void (await due.edit.save()));
  assert.equal(repository.rows[0]?.amount, "50.00");
  await screen.unmount();
});

test("two sources of one entity in one area are told apart, and one never answers for the other", async () => {
  const boundedContext = new BoundedContext("payments");
  const inHand = new MemoryRepository(dueEntity, [january]);
  const atTheBank = new MemoryRepository(dueEntity, [february]);
  const nobody = { call: () => Promise.reject(new Error("asked the screen")) };

  const dues = records(dueEntity, inHand, { boundedContext });
  const paidDues = records(dueEntity, atTheBank, { boundedContext, name: "PaidDue" });
  assert.equal(paidDues.operations.search.identity, "payments.SearchPaidDue");
  assert.deepEqual((await dues.access(nobody).search({})).rows, [january]);
  assert.deepEqual((await paidDues.access(nobody).search({})).rows, [february]);

  // With one name for both, the last one has the place: the other is refused, and never shows it.
  const again = records(dueEntity, atTheBank, { boundedContext });
  assert.deepEqual((await again.access(nobody).search({})).rows, [february]);
  await assert.rejects(
    dues.access(nobody).search({}),
    /payments\.SearchDue is answered by another repository: give one of the two a name/,
  );
});

test("what it cannot answer it says, and nothing is left out in silence", async () => {
  class ListedDues implements RecordRepository<Due> {
    search(_criteria: Criteria<Due>) {
      return { rows: [january] };
    }
  }
  const dues = records(dueEntity, new ListedDues());
  const access = dues.access({ call: () => Promise.reject(new Error("asked the screen")) });

  const page = await access.search({});
  assert.equal(page.rows[0], january);
  assert.deepEqual([page.cursor, page.count, page.dropped], [null, null, []]);
  await assert.rejects(
    access.search({ grouping: { group_by: [{ field: "concept" }] } }),
    /no `group`/,
  );
  await assert.rejects(access.search({}, { input: { tenant_id: "t" } }), /tenant_id/);
  await assert.rejects(access.get("c-1"), /its repository has no `get`/);
});
