import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useToday } from '../clock/ClockProvider';
import { t } from '../i18n';
import { permissionStep, type PermissionState } from '../lib/notification-view';
import { logger } from '../observability/logger';
import {
  explainPermission,
  openSystemSettings,
  readFridayMinutes,
  readPermission,
  readShowNames,
  requestPermission,
  writeFridayMinutes,
  writeShowNames,
} from '../platform/notifications';
import { schedule as runAfter } from '../platform/timer';
import { useToast } from '../ui/Toast';
import { useDataVersion } from './data-signal';
import { useDatabase } from './DatabaseProvider';
import { planAndSchedule } from './notification-plan';
import { outboxSignal } from './outbox-signal';
import { useOfficialStarts } from './OfficialDates';
import { useProfile } from './ProfileProvider';

/** The four reasons the app asks (spec 11.1). Each has its own short explanation. */
export type AskReason = 'friday' | 'yearly' | 'monthly' | 'islamic';

interface NotificationsApi {
  /** Null until the phone has answered, so nothing is cancelled by a guess. */
  readonly permission: PermissionState | null;
  readonly showNames: boolean;
  readonly setShowNames: (on: boolean) => void;
  /** Minutes after midnight the Friday note comes (R-FRI-04). */
  readonly fridayMinutes: number;
  readonly setFridayMinutes: (minutes: number) => void;
  /**
   * Spec 11.1: asks in context. Explains first, then shows the system dialog once. Resolves true
   * when notifications are allowed. After a refusal it never asks again and resolves false.
   */
  readonly ensure: (reason: AskReason) => Promise<boolean>;
  readonly openSettings: () => void;
}

const NotificationsContext = createContext<NotificationsApi | null>(null);

/** Writes made close together make one plan. */
const SETTLE_MS = 1_000;

/**
 * Spec 11.3: keeps the phone's scheduled notifications equal to the plan. It plans again when the
 * app opens or returns to the foreground, when the day changes, when anything is written on this
 * phone, when records arrive from the account, and when a setting changes. Everything it does is
 * logged, never shown: a failure here must not get in the way of giving.
 */
export function NotificationsProvider({
  children,
}: {
  readonly children: ReactNode;
}): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const { profile } = useProfile();
  const dataVersion = useDataVersion();
  // New announced dates move the Islamic-day notifications (R-HIJ-07).
  const officialStarts = useOfficialStarts();
  const [permission, setPermission] = useState<PermissionState | null>(null);
  const [showNames, setShowNamesState] = useState(readShowNames);
  const [fridayMinutes, setFridayMinutesState] = useState(readFridayMinutes);
  const [writes, setWrites] = useState(0);

  const latest = useRef({ permission, showNames, fridayMinutes, profile });
  latest.current = { permission, showNames, fridayMinutes, profile };
  const running = useRef(false);
  const again = useRef(false);
  /** True once if a plan was asked for while another was running; that one then runs again. */
  const takeRequest = useCallback((): boolean => {
    const asked = again.current;
    again.current = false;
    return asked;
  }, []);

  const planOnce = useCallback((): Promise<void> => planAndSchedule(db, latest.current), [db]);

  const replan = useCallback(async (): Promise<void> => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        await planOnce();
      } while (takeRequest());
    } catch (error: unknown) {
      logger.failure('notify.plan_failed', error);
    } finally {
      running.current = false;
    }
  }, [planOnce, takeRequest]);

  // The phone's answer, read when the app opens and each time it returns to the foreground. A
  // person can change it in the system settings while the app is away.
  useEffect(() => {
    const read = (): void => {
      readPermission().then(setPermission, (error: unknown) => {
        logger.failure('notify.permission_failed', error);
      });
    };
    read();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        read();
        setWrites((count) => count + 1);
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  // Any write on this phone (a reminder, a rule, the profile) can change the plan.
  useEffect(() => {
    let cancel: (() => void) | null = null;
    const unsubscribe = outboxSignal.subscribe(() => {
      cancel?.();
      cancel = runAfter(() => {
        setWrites((count) => count + 1);
      }, SETTLE_MS);
    });
    return () => {
      cancel?.();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    void replan();
  }, [
    replan,
    permission,
    showNames,
    fridayMinutes,
    today,
    dataVersion,
    writes,
    officialStarts,
    profile?.hijriAdjust,
    profile?.homeCountryCode,
    profile?.fridayReminder,
  ]);

  const ensure = useCallback(
    async (reason: AskReason): Promise<boolean> => {
      try {
        const step = permissionStep(await readPermission());
        if (step === 'proceed') return true;
        if (step === 'blocked') return false;
        const agreed = await explainPermission(t(`notify.ask.${reason}`));
        if (!agreed) return false;
        const granted = await requestPermission();
        setPermission(await readPermission());
        if (!granted) toast(t('notify.refused'));
        return granted;
      } catch (error: unknown) {
        // A failed ask leaves the feature working in the app, as a refusal does.
        logger.failure('notify.ask_failed', error);
        return false;
      }
    },
    [toast],
  );

  const setShowNames = useCallback((on: boolean): void => {
    writeShowNames(on);
    setShowNamesState(on);
  }, []);

  const setFridayMinutes = useCallback((minutes: number): void => {
    writeFridayMinutes(minutes);
    setFridayMinutesState(minutes);
  }, []);

  const openSettings = useCallback((): void => {
    openSystemSettings().catch((error: unknown) => {
      logger.failure('notify.settings_failed', error);
    });
  }, []);

  const api = useMemo<NotificationsApi>(
    () => ({
      permission,
      showNames,
      setShowNames,
      fridayMinutes,
      setFridayMinutes,
      ensure,
      openSettings,
    }),
    [permission, showNames, setShowNames, fridayMinutes, setFridayMinutes, ensure, openSettings],
  );
  return <NotificationsContext.Provider value={api}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsApi {
  const api = useContext(NotificationsContext);
  if (api === null) throw new Error('notifications.missing_provider');
  return api;
}
