import {
  type JsonValue,
  valuesOf,
} from "@sincpro/client-framework/domains/common/domain/serialization";
import type {
  KeptPreferences,
  Preference,
  PreferenceStore,
} from "@sincpro/client-framework/domains/device/domain/preferences";
import {
  describeFailure,
  loggerAdapter,
} from "@sincpro/client-framework/domains/observability/entrypoints";

/** One thing chosen: `undefined`, taken back; and whether the device has it. */
type Choice = { readonly value: JsonValue | undefined; isKept: boolean };

/**
 * What a person chose on this device, the same on every platform: read once, answered at once.
 *
 *     const preferences = new Preferences(browserPreferences());
 *     await preferences.load(person.id);
 *     preferences.get(colorScheme);                  →  "system", until they choose
 *     await preferences.set(colorScheme, "dark");
 *     useSyncExternalStore(preferences.watch, () => preferences.get(colorScheme));
 *
 * Context: a screen that asked the device for each preference as it is drawn would show the
 * initial one first and jump to the chosen one. So everything a person chose is read when they
 * are known, and from then on it is in hand.
 *
 * - Two people who share a device never see each other's: loading another person's takes the
 *   first one's away at once.
 * - A kept one that is not one any more is its initial value, said once in the log.
 * - A device that cannot read them does not keep an application from starting: each is its
 *   initial value, and the log says why.
 * - What was chosen is written in the order it was chosen, and what the device has not kept yet is
 *   over what it answers.
 */
export class Preferences {
  private owner: string | undefined;
  private kept = new Map<string, JsonValue>();
  /** What was chosen and the device may answer without: over what it says. */
  private ahead = new Map<string, Choice>();
  private loads = 0;
  private isReading = false;
  private lastWrite: Promise<void> = Promise.resolve();
  private readonly seen = new WeakMap<object, { kept: JsonValue; value: unknown }>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly store: PreferenceStore) {}

  /** Reads what `owner` chose. Until it ends, and before it, each preference is its initial value. */
  async load(owner: string): Promise<void> {
    const load = ++this.loads;
    this.isReading = true;
    if (owner !== this.owner) {
      this.owner = owner;
      this.ahead = new Map();
      this.replace(new Map());
    }
    let read: KeptPreferences | undefined;
    try {
      read = await this.store.read(owner);
    } catch (error) {
      loggerAdapter.warn("This device could not read what a person chose", {
        ...describeFailure(error, "failed"),
      });
    }
    // Somebody else came in while it was being read.
    if (load !== this.loads) return;
    this.isReading = false;
    if (read === undefined) return;
    const kept = new Map(Object.entries(read));
    for (const [name, { value, isKept }] of this.ahead) {
      if (value === undefined) kept.delete(name);
      else kept.set(name, value);
      // The device has it: the next time, it answers it.
      if (isKept) this.ahead.delete(name);
    }
    this.replace(kept);
  }

  /** What was chosen, or its initial value. The same object until it changes. */
  get<Value>(preference: Preference<Value>): Value {
    const kept = this.kept.get(preference.name);
    if (kept === undefined) return preference.initial;
    const seen = this.seen.get(preference);
    if (seen !== undefined && seen.kept === kept) return seen.value as Value;
    const value = this.read(preference, kept);
    this.seen.set(preference, { kept, value });
    return value;
  }

  /**
   * Chooses `value`: whoever watches hears it at once, and the device keeps it. One that the
   * device refuses to keep — a private window, no room left — is still chosen until the
   * application closes, and fails, so whoever asked may say so.
   */
  async set<Value>(preference: Preference<Value>, value: Value): Promise<void> {
    await this.write(preference.name, valuesOf(value));
  }

  /** Takes back what was chosen: it is its initial value again. */
  async clear<Value>(preference: Preference<Value>): Promise<void> {
    await this.write(preference.name, undefined);
  }

  /** Calls `listener` whenever one changes; answers the way to stop. */
  readonly watch = (listener: () => void): (() => void) => {
    // Its own function: the same listener may watch twice, and each stops its own.
    const told = () => listener();
    this.listeners.add(told);
    return () => void this.listeners.delete(told);
  };

  private async write(name: string, value: JsonValue | undefined): Promise<void> {
    const owner = this.owner;
    if (owner === undefined)
      throw new TypeError(
        `${name} is chosen by somebody: load(owner) says who, before anything is chosen`,
      );
    const { ahead } = this;
    const choice: Choice = { value, isKept: false };
    ahead.set(name, choice);
    // In its turn, taken before anybody hears: one that failed keeps none of the next from it.
    const written = this.lastWrite.then(() => this.store.write(owner, name, value));
    this.lastWrite = written.then(
      () => {
        choice.isKept = true;
        // What is being read now may have been asked before it was written.
        if (!this.isReading && ahead.get(name) === choice) ahead.delete(name);
      },
      () => {},
    );
    const kept = new Map(this.kept);
    if (value === undefined) kept.delete(name);
    else kept.set(name, value);
    this.replace(kept);
    await written;
  }

  private read<Value>(preference: Preference<Value>, kept: JsonValue): Value {
    let value: Value | undefined;
    try {
      value = preference.read(kept);
    } catch {
      value = undefined;
    }
    if (value !== undefined) return value;
    loggerAdapter.warn("A kept preference is not one any more: its initial value is used", {
      preference: preference.name,
    });
    return preference.initial;
  }

  private replace(kept: Map<string, JsonValue>): void {
    this.kept = kept;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        // One that fails keeps neither the others from hearing it nor the device from keeping it.
        loggerAdapter.error("A listener of the preferences failed", {
          ...describeFailure(error, "failed"),
        });
      }
    }
  }
}
