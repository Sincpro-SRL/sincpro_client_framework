import type { JsonValue } from "@sincpro/client-framework/domains/common/domain/serialization";
import type {
  FileSharing,
  SharedFile,
} from "@sincpro/client-framework/domains/device/domain/files";
import type {
  Network,
  NetworkReading,
} from "@sincpro/client-framework/domains/device/domain/network";
import type {
  UserNotice,
  UserNotifier,
} from "@sincpro/client-framework/domains/device/domain/notices";
import type { PreferenceStore } from "@sincpro/client-framework/domains/device/domain/preferences";

/**
 * A device held in memory: what a test gives a use case in place of a browser's or a phone's, and
 * reads back.
 *
 *     const notifier = memoryNotifier();
 *     paymentsBoundedContext.addDependency("notifier", notifier);
 *     await paymentsBoundedContext.execute(new CommandCollectDue("due-1"));
 *     notifier.notices;      →  [{ title: "Due collected", variant: "success" }]
 */
export type MemoryNetwork = Network & {
  /** The platform says something else, and tells it. */
  change(reading: NetworkReading): void;
};

export function memoryNetwork(reading: NetworkReading = { connected: true }): MemoryNetwork {
  let now = reading;
  const listeners = new Set<() => void>();
  return {
    read: () => now,
    watch(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    change(next) {
      now = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

export type MemoryNotifier = UserNotifier & {
  /** What the person has in front: of the same key, the last one, in the place of the first. */
  readonly notices: readonly UserNotice[];
};

export function memoryNotifier(): MemoryNotifier {
  const notices: UserNotice[] = [];
  return {
    notices,
    notify(notice) {
      const at =
        notice.key === undefined ? -1 : notices.findIndex((one) => one.key === notice.key);
      if (at < 0) notices.push(notice);
      else notices[at] = notice;
    },
  };
}

export type MemoryPreferences = PreferenceStore & {
  /** What is kept, by owner and then by name. */
  readonly kept: ReadonlyMap<string, ReadonlyMap<string, JsonValue>>;
};

export function memoryPreferences(): MemoryPreferences {
  const kept = new Map<string, Map<string, JsonValue>>();
  return {
    kept,
    read: (owner) => Object.fromEntries(kept.get(owner) ?? []),
    write(owner, name, value) {
      const own = kept.get(owner) ?? new Map<string, JsonValue>();
      kept.set(owner, own);
      if (value === undefined) own.delete(name);
      else own.set(name, value);
    },
  };
}

export type MemoryFileSharing = FileSharing & {
  /** The files given, in order. */
  readonly shared: readonly SharedFile[];
};

export function memoryFileSharing(): MemoryFileSharing {
  const shared: SharedFile[] = [];
  return {
    shared,
    async share(file) {
      shared.push(file);
    },
  };
}
