import type { FailureKind } from "@sincpro/criteria";

/**
 * Every word the logic of a record and of a list writes on its own — a value that is yes or no, why
 * a save was refused, a file that was not taken —, in one table. English
 * by default; an application installs its language ONCE.
 *
 *     installClientCopy(SPANISH_CLIENT_COPY);
 *
 * Context: a cell, a fact, a file to download and a phone's line read the same value, so its words
 * are here and not where each one is drawn. What only a screen says — its buttons, its empty
 * states — is that screen's framework's.
 */
export type ClientCopy = {
  value: {
    yes: string;
    no: string;
    /** Several records or values in one cell: how many, `exact: false` meaning «at least». */
    items: (count: number, exact: boolean) => string;
    /** A quarter and a week of the year, whatever the year. */
    quarter: (number: number) => string;
    week: (number: number) => string;
    /** The same, of one year. */
    quarterOfYear: (number: number, year: number) => string;
    weekOfYear: (number: number, year: number) => string;
  };
  list: {
    /** The entity's trash: its archived records (`trashOf`). */
    trash: string;
    /** The group of the records that hold no value in the field grouped by. */
    noValue: string;
    /** The group of a record the person may not read: how many there are is told, and not whose. */
    noAccess: string;
    /** A grouped question answered with something that is not groups. */
    notGrouped: string;
  };
  record: {
    /** What is missing before it can be saved. */
    missing: (fields: readonly string[]) => string;
    /** What a deletion does, when nobody is asked what it would do: which one goes. `null`: it has no
     *  name of its own. */
    deletes: (name: string | null) => string;
    /** Somebody stored it after it was read: nothing was overwritten. */
    conflict: string;
    /** What a save of several left undone, and the ones it stored before. */
    refusedTogether: (refused: readonly string[], saved: readonly string[]) => string;
  };
  summary: {
    /** A fact of a record's history that carries no label of its own. */
    recorded: string;
  };
  batch: {
    /** One field changed on many records: these cannot be changed there. */
    readonlyThere: (fields: readonly string[]) => string;
    /** The person keeps a draft of that record: writing would store it too. */
    draftKept: string;
  };
  failure: {
    /** The server could not be reached at all — nothing it said is known. */
    unreachable: string;
    /** It failed, and nobody said what it was: a use case of the application, with no server. */
    failed: string;
    /** It answered, but not what was asked (a grouped question answered with records). */
    unexpected: string;
    /** It answered with a status and no problem to read. */
    status: (status: number) => string;
    retry: string;
    /** What each kind of refusal is called — the heading, before the server's own `title`. */
    kind: Record<FailureKind, string>;
    /** What to do next, by kind, when it is the same whatever was refused. A kind left out
     *  (`invalid`, `domain`) keeps the server's `guidance`: only the use case knows what fixes
     *  its own refusal. */
    next: Partial<Record<FailureKind, string>>;
  };
  /** A file a person gives: why it was not taken, by the backend's reason. */
  upload: {
    /** Larger than the backend takes; `max` is its limit as a person reads it, when it said. */
    tooLarge: (max: string | null) => string;
    /** A kind of file it does not take; `allowed` its MIME types, when it said them. */
    typeNotAllowed: (allowed: readonly string[]) => string;
    empty: string;
    /** The link to send it to ended, or was used: choosing the file again asks for another. */
    expired: string;
    /** Anything else: it did not arrive. */
    failed: string;
    /** A save that waited for a file that did not arrive: nothing was stored (`FileNotSent`). */
    notStored: { heading: string; sentence: string };
  };
};

/** Kinds of file as a person names them, where the MIME type says little. */
const KINDS_OF_FILE: Readonly<Record<string, string>> = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel (.xlsx)",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word (.docx)",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "PowerPoint (.pptx)",
};

/** MIME types as a person reads them: «PDF, PNG, JPEG». */
const kindsOfFile = (mimeTypes: readonly string[]): string =>
  mimeTypes
    .map(
      (mimeType) =>
        KINDS_OF_FILE[mimeType] ?? mimeType.slice(mimeType.indexOf("/") + 1).toUpperCase(),
    )
    .join(", ");

/** The words in English: what is written unless the application installs others. */
export const ENGLISH_CLIENT_COPY: ClientCopy = {
  value: {
    yes: "yes",
    no: "no",
    items: (count, exact) => `${count}${exact ? "" : "+"} ${count === 1 ? "item" : "items"}`,
    quarter: (number) => `Q${number}`,
    week: (number) => `Week ${number}`,
    quarterOfYear: (number, year) => `Q${number} ${year}`,
    weekOfYear: (number, year) => `Week ${number}, ${year}`,
  },
  list: {
    trash: "Trash",
    noValue: "No value",
    noAccess: "No access",
    notGrouped: "The server did not answer with groups: this list cannot be grouped there.",
  },
  record: {
    missing: (fields) => `Missing: ${fields.join(", ")}.`,
    deletes: (name) =>
      name === null ? "This record will be deleted." : `«${name}» will be deleted.`,
    conflict:
      "Someone saved this record after you opened it. Nothing was overwritten: read it again.",
    refusedTogether: (refused, saved) =>
      `${saved.length === 0 ? "" : `Saved: ${saved.join(", ")}. `}Not saved: ${refused.join(", ")}.`,
  },
  summary: { recorded: "Change recorded" },
  batch: {
    readonlyThere: (fields) => `It cannot be changed here: ${fields.join(", ")}.`,
    draftKept: "You keep a draft of this record. Save it or discard it first.",
  },
  failure: {
    unreachable: "The server could not be reached",
    failed: "It could not be done",
    unexpected: "The server answered something else",
    status: (status) => `The server answered ${status}`,
    retry: "Retry",
    kind: {
      invalid: "The request is not valid",
      unauthenticated: "We could not identify you",
      permission_denied: "You do not have access",
      not_found: "It does not exist",
      conflict: "Someone changed it first",
      in_progress: "It is still in progress",
      key_reused: "That request was already sent",
      domain: "The operation was refused",
      exhausted: "Too many requests",
      unavailable: "The service is not available",
      unknown_outcome: "It is not known whether it was done",
      internal: "Something failed on the server",
    },
    next: {
      unauthenticated: "If the session expired, sign in again.",
      permission_denied: "Ask whoever administers it for access.",
      not_found: "It may have been deleted, or the link is old.",
      conflict: "Read it again before changing it.",
      in_progress: "Wait a moment and look again.",
      key_reused: "Read it again to see whether it was done.",
      exhausted: "Wait a moment and try again.",
      unavailable: "Try again in a few minutes.",
      unknown_outcome: "Read it again before repeating it.",
      internal: "If it happens again, report it.",
    },
  },
  upload: {
    tooLarge: (max) =>
      max === null ? "The file is too large." : `The file is larger than ${max}.`,
    typeNotAllowed: (allowed) =>
      allowed.length === 0
        ? "This kind of file is not taken."
        : `This kind of file is not taken (it takes ${kindsOfFile(allowed)}).`,
    empty: "The file is empty.",
    expired: "The upload took too long. Choose the file again.",
    failed: "The file could not be sent.",
    notStored: {
      heading: "It was not saved",
      sentence:
        "A file did not arrive, and nothing was saved. Send it again or take it out, and save.",
    },
  },
};

/** In Spanish, in vos, as Argentina and Uruguay write; `SPANISH_CLIENT_COPY_TU` is in tú. */
export const SPANISH_CLIENT_COPY: ClientCopy = {
  value: {
    yes: "sí",
    no: "no",
    items: (count, exact) =>
      `${count}${exact ? "" : "+"} ${count === 1 ? "elemento" : "elementos"}`,
    quarter: (number) => `T${number}`,
    week: (number) => `Semana ${number}`,
    quarterOfYear: (number, year) => `T${number} de ${year}`,
    weekOfYear: (number, year) => `Semana ${number} de ${year}`,
  },
  list: {
    trash: "Papelera",
    noValue: "Sin valor",
    noAccess: "Sin acceso",
    notGrouped: "El servidor no contestó con grupos: esta lista no se puede agrupar ahí.",
  },
  record: {
    missing: (fields) => `Falta: ${fields.join(", ")}.`,
    deletes: (name) =>
      name === null ? "Este registro se elimina." : `«${name}» se elimina.`,
    conflict:
      "Alguien guardó este registro después de que lo abriste. No se pisó nada: volvé a leerlo.",
    refusedTogether: (refused, saved) =>
      `${saved.length === 0 ? "" : `Se guardó: ${saved.join(", ")}. `}No se guardó: ${refused.join(", ")}.`,
  },
  summary: { recorded: "Cambio registrado" },
  batch: {
    readonlyThere: (fields) => `Acá no se puede cambiar: ${fields.join(", ")}.`,
    draftKept: "Tenés un borrador de este registro. Guardalo o descartalo primero.",
  },
  failure: {
    unreachable: "No se pudo hablar con el servidor",
    failed: "No se pudo hacer",
    unexpected: "El servidor contestó otra cosa",
    status: (status) => `El servidor respondió ${status}`,
    retry: "Reintentar",
    kind: {
      // Never «pedido» for a request: in a sales system it is a customer's order.
      invalid: "Hay algo que corregir",
      unauthenticated: "No pudimos identificarte",
      permission_denied: "No tenés acceso",
      not_found: "No existe",
      conflict: "Alguien lo cambió antes",
      in_progress: "Todavía está en curso",
      key_reused: "Eso ya se envió",
      domain: "La operación fue rechazada",
      exhausted: "Demasiados intentos seguidos",
      unavailable: "El servicio no está disponible",
      unknown_outcome: "No se sabe si se hizo",
      internal: "Algo falló en el servidor",
    },
    next: {
      unauthenticated: "Si la sesión venció, hay que iniciarla de nuevo.",
      permission_denied: "Pedí acceso a quien lo administra.",
      not_found: "Puede que lo hayan eliminado, o el enlace es viejo.",
      conflict: "Volvé a leerlo antes de cambiarlo.",
      in_progress: "Esperá un momento y volvé a mirar.",
      key_reused: "Volvé a leerlo para ver si se hizo.",
      exhausted: "Esperá un momento y reintentá.",
      unavailable: "Reintentá en unos minutos.",
      unknown_outcome: "Volvé a leerlo antes de repetirlo.",
      internal: "Si vuelve a pasar, avisá a soporte.",
    },
  },
  upload: {
    tooLarge: (max) =>
      max === null ? "El archivo es demasiado grande." : `El archivo pesa más de ${max}.`,
    typeNotAllowed: (allowed) =>
      allowed.length === 0
        ? "Este tipo de archivo no se acepta."
        : `Este tipo de archivo no se acepta (se acepta ${kindsOfFile(allowed)}).`,
    empty: "El archivo está vacío.",
    expired: "La subida tardó demasiado. Elegí el archivo de nuevo.",
    failed: "No se pudo enviar el archivo.",
    notStored: {
      heading: "No se guardó",
      sentence:
        "Un archivo no llegó y no se guardó nada. Reintentalo o quitalo, y guardá de nuevo.",
    },
  },
};

/**
 * In Spanish, in tú — what most of the region writes (Bolivia, Perú, México…). Only what is said
 * TO the person changes; every other word is the vos table's, so the two never drift.
 */
export const SPANISH_CLIENT_COPY_TU: ClientCopy = {
  ...SPANISH_CLIENT_COPY,
  record: {
    ...SPANISH_CLIENT_COPY.record,
    conflict:
      "Alguien guardó este registro después de que lo abriste. No se pisó nada: vuelve a leerlo.",
  },
  batch: {
    ...SPANISH_CLIENT_COPY.batch,
    draftKept: "Tienes un borrador de este registro. Guárdalo o descártalo primero.",
  },
  failure: {
    ...SPANISH_CLIENT_COPY.failure,
    kind: { ...SPANISH_CLIENT_COPY.failure.kind, permission_denied: "No tienes acceso" },
    next: {
      ...SPANISH_CLIENT_COPY.failure.next,
      permission_denied: "Pide acceso a quien lo administra.",
      conflict: "Vuelve a leerlo antes de cambiarlo.",
      in_progress: "Espera un momento y vuelve a mirar.",
      key_reused: "Vuelve a leerlo para ver si se hizo.",
      exhausted: "Espera un momento y reintenta.",
      unavailable: "Reintenta en unos minutos.",
      unknown_outcome: "Vuelve a leerlo antes de repetirlo.",
      internal: "Si vuelve a pasar, avisa a soporte.",
    },
  },
  upload: {
    ...SPANISH_CLIENT_COPY.upload,
    expired: "La subida tardó demasiado. Elige el archivo de nuevo.",
    notStored: {
      heading: "No se guardó",
      sentence:
        "Un archivo no llegó y no se guardó nada. Reinténtalo o quítalo, y guarda de nuevo.",
    },
  },
};

/** A table as an application writes it: the words it says its own way, the rest in English. */
export type ClientWords = {
  readonly [Section in keyof ClientCopy]?: Partial<ClientCopy[Section]>;
};

let installed: ClientCopy = ENGLISH_CLIENT_COPY;

/**
 * Installs the words once, where the application starts. What the table does not say — a word a
 * newer version writes — is read in English, never as nothing.
 */
export function installClientCopy(words: ClientWords): void {
  installed = {
    value: { ...ENGLISH_CLIENT_COPY.value, ...words.value },
    list: { ...ENGLISH_CLIENT_COPY.list, ...words.list },
    record: { ...ENGLISH_CLIENT_COPY.record, ...words.record },
    summary: { ...ENGLISH_CLIENT_COPY.summary, ...words.summary },
    batch: { ...ENGLISH_CLIENT_COPY.batch, ...words.batch },
    failure: { ...ENGLISH_CLIENT_COPY.failure, ...words.failure },
    upload: { ...ENGLISH_CLIENT_COPY.upload, ...words.upload },
  };
}

/** The words in use. A plain read: they are installed before anything is written. */
export const clientCopy = (): ClientCopy => installed;
