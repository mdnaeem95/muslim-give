import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ClockProvider } from '../src/clock/ClockProvider';
import { DatabaseProvider } from '../src/data/DatabaseProvider';
import { createClock } from '../src/lib/clock';
import { startCrashReporting } from '../src/observability/sentry';
import { useAppFonts } from '../src/platform/fonts';
import { readSystemDay } from '../src/platform/system-clock';
import { ToastProvider } from '../src/ui/Toast';

startCrashReporting();

const systemClock = createClock(readSystemDay);

export default function RootLayout(): React.JSX.Element | null {
  const fontsAreReady = useAppFonts();
  if (!fontsAreReady) return null;
  return (
    <ClockProvider clock={systemClock}>
      <StatusBar style="dark" />
      <DatabaseProvider>
        <ToastProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </ToastProvider>
      </DatabaseProvider>
    </ClockProvider>
  );
}
