/**
 * An error already in words for a person: its message says what happened and what to do, in the
 * language installed, and `heading` heads it. What tells a failure (`explain`) shows it as it is.
 *
 *     class CashIsClosed extends WordedError {
 *       readonly heading = "The cash register is closed";
 *     }
 *     throw new CashIsClosed("Open it before collecting.");
 *
 * Context: any other error is said by its kind, with the words of `clientCopy`: what a program
 * wrote for a program is never shown to a person.
 */
export abstract class WordedError extends Error {
  abstract readonly heading: string;
}
