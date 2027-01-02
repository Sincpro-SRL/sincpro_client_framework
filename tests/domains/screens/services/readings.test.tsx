import {
  BoundedContext,
  configureProcess,
  defineCollection,
  defineMeta,
  defineRecord,
  field,
  Query,
  type RecordOf,
  servicesWith,
} from "@sincpro/client-framework";
import type { ConversationSource } from "@sincpro/client-framework/conversations";
import {
  GlobalContext,
  useCollection,
  useConversation,
  useGroups,
  useHistory,
  useLookup,
  usePivot,
  useRecord,
  useServiceQuery,
  useStages,
} from "@sincpro/client-framework/react";
import { fromRows, type Source } from "@sincpro/criteria";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/**
 * Whatever a screen reads says how it went with the same words: `status`, `error` and `reload()`. Who
 * learned them on a list knows them on a record, a board, a chat and a use case.
 */
beforeEach(() => configureProcess({ logger: { engine: false } }));

const saleMeta = defineMeta({
  aggregate: "Sale",
  identity: "id",
  display: "customer",
  search: ["customer"],
  fields: {
    id: field.text(),
    customer: field.text(),
    state: field.choice(["open", "paid"]),
  },
});
type Sale = RecordOf<typeof saleMeta>;
const SALES: readonly Sale[] = [
  { id: "1", customer: "Ana", state: "open" },
  { id: "2", customer: "Luis", state: "paid" },
];

/** A network that is there or is not, and everything that is read over it. */
function openShop() {
  const network = { isDown: false };
  const over = <Answer,>(answer: () => Answer): Answer => {
    if (network.isDown) throw new Error("no network");
    return answer();
  };
  const inHand = fromRows(SALES, { meta: saleMeta });
  const source: Source<Sale> = {
    read: (criteria) => over(() => inHand.read(criteria)),
    group: (criteria) => over(() => inHand.group!(criteria)),
  };
  const sales = defineCollection<Sale>({ meta: saleMeta, source });
  const byState = defineCollection<Sale>({ meta: saleMeta, source, groupBy: "state" });
  const sale = defineRecord<Sale>({
    meta: saleMeta,
    get: (id) => over(() => SALES.find((one) => one.id === id) ?? null),
    history: () => over(() => []),
  });
  const messages: ConversationSource = {
    read: async () =>
      over(() => ({
        messages: [{ id: "m-1", author: "Ana", at: "2026-01-05", body: "Hello" }],
      })),
  };
  class QueryBalance extends Query<number> {}
  const { Feature } = servicesWith<Record<never, never>>();
  const shop = new BoundedContext("shop");
  shop.feature(QueryBalance)(
    class ReadBalance extends Feature<QueryBalance, number> {
      execute = async () => over(() => 7);
    },
  );
  return { network, sales, byState, sale, messages, shop, QueryBalance };
}

async function onScreen<Answer>(useWhat: () => Answer) {
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: Answer;
  const drawn: Answer[] = [];
  function Screen() {
    now = useWhat();
    drawn.push(now);
    return null;
  }
  const after = (gesture: () => unknown = () => undefined) =>
    act(async () => {
      gesture();
      await new Promise((done) => setTimeout(done, 5));
    });
  await act(async () =>
    root.render(
      <GlobalContext>
        <Screen />
      </GlobalContext>,
    ),
  );
  await after();
  return { now: () => now, drawn, after, leave: () => act(async () => root.unmount()) };
}

type Shop = ReturnType<typeof openShop>;
type Reading = { status: string; error: unknown; reload: () => void };

const READINGS: Record<string, (shop: Shop) => Reading> = {
  useCollection: ({ sales }) => useCollection(sales),
  useGroups: ({ byState }) => useGroups(useCollection(byState)),
  usePivot: ({ sales }) => usePivot(useCollection(sales), { rows: "state", measures: {} }),
  useStages: ({ sales }) => useStages(useCollection(sales), "state"),
  useLookup: ({ sales }) => useLookup(sales),
  useRecord: ({ sale }) => useRecord(sale, "1"),
  useHistory: ({ sale }) => useHistory(sale, "1"),
  useConversation: ({ messages }) => useConversation(messages, "1"),
  useServiceQuery: ({ shop, QueryBalance }) => useServiceQuery(shop, new QueryBalance()),
};

test.each(Object.entries(READINGS))(
  "%s says that it failed, why, and how to read it again",
  async (_name, useReading) => {
    const shop = openShop();
    shop.network.isDown = true;
    const { now, drawn, after, leave } = await onScreen(() => useReading(shop));
    expect(drawn.map(({ status }) => status)).toContain("loading");
    expect(now()).toMatchObject({ status: "failed", error: { message: "no network" } });

    shop.network.isDown = false;
    await after(() => now().reload());
    expect(now()).toMatchObject({ status: "ready", error: null });
    await leave();
  },
);

test("a history is not read for a record that is not stored, and is never of the one before", async () => {
  const { sale } = openShop();
  let id = "";
  const { now, drawn, after, leave } = await onScreen(() => useHistory(sale, id));
  expect(drawn.map(({ status }) => status)).toEqual(["idle"]);
  expect(now().entries).toBeUndefined();
  id = "1";
  await after(() => now().reload());
  expect(now()).toMatchObject({ status: "ready", entries: [] });
  await leave();
});

test("a conversation that could not be read again keeps its messages, and says so", async () => {
  const { network, messages } = openShop();
  const { now, after, leave } = await onScreen(() => useConversation(messages, "1"));
  expect(now().messages).toHaveLength(1);
  network.isDown = true;
  await after(() => now().reload());
  expect(now()).toMatchObject({ status: "failed", error: { message: "no network" } });
  expect(now().messages).toHaveLength(1);
  network.isDown = false;
  await after(() => now().reload());
  expect(now()).toMatchObject({ status: "ready", error: null });
  await leave();
});
