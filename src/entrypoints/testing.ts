/**
 * What a test gives in place of a platform's, kept in memory and read back: spans, reports and
 * lines for the process, and a device — its connection, its notices, its preferences, its files —
 * for a use case. The transport of a test is `memoryTransport`, in the main entry.
 */
export {
  type MemoryFileSharing,
  memoryFileSharing,
  type MemoryNetwork,
  memoryNetwork,
  type MemoryNotifier,
  memoryNotifier,
  type MemoryPreferences,
  memoryPreferences,
} from "@sincpro/client-framework/domains/device/adapters/memory";
export {
  type CheckedRepository,
  type RepositoryCheck,
  repositoryChecks,
} from "@sincpro/client-framework/domains/entities/services/repository-checks";
export {
  type MemoryLogger,
  memoryLogger,
  type MemoryReporter,
  memoryReporter,
  type MemoryTracer,
  memoryTracer,
  type RecordedSpan,
} from "@sincpro/client-framework/domains/observability/adapters/memory";
