import {
  type AnyRecord,
  type Criteria,
  fromRows,
  type Meta,
  type Page,
} from "@sincpro/criteria";
import { answer, DEFAULT_LIMIT } from "@sincpro/criteria/engine";

/** Where a page goes on in rows walked as they were given: after so many of them. */
const PLACE = /^at:(\d+)$/;

/** What is brought of each row, whose identity always travels; of a reference, its name too. */
function broughtOf(specification: Criteria["specification"], { identity, display }: Meta) {
  if (specification === undefined) return undefined;
  const isReference = Object.keys(specification).length === 0;
  return {
    [identity]: {},
    ...(isReference && display ? { [display]: {} } : {}),
    ...specification,
  };
}

/**
 * Rows in hand as a source: in the order they were given, until somebody says another — the question,
 * the collection they are of, or their structure (`defaultOrder`).
 *
 * Context: with no order asked, the engine orders by the identity, the newest first, as a table is
 * read. Whoever hands rows over has them in the order they want: the lines of an accounting entry were
 * drawn upside down. Nothing is sorted for it, which a million rows in no order of their key notice.
 */
export function fromGivenRows<T extends object>(
  rows: readonly T[],
  { meta, clock }: { meta: Meta; clock: string },
): ReturnType<typeof fromRows<T>> {
  const source = fromRows(rows, { meta, clock });
  if (meta.default_order !== "" || meta.identity === "") return source;
  // With nothing that tells one from another the engine has nothing to order by, and leaves them as
  // they are.
  const unordered: Meta = { ...meta, identity: "" };

  const asGiven = (asked: Criteria): Page<AnyRecord> => {
    const { limit = DEFAULT_LIMIT, strategy } = asked.pagination ?? {};
    const token = strategy !== undefined && "token" in strategy ? strategy.token : null;
    const isResumed = strategy === undefined || "token" in strategy;
    const skipped = strategy !== undefined && "rows" in strategy ? strategy.rows : 0;
    const from = token === null ? skipped : Number(PLACE.exec(token)?.[1]);
    const question = {
      ...asked,
      specification: broughtOf(asked.specification, meta),
      // One more than asked says whether it goes on, though nobody counts them.
      pagination: { limit: limit + 1, strategy: { rows: from } },
    };
    const page = answer(rows as readonly AnyRecord[], question as Criteria, unordered, clock);
    const goesOn = limit > 0 && page.rows.length > limit;
    return {
      ...page,
      meta,
      rows: page.rows.slice(0, limit),
      cursor: goesOn && isResumed ? `at:${from + limit}` : null,
    };
  };

  return {
    ...source,
    read: (criteria) => {
      const asked = criteria as Criteria;
      const strategy = asked.pagination?.strategy;
      const token = strategy !== undefined && "token" in strategy ? strategy.token : null;
      const isOrdered = (asked.order ?? []).length > 0;
      const isGrouped = (asked.grouping?.group_by ?? []).length > 0;
      // A place of another order is the engine's to refuse, as it does any other.
      const isElsewhere = token !== null && !PLACE.test(token);
      if (isOrdered || isGrouped || isElsewhere) return source.read(criteria);
      return asGiven(asked) as Page<T>;
    },
  };
}
