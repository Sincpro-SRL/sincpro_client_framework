import {
  changeNamesOf,
  type Rehearsal,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { canRehearse } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { clientCopy, nameHeldBy } from "@sincpro/client-framework/domains/fields/entrypoints";
import type { RecordDefinition } from "@sincpro/client-framework/domains/records/domain/definition";
import {
  type CommandOfRecord,
  moveRecord,
  type OnRecord,
  type RecordCall,
  type RecordMove,
  rehearseMove,
  rehearseOnRecord,
  runOnRecord,
} from "@sincpro/client-framework/domains/records/services/asking";
import {
  CommandRuns,
  readAfter,
} from "@sincpro/client-framework/domains/server/entrypoints/internal";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/** The record a command is run on: the one a session holds, as it is now. */
export type RecordNow = {
  definition: RecordDefinition<AnyRecord>;
  /** Its key; `""` while it is not stored. */
  id: string;
  /** As it was read last; `null` while it is being read. */
  record: AnyRecord | null;
  meta: Meta | null;
  locale: string | undefined;
  /** Something is typed over it. */
  isTyped: boolean;
  /** Who carries a server's operations, and who is told of a write. */
  call: RecordCall;
};

/** What a button presses. */
export type RecordGesture = {
  /** What it is followed by (`runs`). */
  key: string;
  run: (asked?: AnyRecord) => Promise<unknown>;
  rehearse: (asked?: AnyRecord) => Promise<Rehearsal | undefined>;
  reset: () => void;
};

/**
 * Runs what is done to the record of a session: its commands, each by its name, and what takes it
 * away or brings it back.
 *
 * 1. Each is run on the record as it is when it is pressed, never as it was when its button was
 *    drawn.
 * 2. While the record is not stored there is none to run it on, and it is refused.
 * 3. Done or refused, the record is read again, once: by itself when it is told that it changed
 *    (`catchUp`); from here when nobody tells it, or when something is typed over it — which stays.
 *
 * No React here: `useRecord` draws how each one stands (`runs`).
 */
export class RecordCommandRunner {
  readonly runs = new CommandRuns();

  constructor(
    private readonly now: () => RecordNow,
    private readonly readAgain: () => void,
  ) {}

  private stored(what: string): OnRecord {
    const { definition, id, record } = this.now();
    if (id === "")
      throw new TypeError(
        `${definition.name ?? definition.key} is not stored yet: there is none to ${what}`,
      );
    return { id, record: record ?? undefined };
  }

  private changing<Answer>(write: () => Promise<Answer>): Promise<Answer> {
    const { definition, call } = this.now();
    return readAfter(write, {
      changes: call.changes,
      names: changeNamesOf(definition),
      again: (isTold) => {
        if (!isTold || this.now().isTyped) this.readAgain();
      },
    });
  }

  private commandOf(name: string): CommandOfRecord {
    const { commands, name: kind, key } = this.now().definition;
    const command = commands[name];
    if (command === undefined) throw new TypeError(`${kind ?? key} has no command "${name}"`);
    return command;
  }

  /** One of its commands. */
  named(name: string): RecordGesture {
    // Apart from what moves it: a command may be called `remove`.
    const key = `commands/${name}`;
    const about = (asked: AnyRecord) => ({ id: this.now().id, asked });
    return {
      key,
      run: (asked = {}) =>
        this.runs.run(key, about(asked), (idempotencyKey) => {
          const { definition, call } = this.now();
          const own = { ...call, idempotencyKey };
          const on = this.stored(name);
          return this.changing(() =>
            runOnRecord(definition, this.commandOf(name), on, asked, own),
          );
        }),
      rehearse: (asked = {}) =>
        this.runs.rehearse(key, about(asked), (idempotencyKey) => {
          const { definition, call } = this.now();
          const own = { ...call, idempotencyKey };
          const on = this.stored(name);
          return rehearseOnRecord(definition, this.commandOf(name), on, asked, own);
        }),
      reset: () => this.runs.reset(key),
    };
  }

  /** What takes it away, or brings it back. */
  move(move: RecordMove): RecordGesture {
    const about = () => {
      const { id, record } = this.now();
      return { id, version: record?.["version"] };
    };
    return {
      key: move,
      run: () =>
        this.runs.run(move, about(), async (idempotencyKey) => {
          const { definition, call } = this.now();
          const on = this.stored(move);
          const write = () => moveRecord(definition, move, on, { ...call, idempotencyKey });
          // One that is gone is not read again: there is nothing to read.
          await (move === "remove" ? write() : this.changing(write));
          return null;
        }),
      rehearse: () =>
        this.runs.rehearse(move, about(), async (idempotencyKey) => {
          const { definition, call, record, meta, locale } = this.now();
          const on = this.stored(move);
          if (move !== "remove" || canRehearse(definition.remove))
            return rehearseMove(definition, move, on, { ...call, idempotencyKey });
          // Who deletes it does not say what would go: the person is told which record it is.
          const name = nameHeldBy(meta, record ?? {}, locale);
          return { text: clientCopy().record.deletes(name), data: {} };
        }),
      reset: () => this.runs.reset(move),
    };
  }
}
