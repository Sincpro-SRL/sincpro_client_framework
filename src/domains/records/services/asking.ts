import {
  askOperation,
  type Draft,
  isOperation,
  type One,
  type Operation,
  recordOf,
  type RowsAnswer,
  targeted,
  type UseCaseCall,
  withTargetsOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  askPage,
  pageOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import type {
  RecordCommands,
  RecordDefinition,
  RecordEdit,
  RecordPreview,
  Rehearsal,
} from "@sincpro/client-framework/domains/records/domain/definition";
import type { Preview } from "@sincpro/client-framework/domains/records/domain/preview";
import type { ChangeFeed } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord, Criteria, Page } from "@sincpro/criteria";

/**
 * What a form asks of its record and writes of it, whoever answers: a use case of the application or
 * an operation of a server's contract.
 *
 * Context: the one place that knows the words of sincpro_framework's `Edit` — the version it started
 * from, the action, what changed —. A session, a list and a batch speak of a record being read,
 * stored, kept as a draft; a function of the application is handed just that.
 */

/** How a record is asked and written: who carries a server's operations, and who is told when a
 *  use case of the application stored it — a server's operation is told of by whoever carries it. */
export type RecordCall = UseCaseCall & { readonly changes?: ChangeFeed | undefined };

/** There is none with that key. */
export class RecordNotFound extends Error {
  static readonly failureKind = "not_found";

  constructor(
    readonly record: string,
    readonly id: string,
  ) {
    super(`${record} ${id} is not there`);
    this.name = "RecordNotFound";
  }
}

/** What a record is asked that nobody was said to answer: a mistake of who defined it. */
export function notAnswered(
  { name, key }: Pick<RecordDefinition, "name" | "key">,
  role: string,
) {
  return new TypeError(`${name ?? key} says nobody who answers its \`${role}\``);
}

/** The version the caller saw, as sincpro_framework checks it before writing. */
function seen({ version }: Readonly<AnyRecord>): AnyRecord {
  return typeof version === "number" ? { origin_version: version } : {};
}

/** A write of the application's own, told of when it is over: failed too, it may have been done. */
async function told<Answer>(
  { name, key }: Pick<RecordDefinition, "name" | "key">,
  id: string,
  { changes }: RecordCall,
  write: () => Answer | Promise<Answer>,
): Promise<Answer> {
  try {
    return await write();
  } finally {
    if (name !== undefined)
      changes?.announce({
        operation: key,
        entities: [name],
        keys: id === "" ? {} : { [name]: [id] },
      });
  }
}

type EditAction = "save_draft" | "save" | "discard";

function editOf(operation: Operation, action: EditAction, edit: RecordEdit): AnyRecord {
  const { id, original, form, values, changed, draft } = edit;
  const version = draft?.version ?? 0;
  const body = { id, values, changed, version, ...seen(original), action };
  return withTargetsOf(operation, form, body);
}

/** The record of a key, with the caller's draft of it. */
export async function readRecord<T extends object>(
  definition: RecordDefinition<T>,
  id: string,
  call: UseCaseCall = {},
): Promise<One<T>> {
  const { get, drafts, name } = definition;
  if (get === undefined) throw notAnswered(definition, "get");
  const meta = call.meta ?? definition.meta ?? null;
  if (isOperation(get)) {
    const asked = { ...call.params, ...(drafts === true ? { draft: true } : {}) };
    const answer = await askOperation<unknown>(get, targeted(name, get, id, asked), call);
    return recordOf<T>(answer, meta, get.identity);
  }
  const record = await get(id, call);
  if (record === null || record === undefined)
    throw new RecordNotFound(name ?? definition.key, id);
  const draft = typeof drafts === "object" ? await drafts.read(id, call) : null;
  return { record, meta, dropped: [], draft };
}

/** Stores what changed of a record: its edit answers, or refuses. */
export async function saveRecord<T extends object>(
  definition: RecordDefinition<T>,
  edit: RecordEdit<NoInfer<T>>,
  call: RecordCall = {},
): Promise<unknown> {
  const { save } = definition;
  if (save === undefined) throw notAnswered(definition, "save");
  if (isOperation(save)) return askOperation<unknown>(save, editOf(save, "save", edit), call);
  return told(definition, edit.id, call, () => save(edit as never, call));
}

/** Stores a new record with these values. */
export async function createRecord(
  definition: RecordDefinition,
  values: AnyRecord,
  call: RecordCall = {},
): Promise<unknown> {
  const { create } = definition;
  if (create === undefined) throw notAnswered(definition, "create");
  if (isOperation(create)) return askOperation<unknown>(create, values, call);
  return told(definition, "", call, () => create(values as never, call));
}

/** What a change makes of the rest, while a person types. */
export async function previewRecord(
  definition: RecordDefinition,
  asked: RecordPreview,
  call: UseCaseCall = {},
): Promise<Preview> {
  const { preview } = definition;
  if (preview === undefined) throw notAnswered(definition, "preview");
  if (!isOperation(preview)) return preview(asked as never, call);
  const { id, form, values, changed } = asked;
  return askOperation<Preview>(
    preview,
    withTargetsOf(preview, form, { id, values, changed }),
    call,
  );
}

/** Whether a person's edit is kept between visits. An operation that saves a record keeps its draft
 *  too: it is sincpro_framework's `Edit`. */
export function keepsDrafts({ save, drafts }: RecordDefinition): boolean {
  return typeof drafts === "object" || isOperation(save);
}

/** Stores what is typed, unsaved: the draft it became. */
export async function saveDraft(
  { save, drafts }: RecordDefinition,
  edit: RecordEdit,
  call: UseCaseCall = {},
): Promise<Draft | null> {
  if (typeof drafts === "object") return drafts.save(edit as never, call);
  if (!isOperation(save)) return null;
  const { draft } = await askOperation<{ draft?: Draft | null }>(
    save,
    editOf(save, "save_draft", edit),
    call,
  );
  return draft ?? null;
}

/** Lets a draft go. */
export async function discardDraft(
  { save, drafts }: RecordDefinition,
  edit: RecordEdit,
  call: UseCaseCall = {},
): Promise<void> {
  if (typeof drafts === "object") await drafts.discard(edit as never, call);
  else if (isOperation(save)) await askOperation(save, editOf(save, "discard", edit), call);
}

const isEvery = <Row>(answer: RowsAnswer<Row>): answer is readonly Row[] =>
  Array.isArray(answer);

/** What happened to a record: its events, a page of them. */
export async function readHistory<Event extends object = AnyRecord>(
  definition: RecordDefinition,
  id: string,
  asked: Criteria,
  call: UseCaseCall = {},
): Promise<Page<Event>> {
  const { history, name } = definition;
  if (history === undefined) throw notAnswered(definition, "history");
  const meta = call.meta ?? null;
  if (isOperation(history))
    return askPage<Event>(history, asked, { ...call, meta }, targeted(name, history, id));
  const answer = await history(id, asked, call);
  const page = isEvery(answer) ? { rows: [...answer] } : answer;
  return pageOf(page, meta) as Page<Event>;
}

/** The record something is done with: its key, and itself when it is in hand. */
export type OnRecord = { readonly id: string; readonly record?: object | undefined };

/**
 * The input of an operation done with one record: its key, and what else it names of it.
 *
 * Throws for one that acts on something else, when nothing says on which: sent, it would be refused
 * for a field the person never saw.
 */
function inputOf(
  { key, name }: RecordDefinition,
  operation: Operation,
  { id, record = {} }: OnRecord,
  asked: AnyRecord,
): AnyRecord {
  const input = withTargetsOf(operation, record, targeted(name, operation, id, asked));
  const targets = Object.entries(operation.targets);
  if (id !== "" && targets.length > 0 && targets.every(([, field]) => !(field in input)))
    throw new TypeError(
      `${operation.identity} acts on ${targets.map(([one]) => one).join(" and ")}: ` +
        `neither ${name ?? key} nor what it was asked with says which one`,
    );
  return input;
}

async function inHand(
  definition: RecordDefinition,
  { id, record }: OnRecord,
  call: UseCaseCall,
): Promise<object> {
  return record ?? (await readRecord(definition, id, call)).record;
}

/** One of a record's commands, or any use case that takes a record. */
export type CommandOfRecord = RecordCommands[string];

/** Runs a command on one record. A use case of the application is handed the record itself: one
 *  that is not in hand is read first. */
export async function runOnRecord<Answer>(
  definition: RecordDefinition,
  command: CommandOfRecord,
  on: OnRecord,
  asked: AnyRecord = {},
  call: RecordCall = {},
): Promise<Answer> {
  if (isOperation(command))
    return askOperation<Answer>(command, inputOf(definition, command, on, asked), call);
  const record = await inHand(definition, on, call);
  const run = () => command(record as never, asked as never, call) as Promise<Answer>;
  return told(definition, on.id, call, run);
}

/** What a command would do, in the server's words, with nothing done. Only an operation that
 *  declares it says so. */
export async function rehearseOnRecord(
  definition: RecordDefinition,
  command: CommandOfRecord,
  on: OnRecord,
  asked: AnyRecord = {},
  call: UseCaseCall = {},
): Promise<Rehearsal> {
  if (!isOperation(command) || command.dryRunnable !== true)
    throw new TypeError(
      `${isOperation(command) ? command.identity : definition.key} does not declare dry-run support`,
    );
  const input = { ...inputOf(definition, command, on, asked), dry_run: true };
  return askOperation<Rehearsal>(command, input, call);
}

/** What takes a record off the screen, or brings it back. */
export type RecordMove = "remove" | "archive" | "restore";

/** What an operation that moves a record is sent: its key, and the version that was seen. */
function moveOf(definition: RecordDefinition, operation: Operation, on: OnRecord) {
  return inputOf(definition, operation, on, seen((on.record ?? {}) as AnyRecord));
}

/** Removes a record, archives it, or restores it. */
export async function moveRecord(
  definition: RecordDefinition,
  move: RecordMove,
  on: OnRecord,
  call: RecordCall = {},
): Promise<unknown> {
  const answering = definition[move];
  if (answering === undefined) throw notAnswered(definition, move);
  if (isOperation(answering))
    return askOperation<unknown>(answering, moveOf(definition, answering, on), call);
  const record = await inHand(definition, on, call);
  return told(definition, on.id, call, () => answering(record as never, call));
}

/** What moving it would do, in the server's words. */
export async function rehearseMove(
  definition: RecordDefinition,
  move: RecordMove,
  on: OnRecord,
  call: UseCaseCall = {},
): Promise<Rehearsal> {
  const answering = definition[move];
  if (!isOperation(answering)) throw notAnswered(definition, `${move}, rehearsed`);
  const input = { ...moveOf(definition, answering, on), dry_run: true };
  return askOperation<Rehearsal>(answering, input, call);
}
