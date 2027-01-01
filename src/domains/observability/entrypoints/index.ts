export type {
  ErrorAbout,
  ErrorReporter,
} from "@sincpro/client-framework/domains/observability/domain/errors";
export {
  type IdentityKeys,
  identityOf,
  type ProcessIdentity,
  RELEASE,
  TENANT,
  TENANT_ID,
  tenantOf,
  USER_ID,
  userOf,
} from "@sincpro/client-framework/domains/observability/domain/identity";
export {
  type FailureDescription,
  isLogLevel,
  type LayerLogger,
  type LogFilter,
  type Logger,
  type LogLayer,
  type LogLevel,
  type LogRecord,
  speaks,
} from "@sincpro/client-framework/domains/observability/domain/logging";
export {
  type Attributes,
  NO_TRACER,
  type Outcome,
  type Span,
  type Tracer,
} from "@sincpro/client-framework/domains/observability/domain/tracing";
export { describeFailure } from "@sincpro/client-framework/domains/observability/services/failure";
export {
  combineLoggers,
  filteredLogger,
  logger,
  loggerAdapter,
} from "@sincpro/client-framework/domains/observability/services/logging";
export { outcomeOf } from "@sincpro/client-framework/domains/observability/services/outcome";
export { reportError } from "@sincpro/client-framework/domains/observability/services/reporting";
