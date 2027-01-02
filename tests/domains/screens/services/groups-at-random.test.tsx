import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import { criteriaOf } from "@sincpro/client-framework/collections";
import {
  type Collection,
  GlobalContext,
  type Groups,
  type ListSelection,
  useCollection,
  useGroups,
  useSelection,
} from "@sincpro/client-framework/react";
import { splitOf, useChosenGroups } from "@sincpro/client-framework/screens";
import { changeFeed } from "@sincpro/client-framework/server";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { type Bucket, type Expression, filtered } from "@sincpro/criteria";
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
 * A grouped list under hundreds of sequences: group by one field or two, open and close groups,
 * bring more of them and more of their rows, while the search, the customer and the session
 * change and somebody else writes, with the answers landing in any order. Each is a number: the
 * same one plays the same way every time (`tests/listingAtRandom.test.tsx` is the list's own).
 *
 * What must hold whatever the order:
 *
 *   1. Said `ready`, the groups are the ones of the question on screen: how many there are, how
 *      many records each holds and what they add up to.
 *   2. An open group shows its own records, in order and none twice; a closed one asks nothing.
 *   3. What a person opened stays open, on the page they turned it to.
 *   4. What is chosen — rows, whole groups, all that match — is one thing: the number said, the
 *      boxes on screen and the records an action would be done to.
 */
const PAGE = 2;
const GROUP_PAGE = 2;
type Field = "state" | "name" | "amount";

/** Plays the sequence `seed` and answers the first rule it breaks, with what led to it. */
async function broken(seed: number): Promise<string | null> {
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
  let groups!: Groups<Import>;
  let chosen!: ListSelection<Import>;
  function Screen({ customer }: { customer: string }) {
    collection = useCollection(imports.collection, {
      pageSize: 3,
      criteria: { selection: { field: "customer", operator: "=", value: customer } },
    });
    groups = useGroups(collection, {
      pageSize: PAGE,
      groupPageSize: GROUP_PAGE,
      measures: ["amount"],
    });
    chosen = useSelection(collection);
    useChosenGroups(chosen, groups);
    return null;
  }

  let asked = {
    customer: "Andina" as (typeof CUSTOMERS)[number],
    text: "",
    isTyping: false,
    state: undefined as string | undefined,
    levels: [] as readonly Field[],
  };
  /** The paths a person has open, while the groups are split the same way. */
  let opened = new Set<string>();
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
  let isDown = false;
  let wasWritten = false;
  /** A record ticked by its key is in another group now — somebody moved it, or the list is split
   *  another way —: which one, only the service knows. */
  let isMoved = false;
  let isRowTicked = false;
  let ticked: string[][] = [];
  const matching = () =>
    service.rows
      .filter(
        (one) =>
          one.customer === asked.customer &&
          one.name.includes(asked.text) &&
          (asked.state === undefined || one.state === asked.state),
      )
      .sort((one, other) => one.id.localeCompare(other.id));
  const isReady = () => groups.status === "ready" && !asked.isTyping;

  /** Every group on screen, from the first level down, with its path. */
  const onScreen = () => {
    const found: { bucket: Bucket<Import>; path: string[] }[] = [];
    const walk = (buckets: readonly Bucket<Import>[], above: string[]) => {
      for (const bucket of buckets) {
        const path = [...above, String(bucket.value)];
        found.push({ bucket, path });
        if (groups.isOpen(bucket) && !groups.isDeepest(bucket))
          walk(groups.groupsOf(bucket) ?? [], path);
      }
    };
    walk(groups.buckets, []);
    return found;
  };
  const anyGroup = () => {
    const all = onScreen();
    return all.length === 0 ? undefined : oneOf(all);
  };

  const gestures: Record<string, () => void> = {
    group: () => {
      const levels = oneOf<readonly Field[]>([
        [],
        ["state"],
        ["name"],
        ["state", "name"],
        ["state", "name", "amount"],
      ]);
      if (levels.join() === asked.levels.join()) return;
      wasWritten = false;
      asked = { ...asked, levels };
      opened = new Set();
      ticked = [];
      if (isRowTicked) isMoved = true;
      told.push(`group by ${levels.join(" then ") || "nothing"}`);
      groups.group(levels.map((one) => ({ field: one })));
    },
    toggle: () => {
      const one = anyGroup();
      if (one === undefined) return;
      const key = one.path.join("/");
      told.push(`${groups.isOpen(one.bucket) ? "close" : "open"} ${key}`);
      if (!opened.delete(key)) opened.add(key);
      groups.toggle(one.bucket);
    },
    moreRows: () => {
      const one = anyGroup();
      if (one === undefined || !groups.isOpen(one.bucket)) return;
      if (!groups.isDeepest(one.bucket) || !groups.hasMore(one.bucket)) return;
      told.push(`more of ${one.path.join("/")}`);
      groups.more(one.bucket);
    },
    turn: () => {
      const one = anyGroup();
      if (one === undefined || !groups.isOpen(one.bucket)) return;
      if (!groups.isDeepest(one.bucket)) return;
      const step = oneOf([1, -1] as const);
      told.push(`turn ${one.path.join("/")} ${step}`);
      groups.page(one.bucket, step);
    },
    moreGroups: () => {
      const one = oneOf([null, anyGroup() ?? null]);
      const parent = one !== null && !groups.isDeepest(one.bucket) ? one : null;
      told.push(`more groups ${parent?.path.join("/") ?? ""}`);
      groups.moreGroups(parent?.bucket ?? null);
    },
    type: () => {
      const text = oneOf(WORDS);
      if (text === asked.text) return;
      wasWritten = false;
      asked = { ...asked, text, isTyping: true };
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
      if (state === asked.state) return;
      wasWritten = false;
      asked = { ...asked, state, isTyping: false };
      told.push(`filter ${state ?? "none"}`);
      collection.filter(
        state === undefined ? undefined : { field: "state", operator: "=", value: state },
      );
    },
    customer: () => {
      const customer = oneOf(CUSTOMERS);
      if (customer === asked.customer) return;
      wasWritten = false;
      asked = { ...asked, customer };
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
      if (isRowTicked) isMoved = true;
      changes.announce({ operation: "imports.CommandWrite", entities: ["Import"], keys: {} });
    },
    reload: () => {
      told.push("read again");
      groups.reload();
    },
    chooseGroup: () => {
      const one = anyGroup();
      if (one === undefined || !isReady()) return;
      told.push(`tick group ${one.path.join("/")}`);
      ticked.push(one.path);
      chosen.toggleGroup({
        path: one.path,
        where: one.bucket.criteria.selection as Expression | undefined,
        count: one.bucket.count,
        split: splitOf(groups.levels),
      });
    },
    chooseRow: () => {
      const one = anyGroup();
      if (one === undefined || !isReady() || !groups.isDeepest(one.bucket)) return;
      const rows = groups.isOpen(one.bucket) ? (groups.rowsOf(one.bucket) ?? []) : [];
      if (rows.length === 0) return;
      const row = oneOf(rows);
      told.push(`tick ${row.id} in ${one.path.join("/")}`);
      isRowTicked = true;
      chosen.toggle(row.id, one.path);
    },
    chooseAll: () => {
      if (!isReady()) return;
      told.push("choose all that match");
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
  const often = ["toggle", "toggle", "toggle", "moreRows", "moreRows", "moreGroups", "turn"];
  const answered = ["answer", "answer", "answer", "answers", "answers", "pause"];
  const seldom = ["group", "type", "filter", "customer", "session", "somebody", "reload"];
  const ticks = ["chooseGroup", "chooseGroup", "chooseGroup", "chooseRow", "chooseRow"];
  const possible = [...often, ...answered, ...seldom, "network", "chooseAll", ...ticks];

  const countsOf = (rows: readonly Import[], by: Field) => {
    const counts = new Map<string, Import[]>();
    for (const one of rows) {
      const value = String(one[by]);
      counts.set(value, [...(counts.get(value) ?? []), one]);
    }
    return counts;
  };
  /** The groups of one level against the records that make them. */
  const lookAtLevel = (
    where: string,
    buckets: readonly Bucket<Import>[],
    count: number | null | undefined,
    rows: readonly Import[],
    by: Field,
  ) => {
    const own = countsOf(rows, by);
    if (count !== own.size) rules.push(`${where} says ${count} groups, not ${own.size}`);
    if (new Set(buckets.map((one) => one.value)).size !== buckets.length)
      rules.push(`${where} shows a group twice`);
    if (buckets.length < Math.min(GROUP_PAGE, own.size))
      rules.push(`${where} shows ${buckets.length} groups of ${own.size}`);
    for (const bucket of buckets) {
      const held = own.get(String(bucket.value)) ?? [];
      const sum = held.reduce((total, one) => total + one.amount, 0);
      if (bucket.count !== held.length)
        rules.push(
          `${where}/${String(bucket.value)} has ${bucket.count}, not ${held.length}`,
        );
      else if (Number(bucket.measures?.["amount"]) !== sum)
        rules.push(`${where}/${String(bucket.value)} adds up to something else than ${sum}`);
    }
  };
  /** A group that was ticked is among those of a page of groups not read: how many it holds now
   *  only the service knows, and the last count stands. */
  const isPastThePage = () =>
    ticked.some((path) => {
      let level: readonly Bucket<Import>[] | undefined = groups.buckets;
      let made: number | null | undefined = groups.groupsCount;
      for (const value of path) {
        const found: Bucket<Import> | undefined = level?.find(
          (one) => String(one.value) === value,
        );
        if (found === undefined) return level !== undefined && made !== level.length;
        level = groups.groupsOf(found);
        made = groups.groupsCountOf(found);
      }
      return false;
    });
  /** The number said, the boxes on screen and what an action would be done to are one thing. */
  const lookAtChosen = (all: readonly Import[]) => {
    const { selection } = chosen;
    const reached = filtered(service.rows, criteriaOf(selection, "id"), importMeta);
    const ids = new Set(reached.map((one) => one.id));
    const keys = selection.by === "keys" ? selection.keys : selection.except;
    // A key somebody took away since is still a key.
    if (keys.every((key) => all.some((one) => one.id === key)) && !isMoved)
      if (chosen.size !== ids.size && !isPastThePage())
        rules.push(`it says ${chosen.size} and an action reaches ${ids.size}`);
    for (const { bucket, path } of onScreen()) {
      if (!groups.isOpen(bucket) || !groups.isDeepest(bucket)) continue;
      for (const row of groups.rowsOf(bucket) ?? [])
        if (chosen.isChosen(row.id, path) !== ids.has(row.id) && !isMoved)
          rules.push(`${row.id} is ${ids.has(row.id) ? "chosen and not ticked" : "ticked"}`);
    }
    for (const { bucket, path } of onScreen()) {
      const held = all.filter((one) =>
        path.every((value, level) => String(one[asked.levels[level]!]) === value),
      );
      const reachedHere = held.filter((one) => ids.has(one.id)).length;
      const state = chosen.groupState(path);
      if (state === true && reachedHere !== bucket.count && !isMoved)
        rules.push(`${path.join("/")} is ticked and ${reachedHere} of it are chosen`);
    }
  };
  const look = (atRest: boolean) => {
    if ((groups.status === "failed") !== (groups.error !== null))
      rules.push(`the list is ${groups.status} and its error is ${String(groups.error)}`);
    if (!isReady() || asked.levels.length === 0) return;
    const all = matching();
    lookAtLevel("the list", groups.buckets, groups.groupsCount, all, asked.levels[0]!);
    if (collection.count?.value !== all.length)
      rules.push(`the list counts ${collection.count?.value}, not ${all.length}`);
    // What an open group holds is known once it is read again.
    if (atRest) lookAtChosen(all);
    for (const { bucket, path } of onScreen()) {
      const key = path.join("/");
      if (groups.isOpen(bucket) !== opened.has(key))
        rules.push(`${key} is ${opened.has(key) ? "closed" : "open"} by itself`);
      if (!groups.isOpen(bucket)) continue;
      if (atRest && groups.isReading(bucket)) rules.push(`${key} says it is being read`);
      const error = groups.errorOf(bucket);
      if (error !== null && !atRest) continue;
      if (error !== null) {
        rules.push(`${key} failed and nobody asked again`);
        continue;
      }
      const held = all.filter((one) =>
        path.every((value, level) => String(one[asked.levels[level]!]) === value),
      );
      if (!groups.isDeepest(bucket)) {
        const below = groups.groupsOf(bucket);
        if (below === undefined && atRest) rules.push(`${key} never read what it holds`);
        if (below !== undefined && atRest)
          lookAtLevel(
            key,
            below,
            groups.groupsCountOf(bucket),
            held,
            asked.levels[path.length]!,
          );
        continue;
      }
      const rows = groups.rowsOf(bucket);
      if (rows === undefined) {
        if (atRest) rules.push(`${key} never read its rows`);
        continue;
      }
      if (!atRest) continue;
      const from = groups.fromOf(bucket);
      const shown = rows.map((one) => one.id).join(" ");
      const own = held.map((one) => one.id);
      const at = rows.length === 0 ? 0 : own.indexOf(rows[0]!.id);
      if (shown !== own.slice(Math.max(at, 0), at + rows.length).join(" "))
        rules.push(`${key} shows ${shown || "none"} out of ${own.join(" ")}`);
      // Where a page starts is counted as it is turned: what is written before it moves it.
      else if (from !== at && !wasWritten)
        rules.push(`${key} says it starts at ${from}, and it is ${at}`);
      else if (rows.length < Math.min(PAGE, own.length - at))
        rules.push(`${key} shows ${rows.length} of ${own.length}`);
    }
  };
  /** Every answer lands, and what they bring about. */
  const atRest = async () => {
    await after(gestures["pause"]!);
    for (let round = 0; round < 8; round += 1) await after(() => service.letGo(true));
  };

  await after(draw);
  await atRest();
  asked = { ...asked, levels: ["state"] };
  await after(() => groups.group([{ field: "state" }]));
  for (let step = 0; step < 50 && rules.length === 0; step += 1) {
    await after(gestures[oneOf(possible)]!);
    look(false);
  }
  service.setDown(false);
  // What failed is asked again, as the screen offers.
  if (rules.length === 0) await atRest();
  if (rules.length === 0) await after(groups.reload);
  if (rules.length === 0) await atRest();
  if (rules.length === 0 && asked.levels.length > 0 && !isReady())
    rules.push(`at rest it is ${groups.status}`);
  if (rules.length === 0) look(true);
  for (let step = 0; step < 6 && rules.length === 0; step += 1) {
    await after(gestures[oneOf([...ticks, ...ticks, "toggle", "somebody", "chooseAll"])]!);
    await atRest();
    look(true);
  }
  if (rules.length === 0 && asked.levels.length > 0) {
    // A write reads the groups again: who was on the second page of one is still there.
    await after(() => {
      for (const { bucket } of onScreen())
        if (groups.isOpen(bucket) && groups.isDeepest(bucket)) groups.page(bucket, 1);
    });
    await atRest();
    const pages = new Map(
      onScreen().map(({ bucket, path }) => [path.join("/"), groups.fromOf(bucket)]),
    );
    await after(gestures["somebody"]!);
    await atRest();
    look(true);
    for (const { bucket, path } of onScreen()) {
      const before = pages.get(path.join("/")) ?? 0;
      if (!groups.isOpen(bucket) || bucket.count <= before) continue;
      if (groups.fromOf(bucket) !== before)
        rules.push(`${path.join("/")} was at ${before} and is at ${groups.fromOf(bucket)}`);
    }
  }
  await act(() => root.unmount());
  return rules.length === 0 ? null : `#${seed} ${rules[0]}\n  ${told.slice(-16).join(" · ")}`;
}

beforeEach(() => {
  configureProcess({ logger: { engine: memoryLogger() } });
  // The pause of the typing is the test's to end.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => void vi.useRealTimers());

test("whatever the order, each group holds what the question on screen says", async () => {
  const from = Number(process.env["COLLECTION_SEED"] ?? 1);
  const sequences = Number(process.env["COLLECTION_SEQUENCES"] ?? 200);
  const found: string[] = [];
  for (let seed = from; seed < from + sequences; seed += 1) {
    const one = await broken(seed);
    if (one !== null) found.push(one);
  }
  assert.deepEqual(found, [], `${found.length}\n${found.slice(0, 6).join("\n")}`);
}, 120_000);
