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
import { useCallback, useEffect, useState } from "react";

/** One of several files on their way, or that did not arrive. */
export type SendingFile = {
  id: string;
  file: File;
  /** 0 to 100 while it goes; `null` before its turn. */
  percent: number | null;
  /** Why it was not taken, in the copy's words; `null` while it goes. */
  error: string | null;
  /** Whether the same file is worth sending again (`isWorthSendingAgain`). */
  retryable: boolean;
};

/** Several files being sent, as a screen draws them. */
export type UploadsInCourse = {
  /** Whether files can be sent here at all: the application gave `uploads`. */
  available: boolean;
  /** The ones on their way and the ones that failed, in the order they were given. */
  files: readonly SendingFile[];
  /** Sends one more; the answer once its bytes are there, `undefined` when it failed or was
   *  taken out. */
  send: (file: File) => { id: string; published: Promise<Published | undefined> };
  /** Sends a failed one again: another link is asked for. */
  retry: (id: string) => Promise<Published | undefined>;
  /** Takes one out: stops it if it goes, forgets it if it failed. */
  remove: (id: string) => void;
};

/** How many travel at a time: thirty photos over a phone's network, each a little, finish later
 *  than three by three, and all of them are half sent when it drops. */
const AT_ONCE = 3;

let given = 0;

/**
 * `useUpload` for several: a batch of photos, each with its progress, its refusal and its retry,
 * three at a time.
 *
 *     const uploads = useUploads({ entity: "Entrega", id, field: "fotos" });
 *     for (const file of files) void uploads.send(file).published.then(…);
 *     <Attachments files={[...stored, ...uploads.files.map(attachmentOfSending)]} … />
 *
 * Context: one file at a time is a field that holds one; a delivery is photographed ten times.
 * One that is refused does not stop the others, and leaving the screen stops them all.
 */
export function useUploads(about: UploadAbout, own?: Uploads): UploadsInCourse {
  const { transport, uploads: provided } = useGlobalContext();
  const uploads = own ?? provided;
  const [files, setFiles] = useState<readonly SendingFile[]>([]);
  // The latest of what they are for: one whose turn comes later reads the record's id then.
  const now = useLatest({ about, uploads, transport });
  const [course] = useState(() => ({
    controls: new Map<string, AbortController>(),
    waiting: [] as (() => void)[],
    running: 0,
  }));
  useEffect(
    () => () => {
      for (const control of course.controls.values()) control.abort();
    },
    [course],
  );

  const transfer = useCallback(
    async (id: string, file: File): Promise<Published | undefined> => {
      const control = new AbortController();
      const { signal } = control;
      course.controls.set(id, control);
      const say = (next: Partial<SendingFile>) => {
        if (signal.aborted) return;
        setFiles((was) => was.map((one) => (one.id === id ? { ...one, ...next } : one)));
      };
      if (course.running < AT_ONCE) course.running += 1;
      else await new Promise<void>((turn) => course.waiting.push(turn));
      try {
        const { about: target, uploads: where, transport: wire } = now.current;
        // Where the bytes go is REST's transport: without it, nothing is sent.
        if (signal.aborted || where === undefined || wire === undefined) return undefined;
        const published = await sendFile(wire, where, file, target, {
          signal,
          onProgress: (fraction) => say({ percent: percentOf(fraction) }),
        });
        if (signal.aborted) return undefined;
        setFiles((was) => was.filter((one) => one.id !== id));
        return published;
      } catch (error) {
        say({
          percent: null,
          error: uploadRefusalOf(error),
          retryable: isWorthSendingAgain(error),
        });
        return undefined;
      } finally {
        // Its place is the next one's, or nobody's.
        const next = course.waiting.shift();
        if (next === undefined) course.running -= 1;
        else next();
      }
    },
    [course, now],
  );

  const available = uploads !== undefined && transport !== undefined;
  const send = useCallback(
    (file: File) => {
      given += 1;
      const id = `sending-${given}`;
      // Nowhere to send it: as `useUpload`, nothing is kept.
      if (!available) return { id, published: Promise.resolve(undefined) };
      setFiles((was) => [...was, { id, file, percent: null, error: null, retryable: false }]);
      return { id, published: transfer(id, file) };
    },
    [transfer, available],
  );
  const shown = useLatest(files);
  const retry = useCallback(
    (id: string): Promise<Published | undefined> => {
      const one = shown.current.find((sending) => sending.id === id);
      if (one === undefined || one.error === null) return Promise.resolve(undefined);
      setFiles((was) =>
        was.map((sending) =>
          sending.id === id ? { ...sending, error: null, retryable: false } : sending,
        ),
      );
      return transfer(id, one.file);
    },
    [shown, transfer],
  );
  const remove = useCallback(
    (id: string) => {
      course.controls.get(id)?.abort();
      course.controls.delete(id);
      setFiles((was) => was.filter((one) => one.id !== id));
    },
    [course],
  );

  return {
    available,
    files,
    send,
    retry,
    remove,
  };
}
