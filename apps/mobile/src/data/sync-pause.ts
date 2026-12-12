import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
let paused = false;

const set = (value: boolean): void => {
  if (paused === value) return;
  paused = value;
  for (const listener of [...listeners]) listener();
};

/**
 * Stops syncing while the user Firebase has signed in and the user sync uploads as disagree: from
 * the moment a sign-in to an existing account starts until the app adopts it or the person
 * cancels (spec 9.5). Held in memory only: after a restart sync runs as the signed-in user.
 */
export const syncPause = {
  pause: (): void => {
    set(true);
  },
  resume: (): void => {
    set(false);
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  isPaused: (): boolean => paused,
};

export function useSyncPaused(): boolean {
  return useSyncExternalStore(syncPause.subscribe, syncPause.isPaused);
}
