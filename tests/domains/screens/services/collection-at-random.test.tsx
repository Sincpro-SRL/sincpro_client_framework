import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import type { Paging } from "@sincpro/client-framework/collections";
import {
  type Collection,
  GlobalContext,
  type ListSelection,
  type StageCounts,
  useCollection,
  useSelection,
  useStages,
} from "@sincpro/client-framework/react";
import { changeFeed } from "@sincpro/client-framework/server";
import { memoryLogger } from "@sincpro/client-framework/testing";
import type { Expression } from "@sincpro/criteria";
import { act } from "react";
import { afterEach, beforeEach, test, vi } from "vitest";

import { installDocument } from "../../../support/screens/document";
import {
  CUSTOMERS,
  type Import,
  importMeta,
  imports,
  importsServiceOf,
  STATES,
  WORDS,
} from "../../../support/screens/imports";
import { numbersOf } from "../../../support/screens/random";

/**
 * A list, its stages and what is chosen in it, under hundreds of sequences: type in the search,
 * filter, order, pin a stage, turn pages, look at another customer, renew the session, somebody
 * else writes, the network goes — with the answers landing in any order. Each is a number: the
 * same one plays the same way every time.
 *
 * What must hold whatever the order:
 *
 *   1. Said `ready`, the rows are the ones the question on screen asks for — what the search box,
 *      the filter, the order and the customer say —, as many as counted, and none twice.
 *   2. A page starts where the last one ended, and is never past the end of what there is.
 *   3. No page is asked with the cursor of another question.
 *   4. Each stage counts what the search holds, whatever stage is pinned.
 *   5. What is chosen belongs to the question on screen.
 *
 * What is expected is worked out here from the gestures, never read from the hook.
 */
const SIZE = 3;
const NOTHING_TICKED = { isAll: false, keys: new Set<string>() };

/** Plays the sequence `seed` and answers the first rule it breaks, with what led to it. */
async function broken(seed: number, paging: Paging): Promise<string | null> {
  const random = numbersOf(seed);
  const oneOf = <T,>(options: readonly T[]) =>
    options[Math.floor(random() * options.length)] as T;
  const service = importsServiceOf(random);
  const { broken: rules } = service;
  const changes = changeFeed();
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());

  let collection!: Collection<Import>;
  let stages!: StageCounts;
  let chosen!: ListSelection<Import>;
  function Screen({ customer }: { customer: string }) {
    collection = useCollection(imports.collection, {
      paging,
      pageSize: SIZE,
      criteria: { selection: { field: "customer", operator: "=", value: customer } },
    });
    stages = useStages(collection, "state", { measures: ["amount"] });
    chosen = useSelection(collection);
    return null;
  }

  /** What the person asked, by their gestures. */
  let asked = {
    customer: "Andina" as (typeof CUSTOMERS)[number],
    text: "",
    isTyping: false,
    state: undefined as string | undefined,
    pinned: undefined as string | undefined,
    order: undefined as "amount" | "-amount" | undefined,
    size: SIZE,
  };
  let operations = service.operations();
  const draw = () =>
    root.render(
      <GlobalContext
        operations={operations}
        changes={changes}
        metas={{ [imports.key]: importMeta }}
      >
        <Screen customer={asked.customer} />
      </GlobalContext>,
    );
  const settled = () => new Promise((done) => setImmediate(done));
  const after = async (gesture: () => void) => {
    await act(async () => {
      gesture();
      await settled();
    });
    await act(settled);
  };

  const told: string[] = [];
  const isReady = () => collection.status === "ready";
  const stateIs = (value: string): Expression<Import> => ({
    field: "state",
    operator: "=",
    value,
  });
  const searched = () =>
    service.rows.filter(
      (one) =>
        one.customer === asked.customer &&
        one.name.includes(asked.text) &&
        (asked.state === undefined || one.state === asked.state),
    );
  const expected = () => {
    const [sign, by] = asked.order === "-amount" ? [-1, true] : [1, asked.order === "amount"];
    return searched()
      .filter((one) => asked.pinned === undefined || one.state === asked.pinned)
      .sort(
        (one, other) =>
          (by ? sign * (one.amount - other.amount) : 0) ||
          // A tie is broken by the key, the way the order goes: how the cursor walks.
          sign * one.id.localeCompare(other.id),
      );
  };
  /** What was ticked, and under which question: under another one nothing is chosen. */
  const questionNow = () =>
    // A stage pinned or filtered by is the same question.
    [asked.customer, asked.text, ...[asked.state ?? "", asked.pinned ?? ""].sort()].join("|");
  let ticked = { under: "", isAll: false, keys: new Set<string>() };
  let mostShown = 0;
  let wasWritten = false;
  const another = () => {
    mostShown = 0;
    wasWritten = false;
  };

  const gestures: Record<string, () => void> = {
    type: () => {
      const text = oneOf(WORDS);
      if (text === asked.text) return;
      asked = { ...asked, text, isTyping: true };
      another();
      told.push(`type «${text}»`);
      collection.search(text);
    },
    pause: () => {
      asked = { ...asked, isTyping: false };
      told.push("pause");
      vi.advanceTimersByTime(250);
    },
    filter: () => {
      const state = oneOf([undefined, ...STATES]);
      asked = { ...asked, state, isTyping: false };
      another();
      told.push(`filter ${state ?? "none"}`);
      collection.filter(state === undefined ? undefined : stateIs(state));
    },
    pin: () => {
      const pinned = oneOf([undefined, ...STATES]);
      asked = { ...asked, pinned, isTyping: false };
      another();
      told.push(`pin ${pinned ?? "none"}`);
      collection.pin?.(pinned === undefined ? undefined : stateIs(pinned));
    },
    order: () => {
      const order = oneOf([undefined, "amount", "-amount"] as const);
      asked = { ...asked, order, isTyping: false };
      another();
      told.push(`order ${order ?? "none"}`);
      collection.orderBy(
        order === undefined ? null : { field: "amount", descending: order === "-amount" },
      );
    },
    resize: () => {
      const size = oneOf([2, 3, 5]);
      if (size === collection.page.size) return;
      asked = { ...asked, size, isTyping: false };
      another();
      told.push(`${size} a page`);
      collection.resize(size);
    },
    forward: () => {
      if (paging === "pages" ? !collection.page.hasNext : !collection.hasMore) return;
      told.push(paging === "pages" ? "next" : "more");
      if (paging === "pages") collection.next();
      else collection.more();
    },
    back: () => {
      if (!collection.page.hasPrevious) return;
      told.push("previous");
      collection.previous();
    },
    reload: () => {
      told.push("read again");
      collection.reload();
    },
    customer: () => {
      const customer = oneOf(CUSTOMERS);
      if (customer === asked.customer) return;
      asked = { ...asked, customer };
      another();
      told.push(`customer ${customer}`);
      draw();
    },
    session: () => {
      told.push("the session is renewed");
      operations = service.operations();
      draw();
    },
    somebody: () => {
      told.push(`somebody ${service.somebodyWrites()} one`);
      wasWritten = true;
      changes.announce({ operation: "imports.CommandWrite", entities: ["Import"], keys: {} });
    },
    choose: () => {
      const row = collection.rows[0];
      if (!isReady() || asked.isTyping || row === undefined) return;
      told.push(`choose ${row.id}`);
      if (ticked.under !== questionNow())
        ticked = { under: questionNow(), isAll: false, keys: new Set() };
      if (!ticked.keys.delete(row.id)) ticked.keys.add(row.id);
      chosen.toggle(row.id);
    },
    chooseAll: () => {
      if (!isReady() || asked.isTyping) return;
      told.push("choose all that match");
      ticked = { under: questionNow(), isAll: true, keys: new Set() };
      chosen.chooseAllMatching();
    },
    answer: () => {
      told.push("an answer");
      service.letGo(false);
    },
    answers: () => {
      told.push("every answer");
      service.letGo(true);
    },
    network: () => {
      isDown = !isDown;
      told.push(isDown ? "network down" : "network up");
      service.setDown(isDown);
    },
  };
  let isDown = false;
  const often = ["type", "pause", "pause", "filter", "pin", "order", "forward", "forward"];
  const answered = ["answer", "answer", "answer", "answers", "answers"];
  const seldom = ["back", "resize", "reload", "customer", "session", "somebody", "network"];
  const possible = [...often, ...answered, ...seldom, "choose", "chooseAll"];

  const ids = (rows: readonly Import[]) => rows.map((one) => one.id).join(" ") || "none";
  const look = () => {
    // Typed and not paused yet: the rows are still the ones before, and nothing says otherwise.
    if (!isReady() || asked.isTyping) return;
    const all = expected();
    const rows = collection.rows;
    if (collection.count?.value !== all.length)
      rules.push(`it counts ${collection.count?.value} and there are ${all.length}`);
    if (collection.text !== asked.text) rules.push(`the box says «${collection.text}»`);
    const at = rows.length === 0 ? 0 : all.findIndex((one) => one.id === rows[0]!.id);
    if (ids(rows) !== ids(all.slice(at, at + rows.length)) || at === -1)
      rules.push(`it shows ${ids(rows)} out of ${ids(all)}`);
    if (rows.length === 0 && all.length > 0)
      rules.push(`nothing on screen, of ${all.length}`);
    if (paging === "pages") {
      const full = Math.min(asked.size, all.length - at);
      if (rows.length !== full) rules.push(`a page of ${rows.length}, not ${full}`);
      if (collection.page.hasNext !== at + rows.length < all.length)
        rules.push(
          `next is ${collection.page.hasNext} at ${at + rows.length} of ${all.length}`,
        );
      if (!wasWritten && rows.length > 0 && collection.page.from !== at + 1)
        rules.push(`it says from ${collection.page.from} and it is ${at + 1}`);
    } else {
      if (at !== 0) rules.push(`it starts at ${at}`);
      if (rows.length < Math.min(mostShown, all.length))
        rules.push(`${mostShown} were on screen, now ${rows.length} of ${all.length}`);
      mostShown = Math.max(mostShown, rows.length);
    }
    const { isAll, keys } = ticked.under === questionNow() ? ticked : NOTHING_TICKED;
    const size = isAll ? Math.max(0, all.length - keys.size) : keys.size;
    if (chosen.size !== size) rules.push(`${chosen.size} are chosen, not ${size}`);
  };
  /** Every answer lands, and what they bring about. */
  const atRest = async () => {
    await after(gestures["pause"]!);
    for (let round = 0; round < 6; round += 1) await after(() => service.letGo(true));
    look();
  };
  const lookAtStages = () => {
    const all = searched();
    for (const stage of stages.stages) {
      const own = all.filter((one) => one.state === stage.id);
      const sum = own.reduce((total, one) => total + one.amount, 0);
      if (stage.count !== own.length)
        rules.push(`${stage.id} counts ${stage.count}, not ${own.length}`);
      else if (own.length > 0 && Number(stage.measures?.["amount"]) !== sum)
        rules.push(`${stage.id} adds ${String(stage.measures?.["amount"])}, not ${sum}`);
    }
  };

  await after(draw);
  await atRest();
  for (let step = 0; step < 45 && rules.length === 0; step += 1) {
    await after(gestures[oneOf(possible)]!);
    look();
  }
  service.setDown(false);
  if (rules.length === 0) await atRest();
  if (rules.length === 0 && collection.status === "failed") {
    await after(collection.reload);
    await atRest();
  }
  if (rules.length === 0 && !isReady()) rules.push(`at rest it is ${collection.status}`);
  if (rules.length === 0) {
    // A count that failed is asked again with the next write, as a figure is.
    await after(gestures["somebody"]!);
    await atRest();
    if (rules.length === 0) lookAtStages();
  }
  await act(() => root.unmount());
  return rules.length === 0
    ? null
    : `#${seed} ${rules[0]}\n  ${told.slice(process.env["ALL"] ? -60 : -14).join(" · ")}`;
}

async function brokenAmong(paging: Paging) {
  const from = Number(process.env["COLLECTION_SEED"] ?? 1);
  const sequences = Number(process.env["COLLECTION_SEQUENCES"] ?? 200);
  const found: string[] = [];
  for (let seed = from; seed < from + sequences; seed += 1) {
    const one = await broken(seed, paging);
    if (one !== null) found.push(one);
  }
  return found;
}

beforeEach(() => {
  configureProcess({ logger: { engine: memoryLogger() } });
  // The pause of the typing is the test's to end.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => void vi.useRealTimers());

test("whatever the order, a page is of the question on screen", async () => {
  const found = await brokenAmong("pages");
  assert.deepEqual(found, [], `${found.length}\n${found.slice(0, 6).join("\n")}`);
}, 120_000);

test("whatever the order, what «more» brought is of the question on screen", async () => {
  const found = await brokenAmong("more");
  assert.deepEqual(found, [], `${found.length}\n${found.slice(0, 6).join("\n")}`);
}, 120_000);
