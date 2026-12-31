/**
 * What a test gives the process in place of a platform's: spans, reports and lines kept in memory.
 * The transport of a test is `memoryTransport`, in the main entry.
 */
export {
  type MemoryLogger,
  memoryLogger,
  type MemoryReporter,
  memoryReporter,
  type MemoryTracer,
  memoryTracer,
  type RecordedSpan,
} from "@sincpro/client-framework/domains/observability/adapters/memory";
