import {
  clientCopy,
  keyTextOf,
  WordedError,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { GroupLevel } from "@sincpro/client-framework/domains/listings/domain/list";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  GROUP_COUNT,
  type Measure,
  type Sort,
} from "@sincpro/criteria";

/**
 * Whether an answer to a grouped question holds groups — each with how many records it holds
 * (`count`) and the criteria that opens it, its levels below too.
 *
 * Context: a backend that does not group answers records to the same question (sincpro_framework
 * before 3.37.1, a fake that never learned), and a record read as a group has no `count`: web-ui's
 * table fell over drawing it, and drawing «—» instead would show N empty groups that look valid
 * (web-ui decided so in Sincpro-SRL/sincpro_web_ui#33). So the answer is checked here, once, and
 * a list that got no groups says so in its failed state.
 */
export function areGroups(rows: readonly unknown[]): rows is readonly Bucket[] {
  return rows.every((row) => {
    if (typeof row !== "object" || row === null) return false;
    const bucket = row as Partial<Bucket>;
    return (
      typeof bucket.count === "number" &&
      typeof bucket.criteria === "object" &&
      bucket.criteria !== null &&
      (bucket.groups === undefined || areGroups(bucket.groups))
    );
  });
}

/**
 * Whether the answer to a grouped question of the first level is groups: buckets, and never
 * none over a set that holds records.
 *
 * Context: the groups come with no record beside them (`pagination: { limit: 0 }`), so a backend
 * that does not group answers an empty page — which `areGroups` reads as «no groups». It counts
 * the records it was asked to count, though, and records always make at least one group.
 */
export function isGroupedAnswer(page: {
  rows: readonly unknown[];
  count?: { value: number } | null;
}): boolean {
  return areGroups(page.rows) && !(page.rows.length === 0 && (page.count?.value ?? 0) > 0);
}

/** What a grouped question was answered with when it was not groups: the list's failure. */
export class NotGrouped extends WordedError {
  readonly heading = clientCopy().failure.unexpected;
  /** `entity`: the key of the entity whose search answered no groups. */
  constructor(readonly entity: string) {
    super(clientCopy().list.notGrouped);
    this.name = "NotGrouped";
  }
}

/** Where a page of groups starts: the first, or past the groups already in hand. */
export type GroupPage = { limit: number; offset?: number };

/**
 * The question for ONE level of groups — the first page of it, or the next.
 *
 * `base` is what the groups split: the list's question at the first level, the opened group's
 * own criteria (`bucket.criteria`) below it. Each level is the first level of its own question,
 * so every level pages and counts the same way (sincpro_framework#391): the backend pages only
 * the first level of a grouping and answers `groups_count` for it — asking all the levels at
 * once brought every sub-group of every group, unpaged.
 *
 * No record comes with the groups (`pagination: { limit: 0 }`): a group's rows are read when it
 * is opened. A page of one record, as before, made the backend read one record per group, all
 * of them. `counted` asks the total of records beside the groups — the first level's summary
 * («800 grupos · 2 329 registros»); below it every bucket already says its own `count`.
 *
 *     levelQuestion(listing.question, { field: "state" }, { limit: 80 }, { counted: true })
 *     levelQuestion(bucket.criteria, { field: "month" }, { limit: 80, offset: 80 })
 */
export function levelQuestion<T extends AnyRecord>(
  base: Criteria<T>,
  level: GroupLevel,
  page: GroupPage,
  options: {
    measures?: Readonly<Record<string, Measure>>;
    counted?: boolean;
    /** How the groups come back; only what orders THIS level is asked (see below). */
    order?: readonly Sort<T>[];
  } = {},
): Criteria<T> {
  // What paged, grouped or counted the base means nothing here: a bucket's criteria carries the
  // question that made it (its empty grouping, its page of no rows).
  const { pagination: _page, grouping: _grouping, count: _count, ...own } = base;
  const offset = page.offset ?? 0;
  // A level's groups are ordered by its own field, a figure it adds up or its count: any other
  // name is refused by the server, so another level's sort is not sent with this one.
  const order = (options.order ?? []).filter(
    (one) =>
      one.field === level.field ||
      one.field === GROUP_COUNT ||
      (options.measures !== undefined && one.field in options.measures),
  );
  return {
    ...own,
    count: options.counted === true ? "exact" : "none",
    grouping: {
      group_by: [{ ...level }],
      ...(options.measures === undefined || Object.keys(options.measures).length === 0
        ? {}
        : { measures: { ...options.measures } }),
      ...(order.length === 0 ? {} : { order: order.map((one) => ({ ...one })) }),
      pagination: {
        limit: page.limit,
        ...(offset > 0 ? { strategy: { rows: offset } } : {}),
      },
    },
    pagination: { limit: 0 },
  } as Criteria<T>;
}

/**
 * The question for the rows of a group of the deepest level: its own criteria, a page of rows.
 * Whatever grouped or counted it is left out — the rows of a group are a plain list.
 */
export function rowsQuestion<T extends AnyRecord>(
  bucket: Bucket<T>,
  limit: number,
): Criteria<T> {
  const { grouping: _grouping, pagination: _page, count: _count, ...own } = bucket.criteria;
  return { ...own, count: "none", pagination: { limit } };
}

/**
 * What the next «more» of a level brings: how many groups, or `false` when none are left —
 * web-ui's `morePiles`. `undefined` when nobody counted the level (an older backend): then
 * web-ui offers no foot, as before.
 */
export function nextGroups(
  shown: number,
  count: number | null | undefined,
  pageSize: number,
): number | false | undefined {
  if (count === null || count === undefined) return undefined;
  const left = count - shown;
  return left <= 0 ? false : Math.min(pageSize, left);
}

/** A group's value as the text that keys it — the same `pilesOf` writes in a pile's path. */
export function groupKeyOf(bucket: Pick<Bucket, "value">): string {
  return keyTextOf(bucket.value);
}
