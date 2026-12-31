/**
 * A field of formatted text — a notice's body, an article, the notes of an order: HTML in, HTML
 * out. The model says so with the widget `html` (sincpro_framework's `Widget.HTML`,
 * Sincpro-SRL/sincpro_framework#371; until it ships, `presentation(widgets={o.body: "html"})`).
 *
 *     holdsRichText(meta.fields.cuerpo)                 -> true
 *     richTextPlainOf("<p>Hola <b>Ana</b></p>")         -> "Hola Ana"
 *
 * Context: an application passed its own `RichTextInput` with `as` on every screen, and read it
 * with its own sanitised `RichTextValue`. Drawn by its widget it is web-ui's editor when written
 * and the cleaned HTML when read — and its plain words where a cell has one line.
 */

/** The widget of a field whose value is HTML. */
export const RICH_TEXT_WIDGET = "html";

/** Whether a field holds formatted text — drawn by its widget. */
export function holdsRichText(
  field: { widget?: string | undefined } | null | undefined,
): boolean {
  return field?.widget === RICH_TEXT_WIDGET;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * The words of an HTML value, for a place of one line — a list's cell, a chip, a search: tags
 * dropped, a block's end a space, the usual entities read. Text, never HTML: what draws it
 * escapes it.
 */
export function richTextPlainOf(html: string): string {
  return html
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote)\b[^>]*>/giu, " ")
    .replace(/<[^>]*>/gu, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/giu, (whole, name: string) => {
      if (name.startsWith("#x") || name.startsWith("#X"))
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      if (name.startsWith("#"))
        return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/gu, " ")
    .trim();
}
