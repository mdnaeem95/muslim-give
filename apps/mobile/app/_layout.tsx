import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AccountProvider } from '../src/auth/AccountProvider';
import { MergeProvider } from '../src/auth/MergeProvider';
import { SessionWatcher } from '../src/auth/SessionWatcher';
import { GuestProvider } from '../src/auth/GuestProvider';
import { ClockProvider } from '../src/clock/ClockProvider';
import { DatabaseProvider } from '../src/data/DatabaseProvider';
import { MonthlyGiving } from '../src/data/MonthlyGiving';
import { NotificationsProvider } from '../src/data/Notifications';
import { OfficialDates } from '../src/data/OfficialDates';
import { NotificationTaps } from '../src/data/NotificationTaps';
import { ProfileProvider } from '../src/data/ProfileProvider';
import { ReferenceLists } from '../src/data/ReferenceLists';
import { createClock } from '../src/lib/clock';
import { logger } from '../src/observability/logger';
import { startCrashReporting } from '../src/observability/sentry';
import { startAppCheck } from '../src/platform/app-check';
import { registerBackgroundTask } from '../src/platform/background-task';
import { configureNotifications } from '../src/platform/notifications';
import { useAppFonts } from '../src/platform/fonts';
import { holdSplash, useHideSplash } from '../src/platform/splash';
import { readSystemDay } from '../src/platform/system-clock';
import { SyncProvider } from '../src/sync/SyncProvider';
import { ToastProvider } from '../src/ui/Toast';

holdSplash();
startCrashReporting();
// Starts attesting before the first sync or sign-in; a failure to start is logged, not fatal.
startAppCheck();
// Android needs the notification channels before its permission dialog can show (spec 11.1).
configureNotifications();
// Spec 11.5: asks the system for the daily task. It may run it late or not at all; nothing relies on it.
registerBackgroundTask().catch((error: unknown) => {
  logger.failure('background.register_failed', error);
});

const systemClock = createClock(readSystemDay);

export default function RootLayout(): React.JSX.Element | null {
  const fontsAreReady = useAppFonts();
  useHideSplash(fontsAreReady);
  if (!fontsAreReady) return null;
  return (
    <ClockProvider clock={systemClock}>
      <StatusBar style="dark" />
      <DatabaseProvider>
        <ReferenceLists>
          <GuestProvider>
            <SyncProvider>
              <ProfileProvider>
                <OfficialDates>
                  <ToastProvider>
                    <NotificationsProvider>
                      <AccountProvider>
                        <MergeProvider>
                          <SessionWatcher />
                          <MonthlyGiving>
                            <NotificationTaps />
                            <Stack screenOptions={{ headerShown: false }}>
                              <Stack.Screen name="donation/[id]" />
                              <Stack.Screen name="donation/edit/[id]" />
                              <Stack.Screen
                                name="modals/create-account"
                                options={{ presentation: 'modal' }}
                              />
                              <Stack.Screen
                                name="modals/sign-in"
                                options={{ presentation: 'modal' }}
                              />
                              <Stack.Screen
                                name="modals/receipt"
                                options={{ presentation: 'modal' }}
                              />
                              <Stack.Screen
                                name="modals/duplicates"
                                options={{ presentation: 'modal' }}
                              />
                              <Stack.Screen
                                name="modals/export-everything"
                                options={{ presentation: 'modal', gestureEnabled: false }}
                              />
                              <Stack.Screen
                                name="modals/delete-account"
                                options={{ presentation: 'modal' }}
                              />
                              <Stack.Screen
                                name="modals/merge"
                                options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
                              />
                              <Stack.Screen
                                name="modals/welcome"
                                options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
                              />
                            </Stack>
                          </MonthlyGiving>
                        </MergeProvider>
                      </AccountProvider>
                    </NotificationsProvider>
                  </ToastProvider>
                </OfficialDates>
              </ProfileProvider>
            </SyncProvider>
          </GuestProvider>
        </ReferenceLists>
      </DatabaseProvider>
    </ClockProvider>
  );
}
