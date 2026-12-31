"use client";

import {
  amountTextOf,
  dayTextOf,
  instantTextOf,
  numberTextOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useMemo } from "react";

/** What a value a screen holds reads as — each `null` when there is nothing to read. */
export type ValueTexts = {
  number: (value: unknown) => string | null;
  day: (value: unknown) => string | null;
  instant: (value: unknown) => string | null;
  /** A money (`{ amount, currency }`), or a bare amount in the business's currency. */
  money: (value: unknown) => string | null;
};

/**
 * The texts of `numberTextOf`, `dayTextOf`, `instantTextOf` and `amountTextOf`, in the
 * provider's locale and on the zone it installed — for what a screen of its own holds outside a
 * model: a total it added up, a balance a use case answered.
 *
 *     const text = useTextOf();
 *     <Stat label="Saldo" value={text.money(balance) ?? "—"} />   // { amount, currency }, or 1150.5
 */
export function useTextOf(): ValueTexts {
  const { locale } = useGlobalContext();
  return useMemo(
    () => ({
      number: (value) => numberTextOf(value, locale),
      day: (value) => dayTextOf(value, locale),
      instant: (value) => instantTextOf(value, locale),
      money: (value) => amountTextOf(value, locale),
    }),
    [locale],
  );
}
