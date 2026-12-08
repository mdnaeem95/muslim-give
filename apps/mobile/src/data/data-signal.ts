import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
let version = 0;

/**
 * Tells the screens that records arrived from the account (spec 8.4), for example the first pull
 * after signing in on a new phone. Screens that read the database on focus read it again.
 */
export const dataSignal = {
  emit: (): void => {
    version += 1;
    for (const listener of [...listeners]) listener();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  version: (): number => version,
};

/** A number that changes whenever records arrive from the account. */
export function useDataVersion(): number {
  return useSyncExternalStore(dataSignal.subscribe, dataSignal.version);
}
