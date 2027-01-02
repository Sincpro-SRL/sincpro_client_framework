import {
  operation,
  type OperationTransport,
  TransportError,
} from "@sincpro/client-framework";
import type { NoticeHub } from "@sincpro/client-framework/server";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * A `PaymentReview` as sincpro_framework runs it (`docs/application_components/interactions.md`):
 * one state for everybody, a version each write names, the writes its status allows, and a notice
 * when it moved. Only the far end is fake; the session and the hook are the real ones.
 */
export type RevisionState = { status: "open" | "approved" | "refused"; notes: string[] };

const member = (name: string, query = false) =>
  operation<AnyRecord, unknown>({
    identity: `treasury.PaymentReview.${name}`,
    role: "command",
    query,
    entities: [],
    targets: {},
  } as never);

export const revisionInteraction = {
  start: member("start"),
  read: member("read", true),
  add_note: member("add_note"),
  approve: member("approve"),
  refuse: member("refuse"),
  heartbeat: member("heartbeat"),
  presence: member("presence", true),
};

const TRANSITIONS: Readonly<Record<RevisionState["status"], readonly string[]>> = {
  open: ["add_note", "approve", "refuse"],
  approved: [],
  refused: [],
};

const conflict = (route: string, reason: string, detail: string) =>
  new TransportError(route, 409, {
    kind: "conflict",
    reason,
    detail,
    next_step: "read_again",
    retryable: false,
    errors: [],
    extensions: {},
  } as never);

export function servidorDeRevision() {
  const topic = "interaction:treasury.PaymentReview:PAY-7";
  let version = 0;
  let state: RevisionState = { status: "open", notes: [] };
  const here = new Map<string, AnyRecord>();
  const watchers = new Set<{ position: string; moved: () => void }>();

  const answer = (id: unknown, result: unknown = null) => ({
    id,
    version,
    topic,
    state: structuredClone(state),
    allowed: TRANSITIONS[state.status],
    result,
  });
  const store = (next: RevisionState) => {
    state = next;
    version += 1;
    queueMicrotask(() => {
      for (const one of [...watchers]) {
        if (one.position !== String(version)) one.moved();
      }
    });
  };

  /** The door of one person: what the backend reads from the session. `deaf` hears no notice. */
  const doorOf = (user: string) => {
    const operations: OperationTransport = {
      async call<T>(called: { identity: string }, input: unknown): Promise<T> {
        await new Promise((done) => setTimeout(done, 20));
        const name = called.identity.split(".").at(-1)!;
        const sent = input as AnyRecord;
        const write = (next: RevisionState) => {
          if (sent["version"] !== version)
            throw conflict(called.identity, "ENTRY_CONFLICT", "another write came first");
          store(next);
          return answer(sent["id"]);
        };
        const answered = () => {
          switch (name) {
            case "start":
              if (version === 0) version = 1;
              return answer(sent["id"] ?? "PAY-7");
            case "add_note":
              if (state.notes.includes(`${user}: ${sent["text"]}`))
                throw conflict(
                  called.identity,
                  "DUPLICATE_AGGREGATE",
                  "Esa nota ya está anotada.",
                );
              return write({ ...state, notes: [...state.notes, `${user}: ${sent["text"]}`] });
            case "approve":
              return write({ ...state, status: "approved" });
            case "refuse":
              return write({
                status: "refused",
                notes: [...state.notes, `${user}: ${sent["reason"]}`],
              });
            case "heartbeat":
              here.set(String(sent["client_id"]), {
                client_id: sent["client_id"],
                user,
                activity: sent["activity"] ?? "",
                at: "2026-11-05T10:00:00Z",
              });
              return answer(sent["id"]);
            case "presence":
              return answer(sent["id"], [...here.values()]);
            default:
              return answer(sent["id"]);
          }
        };
        return answered() as T;
      },
    } as OperationTransport;
    return operations;
  };

  const notices = {
    watch(_topic: string, position: string, moved: () => void) {
      const one = { position, moved };
      watchers.add(one);
      return () => watchers.delete(one);
    },
    reconnect() {},
  } as unknown as NoticeHub;

  return { doorOf, notices };
}
