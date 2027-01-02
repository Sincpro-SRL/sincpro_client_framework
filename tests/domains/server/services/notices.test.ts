/**
 * What changed on the server reaches a screen on one line: each topic's reader told only when
 * the position it holds moved, the line opened again when the topics change, and a refusal left
 * closed.
 */

import assert from "node:assert/strict";

import {
  type ChangeNotice,
  type EventSourceLike,
  noticeHub,
  type NoticeStream,
  serverSentNotices,
} from "@sincpro/client-framework/server";
import { test, vi } from "vitest";

/** A stream that records each line opened, and tells what the test says the server said. */
function recorded() {
  const lines: { topics: readonly string[]; closed: boolean }[] = [];
  let tell: ((notice: ChangeNotice) => void) | undefined;
  const stream: NoticeStream = {
    open(topics, heard) {
      const line = { topics, closed: false };
      lines.push(line);
      tell = heard;
      return () => {
        line.closed = true;
      };
    },
  };
  return { stream, lines, say: (notice: ChangeNotice) => tell?.(notice) };
}

test("one line for every topic of a screen, each reader told only when its position moved", () => {
  vi.useFakeTimers();
  const { stream, lines, say } = recorded();
  const hub = noticeHub(stream);
  const moved: string[] = [];

  const stopTimeline = hub.watch("conversation:shop.Order:1", "e1", (n) =>
    moved.push(n.position),
  );
  hub.watch("inbox:shop:ana", "", (n) => moved.push(`bell ${n.position}`));
  vi.advanceTimersByTime(50);

  assert.deepEqual(
    lines.map((one) => one.topics),
    [["conversation:shop.Order:1", "inbox:shop:ana"]],
  );
  say({ topic: "conversation:shop.Order:1", position: "e1" }); // where it stood: nothing to read
  say({ topic: "conversation:shop.Order:1", position: "e2" });
  say({ topic: "conversation:shop.Order:1", position: "e2" }); // told twice, read once
  say({ topic: "inbox:shop:ana", position: "n1" });
  assert.deepEqual(moved, ["e2", "bell n1"]);

  stopTimeline();
  vi.advanceTimersByTime(50);
  assert.equal(lines[0]!.closed, true);
  assert.deepEqual(lines[1]!.topics, ["inbox:shop:ana"]);
  vi.useRealTimers();
});

test("server-sent notices: the topics in the query string, each notice event parsed, a refusal told", () => {
  const built: { url: string; source: FakeSource }[] = [];
  class FakeSource implements EventSourceLike {
    readyState = 1;
    listeners = new Map<string, (event: { data?: unknown }) => void>();
    closed = false;
    constructor(url: string) {
      built.push({ url, source: this });
    }
    addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
      this.listeners.set(type, listener);
    }
    close() {
      this.closed = true;
    }
  }
  const heard: ChangeNotice[] = [];
  let refused = 0;

  const close = serverSentNotices({ url: "/changes", EventSource: FakeSource }).open(
    ["interaction:sales.Cart:ab:T 1", "inbox:sales:ana"],
    (notice) => heard.push(notice),
    () => (refused += 1),
  );
  const { url, source } = built[0]!;
  source.listeners.get("notice")!({ data: '{"topic": "inbox:sales:ana", "position": "n1"}' });
  source.listeners.get("notice")!({ data: "not json" });
  source.listeners.get("error")!({});
  source.readyState = 2;
  source.listeners.get("error")!({});
  close();

  assert.equal(
    url,
    "/changes?topic=interaction%3Asales.Cart%3Aab%3AT%201&topic=inbox%3Asales%3Aana",
  );
  assert.deepEqual(heard, [{ topic: "inbox:sales:ana", position: "n1" }]);
  assert.equal(refused, 1); // a dropped line reconnects by itself; only a refusal is told
  assert.equal(source.closed, true);
});

test("a line the server refused is opened again after a while, and at once on reconnect", () => {
  vi.useFakeTimers();
  const lines: { refused?: () => void }[] = [];
  const stream: NoticeStream = {
    open(_topics, _heard, refused) {
      lines.push({ refused });
      return () => undefined;
    },
  };
  const hub = noticeHub(stream, { retry: 1000 });
  hub.watch("inbox:shop:ana", "", () => undefined);
  vi.advanceTimersByTime(50);
  assert.equal(lines.length, 1);

  lines[0]!.refused?.(); // the session ended: 401
  vi.advanceTimersByTime(999);
  assert.equal(lines.length, 1);
  vi.advanceTimersByTime(1);
  assert.equal(lines.length, 2, "opened again after the wait");

  lines[1]!.refused?.();
  hub.reconnect(); // the application renewed its session
  assert.equal(lines.length, 3, "opened at once");
  vi.advanceTimersByTime(5000);
  assert.equal(lines.length, 3, "the pending retry was dropped");
  vi.useRealTimers();
});
