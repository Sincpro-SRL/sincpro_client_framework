import assert from "node:assert/strict";

import {
  type ConversationMessage,
  pendingOf,
  reacted,
  refreshed,
  withOlder,
  withoutEchoes,
} from "@sincpro/client-framework/conversations";
import { test } from "vitest";

/**
 * Context: the rules of a record's conversation that have no screen — reading again without
 * losing the older pages, an older page put in front once, the history without the facts that
 * are messages, the message drawn before the server answers, a reaction counted. The screen is
 * story 99.
 */

const m = (id: string, body = id): ConversationMessage => ({
  id,
  author: "Ana",
  at: "2026-12-08T10:00:00Z",
  body,
});

test("read again, the newest page replaces its messages and the older pages loaded stay in front", () => {
  const shown = [m("1"), m("2"), m("3"), m("4")];
  /* The server's newest page now starts at 3, with 4 edited and a new 5. */
  const page = [m("3"), m("4", "editado"), m("5")];
  assert.deepEqual(
    refreshed(shown, page).map((one) => `${one.id}:${one.body}`),
    ["1:1", "2:2", "3:3", "4:editado", "5:5"],
  );
  /* A page that shares nothing with what was shown is the conversation now. */
  assert.deepEqual(
    refreshed(shown, [m("9")]).map((one) => one.id),
    ["9"],
  );
  assert.deepEqual(refreshed(shown, []), []);
});

test("an older page goes in front, each message once", () => {
  assert.deepEqual(
    withOlder([m("3"), m("4")], [m("1"), m("2"), m("3")]).map((one) => one.id),
    ["1", "2", "3", "4"],
  );
});

test("the history leaves out the facts that are the conversation's messages", () => {
  const events = [{ id: "e1" }, { id: "msg-7" }, { id: "e2" }];
  assert.deepEqual(withoutEchoes(events, [m("msg-7")]), [{ id: "e1" }, { id: "e2" }]);
  assert.deepEqual(withoutEchoes(events, undefined), events);
  assert.equal(withoutEchoes(undefined, [m("msg-7")]), undefined);
});

test("a message is drawn the moment it is sent: the viewer's, pending, its files uploading", () => {
  const file = new File(["%PDF"], "comprobante.pdf", { type: "application/pdf" });
  const pending = pendingOf(
    {
      text: "Adjunto el comprobante",
      format: "plain",
      files: [file],
      internal: false,
      blocks: [],
    },
    { key: "sending-1", author: "Ana Ruiz", at: new Date(2026, 11, 8) },
  );
  assert.equal(pending.status, "pending");
  assert.equal(pending.mine, true);
  assert.equal(pending.author, "Ana Ruiz");
  assert.deepEqual(
    pending.files?.map((one) => [one.name, one.status]),
    [["comprobante.pdf", "uploading"]],
  );
  assert.equal(pending.blocks, undefined);
});

test("the viewer's emoji is given, counted with the others, and taken back", () => {
  const given = reacted([{ emoji: "👍", count: 2 }], "👍");
  assert.deepEqual(given, [{ emoji: "👍", count: 3, mine: true }]);
  assert.deepEqual(reacted(given, "👍"), [{ emoji: "👍", count: 2, mine: false }]);
  assert.deepEqual(reacted(undefined, "🔥"), [{ emoji: "🔥", count: 1, mine: true }]);
  assert.deepEqual(reacted([{ emoji: "🔥", count: 1, mine: true }], "🔥"), []);
});
