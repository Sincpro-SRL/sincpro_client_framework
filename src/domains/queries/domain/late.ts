import { TransportError } from "@sincpro/client-framework/domains/server/entrypoints";

/**
 * The refusals of what was said over a state that had already moved.
 *
 * Context: a 409 is many things — somebody wrote first, a receipt used twice, a step not allowed
 * there —, and only the first is answered with «nothing was overwritten, this is how it is now».
 * The server says it by its reason, or the state did, read again: whoever asked knows which
 * version it was sent with, and the error does not.
 */
const late = new WeakSet<object>();

/** Says of a failure that somebody else wrote first. */
export function markLate(error: unknown): void {
  if (typeof error === "object" && error !== null) late.add(error);
}

/** Whether somebody else wrote first (`markLate`). */
export function isLate(error: unknown): boolean {
  return typeof error === "object" && error !== null && late.has(error);
}

/** Whether a refusal is the server's «another write came first», `hasMoved` when the state read
 *  after it is another than the one it was sent with. */
export function saysLate(error: unknown, hasMoved: boolean): boolean {
  return (
    error instanceof TransportError &&
    error.status === 409 &&
    (hasMoved || error.problem?.reason === "ENTRY_CONFLICT")
  );
}
