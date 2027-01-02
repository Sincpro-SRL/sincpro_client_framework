"use client";

import {
  isWorthSendingAgain,
  type Published,
  sendFile,
  type UploadAbout,
  uploadRefusalOf,
  type Uploads,
} from "@sincpro/client-framework/domains/files/entrypoints";
import { percentOf } from "@sincpro/client-framework/domains/files/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useCallback, useEffect, useRef, useState } from "react";

/** A file on its way, as a screen draws it. */
export type Upload = {
  /** Whether files can be sent here at all: the application gave `uploads`. */
  available: boolean;
  /** One is on its way. */
  isRunning: boolean;
  /** 0 to 100 while it goes — the scale of `DropZone` and `ProgressBar` —; `null` before. */
  percent: number | null;
  /** Why the last one was not taken, in the copy's words; `null` when nothing failed. */
  error: string | null;
  /** Whether the same file is worth sending again: nobody refused it (`isWorthSendingAgain`). */
  retryable: boolean;
  /** The name of the file being sent, or the last one that failed. */
  name: string | null;
  /** Sends it; the answer once its bytes are there, `undefined` when it failed or was cancelled. */
  send: (file: File) => Promise<Published | undefined>;
  /** Stops the one on its way, or forgets the one that failed: nothing is said, nothing is kept. */
  cancel: () => void;
  /** Sends the last file again — a new link is asked for, the old one may have ended. */
  retry: () => Promise<Published | undefined>;
};

const IDLE = { isRunning: false, percent: null, error: null, retryable: false, name: null };

/**
 * A file sent to where the application says (`GlobalContext uploads`, or `own`): its
 * progress, a cancel and a retry, and a refusal in the copy table's words — by the backend's
 * reason (`FILE_TOO_LARGE` and its limit, `FILE_TYPE_NOT_ALLOWED` and what it takes).
 *
 *     const upload = useUpload({ entity: "Organo", id, field: "foto" });
 *     <DropZone onFile={(file) => void upload.send(file)} busy={upload.isRunning}
 *       progress={upload.percent ?? 0} error={upload.error} onCancel={upload.cancel}
 *       onSendAgain={upload.retryable ? () => void upload.retry() : undefined} />
 *
 * Context: the state, never the drawing: a file field, a picture in a text and a screen of its own
 * draw it with whatever they like. Leaving the screen cancels what is
 * on its way.
 */
export function useUpload(about: UploadAbout, own?: Uploads): Upload {
  const { transport, uploads: given } = useGlobalContext();
  const uploads = own ?? given;
  const [state, setState] = useState<{
    isRunning: boolean;
    percent: number | null;
    error: string | null;
    retryable: boolean;
    name: string | null;
  }>(IDLE);
  const running = useRef<AbortController | null>(null);
  const last = useRef<File | null>(null);
  // The latest of what it is for: a send that starts later reads the record's id now.
  const now = useLatest({ about, uploads, transport });
  useEffect(() => () => running.current?.abort(), []);

  const send = useCallback(
    async (file: File): Promise<Published | undefined> => {
      const { about: target, uploads: where, transport: wire } = now.current;
      // Where the bytes go is REST's transport: without it, nothing is sent.
      if (where === undefined || wire === undefined) return undefined;
      running.current?.abort();
      const control = new AbortController();
      running.current = control;
      last.current = file;
      setState({ ...IDLE, isRunning: true, percent: 0, name: file.name });
      try {
        const published = await sendFile(wire, where, file, target, {
          signal: control.signal,
          onProgress: (fraction) =>
            !control.signal.aborted &&
            setState((was) => ({ ...was, percent: percentOf(fraction) })),
        });
        if (control.signal.aborted) return undefined;
        setState(IDLE);
        return published;
      } catch (error) {
        if (!control.signal.aborted)
          setState({
            ...IDLE,
            error: uploadRefusalOf(error),
            retryable: isWorthSendingAgain(error),
            name: file.name,
          });
        // Cancelled is not a failure: nothing is said. Another file in its place already says its
        // own progress.
        else if (running.current === control) setState(IDLE);
        return undefined;
      } finally {
        if (running.current === control) running.current = null;
      }
    },
    [now],
  );

  const cancel = useCallback(() => {
    if (running.current === null) setState(IDLE);
    else running.current.abort();
  }, []);
  const retry = useCallback(
    () => (last.current === null ? Promise.resolve(undefined) : send(last.current)),
    [send],
  );

  return {
    available: uploads !== undefined && transport !== undefined,
    ...state,
    send,
    cancel,
    retry,
  };
}
