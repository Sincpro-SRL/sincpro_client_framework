/** What the framework's other domains take from this one, and no application does. */
export {
  EVENT_NAME,
  ONLY_READS,
} from "@sincpro/client-framework/domains/use_cases/domain/dto";
export {
  isBindable,
  writeInside,
} from "@sincpro/client-framework/domains/use_cases/domain/execution";
export { RESERVED_MEMBERS } from "@sincpro/client-framework/domains/use_cases/domain/services";
export type { AnsweringContext } from "@sincpro/client-framework/domains/use_cases/entrypoints/operations";
export { processHearing } from "@sincpro/client-framework/domains/use_cases/infrastructure/listeners";
export {
  identityOf,
  instanceOf,
  isCommandDescriptor,
  isEventDescriptor,
  keyIdentity,
} from "@sincpro/client-framework/domains/use_cases/services/dto-keys";
export {
  eventKeysOf,
  type HandlerClass,
  type HandlerFor,
  handlerRegistrar,
  type HandlerRegistration,
  handles,
  isHandlerClass,
  runHandler,
} from "@sincpro/client-framework/domains/use_cases/services/event-handlers";
export { announceTo } from "@sincpro/client-framework/domains/use_cases/services/listening";
