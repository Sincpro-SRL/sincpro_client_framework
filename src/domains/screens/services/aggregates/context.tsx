"use client";

import type {
  RecordCommands,
  RecordDefinition,
} from "@sincpro/client-framework/domains/records/entrypoints";
import type {
  AggregateDefinitions,
  AggregateReading,
} from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
import type { Aggregates } from "@sincpro/client-framework/domains/screens/services/aggregates/use-aggregates";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import type { AnyRecord } from "@sincpro/criteria";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
} from "react";

/** The aggregates around, or `null` where there are none — inside a screen about one record. */
export const AggregatesContext = createContext<Aggregates | null>(null);

/**
 * What an `<AggregatesProvider>` takes: the aggregates of the screen, as `useAggregates`
 * answers them.
 */
export type AggregatesProviderProps<Definitions extends AggregateDefinitions> = {
  aggregates: Aggregates<Definitions>;
  children?: ReactNode;
};

/**
 * Shares the aggregates of a screen with everything under it, so that a section — the invoice's
 * form, the delivery's card, the save button — is written once and placed anywhere: it asks for
 * its aggregate by what it is, and no screen hands it down.
 *
 *     const aggregates = useAggregates({ sale: {…}, invoice: {…} });
 *     <AggregatesProvider aggregates={aggregates}>
 *       <SaleForm />
 *       <InvoiceForm />          // useAggregate(invoice), and useAggregate(sale) beside it
 *       <SaveEverything />       // useAggregatesContext().save
 *     </AggregatesProvider>
 *
 * It draws nothing. `AggregatesScreen` is this with a heading, a bar of actions and a save.
 */
export function AggregatesProvider<Definitions extends AggregateDefinitions>({
  aggregates,
  children,
}: AggregatesProviderProps<Definitions>) {
  return (
    <AggregatesContext.Provider value={aggregates}>{children}</AggregatesContext.Provider>
  );
}

/** What governs the aggregates around: what is unsaved, the save for all, what the last one left. */
export function useAggregatesContext(): Aggregates {
  const aggregates = useContext(AggregatesContext);
  if (aggregates === null)
    throw new Error("useAggregatesContext is read inside an AggregatesProvider.");
  return aggregates;
}

/**
 * One of the aggregates around, by its definition: its record, its edit, whether it is there.
 *
 *     const open = useAggregate(sale);
 *     if (open.status === "ready") open.record.customer_name;
 *
 * Two of one definition — who buys and who receives — are told apart by the name they were declared
 * with: `useAggregate(contact, "recipient")`. Without it, two are an error, never the first one.
 */
export function useAggregate<T extends object, Commands = RecordCommands>(
  definition: RecordDefinition<T, Commands>,
  name?: string,
): AggregateReading<T, Commands> {
  const { records } = useAggregatesContext();
  const found = aggregateIn(records, definition, name);
  if (found === undefined)
    throw new Error(
      `useAggregate: no "${name ?? definition.key}" among the aggregates around — ` +
        `${Object.entries(records)
          .map(([one, { definition: its }]) => `${one} (${its.key})`)
          .join(", ")}.`,
    );
  return found;
}

/** The aggregate of a definition among several, or `undefined` when none is. */
export function aggregateIn<T extends object, Commands = RecordCommands>(
  records: Aggregates["records"],
  definition: RecordDefinition<T, Commands>,
  name?: string,
): AggregateReading<T, Commands> | undefined {
  const found = Object.entries(records).filter(
    ([one, reading]) => reading.definition.key === definition.key && (name ?? one) === one,
  );
  if (found.length > 1)
    throw new Error(
      `Several aggregates of "${definition.key}": say which one — ` +
        `${found.map(([one]) => `"${one}"`).join(" or ")}.`,
    );
  return found[0]?.[1] as AggregateReading<T, Commands> | undefined;
}

/**
 * A record a block read by itself — each of the N deliveries of a sale — enters the save of the
 * aggregates around while the block is on screen. Where there are none, it saves on its own.
 */
export function useJoinedAggregate<T extends object>(reading: RecordReading<T>): void {
  const aggregates = useContext(AggregatesContext);
  const block = useId();
  const { join, leave } = aggregates ?? {};
  // On every drawing: what a save reads is what is on screen.
  useLayoutEffect(() => join?.(block, reading as RecordReading<AnyRecord>));
  useEffect(() => () => leave?.(block), [leave, block]);
}
