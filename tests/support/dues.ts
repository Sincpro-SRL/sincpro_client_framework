import {
  apiOf,
  defineCollection,
  defineEntity,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework";
import type { RemoteOperation } from "@sincpro/client-framework/contracts";
import type { Meta, Page } from "@sincpro/criteria";

/** The dues of a shop: one entity, its model, the operations its server publishes and its client. */
export type Due = { id: string; state: string; amount?: string; member_id?: string };

export const DUE_META = {
  identity: "id",
  fields: {
    id: { type: "string", readonly: true },
    state: {
      type: "string",
      choices: [
        ["open", "Open"],
        ["paid", "Paid"],
      ],
    },
    amount: { type: "decimal", exact: true },
    member_id: { type: "string" },
  },
} as unknown as Meta;

const command = { role: "command", query: false, dryRunnable: true } as const;
const chargeDue = {
  ...command,
  identity: "payments.CommandChargeDue",
  entities: ["Due"],
  targets: { Due: "due_id" },
} satisfies RemoteOperation;
const blockMember = {
  ...command,
  identity: "members.CommandBlockMember",
  entities: ["Member"],
  targets: { Member: "member_id" },
} satisfies RemoteOperation;

const searchDues = {
  identity: "payments.QuerySearchDues",
  role: "search",
  query: true,
  entities: ["Due"],
  targets: {},
} satisfies RemoteOperation;

export const operations = {
  search: operation<{ criteria?: unknown }, Page<Due>>(searchDues),
  charge: operation<{ due_id: string; amount: string }, { paid: boolean }>(chargeDue),
  blockMember: operation<{ member_id: string }, void>(blockMember),
};

export const dues = defineEntity({
  name: "Due",
  boundedContext: "payments",
  collection: defineCollection<Due>({ search: operations.search }),
});

const nobody: OperationTransport = {
  call: async ({ identity }) => {
    throw new Error(`Nobody answers ${identity} in this test`);
  },
};
export const clientOfDues = apiOf(operations, nobody);
