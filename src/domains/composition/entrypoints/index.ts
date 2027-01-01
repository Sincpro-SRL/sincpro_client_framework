export {
  type ActionCall,
  type ActionInput,
  type ActionOperation,
  defineAction,
  holdsOn,
  type OfferedWhen,
  type RecordAction,
  type RecordActionSpec,
} from "@sincpro/client-framework/domains/composition/domain/action";
export { ownCrumbs } from "@sincpro/client-framework/domains/composition/domain/crumbs";
export {
  addedTo,
  type Addition,
  type ExtensionPoint,
  extensionPoint,
  joinedAdditions,
  type Piece,
  type Placement,
  withoutNeighbour,
} from "@sincpro/client-framework/domains/composition/domain/extension";
export {
  type ApplicationModule,
  type JoinedModules,
  joinedModules,
} from "@sincpro/client-framework/domains/composition/domain/module";
export {
  ApplicationRouter,
  type ApplicationRoutes,
  type EntityPages,
  pathOfReference,
  referenceAtPath,
} from "@sincpro/client-framework/domains/composition/domain/routes";
