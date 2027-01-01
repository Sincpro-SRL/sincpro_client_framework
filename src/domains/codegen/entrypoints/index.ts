export type {
  Bindings,
  Metamodel,
  Operation,
  RestBinding,
  Schema,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
export {
  CheckError,
  checkImports,
  type Place,
  placeOf,
  placeViolationOf,
  type Violation,
  violationOf,
} from "@sincpro/client-framework/domains/codegen/services/check";
export { clientFileOf } from "@sincpro/client-framework/domains/codegen/services/client";
export { domainFilesOf } from "@sincpro/client-framework/domains/codegen/services/domain";
export { entitiesFileOf } from "@sincpro/client-framework/domains/codegen/services/entities";
export { generatedFilesOf } from "@sincpro/client-framework/domains/codegen/services/generated";
export { recordsFileOf } from "@sincpro/client-framework/domains/codegen/services/records";
export type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";
export {
  scaffoldFilesOf,
  type ScaffoldOptions,
} from "@sincpro/client-framework/domains/codegen/services/scaffold";
