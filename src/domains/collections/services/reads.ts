import {
  type Asking,
  askingOf,
  type CollectionDefinition,
  type CollectionQuestion,
  firstLevelOf,
  firstQuestion,
  questionOf,
  treeOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  isGroupedAnswer,
  NotGrouped,
} from "@sincpro/client-framework/domains/collections/domain/groups";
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
  fromGivenRows,
  isLoaded,
} from "@sincpro/client-framework/domains/sources/entrypoints/internal";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  type CriteriaLike,
  type Expression,
  matching,
  type Meta,
  type Page,
  type Source,
} from "@sincpro/criteria";

const isGrouped = (asked: Criteria): boolean => (asked.grouping?.group_by?.length ?? 0) > 0;

type RowsRead = { meta: Meta | undefined; zone: string; source: Source & { meta: Meta } };

/** What rows in hand were last read as: their structure is read off all of them, once. */
const inHand = new WeakMap<readonly unknown[], RowsRead>();

/** What the rows of a page say of their structure, when nobody described it. */
function impliedBy(
  rows: readonly unknown[],
  asked: Criteria,
  { identity }: Pick<CollectionDefinition, "identity">,
): Meta | null {
  if (rows.length === 0 || isGrouped(asked)) return null;
  return metaOfRows(rows as readonly AnyRecord[], identity);
}

/** Every row there is, as a source that searches, orders, pages and groups them here. They are in the
 *  order they were given until somebody says another. */
function sourceOf(
  rows: readonly unknown[],
  { meta, identity }: Pick<CollectionDefinition, "meta" | "identity">,
): Source & { meta: Meta } {
  const zone = timeZoneNow();
  const read = inHand.get(rows);
  if (read !== undefined && read.meta === meta && read.zone === zone) return read.source;
  const records = rows as readonly AnyRecord[];
  const source = fromGivenRows(records, {
    clock: zone,
    meta: meta ?? metaOfRows(records, identity),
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
 * Asks whoever has the rows, and the question as it is written: what the collection always asks is not
 * put in it (`readCollection` does).
 *
 * Context: the one place that asks them — every row in hand, a source, a use case or a server's
 * operation —, so a list, its groups, its pivot, its counts and a batch ask all four alike. By itself
 * it is for naming a record by its key: a due says whose it is, when that customer is no longer among
 * the active ones too.
 */
export async function askCollection<T extends object, Row = T>(
  definition: CollectionDefinition<T>,
  asked: Criteria,
  call: UseCaseCall = {},
): Promise<Page<Row>> {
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

/**
 * A page of a collection: of its rows, or of the groups a grouped question makes of them, under what
 * it always asks.
 *
 *     const { rows, cursor } = await readCollection(dues, { pagination: { limit: 20 } });
 */
export async function readCollection<T extends object, Row = T>(
  definition: CollectionDefinition<T>,
  criteria: Asking<NoInfer<Row>>,
  call: UseCaseCall = {},
): Promise<Page<Row>> {
  const asked = questionOf(definition, askingOf(criteria as Asking<AnyRecord>));
  return askCollection<T, Row>(definition, asked, call);
}

/**
 * The groups a question makes of a collection, each with what was worked out of it. Asked with nobody
 * drawing: a report, a script, a test. On a screen, `useGroups` and `usePivot`.
 *
 *     const byMonth = await readGroups(
 *       sales,
 *       criteria<Sale>().groupBy(["sold_on", "month"]).measures({ sold: measure.sum("amount") }),
 *     );
 *     byMonth.rows[0]?.measures   // { sold: 4160 }
 *
 * Whoever answers records to it does not group, and it says so (`NotGrouped`).
 */
export async function readGroups<T extends object>(
  definition: CollectionDefinition<T>,
  criteria: CriteriaLike<T>,
  call: UseCaseCall = {},
): Promise<Page<Bucket<T>>> {
  const page = await readCollection<T, Bucket<T>>(definition, criteria as never, call);
  if (!isGroupedAnswer(page)) throw new NotGrouped(definition.key);
  return page;
}

/** What is known of a collection whose rows are in hand, with nobody to wait for. */
export type InHand<T> = { meta: Meta; page(criteria: Criteria<T>): Page<T> | undefined };

/**
 * The rows a collection was given, answering at once: what a list draws the first time, on a server
 * too. `undefined` when somebody has to be asked.
 */
export function rowsInHand<T extends object>(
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
export function readFirstPage<T extends object>(
  definition: CollectionDefinition<T>,
  own: CollectionQuestion<T> = {},
  call: UseCaseCall = {},
): Promise<Page<T>> {
  const { groupBy, tree: says } = definition.opening;
  const said = own.tree === undefined ? says : treeOf<T>(own.tree);
  // One that opens grouped is read flat: its groups hold every level.
  const tree = groupBy.length > 0 ? undefined : said;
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

/**
 * The ones of a collection that match what was typed — «andres» —, each whole: its structure's literal
 * search and its short page (`matching`), among the ones it always asks for.
 *
 *     const { rows } = await readMatching(customers, "andres", { meta, operations });
 *
 * Context: it is what a control that keeps its own list asks: the sheet of a phone, the hits of a
 * search box. A choice on screen is `useLookup`'s. What is chosen may hang from anywhere, so a tree is
 * looked for at every level; one that searches nothing finds nothing for a text.
 *
 * What is searched in them is their structure's to say. One that nobody said comes with their first
 * answer, which is asked for before the text.
 */
export async function readMatching<T extends object>(
  definition: CollectionDefinition<T>,
  text: string,
  call: UseCaseCall = {},
): Promise<Page<T>> {
  const said = call.meta ?? definition.meta ?? rowsInHand(definition)?.meta;
  const first =
    said === undefined && text !== ""
      ? await readFirstPage(definition, { pageSize: 1, tree: false }, call)
      : undefined;
  const meta = said ?? first?.meta;
  const { specification: _reference, ...criteria } = matching<T>(meta, text);
  return readFirstPage(
    definition,
    { criteria, tree: false },
    { ...call, meta: meta ?? null },
  );
}

/** A collection has more rows than whoever wants them all said it takes: nothing of it is answered,
 *  for a part of them, made into something else, is wrong and says nothing. */
export class TooManyRows extends Error {
  static readonly failureKind = "invalid";
  readonly reason = "TOO_MANY_ROWS";

  constructor(
    readonly collection: string,
    readonly limit: number,
  ) {
    super(`${collection} has more than ${limit} rows`);
    this.name = "TooManyRows";
  }
}

/** How many rows a server is asked at a time, and how many anybody brings when nobody says. */
const ROWS_PER_PAGE = 1000;
const EVERY_ROW = 1_000_000;

/**
 * Every row of a collection, whoever has them: what another structure is made of.
 *
 *     const sold = await readEveryRow(sales);
 *     const late = await readEveryRow(dues, { criteria: ofLastYear, limit: 50_000, operations });
 *
 * Context: a page is for a screen, and joining two collections, or folding one into another, needs the
 * rows. The ones somebody has in hand are handed over as they are; a server is walked page by page.
 * Never more than `limit`, and never a part: past it, it throws `TooManyRows`.
 */
export async function readEveryRow<T extends object>(
  definition: CollectionDefinition<T>,
  {
    criteria,
    limit = EVERY_ROW,
    ...call
  }: UseCaseCall & { criteria?: Asking<T> | undefined; limit?: number } = {},
): Promise<readonly T[]> {
  const { rows, source, search, key, opening } = definition;
  const isWhole = criteria === undefined && opening.criteria === undefined;
  const held =
    rows ?? (source !== undefined && isLoaded(source) ? await source.rows() : undefined);
  if (isWhole && held !== undefined) {
    if (held.length > limit) throw new TooManyRows(key, limit);
    return held;
  }
  const asked = firstQuestion(definition, {
    criteria,
    pageSize: isOperation(search) ? Math.min(ROWS_PER_PAGE, limit + 1) : limit + 1,
  });
  const pages: T[][] = [];
  let count = 0;
  let token: string | null = null;
  do {
    const after = token === null ? {} : { strategy: { token } };
    const page: Page<T> = await readCollection<T>(
      definition,
      { ...asked, count: "none", pagination: { ...asked.pagination, ...after } },
      call,
    );
    pages.push(page.rows);
    count += page.rows.length;
    token = page.cursor;
    if (count > limit) throw new TooManyRows(key, limit);
  } while (token !== null);
  return pages.flat();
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
  criteria: Asking<T>,
  call: UseCaseCall = {},
): Promise<readonly string[]> {
  const { export: who, key } = definition;
  if (who === undefined) throw new TypeError(`${key} says nobody who exports it`);
  const { pagination: _page, ...asked } = questionOf(
    definition,
    askingOf(criteria as Asking<AnyRecord>),
  );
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
