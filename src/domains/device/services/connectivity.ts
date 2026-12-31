import type { Network } from "@sincpro/client-framework/domains/device/domain/network";
import {
  describeFailure,
  loggerAdapter,
} from "@sincpro/client-framework/domains/observability/entrypoints";

export type ConnectivityOptions = {
  /**
   * Whether the application's server answers: its own proof that there is internet. Without it, a
   * network the platform says is reachable is enough.
   *
   *     serverAnswers: async () => (await fetch(`${server}/health`)).ok
   */
  readonly serverAnswers?: () => Promise<boolean>;
  /** How long it may take to answer, in ms (10 s): later is no internet. */
  readonly answerLimit?: number;
  /** How long until it is asked again while it does not answer, in ms (30 s). */
  readonly askAgainAfter?: number;
};

const ANSWER_LIMIT = 10_000;
const ASK_AGAIN_AFTER = 30_000;

/**
 * Whether there is internet, the same on every platform: what it says of its network, and whether
 * the application's server answers.
 *
 *     const connectivity = new Connectivity(browserNetwork(), {
 *       serverAnswers: async () => (await fetch(`${server}/health`)).ok,
 *     });
 *     const queue = storedQueue({ store, subscriber, ready: () => connectivity.online });
 *     connectivity.watch((online) => void (online && queue.drain()));
 *
 * Context: a phone in a hotel's network and a browser behind a router with no line say they are
 * connected, and nothing leaves. What the application calls internet is that its server answers,
 * so it is asked, with a limit; and asked again while it does not, because no platform tells that
 * a server came back.
 *
 * 1. The platform says there is no network: there is no internet, and nothing is asked.
 * 2. It says there is one, or cannot say: the server decides. One that fails, or does not answer
 *    within `answerLimit`, is no internet, and is asked again after `askAgainAfter`.
 * 3. A change the platform tells while it is being asked is asked again before anything is told.
 * Final: whoever watches is told, once at each change.
 */
export class Connectivity {
  private readonly listeners = new Set<(online: boolean) => void>();
  private last = true;
  private asking: Promise<boolean> | undefined;
  private changedMeanwhile = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private unwatch: (() => void) | undefined;

  constructor(
    private readonly network: Network,
    private readonly options: ConnectivityOptions = {},
  ) {}

  /**
   * The last answer, kept up to date while somebody watches. Until the first one there is taken to
   * be internet: a request says the truth soon enough, and nobody waits for a network that is there.
   */
  get online(): boolean {
    return this.last;
  }

  /** Asks now. Who asks while it is being asked shares that answer. */
  readonly check = (): Promise<boolean> => (this.asking ??= this.ask());

  /**
   * Calls `listener` at each change, with whether there is internet; answers the way to stop. The
   * first to watch has it asked at once.
   */
  readonly watch = (listener: (online: boolean) => void): (() => void) => {
    // Its own function: the same listener may watch twice, and each stops its own.
    const told = (online: boolean) => listener(online);
    this.listeners.add(told);
    if (this.listeners.size === 1) {
      // What is being asked began when nobody was watching: it may have changed since.
      this.changedMeanwhile = true;
      this.unwatch = this.network.watch(() => {
        this.changedMeanwhile = true;
        void this.check();
      });
      void this.check();
    }
    return () => {
      if (!this.listeners.delete(told) || this.listeners.size > 0) return;
      this.unwatch?.();
      this.unwatch = undefined;
      clearTimeout(this.timer);
    };
  };

  private async ask(): Promise<boolean> {
    let connected: boolean;
    let online: boolean;
    do {
      this.changedMeanwhile = false;
      connected = await this.isConnected();
      online = connected && (await this.isAnswered());
    } while (this.changedMeanwhile);
    // From here on who asks, asks again: a change told while the others hear of this one is another.
    this.asking = undefined;
    this.askAgainLater(connected && !online);
    this.tell(online);
    return online;
  }

  private async isConnected(): Promise<boolean> {
    try {
      return (await this.network.read()).connected;
    } catch (error) {
      loggerAdapter.warn("The platform could not say whether there is a network", {
        ...describeFailure(error, "failed"),
      });
      return true;
    }
  }

  private async isAnswered(): Promise<boolean> {
    const { serverAnswers, answerLimit = ANSWER_LIMIT } = this.options;
    if (serverAnswers === undefined) return true;
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<false>((resolve) => {
        limit = setTimeout(() => resolve(false), answerLimit);
      });
      return await Promise.race([serverAnswers(), late]);
    } catch {
      // That it cannot be asked is the answer: there is no internet.
      return false;
    } finally {
      clearTimeout(limit);
    }
  }

  private askAgainLater(unanswered: boolean): void {
    clearTimeout(this.timer);
    if (!unanswered || this.listeners.size === 0) return;
    this.timer = setTimeout(
      () => void this.check(),
      this.options.askAgainAfter ?? ASK_AGAIN_AFTER,
    );
    // It must not keep a process alive that has nothing else to do.
    (this.timer as { unref?: () => void }).unref?.();
  }

  private tell(online: boolean): void {
    if (online === this.last) return;
    this.last = online;
    for (const listener of [...this.listeners]) {
      try {
        listener(online);
      } catch (error) {
        // One that fails does not keep the others from hearing it.
        loggerAdapter.error("A listener of the connection failed", {
          ...describeFailure(error, "failed"),
        });
      }
    }
  }
}
