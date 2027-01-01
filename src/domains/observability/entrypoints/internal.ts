/** What the framework's other domains take from this one, and no application does. */
export {
  consoleLogger,
  type ConsoleLoggerOptions,
} from "@sincpro/client-framework/domains/observability/adapters/console";
export {
  tenantOf,
  userOf,
} from "@sincpro/client-framework/domains/observability/domain/identity";
export {
  observabilityNow,
  replaceObservability,
} from "@sincpro/client-framework/domains/observability/infrastructure/registry";
export {
  boundedContextLogger,
  executionLogger,
  logExecution,
  logHandled,
} from "@sincpro/client-framework/domains/observability/services/logging";
export { firstReport } from "@sincpro/client-framework/domains/observability/services/reporting";
export {
  remoteSpan,
  traceparentOf,
} from "@sincpro/client-framework/domains/observability/services/trace-context";
