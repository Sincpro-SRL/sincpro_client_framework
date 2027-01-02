import type { Rehearsal } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type ChangeFeed,
  touches,
} from "@sincpro/client-framework/domains/server/domain/changes";
import {
  type RetryKeys,
  retryKeys,
} from "@sincpro/client-framework/domains/server/services/retry";

/** How one command stands. */
export type CommandProgress<Answer = unknown> = {
  /** One is on its way: its button is off, because a payment sent twice is two payments. */
  isRunning: boolean;
  /** What the last one answered: it stays while another is on its way, until that one ends or
   *  `reset`. */
  answer: Answer | undefined;
  /** Why the last one was refused, until another starts or `reset`. */
  error: unknown;
  /** What its last dry run said it would do, until `reset`. */
  rehearsal: Rehearsal | null;
};

/** One nobody has pressed. */
export const AT_REST: CommandProgress = {
  isRunning: false,
  answer: undefined,
  error: null,
  rehearsal: null,
};

/** How each one stands, by its name; one that is not here is `AT_REST`. */
type Standing = ReadonlyMap<string, CommandProgress>;

/**
 * What is done to one thing — a record, the chosen ones of a collection —, each command followed by
 * its name: one on its way turns its own button off, and no other.
 *
 * Once sent, the same gesture keeps its key until somebody answers: a retry after a dropped request
 * is the same payment, never a second one (`retryKeys`).
 */
export class CommandRuns {
  private standing: Standing = new Map();
  private readonly gestures = new Map<string, RetryKeys>();
  private readonly listeners = new Set<() => void>();

  readonly snapshot = (): Standing => this.standing;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private put(name: string, change: Partial<CommandProgress>): void {
    const own = this.standing.get(name) ?? AT_REST;
    this.standing = new Map(this.standing).set(name, { ...own, ...change });
    for (const listener of [...this.listeners]) listener();
  }

  private async send<Answer>(
    name: string,
    gesture: RetryKeys,
    about: unknown,
    ask: (idempotencyKey: string) => Promise<Answer>,
    /** What it leaves: what it answered, or nothing when it was refused. */
    left: (answer: Answer | undefined) => Partial<CommandProgress>,
  ): Promise<Answer | undefined> {
    this.put(name, { isRunning: true, error: null, rehearsal: null });
    try {
      const answer = await ask(gesture.keyFor(about));
      gesture.settle(null);
      this.put(name, { isRunning: false, ...left(answer) });
      return answer;
    } catch (error) {
      gesture.settle(error);
      this.put(name, { isRunning: false, ...left(undefined), error });
      return undefined;
    }
  }

  /** Does it, under one key per gesture: what `about` says is what makes it the same one. Answers
   *  what it answered, or `undefined` when it was refused. */
  run<Answer>(
    name: string,
    about: unknown,
    write: (idempotencyKey: string) => Promise<Answer>,
  ): Promise<Answer | undefined> {
    const gesture = this.gestures.get(name) ?? retryKeys();
    this.gestures.set(name, gesture);
    return this.send(name, gesture, about, write, (answer) => ({ answer }));
  }

  /** Asks what it would do. Nothing is touched, so each dry run has a key of its own. */
  rehearse(
    name: string,
    about: unknown,
    ask: (idempotencyKey: string) => Promise<Rehearsal>,
  ): Promise<Rehearsal | undefined> {
    return this.send(name, retryKeys(), about, ask, (rehearsal) => ({
      rehearsal: rehearsal ?? null,
    }));
  }

  /** Lets go of what it answered, of why it was refused and of what it said it would do. */
  reset(name: string): void {
    if (this.standing.has(name))
      this.put(name, { answer: undefined, error: null, rehearsal: null });
  }
}

/**
 * Does a write, and says whether the news of it reached whoever follows `names`: what shows the thing
 * written reads it again by itself when it did, and has to be told when it did not.
 *
 * Refused too, it may have been done: it is said the same.
 */
export async function readAfter<Answer>(
  write: () => Promise<Answer>,
  {
    changes,
    names,
    again,
  }: {
    changes: ChangeFeed | undefined;
    names: readonly string[];
    again: (isTold: boolean) => void;
  },
): Promise<Answer> {
  let isTold = false;
  const stop = changes?.follow((change) => {
    if (names.some((name) => touches(change, name))) isTold = true;
  });
  try {
    return await write();
  } finally {
    stop?.();
    again(isTold);
  }
}
