import type { RetryKeys } from "@sincpro/client-framework/domains/server/entrypoints";

/**
 * What tells one gesture of a person from another: the options a use case and a method of a client
 * take (`boundedContext.execute(command, gesture)`, `paymentsClient.due.charge(input, gesture)`).
 */
export type Gesture = { readonly idempotencyKey: string };

/**
 * `run` as one gesture: with one idempotency key, the same until it answers or what it is `given`
 * changes.
 *
 *     asGesture(keys, { due_id: "c-7" }, charge)   ->  charge({ idempotencyKey: "k1" })   fails
 *     asGesture(keys, { due_id: "c-7" }, charge)   ->  charge({ idempotencyKey: "k1" })   answers
 *     asGesture(keys, { due_id: "c-7" }, charge)   ->  charge({ idempotencyKey: "k2" })
 *
 * Context: a payment of three dues that failed in the second one is pressed again. A key of its
 * own each time would pay the first one twice; with the same, the server answers what it already
 * did — whether nobody heard the answer, or a step after it was refused.
 */
export async function asGesture<Answer>(
  keys: RetryKeys,
  given: unknown,
  run: (gesture: Gesture) => Promise<Answer> | Answer,
): Promise<Answer> {
  const answer = await run({ idempotencyKey: keys.keyFor(given) });
  // Only an answer ends it: what failed may have done part of it.
  keys.settle(null);
  return answer;
}
