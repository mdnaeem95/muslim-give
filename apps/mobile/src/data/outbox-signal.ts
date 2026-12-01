const listeners = new Set<() => void>();

/**
 * Tells the sync that a change was queued for upload (spec 8.5, "2 seconds after the last local
 * write"). The database layer emits it; the sync listens. Neither knows about the other.
 */
export const outboxSignal = {
  emit: (): void => {
    for (const listener of [...listeners]) listener();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
