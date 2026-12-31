import { Decimal } from "@sincpro/client-framework/domains/common/domain/decimal";
import { Money } from "@sincpro/client-framework/domains/common/domain/money";

/** Only the explicitly chosen operands of a comparison. A list total belongs to
 * the server. Missing values do not rank, and currencies never mix. */
export function operandOf(value: unknown) {
  const money = Money.isMoney(value) ? value : null;
  const raw = money ? money.amount : value;
  if (!(raw instanceof Decimal) && typeof raw !== "string" && typeof raw !== "number")
    return null;
  try {
    return { amount: Decimal.of(raw), currency: money?.currency };
  } catch {
    return null;
  }
}

/**
 * How far an amount is from another, in amount and as a share of it; `null` when either is no
 * number or they are in two currencies.
 */
export function differenceOf(value: unknown, base: unknown) {
  const left = operandOf(value),
    right = operandOf(base);
  if (!left || !right || left.currency !== right.currency) return null;
  const change = left.amount.minus(right.amount);
  return {
    change,
    currency: left.currency,
    percent: right.amount.isZero
      ? null
      : change
          .times(100)
          .dividedBy(right.amount.isNegative ? right.amount.negated() : right.amount, 2),
  };
}

/**
 * What several amounts say together — their total, their mean, their ends, whether they differ
 * —, each a decimal of its own; the ones with no value are left out. `null` when one is no
 * number or they are in two currencies.
 */
export function comparisonOf(values: readonly unknown[], decimals = 2) {
  const amounts: Decimal[] = [];
  let currency: string | undefined;
  for (const value of values) {
    if (value == null) continue;
    const next = operandOf(value);
    if (!next || (amounts.length > 0 && currency !== next.currency)) return null;
    currency = next.currency;
    amounts.push(next.amount);
  }
  if (!amounts.length) return null;
  amounts.sort((one, other) => one.compare(other));
  const count = amounts.length;
  const min = amounts[0]!,
    max = amounts[count - 1]!;
  const sum = amounts.reduce((total, amount) => total.plus(amount));
  const middle = Math.floor(count / 2);
  const median =
    count % 2
      ? amounts[middle]!
      : amounts[middle - 1]!.plus(amounts[middle]!).dividedBy(2, decimals);
  const distinct = amounts.filter(
    (value, index) => index === 0 || !value.equals(amounts[index - 1]!),
  ).length;
  return {
    currency,
    count,
    distinct,
    min,
    max,
    sum,
    avg: sum.dividedBy(count, decimals),
    median,
    range: max.minus(min),
    rank(value: unknown, order: "min" | "max") {
      const target = operandOf(value);
      if (
        !target ||
        target.currency !== currency ||
        !amounts.some((amount) => amount.equals(target.amount))
      )
        return null;
      return (
        1 +
        amounts.filter(
          (amount) => amount.compare(target.amount) === (order === "min" ? -1 : 1),
        ).length
      );
    },
  };
}

/** Weights are non-negative, unitless quantities supplied by the application. */
export function weightedAverageOf(
  pairs: readonly { value: unknown; weight: unknown }[],
  decimals = 2,
) {
  let total = new Decimal(0);
  let weights = new Decimal(0);
  let currency: string | undefined;
  for (const pair of pairs) {
    const value = operandOf(pair.value);
    const weight = operandOf(pair.weight);
    if (!value || !weight || weight.currency !== undefined || weight.amount.isNegative)
      return null;
    if (weight.amount.isZero) continue;
    if (!weights.isZero && currency !== value.currency) return null;
    currency = value.currency;
    total = total.plus(value.amount.times(weight.amount));
    weights = weights.plus(weight.amount);
  }
  return weights.isZero ? null : { amount: total.dividedBy(weights, decimals), currency };
}
