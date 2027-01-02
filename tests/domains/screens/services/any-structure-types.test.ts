import {
  defineAction,
  defineCollection,
  defineEntity,
  defineMeta,
  defineRecord,
  field,
  type Selection,
} from "@sincpro/client-framework";
import {
  exportCollection,
  keysOf,
  readCollection,
  runOnChosen,
} from "@sincpro/client-framework/collections";
import { relatedScope } from "@sincpro/client-framework/fields";
import {
  useAggregates,
  useBatchCommand,
  useBatchEdit,
  useCollection,
  useCollectionCommand,
  useCount,
  useLookup,
  useNameOf,
  useRecord,
  useRecordCommand,
  useSelection,
} from "@sincpro/client-framework/react";
import {
  createRecord,
  fieldStateOf,
  moveRecord,
  readRecord,
  rehearseOnRecord,
  runOnRecord,
  saveRecord,
  stagesAhead,
} from "@sincpro/client-framework/records";
import { useStored } from "@sincpro/client-framework/screens";
import { expectTypeOf, test } from "vitest";

/** Everything that takes a structure takes an interface, and an object with its methods: held by the
 *  compiler, never run. */
interface Due {
  id: string;
  concept: string;
  state: string;
}
const dues = defineCollection<Due>({ rows: [] });
const close = () => undefined;
const pay = (_on: Due) => "R-1";
const due = defineRecord<Due>({ get: () => undefined, commands: { pay } });
const entity = defineEntity<Due>({
  boundedContext: "shop",
  name: "Due",
  collection: dues,
  record: due,
});

export async function asked(one: Due) {
  await readRecord(due, one.id);
  await saveRecord(due, {
    id: one.id,
    original: one,
    form: one,
    values: { concept: "June" },
    changed: ["concept"],
    draft: null,
  });
  await createRecord(due, { concept: "June" });
  await runOnRecord(due, pay, { id: one.id, record: one });
  await rehearseOnRecord(due, pay, { id: one.id, record: one });
  await moveRecord(due, "archive", { id: one.id, record: one });
  await readCollection(dues, { order: [{ field: "concept" }] });
  await exportCollection(dues, {});
  await keysOf(dues, { by: "keys", keys: [] }, { identity: "id", limit: 1 });
  await runOnChosen(dues, close, { by: "keys", keys: [] }, {}, { identity: "id", limit: 1 });
  fieldStateOf(null, "concept", one);
  relatedScope<Due>(one, undefined, "id");
  stagesAhead(null, one, "state");
  const charge = defineAction(entity, { id: "pay", label: "Pay", command: () => undefined });
  charge.labelOn(one);
  await charge.run(one, {});
}

export function useAsked(one: Due, collection: ReturnType<typeof useCollection<Due>>) {
  const reading = useRecord(due, one.id);
  useRecordCommand(due, pay);
  void reading.commands["pay"]?.run();
  void reading.archive?.run();
  useCollectionCommand(collection.definition, close);
  useBatchCommand(collection.definition, due, pay);
  useBatchEdit(collection.definition, due);
  useSelection(collection);
  useStored(reading, (stored) => stored.concept);
  useCount(dues);
  useLookup(dues);
  useNameOf(dues, one.id);
  return reading;
}

/** An object with what it knows how to do: nobody says its structure anywhere else. */
class Visit {
  id = "";
  place = "";
  due_id = "";
  describe() {
    return this.place;
  }
}
declare const visits: {
  get(id: string): Promise<Visit | null>;
  search(asked: unknown): Promise<Visit[]>;
};
declare const everyDue: { get(id: string): Promise<Due | null> };

/** What it is comes of who reads it, and what may be done with it says what it takes. */
const visit = defineRecord({
  get: (id) => visits.get(id),
  commands: {
    close: (one: Visit, { reason }: { reason: string }) => one.describe() + reason,
  },
});
const today = defineCollection({
  search: (asked) => visits.search(asked),
  commands: { close: (_chosen: Selection<Visit>, { reason }: { reason: string }) => reason },
});
const dueOfVisit = defineRecord({
  get: (id) => everyDue.get(id),
  commands: { settle: (one: Due) => one.concept },
});
const visitEntity = defineEntity({
  boundedContext: "route",
  name: "Visit",
  collection: {
    search: (asked) => visits.search(asked),
    commands: {
      close: (_chosen: Selection<Visit>, { reason }: { reason: string }) => reason,
    },
  },
  record: {
    get: (id) => visits.get(id),
    commands: { close: (one: Visit) => one.describe() },
  },
});

export function useObjects(inHand: Visit) {
  const one = useRecord(visit, "v-1");
  expectTypeOf(one.record).toEqualTypeOf<Visit | null>();
  expectTypeOf(one.commands.close.run).returns.resolves.toEqualTypeOf<string | undefined>();
  void one.commands.close.run({ reason: "late" });
  // @ts-expect-error — it is asked with a reason
  void one.commands.close.run({ why: "late" });

  const many = useCollection(today);
  expectTypeOf(many.rows).toEqualTypeOf<Visit[]>();
  void many.commands.close.run({ by: "keys", keys: ["v-1"] }, { reason: "late" });
  // @ts-expect-error — and so are many of them
  void many.commands.close.run({ by: "keys", keys: ["v-1"] }, { why: "late" });

  expectTypeOf(useRecord(dueOfVisit, "d-1").record).toEqualTypeOf<Due | null>();
  expectTypeOf(useRecord(visitEntity.record, "v-1").record).toEqualTypeOf<Visit | null>();
  expectTypeOf(useCollection(visitEntity.collection).rows).toEqualTypeOf<Visit[]>();

  // One in hand says what it is by itself: what is done with it takes it without saying so.
  const held = useRecord(inHand, { commands: { close: (one) => one.describe() } });
  expectTypeOf(held.record).toEqualTypeOf<Visit | null>();

  const several = useAggregates({
    visit: { record: visit, opened: "v-1" },
    due: { record: dueOfVisit, opened: ({ visit }) => visit.record?.due_id },
  });
  expectTypeOf(several.records.visit.record).toEqualTypeOf<Visit | null>();
  expectTypeOf(several.records.due.record).toEqualTypeOf<Due | null>();
  void several.records.visit.commands.close.run({ reason: "late" });
  // @ts-expect-error — nor here is it asked without one
  void several.records.visit.commands.close.run({ why: "late" });
  return several;
}

const dueMeta = defineMeta({
  identity: "id",
  fields: { id: field.text(), amount: field.number() },
});

/** What its commands take is checked where they are written, whatever its structure is said with. */
export const mistaken = [
  defineRecord({
    meta: dueMeta,
    // @ts-expect-error — a visit is not a due
    commands: { close: (one: Visit) => one.describe() },
  }),
  defineCollection({
    meta: dueMeta,
    rows: [],
    // @ts-expect-error — nor are visits dues
    commands: { close: (chosen: Selection<Visit>) => chosen.by },
  }),
  defineEntity({
    boundedContext: "shop",
    name: "Due",
    meta: dueMeta,
    // @ts-expect-error — nor inside an entity
    record: { get: () => null, commands: { close: (one: Visit) => one.describe() } },
  }),
  defineRecord({
    meta: dueMeta,
    // @ts-expect-error — what it is asked with is an object: each thing by its name
    commands: { settle: (one, method: string) => `${one.amount} ${method}` },
  }),
  defineRecord({
    meta: dueMeta,
    // @ts-expect-error — a word does nothing
    commands: { settle: "settle" },
  }),
];

test("an interface and a class are structures for the compiler too", () => undefined);
