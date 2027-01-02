import {
  type CollectionCommands,
  type CollectionDefinition,
  type CollectionSpec,
  type CommandsOfMany,
  defineCollection,
  isCollectionDefinition,
  type OpeningQuestion,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  entityKeyOf,
  kindOf,
  type MetaOf,
  type SummaryFields,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { ConversationOperations } from "@sincpro/client-framework/domains/conversations/entrypoints";
import {
  type References,
  referencesOf,
} from "@sincpro/client-framework/domains/entities/domain/references";
import type { FieldName } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type CommandsOfOne,
  defineRecord,
  isRecordDefinition,
  type RecordCommands,
  type RecordDefinition,
  type RecordSpec,
} from "@sincpro/client-framework/domains/records/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * A structure with a name, and what an application does with it: many at once (`collection`), one
 * at a time (`record`), what is said about one (`conversation`). Each is there when somebody
 * answers it.
 *
 * Context: the name is what it adds. A list and a form need none — they are handed a collection or a
 * record —; a link, a relation, a search by its name and the news that one changed do, because
 * there somebody else has to find it. What is drawn by itself (`EntityList`, `RecordScreen`) is drawn
 * from here.
 */
export type Entity<
  T extends object = object,
  Many = CollectionDefinition<T> | undefined,
  One = RecordDefinition<T> | undefined,
> = References & {
  /** `payments:due`: its bounded context and its kind, how it is opened and registered. */
  readonly key: string;
  readonly boundedContext: string;
  /** Its name as an address writes it: `due`. */
  readonly kind: string;
  /** `Due`: what it is called in the contract, and in the news that one changed. */
  readonly name: string;
  readonly identity: string;
  readonly meta?: MetaOf<T> | undefined;
  readonly summary: SummaryFields;
  /** What a relation of another structure calls it, when it is not its name. */
  readonly aggregate?: string | undefined;
  readonly collection: Many;
  readonly record: One;
  readonly conversation?: ConversationOperations | undefined;
  readonly _record?: T;
};

/** An entity whose records somebody searches: what a list, a picker and a relation ask for. Its
 *  `Commands` are its collection's. */
export type ListedEntity<
  T extends object = object,
  Commands = CollectionCommands,
> = Entity<T> & {
  readonly collection: CollectionDefinition<T, Commands>;
};

/** An entity whose records somebody answers one by one: what a form asks for. Its `Commands` are
 *  its record's. */
export type OpenedEntity<T extends object = object, Commands = RecordCommands> = Entity<T> & {
  readonly record: RecordDefinition<T, Commands>;
};

/** Whether somebody searches its records. */
export function isListed<T extends object>(entity: Entity<T>): entity is ListedEntity<T> {
  return entity.collection !== undefined;
}

type Described<T extends object> = {
  /** What one is called: `"Due"`. Its address is made from it (`payments:due`). */
  name: string;
  /** The bounded context it belongs to, or its name. */
  boundedContext: string | { readonly name: string };
  /** Its structure: one, of its collection and of its record. Without it, the one they say. Rows that
   *  are of another are a collection by themselves. */
  meta?: MetaOf<T> | undefined;
  /** Which fields are its description, state, picture… when not the conventional ones. */
  summary?: SummaryFields<FieldName<T>> | undefined;
  /** What a relation of another structure calls it, when it is not its name. */
  aggregate?: string | undefined;
  /** What is said about one of them: messages, notes, who follows it. */
  conversation?: ConversationOperations | undefined;
};

/** Defined already, by `defineCollection` or `defineRecord`: what it answers is not typed again. */
type Made<T extends object, Commands, Mark extends object> = Mark & {
  readonly key: string;
  readonly commands: Commands;
  readonly _record?: T;
};
type GivenCollection<T extends object, Commands> =
  CollectionSpec<T, Commands> | Made<T, Commands, { readonly opening: OpeningQuestion }>;
type GivenRecord<T extends object, Commands> =
  | RecordSpec<T, Commands>
  | Made<T, Commands, { readonly drafts: RecordDefinition["drafts"] }>;

/** The field a part of it says tells one from another; none, when it was left to be the usual one. */
function identitySaidBy(
  part: Pick<CollectionDefinition, "identity" | "meta"> | undefined,
): string | undefined {
  if (part?.meta !== undefined) return part.meta.identity;
  return part?.identity === "id" ? undefined : part?.identity;
}

/**
 * An entity: the name of a structure, with who answers for many of them and for one.
 *
 *     export const dueEntity = defineEntity({
 *       name: "Due",
 *       boundedContext: "payments",
 *       meta: dueMeta,
 *       collection: dues,       // defineCollection(…), or written here
 *       record: due,            // defineRecord(…), or written here
 *     });
 *     <EntityList entity={dueEntity} />
 *
 * With only its structure it is an entity too: nobody lists it nor opens it, and it says so to
 * whoever asks. What `collection` and `record` are told here they are told anywhere:
 *
 *     collection: { search: operations.ListDues },
 *     record: { get: operations.GetDue, save: operations.EditDue, commands: { settle: operations.SettleDue } },
 *
 * 1. Its collection and its record take its name, its key and its structure.
 * 2. What tells one from another is one field for all of it — a row is opened by its key —: two of
 *    them are refused.
 * 3. Its references are made from its name.
 *
 * Context: the collection and the record are used alone as they are (`useCollection(dues)`), and
 * here they are the same ones: an entity adds no way of reading nor of writing.
 */
export function defineEntity<
  T extends object = AnyRecord,
  Many extends CollectionCommands = CommandsOfMany<T>,
  One extends RecordCommands = CommandsOfOne<T>,
>(
  spec: Described<T> & {
    collection: GivenCollection<T, Many>;
    record: GivenRecord<T, One>;
  },
): Entity<T, CollectionDefinition<T, Many>, RecordDefinition<T, One>>;
export function defineEntity<
  T extends object = AnyRecord,
  Many extends CollectionCommands = CommandsOfMany<T>,
>(
  spec: Described<T> & { collection: GivenCollection<T, Many>; record?: undefined },
): Entity<T, CollectionDefinition<T, Many>, undefined>;
export function defineEntity<
  T extends object = AnyRecord,
  One extends RecordCommands = CommandsOfOne<T>,
>(
  spec: Described<T> & { collection?: undefined; record: GivenRecord<T, One> },
): Entity<T, undefined, RecordDefinition<T, One>>;
export function defineEntity<T extends object = AnyRecord>(
  spec: Described<T> & { collection?: undefined; record?: undefined },
): Entity<T, undefined, undefined>;
/** Of several signatures the compiler quotes the last one: this is where a name misspelt inside an
 *  entity is pointed at. Written right, it is one of those above. */
export function defineEntity<
  T extends object = AnyRecord,
  Many extends CollectionCommands = CommandsOfMany<T>,
  One extends RecordCommands = CommandsOfOne<T>,
>(
  spec: Described<T> & {
    collection?: GivenCollection<T, Many> | undefined;
    record?: GivenRecord<T, One> | undefined;
  },
): Entity<T, CollectionDefinition<T, Many> | undefined, RecordDefinition<T, One> | undefined>;
export function defineEntity(
  spec: Described<AnyRecord> & {
    collection?: GivenCollection<AnyRecord, CommandsOfMany<AnyRecord>> | undefined;
    record?: GivenRecord<AnyRecord, CommandsOfOne<AnyRecord>> | undefined;
  },
): Entity {
  const { name, collection: many, record: one, aggregate, conversation } = spec;
  const boundedContext =
    typeof spec.boundedContext === "string" ? spec.boundedContext : spec.boundedContext.name;
  const key = entityKeyOf(boundedContext, name);
  if (!/^[^:\s]+:[^:\s]+$/.test(key))
    throw new Error(
      `An entity named "${name}" in "${boundedContext}": neither takes spaces nor ":"`,
    );
  const collection =
    many === undefined || isCollectionDefinition(many)
      ? many
      : defineCollection(many as CollectionSpec<AnyRecord, CommandsOfMany<AnyRecord>>);
  const record =
    one === undefined || isRecordDefinition(one)
      ? one
      : defineRecord(one as RecordSpec<AnyRecord, CommandsOfOne<AnyRecord>>);
  const meta = spec.meta ?? collection?.meta ?? record?.meta;
  const summary = { ...collection?.summary, ...record?.summary, ...spec.summary };
  const said = [spec.meta?.identity, identitySaidBy(collection), identitySaidBy(record)];
  const [identity = "id", another] = new Set(said.filter((one) => one !== undefined));
  if (another !== undefined)
    throw new TypeError(
      `"${key}" is identified by "${identity}" and by "${another}": by one`,
    );
  const kind = kindOf(name);
  const own = { key, name, meta, summary, identity };
  return {
    ...own,
    boundedContext,
    kind,
    aggregate,
    conversation,
    collection: collection && { ...collection, ...own },
    record: record && { ...record, ...own },
    ...referencesOf(boundedContext, kind),
  };
}
