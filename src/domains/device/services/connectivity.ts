import type { Network } from "@sincpro/client-framework/domains/device/domain/network";
import {
  describeFailure,
  loggerAdapter,
} from "@sincpro/client-framework/domains/observability/entrypoints";

export type ConnectivityOptions = {
  /**
   * The application's own proof that there is internet: its server answers. Without it, a network
   * the platform says is reachable is enough.
   *
   *     check: async () => (await fetch(`${server}/health`)).ok
   */
  readonly check?: () => Promise<boolean>;
  /** How long the proof may take, in ms (10 s): one that does not answer in time is no internet. */
  readonly checkLimit?: number;
  /** How long until the proof is asked again while it fails, in ms (30 s). */
  readonly checkAgainAfter?: number;
};

const CHECK_LIMIT = 10_000;
const CHECK_AGAIN_AFTER = 30_000;

/**
 * Whether there is internet, the same on every platform: what it says of its network, and the
 * application's own proof.
 *
 *     const connectivity = new Connectivity(browserNetwork(), {
 *       check: async () => (await fetch(`${server}/health`)).ok,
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
 * 2. It says there is one, or cannot say: the proof decides. One that fails, or does not answer
 *    within `checkLimit`, is no internet, and is asked again after `checkAgainAfter`.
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
  readonly check = (): Promise<boolean> => {
    this.asking ??= this.ask().finally(() => {
      this.asking = undefined;
    });
    return this.asking;
  };

  /**
   * Calls `listener` at each change, with whether there is internet; answers the way to stop. The
   * first to watch has it asked at once.
   */
  readonly watch = (listener: (online: boolean) => void): (() => void) => {
    // Its own function: the same listener may watch twice, and each stops its own.
    const told = (online: boolean) => listener(online);
    this.listeners.add(told);
    if (this.listeners.size === 1) {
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
      online = connected && (await this.isProven());
    } while (this.changedMeanwhile);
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

  private async isProven(): Promise<boolean> {
    const { check, checkLimit = CHECK_LIMIT } = this.options;
    if (check === undefined) return true;
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<false>((resolve) => {
        limit = setTimeout(() => resolve(false), checkLimit);
      });
      return await Promise.race([check(), late]);
    } catch {
      // A proof that fails is the answer: there is no internet.
      return false;
    } finally {
      clearTimeout(limit);
    }
  }

  private askAgainLater(unproven: boolean): void {
    clearTimeout(this.timer);
    if (!unproven || this.listeners.size === 0) return;
    this.timer = setTimeout(
      () => void this.check(),
      this.options.checkAgainAfter ?? CHECK_AGAIN_AFTER,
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
