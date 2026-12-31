"use client";

import {
  allMatching,
  chosen,
  isChosen,
  NOTHING_CHOSEN,
  type Selection,
  sizeOf,
  toggled,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { keyFieldOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import type { GroupLevel } from "@sincpro/client-framework/domains/listings/entrypoints";
import { groupKeyOf } from "@sincpro/client-framework/domains/listings/entrypoints";
import type { Groups } from "@sincpro/client-framework/domains/screens/services/use-groups";
import type { Listing } from "@sincpro/client-framework/domains/screens/services/use-listing";
import type { AnyRecord, Bucket, Expression } from "@sincpro/criteria";
import { useCallback, useEffect, useState } from "react";

/** A group of a grouped list, as the selection keeps it once chosen whole: where it is in the
 *  tree, the question that IS the group (its bucket's, on the server) and how many it holds. */
export type ChosenGroup = {
  path: readonly string[];
  where: Expression | undefined;
  count: number;
  /** What the list was split by when it was chosen (`splitOf`): split another way, there is no
   *  such group on screen, and `follow` lets go of it. */
  split?: string;
};

/**
 * What is chosen in a list, and how a screen changes it — one state, reachable from outside the
 * list: a bulk action reads it, a screen sets it, a chooser answers it.
 */
export type ListSelection<T extends AnyRecord = AnyRecord> = {
  /** The value (@sincpro/client-framework's `Selection`): these keys, or every record the
   *  list's question matches but some. */
  selection: Selection<T>;
  /** How many are chosen; `null` when «all that match» has no exact count. */
  size: number | null;
  /** `path` — the group a row is drawn in, when the list is grouped — answers for a row of a
   *  group chosen whole: its key alone cannot say it. */
  isChosen: (key: string, path?: readonly string[]) => boolean;
  toggle: (key: string, path?: readonly string[]) => void;
  /** Every record the list's question matches, as the server counted them. */
  chooseAllMatching: () => void;
  /** A group whole — or, chosen already, let go. Its subgroups follow it. */
  toggleGroup: (group: ChosenGroup) => void;
  /** `true` chosen whole, `"some"` part of it (a row or a subgroup let go, or some of what is
   *  inside chosen), `false` none. */
  groupState: (path: readonly string[]) => boolean | "some";
  clear: () => void;
  set: (selection: Selection<T>) => void;
  /** Keeps the groups chosen whole true to the groups on screen (`useChosenGroups`). */
  follow: (split: string, countOf: GroupCounter) => void;
};

/** How many a group holds now; `undefined` while it is not in hand — its level is being read, or
 *  it is on a page of groups past those read —: then the last count known of it stands. */
type GroupCounter = (path: readonly string[]) => number | undefined;

/** A group as it is kept: the whole list has no count when the server did not say it. */
type KeptGroup = Omit<ChosenGroup, "count"> & { count: number | null };

/** A group chosen whole, and what was let go inside it: subgroups and rows. Every record that
 *  matches is one too — the group of the whole list, at no path; `null` when nobody counted. */
type Whole = KeptGroup & {
  without: KeptGroup[];
  except: string[];
};

/** What the value is built from while a group is chosen whole. */
type Parts = {
  wholes: readonly Whole[];
  /** Rows ticked by their key, inside a chosen group or not: let go of the group, they stay. */
  extra: readonly string[];
  /** The group each row was ticked in, by its key: what says whether a group holds it. */
  paths: Readonly<Record<string, readonly string[]>>;
};

type Held<T> = Parts & { question: string; selection: Selection<T> };

const NO_PARTS: Parts = { wholes: [], extra: [], paths: {} };

const within = (path: readonly string[], above: readonly string[]) =>
  above.length <= path.length && above.every((part, at) => path[at] === part);
const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && within(one, other);

/** The chosen group that holds what is at `path`, unless a subgroup it is in was let go. */
const holderOf = (wholes: readonly Whole[], path: readonly string[] | undefined) =>
  path === undefined
    ? undefined
    : wholes.find(
        (whole) =>
          within(path, whole.path) && !whole.without.some((one) => within(path, one.path)),
      );

/**
 * The groups chosen whole as ONE value a backend reads: every record of any of them — less the
 * subgroups let go — and the rows ticked outside them, but the rows let go. Each record is said,
 * and counted, once: a row ticked before its group is the group's, and a row let go inside a
 * subgroup that was let go too is the subgroup's.
 *
 *     December (24) chosen, «Pasivo» under it let go, one row let go, one row of November ticked
 *       ->  { by: "matching", matching: { any: [ { all: [December, { negate: Pasivo }] },
 *                                               { field: "id", operator: "in", value: [n1] } ] },
 *             total: 24 - 3 + 1, except: [d7] }
 */
function valueOf<T>({ wholes, extra, paths }: Parts, identity: string) {
  // The outermost of the subgroups let go: one inside another is let go with it.
  const outermost = (without: readonly KeptGroup[]) =>
    without.filter((one) => !without.some((up) => up !== one && within(one.path, up.path)));
  const parts: Expression[] = wholes.map((whole) => {
    const own = whole.where ?? { all: [] };
    const without = outermost(whole.without);
    return without.length === 0
      ? own
      : {
          all: [
            own,
            ...without.flatMap((one) =>
              one.where === undefined ? [] : [{ negate: one.where }],
            ),
          ],
        };
  });
  const outside = extra.filter((key) => holderOf(wholes, paths[key]) === undefined);
  if (outside.length > 0) parts.push({ field: identity, operator: "in", value: outside });
  const counted = wholes.flatMap((whole) => [
    whole.count,
    ...outermost(whole.without).map((one) => (one.count === null ? null : -one.count)),
  ]);
  return {
    by: "matching",
    matching: parts.length === 1 ? parts[0] : { any: parts },
    total: counted.reduce<number | null>(
      (sum, one) => (sum === null || one === null ? null : sum + one),
      outside.length,
    ),
    except: wholes.flatMap((whole) =>
      whole.except.filter(
        (key) => !whole.without.some((one) => within(paths[key] ?? [], one.path)),
      ),
    ),
  } as Selection<T>;
}

/** What a list is split by, as text: what `ChosenGroup.split` keeps. */
export const splitOf = (levels: readonly GroupLevel[]): string => JSON.stringify(levels);

/**
 * The selection of a list: ticking chooses keys, «Elegir los 187 que coinciden» chooses the
 * list's question — its scope, search and filter — with the total the server counted, and the
 * check on a group's band chooses that group whole.
 *
 *     const listing = useListing(invoices);
 *     const chosen = useSelection(listing);
 *     <EntityList listing={listing} selectable selection={chosen} />
 *     <ConfirmAll selection={chosen.selection} />
 *
 * Context: `EntityList` kept what was ticked in its own state — the page's keys, reachable by
 * nothing outside it. The value is client-framework's, the same a phone or a script holds; this
 * is only where a screen keeps it.
 *
 * A group chosen whole is its QUESTION, not its rows: a closed group holds no rows in hand, and
 * «every due of December» is what the server answers for December — the bucket's criteria. Rows
 * let go inside it are its exceptions; rows ticked outside any chosen group go by their keys.
 *
 * Another question is another set: a selection made under one filter is forgotten when the
 * list's question changes — what was chosen is not among what is on screen anymore.
 */
export function useSelection<T extends AnyRecord>(listing: Listing<T>): ListSelection<T> {
  const asked = listing.question.selection;
  // Drawn as a tree or flat —another face, a grouping— it is the same set: only the first level
  // is asked for, and what was chosen in one is chosen in the other.
  const among =
    listing.tree === undefined ? asked : [listing.searched?.selection, listing.pinned];
  const question = JSON.stringify(among ?? null);
  const identity = keyFieldOf(listing.meta);
  const nothing: Held<T> = { ...NO_PARTS, question, selection: NOTHING_CHOSEN };
  const [held, setHeld] = useState<Held<T>>(nothing);
  // Held under the question it was made for: under another one, nothing is chosen.
  const now = held.question === question ? held : nothing;
  const set = useCallback(
    (next: Selection<T>) => setHeld({ ...NO_PARTS, question, selection: next }),
    [question],
  );
  const keep = (change: Partial<Parts>) => {
    const parts: Parts = {
      wholes: now.wholes,
      extra: now.extra,
      paths: now.paths,
      ...change,
    };
    const [only] = parts.wholes;
    if (only === undefined)
      return setHeld({ ...parts, extra: [], question, selection: chosen(parts.extra) });
    const value = valueOf<T>(parts, identity);
    // The whole list with no group let go is «all that match» again, grouped or not.
    const isAll =
      parts.wholes.length === 1 && only.path.length === 0 && only.without.length === 0;
    setHeld(
      isAll
        ? { ...NO_PARTS, paths: parts.paths, question, selection: value }
        : { ...parts, question, selection: value },
    );
  };
  const total = listing.count?.exact === true ? listing.count.value : null;
  const { wholes, paths } = now;
  /* «All that match» is a question, and what is done to it is done to the ones that match THEN:
     it says how many the server counts now, not how many there were when it was chosen. Only of
     its own question: a tree counts its first level, and «2 chosen» would be done to the 9. */
  const { selection: kept } = now;
  const isCounted =
    kept.by === "matching" &&
    JSON.stringify(kept.matching ?? null) === JSON.stringify(asked ?? null);
  const selection: Selection<T> =
    isCounted && wholes.length === 0 && total !== null && kept.total !== total
      ? { ...kept, total }
      : kept;
  /** The rows ticked by their key, whether or not a group is chosen beside them. */
  const extra = wholes.length === 0 && selection.by === "keys" ? selection.keys : now.extra;
  /** What is chosen as groups: every record that matches is the group of the whole list. */
  const asGroups = (): readonly Whole[] =>
    wholes.length === 0 && selection.by === "matching"
      ? [
          {
            path: [],
            where: selection.matching as Expression | undefined,
            count: selection.total,
            without: [],
            except: [...selection.except],
          },
        ]
      : wholes;

  const flipped = (keys: readonly string[], key: string) =>
    keys.includes(key) ? keys.filter((one) => one !== key) : [...keys, key];

  return {
    selection,
    size: sizeOf(selection),
    isChosen: (key, path) => {
      if (wholes.length === 0) return isChosen(selection, key);
      const whole = holderOf(wholes, path);
      return whole === undefined ? extra.includes(key) : !whole.except.includes(key);
    },
    toggle: (key, path) => {
      const placed = path === undefined ? paths : { ...paths, [key]: path };
      if (wholes.length === 0)
        return setHeld({
          ...NO_PARTS,
          paths: placed,
          question,
          selection: toggled(selection, key),
        });
      const whole = holderOf(wholes, path);
      // Outside every chosen group, by its key; inside one, let go or taken back.
      if (whole === undefined) return keep({ extra: flipped(extra, key), paths: placed });
      keep({
        wholes: wholes.map((one) =>
          one === whole ? { ...one, except: flipped(one.except, key) } : one,
        ),
        paths: placed,
      });
    },
    chooseAllMatching: () => set(allMatching(asked, total)),
    toggleGroup: (group) => {
      const groups = asGroups();
      const isInside = (one: { path: readonly string[] }) => within(one.path, group.path);
      const above = holderOf(groups, group.path);
      // What was chosen or let go inside it goes with it, either way.
      const others = groups.filter((whole) => whole === above || !isInside(whole));
      const change = (whole: Whole | undefined, without: (whole: Whole) => KeptGroup[]) =>
        others.map((one) =>
          one === whole
            ? {
                ...one,
                without: without(one),
                except: one.except.filter((key) => !isInside({ path: paths[key] ?? [] })),
              }
            : one,
        );
      // Chosen whole: let go. Inside a chosen one: let go of it there.
      if (above !== undefined && same(above.path, group.path))
        return keep({ wholes: others.filter((whole) => whole !== above), extra });
      if (above !== undefined)
        return keep({
          wholes: change(above, (whole) => [
            ...whole.without.filter((one) => !isInside(one)),
            group,
          ]),
          extra,
        });
      // Let go inside a chosen one: taken back there.
      const outOf = others.find((whole) =>
        whole.without.some((one) => same(one.path, group.path)),
      );
      if (outOf !== undefined)
        return keep({
          wholes: change(outOf, (whole) => whole.without.filter((one) => !isInside(one))),
          extra,
        });
      keep({ wholes: [...others, { ...group, without: [], except: [] }], extra });
    },
    groupState: (path) => {
      const groups = asGroups();
      const above = holderOf(groups, path);
      if (above === undefined)
        return groups.some((whole) => within(whole.path, path)) ? "some" : false;
      const isPart =
        above.without.some((one) => within(one.path, path)) ||
        above.except.some((key) => within(paths[key] ?? above.path, path));
      return isPart ? "some" : true;
    },
    follow: (split, countOf) => {
      const isHere = (group: { split?: string }) =>
        group.split === undefined || group.split === split;
      const recounted = <Group extends KeptGroup>(group: Group): Group => {
        const count = group.path.length === 0 ? (total ?? undefined) : countOf(group.path);
        return count === undefined || count === group.count ? group : { ...group, count };
      };
      const next = wholes
        .filter((whole) => isHere(whole) && whole.without.every(isHere))
        .map((whole) => {
          const without = whole.without.map(recounted);
          const own = recounted(whole);
          const isSame = without.every((one, at) => one === whole.without[at]);
          return isSame ? own : { ...own, without };
        });
      const isSame =
        next.length === wholes.length && next.every((one, at) => one === wholes[at]);
      if (!isSame) keep({ wholes: next });
    },
    clear: () => set(NOTHING_CHOSEN),
    set,
  };
}

/**
 * The groups chosen whole, kept true to the groups on screen: how many each holds NOW — somebody
 * wrote, and «24 chosen» would be done to 25 —, and none of a split that is not on screen any
 * more, whose rows no box could show as chosen.
 *
 *     const chosen = useSelection(listing);
 *     const groups = useGroups(listing);
 *     useChosenGroups(chosen, groups);
 */
export function useChosenGroups<T extends AnyRecord>(
  chosen: Pick<ListSelection<T>, "follow">,
  groups: Pick<
    Groups<T>,
    "levels" | "status" | "buckets" | "groupsCount" | "groupsOf" | "groupsCountOf"
  >,
): void {
  const { follow } = chosen;
  // After every render: it compares, and writes only what changed.
  useEffect(() => {
    follow(splitOf(groups.levels), (path) => {
      if (groups.status !== "ready") return undefined;
      let level: readonly Bucket<T>[] | undefined = groups.buckets;
      let made: number | null | undefined = groups.groupsCount;
      let found: Bucket<T> | undefined;
      for (const key of path) {
        found = level?.find((one) => groupKeyOf(one) === key);
        // Not among the groups when every one is in hand: its last record left it.
        if (found === undefined)
          return level !== undefined && made === level.length ? 0 : undefined;
        level = groups.groupsOf(found);
        made = groups.groupsCountOf(found);
      }
      if (found === undefined) return undefined;
      return found.count;
    });
  });
}
