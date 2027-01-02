import {
  useBatchCommand,
  useBatchEdit,
  type useCollection,
  useCollectionCommand,
  useCount,
  useLookup,
  useNameOf,
  useRecord,
  useRecordCommand,
  useSelection,
  useStored,
} from "@sincpro/client-framework/react";
import {
  createRecord,
  defineAction,
  defineCollection,
  defineEntity,
  defineRecord,
  exportCollection,
  fieldStateOf,
  keysOf,
  moveRecord,
  readCollection,
  readRecord,
  rehearseOnRecord,
  relatedScope,
  runOnChosen,
  runOnRecord,
  saveRecord,
  stagesAhead,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

/** Everything that takes a structure takes an interface: held by the compiler, never run. */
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

test("an interface is a structure for the compiler too", () => undefined);
