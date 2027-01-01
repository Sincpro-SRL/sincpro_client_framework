import { entityKeyOf, kindOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { Entity } from "@sincpro/client-framework/domains/entities/domain/entity";
import type { Meta } from "@sincpro/criteria";

/**
 * Whether `target` names `one` the way a key does — by its name, `auth.Tenant` in another
 * context or `Tenant` in its own —: what a generated entity's key is made of (`entityKeyOf`).
 */
function namedBy(one: Entity, target: string): boolean {
  const dot = target.lastIndexOf(".");
  if (dot === -1) return one.key === entityKeyOf(one.boundedContext, target);
  return one.key === entityKeyOf(target.slice(0, dot), target.slice(dot + 1));
}

/**
 * The declared entity a relation points at: the one that says it is that aggregate, else the
 * one whose structure is, else the one whose key it is (`"ventas:cliente"`), else the one
 * its name says (`"auth.Tenant"` → `auth:tenant`), else the only one of that kind — a context
 * named by its own name (`sincpro-forge-auth.Tenant`) where the application keys it by alias.
 */
export function entityFor(
  entities: readonly Entity[],
  target: string,
  metaOf: (key: string) => Meta | undefined = () => undefined,
): Entity | undefined {
  const name = target.slice(target.lastIndexOf(".") + 1);
  const ofKind = entities.filter((one) => one.kind === kindOf(name));
  return (
    entities.find((one) => one.aggregate === target) ??
    entities.find((one) => metaOf(one.key)?.aggregate === target) ??
    entities.find((one) => one.key === target) ??
    entities.find((one) => namedBy(one, target)) ??
    (ofKind.length === 1 ? ofKind[0] : undefined)
  );
}
