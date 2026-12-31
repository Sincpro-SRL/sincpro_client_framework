import { defineMeta, field } from "@sincpro/client-framework";
import { notChangeableOf } from "@sincpro/client-framework/domains/records/domain/missing";
import { explain, NotChangeable } from "@sincpro/client-framework/records";
import { describe, expect, it } from "vitest";

const invoice = defineMeta({
  aggregate: "Invoice",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    customer: field.text({ required: true }),
    payment: field.text({
      readonlyWhen: { field: "state", operator: "=", value: "paid" },
    }),
    reference: field.text({
      requiredWhen: { field: "payment", operator: "=", value: "card" },
    }),
    state: field.text({ readonly: true }),
  },
});
const draft = { id: "1", customer: "Globex", payment: "cash", reference: "", state: "draft" };

describe("what keeps a change from one record among many", () => {
  it("is nothing when its model lets it", () => {
    expect(notChangeableOf(invoice, draft, { payment: "transfer" })).toBeNull();
  });
  it("is a field read only on that record", () => {
    expect(
      notChangeableOf(invoice, { ...draft, state: "paid" }, { payment: "card" }),
    ).toEqual({
      readonly: ["payment"],
      missing: ["reference"],
    });
  });
  it("is what the change makes required", () => {
    expect(notChangeableOf(invoice, draft, { payment: "card" })?.missing).toEqual([
      "reference",
    ]);
  });
  it("is never what the record already lacked", () => {
    expect(
      notChangeableOf(invoice, { ...draft, customer: "" }, { payment: "transfer" }),
    ).toBeNull();
  });
  it("is asked of a part of a value, by its name", () => {
    const receipt = defineMeta({
      aggregate: "Receipt",
      identity: "",
      fields: {
        number: field.text({
          readonlyWhen: { field: "issuer", operator: "=", value: "printer" },
        }),
        issuer: field.text(),
        reason: field.text({
          requiredWhen: { field: "number", operator: "=", value: "0" },
        }),
      },
    });
    const payment = defineMeta({
      aggregate: "Payment",
      identity: "id",
      fields: { id: field.text({ readonly: true }), receipt: field.embedded(receipt) },
    });
    const byHand = { id: "1", receipt: { number: "1", issuer: "hand" } };
    const printed = { id: "2", receipt: { number: "2", issuer: "printer" } };
    expect(notChangeableOf(payment, byHand, { "receipt.number": "9" })).toBeNull();
    expect(notChangeableOf(payment, printed, { "receipt.number": "9" })?.readonly).toEqual([
      "receipt.number",
    ]);
    // Over the rest of the value: what the part makes required is missing beside it.
    expect(notChangeableOf(payment, byHand, { "receipt.number": "0" })?.missing).toEqual([
      "receipt.reason",
    ]);
  });
  it("reads as its own sentence, and is not retried", () => {
    const said = explain(new NotChangeable("It cannot be changed here."));
    expect(said.sentence).toBe("It cannot be changed here.");
    expect(said.retryable).toBe(false);
  });
});
