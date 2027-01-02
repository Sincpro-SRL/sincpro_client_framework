"use client";

import {
  type CollectionFrom,
  useCollection,
} from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { Count, CriteriaLike } from "@sincpro/criteria";

/**
 * How many of a collection a criteria holds, counted by WHOEVER HAS THEM: «this member's
 * payments (2)», the number of a smart button. `null` until it answers — and while it fails —,
 * which reads as «—», never as 0.
 *
 *     const pagos = useCount(payments, criteria<Payment>().selection(["member_id", "=", member.id]));
 *     <SmartButton icon={Wallet} label="Pagos" count={pagos?.value} onClick={…} />
 *
 * Context: an application counted «this member's payments» with a hook of its own over a list
 * reference it built by hand. It is a collection read one row at a time: the count is the one sent
 * with every page (a floor, `exact: false`, when whoever counts stopped at its cap), and it follows
 * the context and every write as any list does — a payment saved in a modal moves the number
 * behind it. Never a page fetched to be counted here.
 */
export function useCount<T extends object>(
  from: CollectionFrom<T>,
  criteria?: CriteriaLike<T>,
): Count | null {
  const collection = useCollection(from, { pageSize: 1, tree: false, criteria });
  return collection.status === "failed" ? null : collection.count;
}
