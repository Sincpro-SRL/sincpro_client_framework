import type { RecordAction } from "@sincpro/client-framework/domains/composition/domain/action";
import {
  type Addition,
  joinedAdditions,
  withoutNeighbour,
} from "@sincpro/client-framework/domains/composition/domain/extension";
import type { Records } from "@sincpro/client-framework/domains/entities/entrypoints";
import { logger } from "@sincpro/client-framework/domains/observability/entrypoints";
import type { BoundedContext } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { Meta } from "@sincpro/criteria";

/**
 * What one area of the business brings to an application, in one value: another application mounts
 * it the same. `View` is what its platform draws — a workspace's view, a phone's screen.
 *
 *     export const payments: ApplicationModule<View> = {
 *       name: "payments",
 *       boundedContexts: [paymentsBoundedContext],
 *       entities: [dues, receipts],
 *       views: [entityView(dues), entityView(receipts)],
 *       actions: [charge],
 *       additions: [recordPoint(members).add({ id: "payments.dues", Block: Dues })],
 *     };
 *
 * Context: an application was put together from parallel lists — every context's entities in one
 * file, their models in another, their views in a third —, so adding a context touched four files
 * and forgetting one showed late: a list with rows and no columns. Here a module is there whole or
 * is not there. It is not a bounded context: one may have several, or none — a calculator.
 */
export type ApplicationModule<View = unknown> = {
  /** Its name, once per application; its pieces' ids start with it (`payments.dues`). */
  name: string;
  /**
   * The bounded contexts whose use cases answer its screens: each reading and each write goes
   * through them (`boundedContextOperations`).
   */
  boundedContexts?: readonly BoundedContext[] | undefined;
  /** What it shows, as its platform draws it. */
  views?: readonly View[] | undefined;
  /** Its entities: a relation to one of them is drawn with it, in anybody's screen. */
  entities?: readonly Records[] | undefined;
  /** Its models by entity key (`metasOf(contract)`), when its entities do not carry them. */
  metas?: Readonly<Record<string, Meta>> | undefined;
  /** Its domain events' definitions (`eventMetasOf(contract)`). */
  events?: Readonly<Record<string, Meta>> | undefined;
  /** What a person may do on a record, its own or another module's (`defineAction`). */
  actions?: readonly RecordAction[] | undefined;
  /** What it adds to other modules' screens (`ExtensionPoint.add`). */
  additions?: readonly Addition[] | undefined;
};

/** Every module's part, each kind in one list. */
export type JoinedModules<View = unknown> = {
  readonly boundedContexts: readonly BoundedContext[];
  readonly views: readonly View[];
  readonly entities: readonly Records[];
  readonly metas: Readonly<Record<string, Meta>>;
  readonly events: Readonly<Record<string, Meta>>;
  readonly actions: readonly RecordAction[];
  readonly additions: readonly Addition[];
};

/** The first of `names` that is there twice. */
const repeatedIn = (names: readonly string[]) =>
  names.find((name, at) => names.indexOf(name) !== at);

/**
 * The modules of an application as one. The same module given twice is one; two that bear one name,
 * or two actions of one entity with one id, are a mistake nobody would see: an error. A view that
 * brings an `addition` — one more way of looking at another module's record — has it joined too.
 */
export function joinedModules<View>(
  modules: readonly ApplicationModule<View>[],
): JoinedModules<View> {
  const all = [...new Set(modules)];
  const names = all.map((one) => one.name);
  const twice = repeatedIn(names);
  if (twice !== undefined)
    throw new Error(`Two modules are named "${twice}": each has its own name.`);
  const views = all.flatMap((one) => one.views ?? []);
  const actions = [...new Set(all.flatMap((one) => one.actions ?? []))];
  const action = repeatedIn(actions.map((one) => `${one.entity.key}: ${one.id}`));
  if (action !== undefined)
    throw new Error(`Two actions are named "${action}": each has its own id.`);
  const additions = joinedAdditions(
    ...all.map((one) => one.additions ?? []),
    views.flatMap((one) => (one as { addition?: Addition }).addition ?? []),
  );
  for (const { point, id, neighbour } of withoutNeighbour(additions, names))
    logger.warn(
      `"${id}" goes beside "${neighbour}", which nobody adds to "${point}": it is drawn in the order it was given`,
    );
  return {
    boundedContexts: [...new Set(all.flatMap((one) => one.boundedContexts ?? []))],
    views,
    entities: [...new Set(all.flatMap((one) => one.entities ?? []))],
    metas: Object.assign({}, ...all.map((one) => one.metas)) as Record<string, Meta>,
    events: Object.assign({}, ...all.map((one) => one.events)) as Record<string, Meta>,
    actions,
    additions,
  };
}
