import { PULL_ORDER } from '@muslim-give/local-db';
import { createNetworkTrigger, startChangeWatch, type ChangeSource } from './change-watch';

interface Listener {
  readonly kind: 'collection' | 'document';
  readonly target: string;
  readonly fire: () => void;
  readonly fail: (error: unknown) => void;
  stopped: boolean;
}

function fakeSource(): { readonly source: ChangeSource; readonly listeners: Listener[] } {
  const listeners: Listener[] = [];
  const add = (
    kind: 'collection' | 'document',
    target: string,
    onChange: () => void,
    onError: (error: unknown) => void,
  ): (() => void) => {
    const listener: Listener = { kind, target, fire: onChange, fail: onError, stopped: false };
    listeners.push(listener);
    return () => {
      listener.stopped = true;
    };
  };
  return {
    listeners,
    source: {
      watchCollection: (name, onChange, onError) => add('collection', name, onChange, onError),
      watchDocument: (path, onChange, onError) =>
        add('document', path.join('/'), onChange, onError),
    },
  };
}

describe('startChangeWatch', () => {
  it('watches every synced table: collections by name, the three singletons by path', () => {
    const { source, listeners } = fakeSource();
    startChangeWatch(source, PULL_ORDER, jest.fn(), jest.fn());
    expect(listeners).toHaveLength(PULL_ORDER.length);
    expect(listeners.filter((l) => l.kind === 'collection').map((l) => l.target)).toEqual([
      'eidPlans',
      'recurringRules',
      'donations',
      'recurringOccurrences',
      'receipts',
      'eidPeople',
      'eidPacketGroups',
      'reminders',
    ]);
    expect(listeners.filter((l) => l.kind === 'document').map((l) => l.target)).toEqual([
      'singletons/profile',
      'singletons/budget',
      'singletons/promptState',
    ]);
  });

  it('ignores the first event of each listener, which only describes what exists', () => {
    const { source, listeners } = fakeSource();
    const onChange = jest.fn();
    startChangeWatch(source, ['donations', 'profile'], onChange, jest.fn());
    for (const listener of listeners) listener.fire();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports every later event, from a collection and from a singleton', () => {
    const { source, listeners } = fakeSource();
    const onChange = jest.fn();
    startChangeWatch(source, ['donations', 'profile'], onChange, jest.fn());
    const [donations, profile] = listeners;
    donations?.fire();
    donations?.fire();
    expect(onChange).toHaveBeenCalledTimes(1);
    profile?.fire();
    profile?.fire();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('passes a listener failure to the caller', () => {
    const { source, listeners } = fakeSource();
    const onError = jest.fn();
    startChangeWatch(source, ['donations'], jest.fn(), onError);
    const failure = { code: 'firestore/permission-denied' };
    listeners[0]?.fail(failure);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('skips a table the cloud does not know', () => {
    const { source, listeners } = fakeSource();
    startChangeWatch(source, ['not_a_table', 'donations'], jest.fn(), jest.fn());
    expect(listeners.map((l) => l.target)).toEqual(['donations']);
  });

  it('stops every listener when stopped', () => {
    const { source, listeners } = fakeSource();
    const stop = startChangeWatch(source, PULL_ORDER, jest.fn(), jest.fn());
    expect(listeners.every((l) => !l.stopped)).toBe(true);
    stop();
    expect(listeners.every((l) => l.stopped)).toBe(true);
  });
});

describe('createNetworkTrigger', () => {
  it('fires when the connection comes back after being lost', () => {
    const onRegained = jest.fn();
    const report = createNetworkTrigger(onRegained);
    report({ isConnected: true });
    expect(onRegained).toHaveBeenCalledTimes(1);
    report({ isConnected: false });
    expect(onRegained).toHaveBeenCalledTimes(1);
    report({ isConnected: true });
    expect(onRegained).toHaveBeenCalledTimes(2);
  });

  it('does not fire again while the connection stays up (Wi-Fi to mobile data)', () => {
    const onRegained = jest.fn();
    const report = createNetworkTrigger(onRegained);
    report({ isConnected: true });
    report({ isConnected: true });
    report({ isConnected: true });
    expect(onRegained).toHaveBeenCalledTimes(1);
  });

  it('treats a report without a connection value as offline', () => {
    const onRegained = jest.fn();
    const report = createNetworkTrigger(onRegained);
    report({});
    expect(onRegained).not.toHaveBeenCalled();
    report({ isConnected: false });
    expect(onRegained).not.toHaveBeenCalled();
    report({ isConnected: true });
    expect(onRegained).toHaveBeenCalledTimes(1);
  });
});
