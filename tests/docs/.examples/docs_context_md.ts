import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  processContext,
  servicesWith,
  TENANT_ID,
} from "@sincpro/client-framework";

class CommandWhere extends Command<string> {}

const { Feature } = servicesWith<object>();
const sales = new BoundedContext<object>("sales");

class Where extends Feature<CommandWhere, string> {
  execute(): string {
    const { tenant_id, warehouse_id, company_id } = this.context as Record<string, unknown>;
    return `${String(tenant_id)}/${String(warehouse_id)}/${String(company_id)}`;
  }
}
sales.feature(CommandWhere, Where, { name: "Where" });

processContext.set({ [TENANT_ID]: "acme" });
sales.context.set({ warehouse_id: 4 });

assert.equal(await sales.scoped({ company_id: 2 }).execute(new CommandWhere()), "acme/4/2");
assert.equal(await sales.execute(new CommandWhere()), "acme/4/undefined");

processContext.set({ [TENANT_ID]: undefined });
