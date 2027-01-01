/**
 * Many data and one, with everything a screen does with them and nothing drawn: what a field is and
 * how it reads, a question that is kept, a record's draft and its conflicts, a list's pages and its groups,
 * a file on its way, a conversation, and how the parts of an application join.
 *
 * Context: it draws nothing and knows no platform, so a browser, a phone and a test hold the same
 * record. The hooks over it are in `/react`.
 */
export * from "@sincpro/client-framework/domains/collections/entrypoints";
export * from "@sincpro/client-framework/domains/composition/entrypoints";
export * from "@sincpro/client-framework/domains/conversations/entrypoints";
export * from "@sincpro/client-framework/domains/entities/entrypoints";
export * from "@sincpro/client-framework/domains/fields/entrypoints";
export * from "@sincpro/client-framework/domains/files/entrypoints";
export * from "@sincpro/client-framework/domains/queries/entrypoints";
export * from "@sincpro/client-framework/domains/records/entrypoints";
