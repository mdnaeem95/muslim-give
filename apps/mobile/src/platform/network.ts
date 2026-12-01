import { addNetworkStateListener } from 'expo-network';
import type { NetworkReport } from '../lib/change-watch';

/** Calls `listener` whenever the phone's connection changes; the returned function stops it. */
export function watchNetwork(listener: (report: NetworkReport) => void): () => void {
  const subscription = addNetworkStateListener(listener);
  return () => {
    subscription.remove();
  };
}
