export { memoryContexts } from "@sincpro/client-framework/domains/context/adapters/memory";
export { plainCodec } from "@sincpro/client-framework/domains/context/adapters/plain-codec";
export {
  CONTEXT_HEADER,
  type ContextCodec,
  travelling,
  travels,
} from "@sincpro/client-framework/domains/context/domain/codec";
export { BIND, type Run } from "@sincpro/client-framework/domains/context/domain/run";
export type {
  ContextStore,
  ContextValues,
} from "@sincpro/client-framework/domains/context/domain/store";
export { processContext } from "@sincpro/client-framework/domains/context/infrastructure/process";
export type { Context } from "@sincpro/client-framework/domains/context/services/context";
