/**
 * Just enough of a document for `react-dom/client` to mount a component that draws nothing: what
 * a test of a hook needs, with no browser and no dependency.
 *
 * Context: a hook that reads, waits and writes is a sequence of answers, and thousands of them run
 * here in a second. What is SEEN is a story's, in a real browser.
 */
const events = {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};

export function installDocument(): { container: () => Element } {
  const globals = globalThis as unknown as Record<string, unknown>;
  const document = { nodeType: 9, activeElement: null, ...events };
  const element = () => ({
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    ownerDocument: document,
    textContent: "",
    ...events,
  });
  globals["document"] = Object.assign(document, { documentElement: element() });
  globals["window"] = globals;
  globals["HTMLIFrameElement"] = class {};
  globals["IS_REACT_ACT_ENVIRONMENT"] = true;
  return { container: () => element() as unknown as Element };
}
