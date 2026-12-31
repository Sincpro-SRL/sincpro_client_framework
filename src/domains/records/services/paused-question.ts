/**
 * A question asked of the server once a person stops typing — the last one, and no other.
 *
 * Context: a newer one takes its place, whether it was waiting or already travelling, and so does
 * `cancel()`: an answer about values that are not on screen any more must never land on them. One
 * that fails is one not answered, never an error out of a timer.
 */
export class PausedQuestion {
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private asking: AbortController | undefined;

  /** `pause`: how long typing has to stop before it is asked, in milliseconds. */
  constructor(private readonly pause: number) {}

  ask<Answer>(
    question: (signal: AbortSignal) => Promise<Answer>,
    land: (answer: Answer) => void,
  ): void {
    this.cancel();
    this.waiting = setTimeout(() => {
      const asking = new AbortController();
      this.asking = asking;
      question(asking.signal).then(
        (answer) => {
          if (!asking.signal.aborted) land(answer);
        },
        () => undefined,
      );
    }, this.pause);
  }

  cancel(): void {
    clearTimeout(this.waiting);
    this.asking?.abort();
    this.asking = undefined;
  }
}
