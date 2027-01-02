"use client";

import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import {
  type AggregateDeclarations,
  type AggregateDefinitions,
  type AggregateReadings,
  type AnyReading,
  type AnyRecordReading,
  type DeclaredAggregates,
  isUnsaved,
  pendingAggregatesOf,
  pointersOf,
} from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
import {
  type AggregatesOnScreen,
  CreatedWithoutIdentity,
  type Left,
  storeAll,
} from "@sincpro/client-framework/domains/screens/services/aggregates/save";
import { useAfterDraw } from "@sincpro/client-framework/domains/screens/services/aggregates/use-after-draw";
import { useJoinedBlocks } from "@sincpro/client-framework/domains/screens/services/aggregates/use-joined-blocks";
import { useOpenAggregates } from "@sincpro/client-framework/domains/screens/services/aggregates/use-open-aggregates";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import type { AnyRecord } from "@sincpro/criteria";
import { useEffect, useRef, useState } from "react";

/** What a save left. */
export type AggregatesAnswer = {
  /** Everything that was unsaved is stored. */
  isComplete: boolean;
  /** The ones stored, in their order. */
  saved: readonly RecordReading<AnyRecord>[];
  /** The one that was not, with its reason in its own `edit`: `errors`, `failure`, `conflict`,
   *  `missing`. The ones after it were not tried. */
  refused: RecordReading<AnyRecord> | null;
  /** Why one use case for all (`store`) was refused, as it threw it. */
  failure: unknown;
};

/**
 * What happens when several aggregates are stored, and by what: one save each, or one use case
 * for all.
 */
export type AggregatesOptions<Definitions extends AggregateDefinitions> = {
  /** Everything was stored: each one with its key, the ones just created too. */
  onSaved?: ((records: AggregateReadings<Definitions>) => void) | undefined;
  /**
   * Stores them all with ONE use case of the backend, both or neither, in place of one save each.
   * Refused, it throws, and nothing typed is lost. Once it answers, what was typed is let go and
   * they are read again; one it created is the use case's to open.
   *
   * It answers something, or `null`: `undefined` is how the hooks that keep their own error
   * (`useServiceCommand`, `useRecordCommand`) say they were refused.
   */
  store?:
    | ((
        records: AggregateReadings<Definitions>,
      ) => Promise<NonNullable<unknown> | null | undefined>)
    | undefined;
};

/**
 * Several aggregates governed together: each one, what is unsaved in any, and one save for all.
 */
export type Aggregates<Definitions extends AggregateDefinitions = AggregateDefinitions> = {
  /** Each one by its name. */
  records: AggregateReadings<Definitions>;
  /** Whether leaving now would lose something, in any of them. */
  unsaved: boolean;
  /** How many fields changed, in all of them. */
  changes: number;
  /** What a save stores now, in its order. */
  pending: readonly RecordReading<AnyRecord>[];
  /** What a save waits for: the required fields left empty, by aggregate. */
  missing: readonly { reading: RecordReading<AnyRecord>; fields: readonly string[] }[];
  isSaving: boolean;
  /** What the last save left, while it stands: `undefined` before the first one, while another is on
   *  its way and after a `discard()`. */
  answer: AggregatesAnswer | undefined;
  /** Stores what is unsaved, one after the other, until one is refused. Nothing travels while a
   *  required field is empty. */
  save: () => Promise<AggregatesAnswer>;
  /** Drops what was typed, in all of them. */
  discard: () => void;
  /** Reads all of them again: what was typed stays, in all of them. */
  reload: () => void;
  /** A record a block read by itself (one of N deliveries) enters the save with the others — after
   *  them — while the block is on screen: what `useJoinedAggregate` calls. */
  join: (block: string, reading: RecordReading<AnyRecord>) => void;
  leave: (block: string) => void;
};

/** What a save left, with each one as `at` finds it: on this draw, or on the last one. */
function answerOf(
  { saved, refused, isComplete, failure }: Left,
  at: (key: string) => AnyReading | undefined,
): AggregatesAnswer {
  const one = (key: string) => at(key) as AnyRecordReading | undefined;
  return {
    isComplete,
    failure,
    saved: saved.flatMap((key) => one(key) ?? []),
    refused: refused === null ? null : (one(refused) ?? null),
  };
}

/**
 * SEVERAL aggregates of one screen, governed together: which ones they are, what is unsaved in any
 * of them, and one save for all.
 *
 *     const { records, unsaved, save } = useAggregates({
 *       sale: { record: sale, opened: id },
 *       invoice: {
 *         record: invoice,
 *         opened: ({ sale }) => (sale.isNew ? { new: {} } : sale.record?.invoice_id),
 *         foreignKeys: ({ sale }) => ({ sale_id: sale.id }),
 *       },
 *     });
 *     records.invoice.record?.total          // typed: each one is what `useRecord` answers
 *
 * Context: a record's screen has ONE record it is about, and every other aggregate on
 * it is that record's guest: it saves by itself and disappears with it. A sale, its invoice and its
 * deliveries are three processes of three owners, and the screen that follows them is about none in
 * particular. Written with `useRecord` twice, each screen solved again the same five things:
 *
 *   1. **Which one is read off another.** `opened` as a function reads the aggregates written
 *      before it, and waits only for the ones it really reads: two that hang off the same sale are
 *      asked for at once.
 *   2. **There may be none.** `null`, `undefined` or an empty key is `absent` — never the form of a
 *      new record nobody asked for. A new one is said: `{ new: {} }`.
 *   3. **What was typed outlives the others' writes.** Storing the sale changes what the invoice's
 *      `opened` answers; the invoice being typed into stays until it is saved or discarded.
 *      Another sale opened starts all of them over.
 *   4. **One save.** One after the other, in the order they are written, stopping at the first one
 *      refused. What was stored is stored: pressed again, only the rest travels.
 *   5. **Two created at once.** A new one is stored after the ones it points at, and takes their
 *      key then (`foreignKeys`).
 *
 * It is not a unit of work: each aggregate is a transaction of its own on the server, and a screen
 * cannot undo one that was stored. When all or nothing is the rule it is a use case of the backend, one
 * Command over all of them, and the same save calls it (`store`):
 *
 *     useAggregates({ sale: {…}, invoice: {…} }, {
 *       store: ({ sale, invoice }) =>
 *         salesBoundedContext.execute(
 *           new CommandCorrectSale(sale.id, sale.edit.values, invoice.edit.values),
 *         ),
 *     });
 */
export function useAggregates<Definitions extends AggregateDefinitions>(
  declarations: AggregateDeclarations<Definitions>,
  options: AggregatesOptions<Definitions> = {},
): Aggregates<Definitions> {
  const declared = declarations as DeclaredAggregates;
  const [isStoring, setIsStoring] = useState(false);
  const [left, setLeft] = useState<(Left & { opening: number }) | null>(null);
  const { readings, opening } = useOpenAggregates(declared, isStoring);
  const { until, lookAgain, isHere } = useAfterDraw();
  const { drawn, latest: latestBlocks, join, leave } = useJoinedBlocks(lookAgain);
  const latest = useLatest({ declared, readings, options, left, opening });

  const pending = [
    ...pendingAggregatesOf(declared, readings).map(
      (name) => readings[name] as AnyRecordReading,
    ),
    ...[...drawn.values()].filter(isUnsaved),
  ];
  const unsaved = pending.some(({ edit }) => edit.unsaved);
  const isSaving = isStoring || pending.some(({ edit }) => edit.isSaving);
  // Everything is stored and read back: told after the screen said it holds nothing unsaved, so
  // whoever leaves then is not asked whether to lose it.
  const toTell = useRef<number | null>(null);
  useEffect(() => {
    if (toTell.current === null || unsaved || isSaving) return;
    const isAnother = toTell.current !== opening;
    toTell.current = null;
    // Another sale was opened before it could be told: this one is not the one that was saved.
    if (isAnother) return;
    options.onSaved?.(readings as AggregateReadings<Definitions>);
  });

  const at = (key: string): AnyReading | undefined =>
    latest.current.readings[key] ?? latestBlocks().get(key);

  /** What a save asked for now sees of the screen. */
  const onScreen = (asked: number): AggregatesOnScreen => ({
    at,
    pending: () => [
      ...pendingAggregatesOf(latest.current.declared, latest.current.readings),
      ...[...latestBlocks()].flatMap(([block, one]) => (isUnsaved(one) ? [block] : [])),
    ],
    pointers: (key) =>
      key in latest.current.readings
        ? pointersOf(key, latest.current.declared, latest.current.readings)
        : null,
    isAnother: () => latest.current.opening !== asked,
    until,
  });

  const inCourse = useRef<Promise<AggregatesAnswer> | null>(null);
  const store = async (): Promise<AggregatesAnswer> => {
    const { opening: asked, options: now } = latest.current;
    setIsStoring(true);
    setLeft(null);
    try {
      const together = now.store;
      const stored = await storeAll(
        onScreen(asked),
        together &&
          (() => together(latest.current.readings as AggregateReadings<Definitions>)),
      );
      if (!isHere() || latest.current.opening !== asked) return answerOf(stored, at);
      toTell.current = stored.isComplete && stored.saved.length > 0 ? asked : null;
      const said = { ...stored, opening: asked };
      setLeft(said);
      // Answered with each one as the screen draws it then: with its refusal, with its key.
      await until(() => latest.current.left === said);
      return answerOf(stored, at);
    } catch (error) {
      if (error instanceof CreatedWithoutIdentity) setLeft({ ...error.left, opening: asked });
      throw error;
    } finally {
      inCourse.current = null;
      setIsStoring(false);
    }
  };

  const everyone = () => [
    ...Object.values(latest.current.readings),
    ...latestBlocks().values(),
  ];
  return {
    records: readings as AggregateReadings<Definitions>,
    unsaved,
    changes: pending.reduce((sum, { edit }) => sum + Object.keys(edit.changed).length, 0),
    pending,
    missing: pending
      .filter(({ edit }) => edit.missing.length > 0)
      .map((reading) => ({ reading, fields: reading.edit.missing })),
    isSaving,
    // Of another opening — another sale, or the same one again —, it says nothing.
    answer:
      left === null || left.opening !== opening
        ? undefined
        : answerOf(left, (key) => readings[key] ?? drawn.get(key)),
    // Pressed twice, it is the same save.
    save: () => (inCourse.current ??= store()),
    discard: () => {
      for (const one of everyone()) if (isUnsaved(one)) one.edit.discard();
      setLeft(null);
    },
    reload: () => {
      for (const one of everyone()) if (one.status !== "absent") one.reload();
    },
    join,
    leave,
  };
}
