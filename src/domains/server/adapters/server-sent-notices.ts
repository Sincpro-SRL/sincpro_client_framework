import type {
  ChangeNotice,
  NoticeStream,
} from "@sincpro/client-framework/domains/server/domain/notices";

/** What this adapter uses of an `EventSource`: the browser's, or a polyfill's. */
export type EventSourceLike = {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  close(): void;
};

/** How an `EventSource` is built: `globalThis.EventSource` on the web, a polyfill on a phone. */
export type EventSourceConstructor = new (
  url: string,
  init?: { withCredentials?: boolean },
) => EventSourceLike;

export type ServerSentOptions = {
  /** Where the server streams its changes: `https://api.acme.bo/changes` (sincpro_framework's
   *  `GET /changes`, `changes_path`). */
  url: string;
  /** The platform's `EventSource`. */
  EventSource: EventSourceConstructor;
  /** Send the session's cookies to another origin. */
  withCredentials?: boolean;
};

/** `EventSource.CLOSED`: the server refused the line and it will not be opened again. */
const CLOSED = 2;

/**
 * `NoticeStream` over Server-Sent Events: `GET <url>?topic=…&topic=…`, each `notice` event one
 * `ChangeNotice`.
 *
 *     serverSentNotices({ url: "/changes", EventSource: globalThis.EventSource })
 *
 * Context: `EventSource` reconnects by itself when the server ends a stream (every five minutes,
 * so each topic is authorized again) or the network drops; it stops for good when the server
 * answers a refusal — 401, 404 — and that is `refused`. The platform's constructor is given, so
 * this runs where no `EventSource` is global.
 */
export function serverSentNotices(options: ServerSentOptions): NoticeStream {
  return {
    open(topics, heard, refused) {
      const query = topics.map((topic) => `topic=${encodeURIComponent(topic)}`).join("&");
      const separator = options.url.includes("?") ? "&" : "?";
      const source = new options.EventSource(`${options.url}${separator}${query}`, {
        withCredentials: options.withCredentials === true,
      });
      source.addEventListener("notice", (event) => {
        if (typeof event.data !== "string") return;
        try {
          const told = JSON.parse(event.data) as Partial<ChangeNotice>;
          if (typeof told.topic === "string")
            heard({ topic: told.topic, position: String(told.position ?? "") });
        } catch {
          // A line that is not a notice says nothing.
        }
      });
      source.addEventListener("error", () => {
        if (source.readyState === CLOSED) refused?.();
      });
      return () => source.close();
    },
  };
}
