/** What the framework's other domains take from this one, and no application does. */
export { touches } from "@sincpro/client-framework/domains/queries/domain/changes";
export { markLate, saysLate } from "@sincpro/client-framework/domains/queries/domain/late";
export { withRepeatableReadings } from "@sincpro/client-framework/domains/queries/domain/repeatable";
export {
  type GivenTo,
  isMethod,
} from "@sincpro/client-framework/domains/queries/services/queries";
export { notRead } from "@sincpro/client-framework/domains/queries/services/server-render";
