import { remoteTable } from '@muslim-give/local-db';

/** What the watcher needs from Firestore: a signal each time something new arrives. */
export interface ChangeSource {
  /** Calls `onChange` for every document that is new or changed in a collection, the first call ignored by the caller. */
  watchCollection(
    name: string,
    onChange: () => void,
    onError: (error: unknown) => void,
  ): () => void;
  /** The same for one document under `singletons/`. */
  watchDocument(
    path: readonly string[],
    onChange: () => void,
    onError: (error: unknown) => void,
  ): () => void;
}

/**
 * Spec 8.4: while the app is in the foreground, a second phone's change is noticed within seconds.
 * A listener only says "something changed"; the ordinary pull then reads and applies it, so a
 * change arriving this way goes through exactly the same checks as one found by a periodic sync.
 *
 * Each listener's first event is Firestore describing what already exists, not a change, so it is
 * skipped. Anything that changed before the listener attached is found by the sync that starts
 * right after (the caller attaches first, then syncs). Returns a function that stops them all.
 */
export function startChangeWatch(
  source: ChangeSource,
  tables: readonly string[],
  onChange: () => void,
  onError: (error: unknown) => void,
): () => void {
  const stops: (() => void)[] = [];
  for (const table of tables) {
    const target = remoteTable(table);
    if (target === null) continue;
    let seenFirst = false;
    const changed = (): void => {
      if (seenFirst) onChange();
      seenFirst = true;
    };
    stops.push(
      target.single
        ? source.watchDocument(['singletons', target.name], changed, onError)
        : source.watchCollection(target.name, changed, onError),
    );
  }
  return () => {
    for (const stop of stops) stop();
  };
}

/** The part of the system's network report that matters here. */
export interface NetworkReport {
  readonly isConnected?: boolean;
}

/**
 * Spec 8.5: sync when the network comes back. Fires when a report says "connected" after any
 * report that did not; repeated "connected" reports (Wi-Fi to mobile data and so on) do nothing.
 */
export function createNetworkTrigger(onRegained: () => void): (report: NetworkReport) => void {
  let connected = false;
  return (report) => {
    const now = report.isConnected === true;
    if (now && !connected) onRegained();
    connected = now;
  };
}
