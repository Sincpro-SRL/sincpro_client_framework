import type { Operation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * AN INTERACTION — one process several calls build, shared by every client of its owner
 * (sincpro_framework's `Interaction`).
 *
 * Context: its class's methods are its operations, and a generated client groups them under the
 * class (`client.asistenteDeCuotasInteraction`): the ones the class wrote (`responder`) and the
 * ones the framework adds (`start`, `read`, `list`, `heartbeat`, `presence`, `history`,
 * `release`). Every one answers the same envelope; a write takes the version the client read.
 */

/** A generated interaction: its operations by member, as the client names them. */
export type InteractionGroup = Readonly<Record<string, Operation>>;

/** What every operation of an interaction answers (`InteractionAnswer`). */
export type InteractionAnswer<S = AnyRecord, R = unknown> = {
  id: string;
  version: number;
  /** What its changes are told on (sincpro_framework ≥ 3.49): a screen listens to it. */
  topic?: string;
  state: S;
  result?: R | null;
  /** `release` ran: it is read from now on, never written. */
  released?: boolean;
  /** The writes a client may call now, by member: what a screen enables. */
  allowed?: readonly string[];
};

/** One client still beating (`ClientPresent`). */
export type ClientPresent = { client_id: string; user: string; activity: string; at: string };

/** One open interaction of the owner, to join it (`OpenInteraction`). */
export type OpenInteraction<S = AnyRecord> = {
  id: string;
  version: number;
  state: S;
  expires_at?: string | null;
};

/** What a screen draws of an interaction: nothing until it is started or joined. */
export type InteractionSnapshot<S = AnyRecord> = {
  id: string | undefined;
  version: number | undefined;
  topic: string | undefined;
  state: S | undefined;
  /** The members a client may call now (`allowed`). */
  allowed: readonly string[];
  present: readonly ClientPresent[];
};

/** What a member takes besides the id and the version the session sends by itself. */
export type MemberInput<O> =
  O extends Operation<infer I, unknown> ? Omit<I & AnyRecord, "id" | "version"> : AnyRecord;

/** What a member answers. */
export type MemberAnswer<O> = O extends Operation<unknown, infer A> ? A : unknown;

/**
 * Each member of `G` as a function of what it takes. `start` and `read` may name an id — open
 * or join one by a name clients share —; every other member is called on the one in play.
 */
export type InteractionMembers<G extends InteractionGroup> = {
  readonly [M in keyof G & string]: (
    input?: M extends "start" | "read"
      ? MemberInput<G[M]> & { id?: string }
      : MemberInput<G[M]>,
  ) => Promise<MemberAnswer<G[M]>>;
};

/** What a session adds beside its members — names no generated member may take. */
export type InteractionControls<S> = {
  /** What is known now. */
  snapshot: () => InteractionSnapshot<S>;
  /** Says this client is here and what it is doing (`heartbeat`, `activity`), then reads who
   *  else is (`presence`). */
  beat: (client: string, activity?: string) => Promise<readonly ClientPresent[]>;
};

/** An interaction from a client: its members, and what is known of it. */
export type InteractionSession<
  G extends InteractionGroup,
  S = AnyRecord,
> = InteractionMembers<G> & InteractionControls<S>;
