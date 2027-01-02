export { isEmptyValue } from "@sincpro/client-framework/domains/fields/domain/empty-value";
export {
  changeAt,
  type ChoiceOf,
  fieldAt,
  fieldMetaOf,
  type FieldName,
  fieldNameOf,
  fieldPathOf,
  type FieldValue,
  type FieldValues,
  isWithin,
  type LineOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/domain/field-place";
export {
  keyFieldOf,
  keyTextOf,
  nameFieldOf,
  recordKeyOf,
} from "@sincpro/client-framework/domains/fields/domain/identity";
export {
  type Related,
  relatedOf,
} from "@sincpro/client-framework/domains/fields/domain/related";
export {
  backReference,
  fieldAliasesOf,
  isKeyValue,
  isPlaceOf,
  relatedScope,
  type RelationField,
  relationFieldOf,
} from "@sincpro/client-framework/domains/fields/domain/relation";
export {
  holdsRichText,
  RICH_TEXT_WIDGET,
  richTextPlainOf,
} from "@sincpro/client-framework/domains/fields/domain/rich-text";
export {
  FILE_WIDGETS,
  holdsFile,
  renditionUrl,
  type RenditionValue,
  storedFileOf,
  storedFilesOf,
  type StoredFileValue,
} from "@sincpro/client-framework/domains/fields/domain/stored-file";
export { WordedError } from "@sincpro/client-framework/domains/fields/domain/worded";
export {
  type ClientCopy,
  clientCopy,
  type ClientWords,
  ENGLISH_CLIENT_COPY,
  installClientCopy,
  SPANISH_CLIENT_COPY,
  SPANISH_CLIENT_COPY_TU,
} from "@sincpro/client-framework/domains/fields/infrastructure/copy";
export {
  amountTextOf,
  currencyNow,
  type DateStyle,
  dateStyleNow,
  dayTextOf,
  installCurrency,
  installDateStyle,
  installRegion,
  instantTextOf,
  isCurrency,
  moneyTextOf,
  namesOfCurrency,
  numberTextOf,
  partTextOf,
  percentTextOf,
  periodTextOf,
  regionNow,
} from "@sincpro/client-framework/domains/fields/infrastructure/value-text";
export {
  type FieldKind,
  fieldKindOf,
} from "@sincpro/client-framework/domains/fields/services/field-kind";
export {
  knownModelOf,
  modelsOf,
} from "@sincpro/client-framework/domains/fields/services/models";
export {
  BOOKKEEPING,
  defaultFields,
  fieldLabelOf,
  type FieldView,
  nameHeldBy,
  placeLabelOf,
  placeLabelsOf,
  recordNameOf,
  shortTextOf,
  sortKeyOf,
  STAMPS,
  textOf,
  viewOf,
} from "@sincpro/client-framework/domains/fields/services/present";
export {
  numberHeldBy,
  typedNumber,
  type ValueKind,
  valueKindOf,
  type ValueSaid,
} from "@sincpro/client-framework/domains/fields/services/value-kind";
export {
  type ValueChoice,
  type ValueModel,
  valueModelOf,
} from "@sincpro/client-framework/domains/fields/services/value-model";
