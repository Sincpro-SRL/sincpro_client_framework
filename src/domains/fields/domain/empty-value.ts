/** Whether a value says nothing: `null`, nothing at all, an empty text or an empty list. What a
 *  required field may not be — in a record's save and in what an action asks. Of a field of a
 *  record, whatever it holds, ask `isEmptyField`. */
export function isEmptyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}
