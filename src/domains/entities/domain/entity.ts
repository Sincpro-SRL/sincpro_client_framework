import type { EnvelopeKey } from "@sincpro/client-framework/domains/entities/domain/answer";
import type { Operation } from "@sincpro/client-framework/domains/entities/domain/operation";
import {
  type AnyRecord,
  ARCHIVED,
  type Archived,
  type Expression,
  type Meta,
  readExpression,
} from "@sincpro/criteria";

/**
 * The parts any record may have beside its name: what a link, a card or a record's header says
 * about it, whatever the entity.
 */
export type SummaryPart =
  | "description"
  | "state"
  | "type"
  | "image"
  | "createdAt"
  | "createdBy"
  | "updatedAt"
  | "updatedBy";

/**
 * Which field of the entity plays each part, when it is not the conventional one. `person`: its
 * records are people or companies.
 *
 * Context: declared once with the rest of the entity (`entity(…, { summary })`) because it is
 * what the entity IS, not how one screen draws it; how a platform reads a record's summary from
 * it is the platform's.
 */
export type SummaryFields = Partial<Record<SummaryPart, string>> & { person?: boolean };

/**
 * What an operation is for the entity it works on, as the contract says (`role`): its list, one
 * record, its edit, the preview of an edit, its deletion, its trash, its history, its export, and
 * its conversation (sincpro_framework's `EntityConversation`) — the timeline of its messages and
 * events (a thread's with `thread_id`), a message posted, edited, changed (deleted, restored,
 * redacted, pinned), reacted to, its revisions, the caller following it at a level, how far they
 * read it, and a message a channel brought (`receive_message`, what a webhook calls). A chat
 * entity (sincpro_framework's `ChatDirectory`) adds its own: opened, a direct one with a person,
 * its members changed, edited, and the caller's chats.
 */
export const ENTITY_ROLES = [
  "search",
  "get",
  "edit",
  "preview",
  "delete",
  "archive",
  "restore",
  "purge",
  "events",
  "export",
  "timeline",
  "post_message",
  "edit_message",
  "change_message",
  "react_to_message",
  "message_revisions",
  "follow",
  "mark_read",
  "receive_message",
  "open_chat",
  "open_direct_chat",
  "change_chat_members",
  "edit_chat",
  "chat_list",
] as const;

export type EntityRole = (typeof ENTITY_ROLES)[number];

/**
 * An entity's operations: the one of each role it has — `search` always —, and its Commands by
 * name. Operations, never routes: how each travels is the wire's (`OperationTransport`).
 */
export type EntityOperations = { readonly search: Operation } & {
  readonly [R in Exclude<EntityRole, "search">]?: Operation;
} & { readonly commands?: Readonly<Record<string, Operation>> };

/** What a `Search` answers beside its records when its criteria groups (sincpro_framework
 *  3.37.1): its groups and how many the first level makes — never the records. */
type GroupingKey = "groups" | "groups_count";

/**
 * The record an entity's operations answer: the one field of its `search` answer that is not
 * the envelope nor its groups (`issues: Issue[]` → `Issue`), as sincpro_framework names it after
 * its model. A search's answer declares `groups` and `groups_count` beside its records; counted
 * as fields of its own, they turned every generated entity's record into `AnyRecord`.
 */
export type RecordOf<O extends EntityOperations> =
  O["search"] extends Operation<unknown, infer A>
    ? A extends AnyRecord
      ? A[Exclude<keyof A, EnvelopeKey | GroupingKey>] extends readonly (infer R extends
          AnyRecord)[]
        ? R
        : AnyRecord
      : AnyRecord
    : AnyRecord;

/** What an entity is besides its operations — declared once, for every screen. */
export type EntityOptions = {
  /** The model's name in the contract (`Issue`): what each operation's `targets` keys. */
  model: string;
  /** Its record is read with the caller's draft (`get` with `draft: true`): it is edited through
   *  sincpro_framework's `Edit`, which keeps drafts. */
  drafts?: boolean;
  /** Which fields are its description, state, picture… when they are not the conventional ones. */
  summary?: SummaryFields;
  /** `"Cliente"`: what a many2one of another model calls it, so a form resolves it alone. */
  aggregate?: string;
  /** Its model's definition — fields, labels, hints —, the contract's: what a screen draws it
   *  with. A generated entity carries it, so a face that imports the entity has its model. */
  meta?: Meta;
};

/**
 * Everything a screen needs to know about an entity, declared once: who it is for the workspace
 * (`key`, its references), and which operation does each thing to it — list it, read one, edit,
 * delete, archive, run each Command. A screen names the entity and calls the operation through
 * an `OperationTransport`; it never knows a route, a verb or an RPC method.
 *
 *     export const issues = entity("project:issue", {
 *       model: "Issue",
 *       search: operations.CommandListIssues,
 *       get: operations.CommandGetIssue,
 *       events: operations.CommandListIssueEvents,
 *       commands: { cancel: operations.CommandCancelIssue, send: operations.CommandSendIssue },
 *     });
 *
 * Context: the contract publishes each operation once, with what it is for its entity (`role`),
 * which input field names the record (`targets`) and how every wire reaches it. An entity used to
 * be a second description of the same operations as REST routes, so its screens spoke only REST
 * and drifted from the client; now it is an index over the operations themselves. Its record type
 * comes from its `search` (`RecordOf`); each Command is typed by its operation.
 */
export type Entity<
  T extends AnyRecord = AnyRecord,
  O extends EntityOperations = EntityOperations,
> = {
  /** `domain:kind`, e.g. `"billing:invoice"`. */
  key: string;
  domain: string;
  kind: string;
  /** The model's name in the contract: `targets[model]` is the input field naming its record. */
  model: string;
  /** Where the workspace finds it: the list without an id, one record with it — the shape of a
   *  composer `ResourceRef`, built here so no screen writes `{ domain, kind, id }` by hand. */
  ref: (id?: string) => ResourceRef;
  /** A record that does not exist yet — the form that creates one. Its view is the record's.
   *  With `values`, the form starts with them over the model's defaults (`startingValuesOf`). */
  newRef: (values?: AnyRecord) => ResourceRef;
  /** Its list opened to CHOOSE one: a row answers whoever asked (composer's `api.pick`). With
   *  `query`, the list opens on that literal search; with `scope`, it offers only what the
   *  picker may choose (`scopeOfRef`); with `archived`, which records of an archivable entity
   *  it offers (`archivedOfRef`) — a picker over a named list whose scope asks for them. */
  chooserRef: (query?: string, scope?: Expression, archived?: Archived) => ResourceRef;
  /** Its list opened under a cut — «this member's payments». With `name`, the list says whose it
   *  is («Payments · María»). A method, so an `Entity<Invoice>` is still an `Entity`. */
  listRef(cut: Expression<T>, name?: string): ResourceRef;
  /** Its operations by role, and its Commands by name. */
  operations: O;
  /** Its record is read with the caller's draft. */
  drafts: boolean;
  /** Which fields are its description, state, picture… Empty: the convention decides. */
  summary: SummaryFields;
  /** The aggregate it is, as a relation of another model names it. */
  aggregate?: string;
  /** Its model's definition, when it was declared with it (a generated entity always is). */
  meta?: Meta;
  /** Only carries the record type; never read. */
  readonly _record?: T;
};

/**
 * The input that names one record of `entity` to `operation`: its id in the field the operation's
 * `targets` say, beside the rest of `input` — as a list of one when that field holds many
 * (`many`). Without a target for the model, the input as given.
 *
 *     targeted(issues, issues.operations.commands.send, "acme-3", { message: "hola" })
 *       ->  { issue_id: "acme-3", message: "hola" }
 */
export function targeted(
  entity: Pick<Entity, "model">,
  operation: Operation,
  id: string | undefined,
  input: AnyRecord = {},
): AnyRecord {
  const field = operation.targets[entity.model];
  if (field === undefined || id === undefined || id === "") return input;
  return { ...input, [field]: operation.many?.includes(entity.model) ? [id] : id };
}

/**
 * Where the workspace opens an entity — its list, one record, a new one, a chooser —: a composer
 * `ResourceRef`, structurally, since nothing here imports the composer.
 *
 * Context: named as composer names it. `EntityRef` is sincpro_framework's word for something
 * else — a record of any bounded context written as one text (`billing.Invoice:01a1…`), what a
 * payload carries —, and two types of one name cannot both be public.
 */
export type ResourceRef = {
  domain: string;
  kind: string;
  id?: string;
  params?: Readonly<Record<string, string>>;
};

/**
 * The params that say what a reference without an id is for: `new` is the form of a record
 * that does not exist yet, `pick` is the list opened to choose one. Params, because they are
 * what a composer reference carries and survives a reload with.
 */
export const NEW_PARAM = "new";
export const PICK_PARAM = "pick";
/** What was typed where the chooser was asked for: its list opens on that search. */
export const QUERY_PARAM = "q";
/** The list a record was opened from (its `Trail`): «3 / 64» and the arrows to its neighbours. */
export const TRAIL_PARAM = "from";
/** What a new record starts with, as JSON: one param keeps each value's type (a number stays
 *  a number), where a param per field would turn all of them into text. */
export const WITH_PARAM = "with";
/** What a chooser may offer at all, or what a list opened under a cut shows (`listRef`), as
 *  JSON: the cut — its criteria, the keys it excludes, its named list's scope — that the list
 *  it opens ANDs under everything. */
export const SCOPE_PARAM = "scope";
/** Whose a list opened under a cut is (`listRef(cut, name)`): «María» of «Payments · María». */
export const SCOPE_NAME_PARAM = "of";
/** Which records of an archivable entity a chooser offers (`chooserRef(query, scope, archived)`):
 *  the criteria's `archived` — `excluded`, `only`, `included` —, apart from the cut because in a
 *  criteria it is a part of its own, never a condition of the selection. */
export const ARCHIVED_PARAM = "archived";

/**
 * What a new record's reference says it starts with (`newRef(values)`), or nothing.
 *
 * Context: a reference survives a reload and a link, so its params can be anything a person
 * typed in the address bar — a value that is not a JSON object is not a start, never an error.
 */
export function startingValuesOf(ref: Pick<ResourceRef, "params">): AnyRecord {
  const written = ref.params?.[WITH_PARAM];
  if (written === undefined) return {};
  try {
    const read: unknown = JSON.parse(written);
    return read !== null && typeof read === "object" && !Array.isArray(read)
      ? (read as AnyRecord)
      : {};
  } catch {
    return {};
  }
}

/**
 * The cut a chooser's reference carries (`chooserRef(query, scope)`), or nothing.
 *
 * Context: a picker that may offer only some records — the contacts of the chosen customer, the
 * tenants a project is not shared with yet — opened the workspace's chooser on the WHOLE
 * entity, and offered the rest. The cut travels in the reference, so it survives a reload; read
 * from an address bar it is untyped, so it is read the way criteria reads a filter from outside
 * (`readExpression`), and one that does not read is no cut, never an error. It narrows what is
 * OFFERED; the server still decides what may be stored.
 */
export function scopeOfRef(ref: Pick<ResourceRef, "params">): Expression | undefined {
  const written = ref.params?.[SCOPE_PARAM];
  if (written === undefined) return undefined;
  try {
    return readExpression(JSON.parse(written));
  } catch {
    return undefined;
  }
}

/**
 * Which records of an archivable entity a chooser's reference asks for
 * (`chooserRef(query, scope, archived)`), or nothing — the list's own default then.
 *
 * Context: a picker over a named list whose scope asks `archived` — a trash, «every customer» —
 * opened the entity's chooser with the scope's selection alone, and offered the live records
 * only. Read from an address bar it is untyped: a value the engine does not know is none, never
 * an error.
 */
export function archivedOfRef(ref: Pick<ResourceRef, "params">): Archived | undefined {
  const written = ref.params?.[ARCHIVED_PARAM];
  return (ARCHIVED as readonly string[]).includes(written ?? "")
    ? (written as Archived)
    : undefined;
}

/**
 * Whose a list opened under a cut is (`listRef(cut, name)`), or nothing: what its heading, its
 * tab and its breadcrumb say beside the list's name.
 *
 * Context: a cut that travels without a name reads as the whole list — «Payments» showing one
 * member's. The name travels beside the cut, in the reference, so a reload and a link keep it;
 * an empty one is none.
 */
export function scopeNameOf(ref: Pick<ResourceRef, "params">): string | undefined {
  const name = ref.params?.[SCOPE_NAME_PARAM];
  return name === undefined || name === "" ? undefined : name;
}

/** An entity over its operations, its record typed by its `search` (`RecordOf`). */
export function entity<O extends EntityOperations>(
  key: string,
  declared: O & EntityOptions,
): Entity<RecordOf<O>, O> {
  if (!/^[^:\s]+:[^:\s]+$/.test(key))
    throw new Error(`entity key "${key}" is not domain:kind`);
  const [domain = "", kind = ""] = key.split(":");
  const { model, drafts, summary, aggregate, meta, ...operations } = declared;
  return {
    key,
    domain,
    kind,
    model,
    ref: (id) => ({ domain, kind, ...(id === undefined || id === "" ? {} : { id }) }),
    newRef: (values) => ({
      domain,
      kind,
      params: {
        [NEW_PARAM]: "1",
        ...(values === undefined || Object.keys(values).length === 0
          ? {}
          : { [WITH_PARAM]: JSON.stringify(values) }),
      },
    }),
    chooserRef: (query, scope, archived) => ({
      domain,
      kind,
      params: {
        [PICK_PARAM]: "1",
        ...(query === undefined || query.trim() === ""
          ? {}
          : { [QUERY_PARAM]: query.trim() }),
        ...(scope === undefined ? {} : { [SCOPE_PARAM]: JSON.stringify(scope) }),
        ...(archived === undefined ? {} : { [ARCHIVED_PARAM]: archived }),
      },
    }),
    listRef: (cut, name) => ({
      domain,
      kind,
      params: {
        [SCOPE_PARAM]: JSON.stringify(cut),
        ...(name === undefined || name.trim() === "" ? {} : { [SCOPE_NAME_PARAM]: name }),
      },
    }),
    // eslint-disable-next-line no-restricted-syntax -- the caller's own type, with the commands it left out
    operations: { commands: {}, ...operations } as unknown as O,
    drafts: drafts ?? false,
    summary: summary ?? {},
    ...(aggregate === undefined ? {} : { aggregate }),
    ...(meta === undefined ? {} : { meta }),
  };
}
