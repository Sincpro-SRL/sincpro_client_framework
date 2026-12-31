/** How a notice reads. `loading` is a step of something still going: it stays until the next of its key. */
export type UserNoticeVariant = "info" | "success" | "warning" | "danger" | "loading";

/**
 * What a person may do from a notice. `intent` says where it leads, in the application's words
 * (`"failed-prints"`): the application maps it to a screen, so a use case knows no route.
 */
export type UserNoticeAction = {
  readonly label: string;
  readonly intent: string;
};

/** What a person is told. Two notices with the same `key` are one: the new one takes its place. */
export type UserNotice = {
  /** What happened, in a sentence that stands on its own. */
  readonly title: string;
  /** The detail: the reason, what to do next. */
  readonly message?: string;
  /** `info` when none is given. */
  readonly variant?: UserNoticeVariant;
  readonly key?: string;
  readonly actions?: readonly UserNoticeAction[];
};

/**
 * How a use case tells the person what happened: the port each platform implements with what it
 * draws — a toast on the web, the phone's own.
 *
 *     this.notifier.notify({ key, title: "Printing", variant: "loading" });
 *     this.notifier.notify({ key, title: "Printed", variant: "success" });      the same notice
 *
 * Context: a job at night and a message from the queue have no screen to tell for them, and a
 * use case that reached for the screen would run on one platform only.
 */
export interface UserNotifier {
  notify(notice: UserNotice): void;
}
