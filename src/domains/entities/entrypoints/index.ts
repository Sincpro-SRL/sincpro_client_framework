export {
  defineEntity,
  type Entity,
  isListed,
  type ListedEntity,
  type OpenedEntity,
} from "@sincpro/client-framework/domains/entities/domain/entity";
export {
  CHOOSE_MANY,
  choosesMany,
  defineList,
  isList,
  listChooserRef,
  type ListDefinition,
  type ListLook,
  type ListSpec,
  type NamedFilter,
  trashOf,
} from "@sincpro/client-framework/domains/entities/domain/list";
export {
  ARCHIVED_PARAM,
  archivedOfRef,
  NEW_PARAM,
  openedBy,
  PICK_PARAM,
  QUERY_PARAM,
  type References,
  type ResourceRef,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
  startingValuesOf,
  TRAIL_PARAM,
  WITH_PARAM,
} from "@sincpro/client-framework/domains/entities/domain/references";
export { entityFor } from "@sincpro/client-framework/domains/entities/domain/target";
