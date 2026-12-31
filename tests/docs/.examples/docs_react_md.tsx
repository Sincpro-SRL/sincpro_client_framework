import assert from "node:assert/strict";

import { apiOf, type OperationTransport, operation } from "@sincpro/client-framework";
import {
  GlobalContext,
  useServiceCommand,
  useServiceQuery,
} from "@sincpro/client-framework/react";
import { renderToString } from "react-dom/server";

const server: OperationTransport = { call: async () => ({ pending: 60 }) as never };
const about = { entities: ["Due"], targets: { Due: "due_id" } };
const paymentsClient = apiOf(
  {
    read: operation<{ due_id: string }, { pending: number }>({
      ...about,
      identity: "payments.QueryDue",
      role: "get",
      query: true,
    }),
    charge: operation<{ due_id: string }, { paid: boolean }>({
      ...about,
      identity: "payments.CommandChargeDue",
      role: "command",
      query: false,
    }),
  },
  server,
);

function Due({ id }: { id: string }) {
  const due = useServiceQuery(paymentsClient.read, { due_id: id });
  const charge = useServiceCommand(paymentsClient.charge);
  return (
    <button disabled={charge.busy} onClick={() => void charge.execute({ due_id: id })}>
      {due.response === undefined ? "Reading…" : `Charge ${due.response.pending}`}
    </button>
  );
}

const html = renderToString(
  <GlobalContext operations={server} language="en">
    <Due id="due-1" />
  </GlobalContext>,
);
assert.match(html, /Reading…/);
