"use client";

import type {
  Entity,
  EntityOperations,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { ListDefinition } from "@sincpro/client-framework/domains/listings/entrypoints";
import { useListing } from "@sincpro/client-framework/domains/screens/services/use-listing";
import type { AnyRecord, Count, Criteria } from "@sincpro/criteria";

/**
 * How many records of an entity a criteria holds, counted by the SERVER: «this member's
 * payments (2)», the number of a smart button. `null` until it answers — and while it fails —,
 * which web-ui's `SmartButton` reads as «—», never as 0.
 *
 *     const pagos = useCount(payments, { selection: { field: "member_id", value: member.id } });
 *     <SmartButton icon={Wallet} label="Pagos" count={pagos?.value} onClick={…} />
 *
 * Context: an application counted «this member's payments» with a hook of its own over a list
 * reference it built by hand. It is a listing of one row: the count is the one the server sends
 * with every page (a floor, `exact: false`, when it stopped counting at its cap), and it follows
 * the context and every write to the entity as any list does — a payment saved in a modal moves
 * the number behind it. Never a page fetched to be counted here.
 */
export function useCount<
  T extends AnyRecord,
  Operations extends EntityOperations = EntityOperations,
>(given: Entity<T, Operations> | ListDefinition<T>, criteria?: Criteria<T>): Count | null {
  const listing = useListing(given, {
    pageSize: 1,
    // How many there are, not how many hang from none.
    tree: false,
    criteria,
  });
  return listing.status === "failed" ? null : listing.count;
}
