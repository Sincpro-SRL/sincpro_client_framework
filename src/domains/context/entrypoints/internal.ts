/** What the framework's other domains take from this one, and no application does. */
export { CONTEXT_HEADER } from "@sincpro/client-framework/domains/context/domain/codec";
export {
  processStore,
  replaceProcessStore,
} from "@sincpro/client-framework/domains/context/infrastructure/process";
export { contextAt } from "@sincpro/client-framework/domains/context/services/context";
