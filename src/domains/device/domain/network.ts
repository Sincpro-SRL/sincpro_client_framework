/** What a platform says of its connection. */
export type NetworkReading = {
  /** There is a network, and the platform does not say that the internet is out of reach. */
  readonly connected: boolean;
  /** Which one, when the platform knows: `wifi`, `cellular`, `ethernet`… */
  readonly kind?: string;
};

/**
 * The platform's connection: the port each one implements with its own technology —
 * `navigator.onLine` and its events in a browser, the system's on a phone.
 *
 * Context: a platform only says that there is a network. Whether there is internet for this
 * application is `Connectivity`'s to decide, the same on all of them.
 */
export interface Network {
  /** What the platform says now. */
  read(): NetworkReading | Promise<NetworkReading>;
  /** Calls `listener` each time the platform says it changed; answers the way to stop. */
  watch(listener: () => void): () => void;
}
