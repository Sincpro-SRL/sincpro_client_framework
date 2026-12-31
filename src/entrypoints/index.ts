/**
 * The main entry of @sincpro/client-framework: what an application is made of, on any platform.
 *
 * Context: one entry, not one per domain — the package has no side effects at import
 * (`sideEffects: false`), so an application pays only for what it uses. What each domain is, its level and
 * what it may know are in `docs/architecture.md`. Apart from it: `/core`, the application layer alone;
 * `/codegen`, the generator; `/testing`, the doubles of a test; and a vendor's adapter each
 * (`/console`, `/opentelemetry`, `/sentry`, `/parquet`).
 */
export * from "@sincpro/client-framework/domains/common";
export * from "@sincpro/client-framework/domains/context/entrypoints";
export * from "@sincpro/client-framework/domains/device/entrypoints";
export * from "@sincpro/client-framework/domains/entities/entrypoints";
export * from "@sincpro/client-framework/domains/event_driven/entrypoints";
export * from "@sincpro/client-framework/domains/observability/entrypoints";
export * from "@sincpro/client-framework/domains/server/entrypoints";
export * from "@sincpro/client-framework/domains/use_cases/entrypoints";
