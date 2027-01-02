import { definitionKey } from "@sincpro/client-framework/domains/common/domain/ids";
import {
  type AnsweredBy,
  type Draft,
  type Fitting,
  isOperation,
  type MetaOf,
  type Operation,
  type RowsAnswer,
  type SummaryFields,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { FieldName } from "@sincpro/client-framework/domains/fields/entrypoints";
import type { Preview } from "@sincpro/client-framework/domains/records/domain/preview";
import type { AnyRecord, Awaitable, Criteria } from "@sincpro/criteria";

type Name<T> = Extract<keyof T, string>;

/** What is written of a record: what changed, over what the person was looking at. */
export type RecordEdit<T extends object = AnyRecord> = {
  /** Its key. A new one is born with one minted here. */
  readonly id: string;
  /** As it was when it was read; nothing of one that is new. */
  readonly original: Readonly<Partial<T>>;
  /** Everything its form holds: what an operation names besides the record — the one it lives
   *  under (`tenant_id`) — is taken from it. */
  readonly form: Readonly<Partial<T>>;
  /** What is written of it. */
  readonly values: Readonly<Partial<T>>;
  /** The fields that changed. */
  readonly changed: readonly Name<T>[];
  /** The draft it was typed over, where drafts are stored. */
  readonly draft: Draft | null;
};

/** What is asked while a person types: what a change of `changed` makes of the record. */
export type RecordPreview<T extends object = AnyRecord> = Pick<
  RecordEdit<T>,
  "form" | "values" | "changed"
> & {
  /** `null` for one that does not exist yet. */
  readonly id: string | null;
};

/** A person's edit between visits: read with the record, stored while they type, and let go. */
export type RecordDrafts<T extends object = AnyRecord> = {
  read(id: string, call: UseCaseCall): Awaitable<Draft | null>;
  save(edit: RecordEdit<T>, call: UseCaseCall): Awaitable<Draft | null>;
  discard(edit: RecordEdit<T>, call: UseCaseCall): Awaitable<void>;
};

/** What may be done with one record: whoever answers it takes the record. */
export type RecordCommand<T> = AnsweredBy<[record: T, asked: AnyRecord], unknown>;

/** The commands of a record `T`, each by its name. */
export type CommandsOfOne<T> = Readonly<Record<string, RecordCommand<T>>>;

/** What a command is asked with, beside the record: what its function takes, or its operation — each
 *  field of it optional: the record's key is put where the operation names it, and who answers says
 *  what is missing. */
export type CommandInput<Command> =
  Command extends Operation<infer Input>
    ? Partial<Exclude<Input, undefined>>
    : Command extends (on: never, asked: infer Asked, ...rest: never[]) => unknown
      ? Asked
      : AnyRecord;

/** What a command answers. */
export type CommandAnswer<Command> =
  Command extends Operation<unknown, infer Answer>
    ? Answer
    : Command extends (...asked: never[]) => infer Answer
      ? Awaited<Answer>
      : unknown;

/** The commands of a record, of whatever it is. */
export type RecordCommands = Readonly<
  Record<string, AnsweredBy<[record: never, asked: never], unknown>>
>;

/** What `defineRecord` is told. */
export type RecordSpec<T extends object, Commands> = {
  /** Its structure: labels, what is required, what is only read. */
  readonly meta?: MetaOf<T> | undefined;
  /** The field that tells it from another, when no `meta` says it: `"id"`. */
  readonly identity?: Name<T> | undefined;
  /** Which fields are its description, state, picture… when not the conventional ones. */
  readonly summary?: SummaryFields<FieldName<T>> | undefined;
  /**
   * What one of them is called — `"Due"` —: told when it is stored, so the lists of them on screen
   * are read again, and heard when somebody else stores this one.
   */
  readonly name?: string | undefined;
  /** What makes this definition it and no other. Made by itself: give one only to a record that is
   *  defined while drawing. */
  readonly key?: string | undefined;
  /** The record of a key; `null` when there is none. */
  readonly get?: AnsweredBy<[id: string], T | null | undefined> | undefined;
  /** Stores what changed. Answer the record it left when you have it. */
  readonly save?: AnsweredBy<[edit: RecordEdit<T>], unknown> | undefined;
  /** Stores a new one. Answer it, or its key under its name: the screen goes on in it. */
  readonly create?: AnsweredBy<[values: Partial<T>], unknown> | undefined;
  /** What a change makes of the rest — totals, what becomes required — while a person types. */
  readonly preview?: AnsweredBy<[asked: RecordPreview<T>], Preview> | undefined;
  readonly remove?: AnsweredBy<[record: T], unknown> | undefined;
  readonly archive?: AnsweredBy<[record: T], unknown> | undefined;
  readonly restore?: AnsweredBy<[record: T], unknown> | undefined;
  /** What happened to it, newest first. */
  readonly history?:
    AnsweredBy<[id: string, asked: Criteria], RowsAnswer<AnyRecord>> | undefined;
  /** A person's edit between visits: who stores it, or — `true` — the operation that saves it. */
  readonly drafts?: boolean | RecordDrafts<T> | undefined;
  /** What else may be done with it. */
  readonly commands?: Fitting<Commands, CommandsOfOne<T>> | undefined;
};

/** Who takes something of a record: what it takes is checked where it is defined. */
type Taking<Answer = unknown> = AnsweredBy<[given: never], Answer> | undefined;

/**
 * ONE datum of a structure, and who answers for it. What `useRecord` opens.
 *
 * It is data: `definition.save` is what was written there, and nothing stands in between. What a
 * function takes is checked where it is defined: here they are of any `T`, so one of dues fits where
 * any record does.
 */
export type RecordDefinition<T extends object = object, Commands = RecordCommands> = {
  readonly key: string;
  readonly name?: string | undefined;
  readonly meta?: MetaOf<T> | undefined;
  readonly identity: string;
  readonly summary: SummaryFields;
  readonly get?: AnsweredBy<[id: string], T | null | undefined> | undefined;
  readonly save?: Taking;
  readonly create?: Taking;
  readonly preview?: Taking<Preview>;
  readonly remove?: Taking;
  readonly archive?: Taking;
  readonly restore?: Taking;
  readonly history?:
    AnsweredBy<[id: string, asked: Criteria], RowsAnswer<AnyRecord>> | undefined;
  readonly drafts: boolean | RecordDrafts<never>;
  readonly commands: Commands;
  readonly _record?: T;
};

/**
 * ONE datum of a structure: who reads it, who stores it, and what else may be done with it. What a
 * form shows, and what an object is in a program.
 *
 *     export const due = defineRecord({
 *       meta: dueMeta,
 *       get: (id, call) => payments.execute(new GetDue(id), call),
 *       save: (edit, call) => payments.execute(new EditDue(edit.id, edit.values), call),
 *       commands: {
 *         settle: (due, { method }: { method: string }, call) =>
 *           payments.execute(new SettleDue(due.id, method), call),
 *       },
 *     });
 *     const record = useRecord(due, "c-7");
 *
 * Context: it asks for no entity, no name and no server. MANY of them are `defineCollection`, with a
 * life of their own — pages, groups, the ones chosen —; an entity (`defineEntity`) is what gives the
 * two a name, and a form needs none. Define it once, outside what draws.
 */
export function defineRecord<
  T extends object = AnyRecord,
  Commands extends RecordCommands = CommandsOfOne<T>,
>(spec: RecordSpec<T, Commands>): RecordDefinition<T, Commands> {
  const { meta, identity, summary, key, drafts, commands, ...answering } = spec;
  if (identity !== undefined && meta !== undefined && identity !== meta.identity)
    throw new TypeError(
      `A record identified by "${identity}", whose meta says "${meta.identity}"`,
    );
  if (isOperation(spec.get) && !spec.get.query)
    throw new TypeError(`${spec.get.identity} writes: a record is read by a query`);
  return {
    ...(answering as Omit<
      RecordDefinition<T>,
      "key" | "meta" | "identity" | "summary" | "drafts" | "commands"
    >),
    key: key ?? definitionKey("record"),
    meta,
    identity: identity ?? meta?.identity ?? "id",
    summary: summary ?? {},
    drafts: (drafts ?? false) as boolean | RecordDrafts<never>,
    commands: (commands ?? {}) as Commands,
  };
}

/** What a record already defined always says; one in hand, or what `defineRecord` is told, may have
 *  some of them. */
const ALWAYS_SAID = ["key", "identity", "summary", "drafts", "commands"] as const;

/** Whether what was given is a record already defined, not one in hand. */
export function isRecordDefinition(given: unknown): given is RecordDefinition {
  return (
    typeof given === "object" && given !== null && ALWAYS_SAID.every((name) => name in given)
  );
}

/** A record that does not exist yet, and what it starts with: `{ new: { state: "open" } }`. */
export type NewRecord<T extends object = AnyRecord> = { readonly new: Readonly<Partial<T>> };
