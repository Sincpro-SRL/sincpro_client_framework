import type { OperationTransport } from "@sincpro/client-framework/domains/entities/entrypoints";
import type {
  ClientPresent,
  InteractionAnswer,
  InteractionGroup,
  InteractionSession,
  InteractionSnapshot,
} from "@sincpro/client-framework/domains/server/domain/interaction";
import { TransportError } from "@sincpro/client-framework/domains/server/domain/transport";
import type { AnyRecord } from "@sincpro/criteria";

/** What a session answers beside its members: no member of a group may be named so. */
const CONTROLS = new Set(["snapshot", "beat"]);

/** Members that name no interaction: `start` opens one (or joins it by the id given), `list`
 *  reads the owner's. */
const UNBOUND = new Set(["start", "list"]);

function isAnswer<S>(answer: unknown): answer is InteractionAnswer<S> {
  return (
    typeof answer === "object" &&
    answer !== null &&
    typeof (answer as AnyRecord)["id"] === "string" &&
    typeof (answer as AnyRecord)["version"] === "number" &&
    "state" in answer
  );
}

/**
 * One interaction of `group`, over `operations`, each member a function of what it takes;
 * `changed` hears each new snapshot — a React hook's `setState`, or anything else.
 *
 *     const asistente = interactionSession(operations, api.asistenteDeCuotasInteraction);
 *     await asistente.start({ id: "generar-cuotas" })     opens it, or joins it when it is open
 *     await asistente.responder({ respuestas })            the id and the version go with it
 *     await asistente.read()                               as it is now
 *     await asistente.beat("tab-1", "cuotas")              who is here, and what each is doing
 *
 * 1. Every answer that is an interaction's envelope is adopted: its id, version, topic, state
 *    and what may run next (`allowed`).
 * 2. A member sends what it takes and the id in play — a write the version read too. `start`
 *    and `read` send the id given, when one is: opening or joining by a name clients share.
 * 3. A write refused with 409 — another client wrote first — reads the interaction again, so the
 *    screen shows what won, and the refusal is thrown for the screen to say so.
 * Final: a group with a member named `snapshot` or `beat` is refused (`TypeError`): those are
 * the session's.
 */
export function interactionSession<G extends InteractionGroup, S = AnyRecord>(
  operations: OperationTransport,
  group: G,
  changed: (snapshot: InteractionSnapshot<S>) => void = () => undefined,
): InteractionSession<G, S> {
  const taken = Object.keys(group).filter((member) => CONTROLS.has(member));
  if (taken.length > 0)
    throw new TypeError(
      `this interaction has a member named ${taken.join(", ")}: the session keeps those names`,
    );
  let now: InteractionSnapshot<S> = {
    id: undefined,
    version: undefined,
    topic: undefined,
    state: undefined,
    allowed: [],
    present: [],
  };
  const adopt = (answer: unknown) => {
    if (!isAnswer<S>(answer)) return;
    now = {
      ...now,
      id: answer.id,
      version: answer.version,
      topic: answer.topic,
      state: answer.state,
      allowed: answer.allowed ?? [],
    };
    changed(now);
  };
  const running = (member: string): string => {
    if (now.id === undefined)
      throw new TypeError(`no interaction in play to ${member}: start or read one first`);
    return now.id;
  };
  const called = async (member: string, input: AnyRecord = {}): Promise<unknown> => {
    const operation = group[member]!;
    const named = typeof input["id"] === "string" ? (input["id"] as string) : undefined;
    const sent: AnyRecord = UNBOUND.has(member)
      ? input
      : operation.query
        ? { ...input, id: named ?? running(member) }
        : { ...input, id: running(member), version: now.version };
    try {
      const answer = await operations.call<unknown>(operation, sent);
      adopt(answer);
      return answer;
    } catch (error) {
      const read = group["read"];
      if (
        error instanceof TransportError &&
        error.status === 409 &&
        read !== undefined &&
        now.id !== undefined
      )
        await operations.call<unknown>(read, { id: now.id }).then(adopt, () => undefined);
      throw error;
    }
  };
  const members = Object.fromEntries(
    Object.keys(group).map((member) => [
      member,
      (input?: AnyRecord) => called(member, input ?? {}),
    ]),
  );
  return {
    ...members,
    snapshot: () => now,
    beat: async (client: string, activity = "") => {
      const id = running("beat");
      adopt(
        await operations.call<unknown>(group["heartbeat"]!, {
          id,
          client_id: client,
          activity,
        }),
      );
      const presence = await operations.call<InteractionAnswer<S, ClientPresent[]>>(
        group["presence"]!,
        { id },
      );
      now = { ...now, present: presence.result ?? [] };
      changed(now);
      return now.present;
    },
  } as InteractionSession<G, S>;
}
