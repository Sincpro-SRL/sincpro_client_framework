import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import { metaOfRows } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { fromGivenRows } from "@sincpro/client-framework/domains/sources/adapters/given";
import type {
  DescribedRows,
  LoadedSource,
} from "@sincpro/client-framework/domains/sources/domain/source";
import type { AnyRecord, Awaitable } from "@sincpro/criteria";

type Answering<T extends object> = {
  zone: string;
  of: readonly T[];
  source: ReturnType<typeof fromGivenRows<T>>;
};

/**
 * Rows brought once, when somebody first asks: a file, another company's answer, or rows made of
 * others. From then on every question — a page, its groups, a pivot — is answered here.
 *
 *     const rates = fromLoader(async () => readRates(await bank.ratesOfToday()));
 *
 *     // another structure, made of two that are somewhere else
 *     const margins = fromLoader(
 *       async () => {
 *         const costs = new Map((await readEveryRow(products)).map(({ sku, cost }) => [sku, cost]));
 *         const sold = await readEveryRow(sales);
 *         return sold.map((sale) => ({ ...sale, margin: sale.amount - (costs.get(sale.sku) ?? 0) }));
 *       },
 *       { meta: marginMeta },
 *     );
 *     const marginsOfTheYear = defineCollection({ meta: marginMeta, source: margins });
 *
 * Context: joining, deriving and folding are ordinary code over arrays, so there is no language of
 * transformations to learn here: what comes out is a source, and a source is asked as any other.
 * They are answered in the order they were brought, until somebody asks for another. Loaded once for
 * everybody who asks at the same time; what failed is loaded again the next time.
 * `forget()` lets the rows go, for what changed where they come from.
 */
export function fromLoader<T extends object = AnyRecord>(
  load: () => Awaitable<readonly T[]>,
  { meta, identity }: DescribedRows<T> = {},
): LoadedSource<T> {
  let loading: Promise<readonly T[]> | undefined;
  let answering: Answering<T> | undefined;

  const rows = () => {
    const going = (loading ??= Promise.resolve().then(load));
    going.catch(() => {
      if (loading === going) loading = undefined;
    });
    return going;
  };
  /** They are read on the clock in use, and their structure only once. */
  const answered = async (signal: AbortSignal | undefined) => {
    const of = await rows();
    // Nobody waits for it any more: a question over a million rows is not worked out for nobody.
    signal?.throwIfAborted();
    const zone = timeZoneNow();
    if (answering?.of !== of || answering.zone !== zone) {
      const known = answering?.of === of ? answering.source.meta : undefined;
      const described = typeof meta === "function" ? (known ?? meta(of)) : meta;
      const source = fromGivenRows(of, {
        clock: zone,
        meta: described ?? known ?? metaOfRows(of, identity),
      });
      answering = { zone, of, source };
    }
    return answering.source;
  };
  return {
    rows,
    forget: () => {
      loading = undefined;
      answering = undefined;
    },
    read: async (criteria, signal) => (await answered(signal)).read(criteria, signal),
    group: async (criteria, signal) => (await answered(signal)).group!(criteria, signal),
    pivot: async (criteria, axes, signal) =>
      (await answered(signal)).pivot!(criteria, axes, signal),
  };
}
