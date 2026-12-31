import type {
  ChangeNotice,
  NoticeStream,
} from "@sincpro/client-framework/domains/server/domain/notices";

/** One reader of a topic: the position it holds, and what it does when another is told. */
type Watcher = { held: string; moved: (notice: ChangeNotice) => void };

/** Every topic a screen listens to, on one line. */
export type NoticeHub = {
  /**
   * Tell `moved` when `topic` stands somewhere else than `position` — the one the read answered.
   * Answers what stops it. Watch again with the new position after reading again.
   */
  watch(topic: string, position: string, moved: (notice: ChangeNotice) => void): () => void;
  /** Open the line again now — after the session was renewed, so a line the server refused
   *  is heard again without waiting. */
  reconnect(): void;
};

/**
 * Every topic of a screen — an interaction, a record's conversation, the bell — on one line of
 * `stream`, opened again when the set of topics changes.
 *
 *     const hub = noticeHub(serverSentNotices({ url: "/changes", EventSource }));
 *     const stop = hub.watch(page.topic, page.position, () => readAgain());
 *
 * 1. A watcher holds the position its read answered: a notice of its topic at that position —
 *    the one told when the line opens — says nothing; another position is told once, and held.
 * 2. The set of topics is settled for `settle` ms before the line is opened again, so a screen
 *    that mounts five panels opens one line, not five.
 * 3. A line the server refused (a session that ended, a topic no longer the caller's) is opened
 *    again after `retry` ms, doubled each time it is refused again up to a minute, and at once
 *    on `reconnect()` — what an application calls once it renewed its session. Meanwhile its
 *    readers keep their snapshot, as a read that failed keeps what was shown.
 * Final: with no watcher, no line.
 */
export function noticeHub(
  stream: NoticeStream,
  options: { settle?: number; retry?: number } = {},
): NoticeHub {
  const settle = options.settle ?? 50;
  const first = options.retry ?? 5000;
  let wait = first;
  let retrying: ReturnType<typeof setTimeout> | undefined;
  const watchers = new Map<string, Set<Watcher>>();
  let close: (() => void) | undefined;
  let open = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const told = (notice: ChangeNotice) => {
    wait = first;
    for (const watcher of [...(watchers.get(notice.topic) ?? [])]) {
      if (watcher.held === notice.position) continue;
      watcher.held = notice.position;
      try {
        watcher.moved(notice);
      } catch {
        // A reader that fails never stops the others hearing.
      }
    }
  };

  const reopen = (again = false) => {
    timer = undefined;
    const topics = [...watchers.keys()].sort();
    const wanted = topics.join("\n");
    if (wanted === open && !again) return;
    close?.();
    close = undefined;
    open = wanted;
    if (retrying !== undefined) clearTimeout(retrying);
    retrying = undefined;
    if (topics.length > 0) close = stream.open(topics, told, refused);
  };

  function refused() {
    if (retrying !== undefined) return;
    retrying = setTimeout(() => {
      retrying = undefined;
      reopen(true);
    }, wait);
    wait = Math.min(wait * 2, 60_000);
  }

  const settled = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(reopen, settle);
  };

  return {
    reconnect() {
      wait = first;
      reopen(true);
    },
    watch(topic, position, moved) {
      const watcher: Watcher = { held: position, moved };
      const listening = watchers.get(topic) ?? new Set<Watcher>();
      listening.add(watcher);
      watchers.set(topic, listening);
      settled();
      return () => {
        listening.delete(watcher);
        if (listening.size === 0) watchers.delete(topic);
        settled();
      };
    },
  };
}
