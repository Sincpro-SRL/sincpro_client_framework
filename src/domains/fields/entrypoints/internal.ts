/** What the framework's other domains take from this one, and no application does. */
export { recordWith } from "@sincpro/client-framework/domains/fields/domain/field-place";
export {
  identityFieldOf,
  type KeySource,
  metadataOf,
} from "@sincpro/client-framework/domains/fields/domain/identity";
export {
  relatedKeyOf,
  writtenFieldsOf,
} from "@sincpro/client-framework/domains/fields/domain/relation";
export { filesOver } from "@sincpro/client-framework/domains/fields/domain/stored-file";
export { compactTextOf } from "@sincpro/client-framework/domains/fields/infrastructure/value-text";
export { isMoneyDefinition } from "@sincpro/client-framework/domains/fields/services/present";
