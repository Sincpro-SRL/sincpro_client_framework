import assert from "node:assert/strict";

import { apiOf, jsonRpcOperations, operation } from "@sincpro/client-framework";

type CommandIssueInvoice = { customer: string; amount: number };
type ResponseInvoice = { number: string };

const operations = {
  CommandIssueInvoice: operation<CommandIssueInvoice, ResponseInvoice>({
    identity: "billing.CommandIssueInvoice",
    role: "command",
    query: false,
    entities: ["Invoice"],
    targets: {},
    rest: { method: "POST", path: "/billing/invoices" },
    rpc: { method: "billing.issue_invoice" },
  }),
};

const sent: { method: string; params: unknown }[] = [];
const server: typeof fetch = async (_url, init) => {
  const request = JSON.parse(String(init?.body));
  sent.push({ method: request.method, params: request.params });
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: request.id, result: { number: "F-1" } }),
    { headers: { "content-type": "application/json" } },
  );
};

const billing = apiOf(
  { invoice: { issue: operations.CommandIssueInvoice } },
  jsonRpcOperations({ endpoint: "/rpc", fetch: server }),
);

const answer = await billing.invoice.issue({ customer: "ACME", amount: 60 });
assert.deepEqual(answer, { number: "F-1" });
assert.equal(sent[0].method, "billing.issue_invoice");
assert.deepEqual(sent[0].params, { customer: "ACME", amount: 60 });
