/**
 * What changed on the server, told without its data — sincpro_framework's `ChangeNotice` — and
 * the port that carries it.
 *
 *     { topic: "conversation:shop.Order:0192…", position: "0193…" }
 *
 * Context: a client keeps a snapshot it read — an interaction's envelope, a record's timeline,
 * an inbox — and the server tells when it moved: one topic, and where it stands now. The read
 * answered the topic (`topic`) and the position it read at (an interaction's `version`, a
 * timeline's `position`); a notice whose position is another says «read again», through the same
 * operation, with the caller's rights. Nothing of the data travels: a notice never shows what a
 * read would refuse. Not a `Change` (`ChangeFeed`): that is a write this process made, heard by
 * its own readers; a notice is a write anyone made, anywhere, told by the server.
 */
export type ChangeNotice = {
  /** What changed: `interaction:<context>.<Class>:<mark>:<id>`, `conversation:<context>.<Entity>:<id>`,
   *  `inbox:<context>:<user>`, or a read of the project's. */
  readonly topic: string;
  /** Where it stands now — compared with the one held, never ordered; empty for one that is
   *  gone. */
  readonly position: string;
};

/**
 * How notices reach this client: one line to the server for a set of topics, each notice told
 * as it arrives. A platform gives it — `serverSentNotices` over the browser's `EventSource`, or a
 * polyfill on a phone.
 *
 *     const close = stream.open(["inbox:shop:ana"], (notice) => …, (refused) => …);
 *     close();
 *
 * Context: one line per set, never per topic — a screen and its panels share one
 * (`noticeHub`). `refused` is told when the server answered the line with a refusal (a topic the
 * caller may not hear, a session that ended): it is not opened again by itself.
 */
export type NoticeStream = {
  open(
    topics: readonly string[],
    heard: (notice: ChangeNotice) => void,
    refused?: () => void,
  ): () => void;
};
