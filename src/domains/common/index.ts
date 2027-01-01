export {
  collectionOf,
  type EntityCollection,
  type HeldCollection,
  isCollection,
  isPartial,
  relatedCriteria,
  type RelationKeys,
  totalOf,
} from "@sincpro/client-framework/domains/common/domain/collection";
export {
  Decimal,
  type DecimalLike,
} from "@sincpro/client-framework/domains/common/domain/decimal";
export {
  type EntityRef,
  entityRefOf,
  type EntityRefParts,
  isEntityRef,
  parseEntityRef,
} from "@sincpro/client-framework/domains/common/domain/entity-ref";
export {
  type DeclaredFailure,
  type Failure,
  failureOf,
  kindOfGrpcCode,
  kindOfHttpStatus,
  kindOfJsonRpcCode,
  PERMANENT_KINDS,
} from "@sincpro/client-framework/domains/common/domain/failures";
export {
  isEntityId,
  momentOf,
  newEntityId,
} from "@sincpro/client-framework/domains/common/domain/ids";
export { Money } from "@sincpro/client-framework/domains/common/domain/money";
export {
  BYTES,
  type JsonValue,
  pack,
  readValues,
  type Rebuild,
  rebuilt,
  unpack,
  valuesOf,
} from "@sincpro/client-framework/domains/common/domain/serialization";
export {
  dayOf,
  installTimeZone,
  instantOf,
  isDay,
  timeZoneNow,
  timeZoneOf,
  wallTimeOf,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
