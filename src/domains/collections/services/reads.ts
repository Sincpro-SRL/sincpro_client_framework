import {
  type CollectionDefinition,
  type CollectionQuestion,
  firstLevelOf,
  firstQuestion,
  treeOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import { NotGrouped } from "@sincpro/client-framework/domains/collections/domain/groups";
import {
  criteriaOf,
  type Selection,
  SelectionTooLarge,
  sizeOf,
} from "@sincpro/client-framework/domains/collections/domain/selection";
import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  askOperation,
  isOperation,
  metaOfRows,
  type RowsAnswer,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  askPage,
  pageOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { screensOperations } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type AnyRecord,
  type Criteria,
  type CriteriaLike,
  type Expression,
  fromRows,
  type Meta,
  type Page,
  plain,
  type Source,
} from "@sincpro/criteria";

const isGrouped = (asked: Criteria): boolean => (asked.grouping?.group_by?.length ?? 0) > 0;

type RowsRead = { meta: Meta | undefined; zone: string; source: Source & { meta: Meta } };

/** What rows in hand were last read as: their structure is read off all of them, once. */
const inHand = new WeakMap<readonly unknown[], RowsRead>();

/**
 * The field that tells these rows apart, when nobody described them: the one said, else the first
 * whose values never repeat.
 *
 *     identityIn([{ concept: "Light", amount: 120 }, { concept: "Light", amount: 80 }], "id")  ->  "amount"
 */
function identityIn(rows: readonly AnyRecord[], said: string): string {
  const [first] = rows;
  if (first === undefined || said in first) return said;
  const names = Object.keys(first);
  const isTheirs = (name: string) =>
    new Set(rows.map((row) => row[name])).size === rows.length;
  return names.find(isTheirs) ?? names[0] ?? said;
}

/** What the rows of a page say of their structure, when nobody described it. */
function impliedBy(
  rows: readonly unknown[],
  asked: Criteria,
  { identity }: Pick<CollectionDefinition, "identity">,
): Meta | null {
  if (rows.length === 0 || isGrouped(asked)) return null;
  const records = rows as readonly AnyRecord[];
  return metaOfRows(records, identityIn(records, identity));
}

/** Every row there is, as a source that searches, orders, pages and groups them here. */
function sourceOf(
  rows: readonly unknown[],
  { meta, identity }: Pick<CollectionDefinition, "meta" | "identity">,
): Source & { meta: Meta } {
  const zone = timeZoneNow();
  const read = inHand.get(rows);
  if (read !== undefined && read.meta === meta && read.zone === zone) return read.source;
  const records = rows as readonly AnyRecord[];
  const source = fromRows(records, {
    clock: zone,
    meta: meta ?? metaOfRows(records, identityIn(records, identity)),
  });
  inHand.set(rows, { meta, zone, source });
  return source;
}

async function askedSource(
  source: Source,
  asked: Criteria,
  { key }: Pick<CollectionDefinition, "key">,
  signal: AbortSignal | undefined,
): Promise<Page<unknown>> {
  if (!isGrouped(asked)) return source.read(asked, signal);
  if (source.group === undefined) throw new NotGrouped(key);
  return source.group(asked, signal);
}

const isEvery = <Row>(answer: RowsAnswer<Row>): answer is readonly Row[] =>
  Array.isArray(answer);

/**
 * A page of a collection: of its rows, or of the groups a grouped question makes of them.
 *
 *     const { rows, cursor } = await readCollection(dues, { pagination: { limit: 20 } });
 *
 * Context: the one place that asks whoever has the rows — every row in hand, a source, a use case
 * or a server's operation —, so a list, its groups, its pivot, its counts and a batch ask all four
 * alike.
 */
export async function readCollection<T extends object, Row = T>(
  definition: CollectionDefinition<T>,
  criteria: CriteriaLike<Row>,
  call: UseCaseCall = {},
): Promise<Page<Row>> {
  const asked = plain<AnyRecord>(criteria as CriteriaLike);
  const { rows, source, search, group, key } = definition;
  const meta = call.meta ?? definition.meta ?? null;
  const described = { ...definition, meta: meta ?? undefined } as CollectionDefinition;
  const from = rows === undefined ? source : sourceOf(rows, described);
  if (from !== undefined)
    return (await askedSource(from as Source, asked, definition, call.signal)) as Page<Row>;
  const who = isGrouped(asked) ? (group ?? search) : search;
  if (who === undefined) throw new TypeError(`${key} says nobody who searches it`);
  if (isOperation(who)) return askPage<Row>(who, asked, { ...call, meta });
  const answer: RowsAnswer<unknown> = await who(asked as never, call);
  if (!isEvery(answer)) {
    const known = answer.meta ?? meta ?? impliedBy(answer.rows, asked, definition);
    return pageOf(answer, known) as Page<Row>;
  }
  const whole = sourceOf(answer, described);
  return (await askedSource(whole, asked, definition, call.signal)) as Page<Row>;
}

/** What is known of a collection whose rows are in hand, with nobody to wait for. */
export type InHand<T> = { meta: Meta; page(criteria: Criteria<T>): Page<T> | undefined };

/**
 * The rows a collection was given, answering at once: what a list draws the first time, on a server
 * too. `undefined` when somebody has to be asked.
 */
export function rowsInHand<T extends AnyRecord>(
  definition: CollectionDefinition<T>,
): InHand<T> | undefined {
  const { rows } = definition;
  if (rows === undefined) return undefined;
  const source = sourceOf(rows, definition);
  return {
    meta: source.meta,
    page: (criteria) => {
      const page = source.read(criteria as Criteria);
      return page instanceof Promise ? undefined : (page as Page<T>);
    },
  };
}

/**
 * A collection's first page, read outside what draws it — on the server that renders the screen,
 * in a route's loader. Handed to `useCollection(dues, { ...own, page })`, the screen starts from it
 * and asks nothing on mount.
 *
 *     // the loader, on the server
 *     const page = await readFirstPage(dues, { criteria: ofThePerson }, { operations });
 *     // the screen, rendered there and hydrated in the browser
 *     const collection = useCollection(dues, { criteria: ofThePerson, page });
 *
 * A chooser's cut (`ListScopeProvider`) lives in the screen and is not read here: a collection
 * under one is asked with it by the screen, as a single-page application does.
 */
export function readFirstPage<T extends AnyRecord>(
  definition: CollectionDefinition<T>,
  own: CollectionQuestion<T> = {},
  call: UseCaseCall = {},
): Promise<Page<T>> {
  const { groupBy, tree: says } = definition.opening;
  // One that opens grouped is read flat: its groups hold every level.
  const tree = (groupBy ?? []).length > 0 ? undefined : treeOf(own.tree ?? says);
  const question = firstQuestion(definition, own);
  const asked = tree === undefined ? question : firstLevelOf(question, tree);
  const { operations, params } = call;
  return readCollection<T>(definition, asked, {
    ...call,
    params: { ...params, ...own.params },
    // Traced as the browser's reads are, with the process's context.
    ...(operations === undefined ? {} : { operations: screensOperations(operations) }),
  });
}

/** What an export answers: its rows, or a file with one of them on each line (JSON Lines). */
type Exported =
  readonly unknown[] | string | Blob | { blob(): Promise<Blob>; readonly mediaType: string };

/**
 * Every row of a question, one on each line (JSON Lines): what a spreadsheet, a file or another
 * program is written from.
 *
 *     const lines = await exportCollection(dues, collection.question, { operations });
 *     const csv = csvOf(lines, exportColumnsOf(meta, "es"), "es-BO");
 *
 * Context: a page of a list is not asked again and again to make a file. Whoever has the rows
 * writes them all: a use case answers them, or the file they are in; a server's operation streams
 * them, a million as well as ten.
 */
export async function exportCollection<T extends object>(
  definition: CollectionDefinition<T>,
  criteria: CriteriaLike<T>,
  call: UseCaseCall = {},
): Promise<readonly string[]> {
  const { export: who, key } = definition;
  if (who === undefined) throw new TypeError(`${key} says nobody who exports it`);
  const { pagination: _page, ...asked } = plain<AnyRecord>(criteria as CriteriaLike);
  const answer = isOperation(who)
    ? await askOperation<Exported>(
        who,
        { ...call.params, criteria: asked, format: "jsonl" },
        call,
      )
    : ((await who(asked as never, call)) as Exported);
  if (Array.isArray(answer)) return answer.map((row) => JSON.stringify(row));
  const file = answer as Exclude<Exported, readonly unknown[]>;
  const text =
    typeof file === "string"
      ? file
      : await (file instanceof Blob ? file : await file.blob()).text();
  return text.split("\n").filter((line) => line.trim() !== "");
}

/**
 * The keys of the chosen rows — what a command run once per record needs, what a many2many
 * stores —, never more than `limit`.
 *
 *     await keysOf(invoices, chosen(["F-1", "F-7"]), { identity: "number", limit: 200 })
 *       ->  ["F-1", "F-7"]
 *     await keysOf(invoices, allMatching(ofSincpro, 37), { identity: "id", limit: 200, operations })
 *       ->  the 37 keys, read as one page of references
 *
 * Context: «all that match» is a question, and its rows may be millions: they are read only when
 * someone needs their keys, as references (the identity alone, `specification`), one page of
 * `limit + 1`. Past the ceiling it refuses (`SelectionTooLarge`) instead of answering a part:
 * running a command on 200 of 5 000 chosen, with nothing said, is worse than running none.
 *
 * 1. A size already known past the ceiling is refused before anything is read.
 * 2. Keys are in hand: they are the answer.
 * 3. Else one page of references for exactly the chosen rows (`criteriaOf`), one more than the
 *    ceiling — the one more says the ceiling was passed.
 * Final: the keys, in the order they were answered.
 */
export async function keysOf<T extends object>(
  definition: CollectionDefinition<T>,
  selection: Selection<T>,
  { identity, limit, ...call }: UseCaseCall & { identity: string; limit: number },
): Promise<readonly string[]> {
  const size = sizeOf(selection);
  if (size !== null && size > limit) throw new SelectionTooLarge(limit, size);
  if (selection.by === "keys") return selection.keys;
  const question = criteriaOf(selection, identity) as Expression | undefined;
  const page = await readCollection<T, AnyRecord>(
    definition,
    {
      ...(question === undefined ? {} : { selection: question }),
      pagination: { limit: limit + 1 },
      specification: { [identity]: {} },
    },
    call,
  );
  if (page.rows.length > limit) throw new SelectionTooLarge(limit, page.count?.value ?? null);
  return page.rows.map((row) => String(row[identity]));
}
