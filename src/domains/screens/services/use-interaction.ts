"use client";

import { markRepeatable } from "@sincpro/client-framework/domains/common/domain/repeatable";
import { isLate } from "@sincpro/client-framework/domains/queries/entrypoints";
import {
  markLate,
  saysLate,
} from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useRunning } from "@sincpro/client-framework/domains/screens/infrastructure/use-running";
import {
  type InteractionGroup,
  type InteractionMembers,
  interactionSession,
  type InteractionSnapshot,
  type MemberAnswer,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useEffect, useMemo, useState } from "react";

/** Each member of the group as a gesture: what it takes, and its answer — `undefined` when it failed,
 *  the failure in `error`. */
export type InteractionGestures<Group extends InteractionGroup> = {
  readonly [Member in keyof Group & string]: (
    input?: Parameters<InteractionMembers<Group>[Member]>[0],
  ) => Promise<MemberAnswer<Group[Member]> | undefined>;
};

/** The state of an interaction, as its generated `read` answers it (its `start` when it has no
 *  `read`): no screen says it again. A group written by hand, with no types, is any record. */
export type StateOf<Group extends InteractionGroup> =
  AnswerOf<Group, "read"> extends { state: infer State extends object }
    ? State
    : AnswerOf<Group, "start"> extends { state: infer Started extends object }
      ? Started
      : AnyRecord;

type AnswerOf<
  Group extends InteractionGroup,
  Member extends string,
> = Member extends keyof Group ? MemberAnswer<Group[Member]> : unknown;

/** What a screen keeps of an interaction: the snapshot, whether a gesture is on its way, why
 *  the last one failed, and each member. */
export type Interaction<
  Group extends InteractionGroup,
  State = StateOf<Group>,
> = InteractionSnapshot<State> & {
  /** A gesture is on its way. */
  isRunning: boolean;
  /** Why the last gesture failed — a 409 means someone else wrote first: the state is already
   *  read again. */
  error: unknown;
} & InteractionGestures<Group>;

/** What the snapshot and the gestures' state are called: no member may be named so. */
const KEPT = new Set([
  "id",
  "version",
  "topic",
  "state",
  "allowed",
  "present",
  "isRunning",
  "error",
]);

/**
 * One interaction of a generated client, from a screen: each member a gesture — its id and
 * version sent by themselves —, read again when another client writes it (the provider's
 * `notices`), and, with `client`, beating so the others see who is here and what each is doing.
 *
 *     const asistente = useInteraction(api.asistenteDeCuotasInteraction, {
 *       client: pestana,
 *       activity: "cuotas",
 *     });
 *     <Button onPress={() => asistente.start({ id: "generar-cuotas" })}>Abrir</Button>
 *     <Button onPress={() => asistente.responder({ respuestas })}>Siguiente</Button>
 *     {asistente.present.map((one) => <Avatar key={one.client_id} name={one.user} />)}
 *
 * Context: the session is @sincpro/client-framework's (`interactionSession`), the same a phone
 * drives. A gesture never throws at the screen: it answers `undefined` and the failure is in
 * `error`, as `useServiceCommand`. With `id`, it reads that one when it mounts — a link that
 * opens it on another device. A member named like the snapshot (`state`, `isRunning`, …) is refused.
 *
 * Gestures go one at a time, in the order they were made: call the next without waiting for the
 * one before.
 */
export function useInteraction<Group extends InteractionGroup, State = StateOf<Group>>(
  group: Group,
  options: {
    /** Read this one on mount. */
    id?: string | undefined;
    /** This client, for the others' presence; none: it does not beat. */
    client?: string | undefined;
    /** What it is doing, in a short token («cuotas»): the interaction's `activities`. */
    activity?: string | undefined;
    /** How often it beats, in milliseconds — under the interaction's `presence_ttl`. */
    every?: number | undefined;
  } = {},
): Interaction<Group, State> {
  const { operations, notices } = useGlobalContext();
  const [snapshot, setSnapshot] = useState<InteractionSnapshot<State>>({
    id: undefined,
    version: undefined,
    topic: undefined,
    state: undefined,
    allowed: [],
    present: [],
  });
  const session = useMemo(
    () => interactionSession<Group, State>(operations, group, setSnapshot),
    [operations, group],
  );
  const running = useRunning(<T>(gesture: () => Promise<T>) => gesture());
  const { run } = running;
  const gestures = useMemo(() => {
    const kept = Object.keys(group).filter((member) => KEPT.has(member));
    if (kept.length > 0)
      throw new TypeError(
        `this interaction has a member named ${kept.join(", ")}: the screen's snapshot keeps it`,
      );
    const members = session as Record<string, (input?: AnyRecord) => Promise<unknown>>;
    const call = async (member: string, input?: AnyRecord) => {
      const { version } = session.snapshot();
      try {
        return await members[member]!(input);
      } catch (error) {
        /* The session read the state again by then: a version other than the one it was sent with
           is somebody's. */
        if (saysLate(error, session.snapshot().version !== version)) markLate(error);
        /* Joining a process by its id twice is being in it once: refused by nobody — the network
           down —, it may be tried again. Without an id each `start` opens another one. */
        if (member === "start" && typeof input?.["id"] === "string") markRepeatable(error);
        throw error;
      }
    };
    /* One at a time, each with the version the one before left: a second answer sent before the
       first was answered was refused, and one person alone read «somebody answered first». What
       waited behind one that WAS late is late with it: it was said over a state that moved. */
    let last: Promise<unknown> = Promise.resolve();
    /* The same one again while it is on its way — a double press, StrictMode opening twice — is
       that one. */
    const onItsWay = new Map<string, Promise<unknown>>();
    const inTurn = (member: string, input?: AnyRecord) => {
      const said = JSON.stringify([member, input ?? null]);
      const same = onItsWay.get(said);
      if (same !== undefined) return same;
      const next = () => call(member, input);
      const turn = last
        .then(next, (error: unknown) => {
          if (isLate(error)) throw error;
          return next();
        })
        .finally(() => onItsWay.delete(said));
      onItsWay.set(said, turn);
      last = turn;
      return turn;
    };
    return Object.fromEntries(
      Object.keys(group).map((member) => [
        member,
        (input?: AnyRecord) => run(() => inTurn(member, input)),
      ]),
    ) as InteractionGestures<Group>;
  }, [group, session, run]);

  /* What a member of the session is called with, read by name: `read` is a generated member. */
  const reading = session as {
    read?: (input?: AnyRecord) => Promise<unknown>;
  };
  const { id, client, activity, every = 5000 } = options;
  useEffect(() => {
    if (id !== undefined && id !== "" && reading.read !== undefined)
      void run(() => reading.read!({ id }));
  }, [id, reading, run]);

  const inPlay = snapshot.id;
  /* Another client wrote it: read again. The version held is the one the last answer said. */
  const { topic, version } = snapshot;
  useEffect(() => {
    if (notices === undefined || topic === undefined || reading.read === undefined) return;
    return notices.watch(topic, String(version ?? ""), () => {
      void reading.read!().catch(() => undefined);
    });
  }, [notices, topic, version, reading]);

  useEffect(() => {
    if (client === undefined || inPlay === undefined || group["heartbeat"] === undefined)
      return;
    /* A beat that fails — the interaction released, the network down — waits for the next one. */
    const beat = () => void session.beat(client, activity).catch(() => undefined);
    beat();
    const timer = setInterval(beat, every);
    return () => clearInterval(timer);
  }, [session, group, client, activity, every, inPlay]);

  return { ...snapshot, isRunning: running.isRunning, error: running.error, ...gestures };
}
