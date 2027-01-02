import { isPlaceOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import type {
  NewRecord,
  RecordCommands,
  RecordDefinition,
} from "@sincpro/client-framework/domains/records/entrypoints";
import type {
  AbsentRecord,
  ReadyRecord,
  RecordReading,
} from "@sincpro/client-framework/domains/screens/services/use-record";
import type { AnyRecord } from "@sincpro/criteria";

/** The aggregates of a screen by the name each is declared with: what each one is, as `defineRecord`
 *  answers it. */
export type AggregateDefinitions = Readonly<
  Record<string, RecordDefinition<object, unknown>>
>;

/** One of the aggregates: what `useRecord` answers, or that there is none. */
export type AggregateReading<T extends object, Commands = RecordCommands> =
  RecordReading<T, Commands> | AbsentRecord<T, Commands>;

/** One that is not on its way any more: its record, or that there is none. */
export type SettledAggregate<T extends object, Commands = RecordCommands> =
  ReadyRecord<T, Commands> | AbsentRecord<T, Commands>;

/** Each aggregate as it is read, by its name. */
export type AggregateReadings<Definitions extends AggregateDefinitions> = {
  readonly [Name in keyof Definitions]: Definitions[Name] extends RecordDefinition<
    infer T,
    infer Commands
  >
    ? AggregateReading<T, Commands>
    : never;
};

/** The aggregates written before one, by name, none of them on its way any more. */
export type SettledAggregates<Definitions extends AggregateDefinitions> = {
  readonly [Name in keyof Definitions]: Definitions[Name] extends RecordDefinition<
    infer T,
    infer Commands
  >
    ? SettledAggregate<T, Commands>
    : never;
};

/** What a definition is of. */
type RecordOfDefinition<Definition> =
  Definition extends RecordDefinition<infer T, unknown> ? T : never;

/** Which record it is open with: a key, a new one (`{ new: {…} }`), or none. */
export type AggregateOpened = string | NewRecord | null | undefined;

/**
 * One aggregate of a screen of several: what it is and who answers for it, which record it is open
 * with, and what it takes from the ones before.
 */
export type AggregateDeclaration<
  Definition extends RecordDefinition<object, unknown>,
  Definitions extends AggregateDefinitions,
> = {
  record: Definition;
  /** Which one, or how to read it off the ones written before it. */
  opened: AggregateOpened | ((before: SettledAggregates<Definitions>) => AggregateOpened);
  /** What a NEW one takes from the ones written before it when it is stored: the key it points at
   *  them by. Until then it is not asked of the person. */
  foreignKeys?:
    | ((before: SettledAggregates<Definitions>) => Partial<RecordOfDefinition<Definition>>)
    | undefined;
};

/** The aggregates of a screen by name, in the order they are read and stored. */
export type AggregateDeclarations<Definitions extends AggregateDefinitions> = {
  readonly [Name in keyof Definitions]: AggregateDeclaration<Definitions[Name], Definitions>;
};

/**
 * An aggregate as it is read, whatever its record: what the save and the joined blocks walk
 * over.
 */
export type AnyReading = AggregateReading<AnyRecord>;
/** One that is there, whatever its record. */
export type AnyRecordReading = RecordReading<AnyRecord>;
/** One as it is declared, whatever its record. */
export type AnyDeclaration = AggregateDeclaration<
  RecordDefinition<AnyRecord>,
  AggregateDefinitions
>;

/** What is declared and what is read of it, by name — in the order they are written. */
export type DeclaredAggregates = Readonly<Record<string, AnyDeclaration>>;
/** What is read of each one, by name. */
export type ReadingsByName = Readonly<Record<string, AnyReading>>;

/** Whether leaving now would lose something typed in it. */
export const isUnsaved = (one: AnyReading): boolean =>
  one.status === "ready" && one.edit.unsaved;

/** Thrown by the aggregates a declaration reads: the one it asks for cannot be read now. */
export class NotSettled extends Error {
  constructor(readonly aggregate: string) {
    super(`"${aggregate}" is still being read`);
  }
}

/**
 * The aggregates written before `name`, for its declaration to read. Asking for one says which it
 * depends on (`onRead`); asking for itself, or for one written after it, is a mistake of the
 * declaration and says so.
 */
export function writtenBefore(
  name: string,
  declared: DeclaredAggregates,
  readings: ReadingsByName,
  onRead: (aggregate: string) => void,
): SettledAggregates<AggregateDefinitions> {
  const names = Object.keys(declared);
  const before = names.slice(0, names.indexOf(name));
  return Object.defineProperties(
    {},
    Object.fromEntries(
      names.map((aggregate) => [
        aggregate,
        {
          enumerable: before.includes(aggregate),
          get: () => {
            if (!before.includes(aggregate))
              throw new Error(
                `useAggregates: "${name}" reads "${aggregate}", which is not written before it.`,
              );
            onRead(aggregate);
            const reading = readings[aggregate]!;
            if (reading.status === "ready" || reading.status === "absent") return reading;
            throw new NotSettled(aggregate);
          },
        },
      ]),
    ),
  );
}

/** What a new one takes from the ones before it, and which ones it points at. */
export type Pointers = { values: AnyRecord; pointsAt: ReadonlySet<string> };

/** What `name` takes of the others while it is new: nothing while one of them is on its way. */
export function pointersOf(
  name: string,
  declared: DeclaredAggregates,
  readings: ReadingsByName,
): Pointers {
  const pointsAt = new Set<string>();
  const { foreignKeys } = declared[name]!;
  if (foreignKeys === undefined || !readings[name]!.isNew) return { values: {}, pointsAt };
  try {
    const before = writtenBefore(name, declared, readings, (one) => pointsAt.add(one));
    return { values: foreignKeys(before), pointsAt };
  } catch (error) {
    if (error instanceof NotSettled) return { values: {}, pointsAt };
    throw error;
  }
}

/** A new one as the screen draws it: what it takes from the others is asked of nobody. */
export function withPointers(
  reading: ReadyRecord<AnyRecord>,
  { values }: Pointers,
): ReadyRecord<AnyRecord> {
  const { edit } = reading;
  const isTaken = (place: string) =>
    Object.keys(values).some((name) => isPlaceOf(reading.meta, name, place));
  return {
    ...reading,
    edit: {
      ...edit,
      missing: edit.missing.filter((field) => !isTaken(field)),
      state: (field) =>
        isTaken(field)
          ? { ...edit.state(field), visible: false, required: false }
          : edit.state(field),
    },
  };
}

/**
 * What a save stores, by name and in its order: what holds something unsaved, and the new ones they
 * point at — nothing typed in the sale is no reason to store its invoice without it.
 */
export function pendingAggregatesOf(
  declared: DeclaredAggregates,
  readings: ReadingsByName,
): string[] {
  const needed = new Set<string>();
  const pending = Object.keys(declared)
    .reverse()
    .filter((name) => {
      const reading = readings[name]!;
      const isPending =
        isUnsaved(reading) ||
        (reading.status === "ready" && reading.isNew && needed.has(name));
      if (isPending)
        for (const one of pointersOf(name, declared, readings).pointsAt) needed.add(one);
      return isPending;
    });
  return pending.reverse();
}
