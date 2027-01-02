/** What the framework's other domains take from this one, and no application does. */
export {
  isWorkedOut,
  withWorkedOut,
  type WorkedOutFigures,
  workedOutOf,
} from "@sincpro/client-framework/domains/collections/domain/calculated";
export {
  branchQuestion,
  openingOf,
  orderingOf,
  rootKeyOf,
  splittingOf,
  treeOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
export { unnamedRecords } from "@sincpro/client-framework/domains/collections/domain/group-names";
export { groupsPageOf } from "@sincpro/client-framework/domains/collections/domain/groups";
export {
  type CrossedAnswer,
  crossingOf,
  type PivotShape,
} from "@sincpro/client-framework/domains/collections/domain/pivot";
export { writtenOf } from "@sincpro/client-framework/domains/collections/domain/totals";
export type { PagePlace } from "@sincpro/client-framework/domains/collections/services/collection-session";
export {
  askedPivotOf,
  askPivot,
} from "@sincpro/client-framework/domains/collections/services/pivot";
export { askCollection } from "@sincpro/client-framework/domains/collections/services/reads";
