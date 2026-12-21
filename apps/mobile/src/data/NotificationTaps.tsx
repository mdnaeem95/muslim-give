import { answerPending, findPendingOccurrence, type AnswerOutcome } from '@muslim-give/local-db';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { answerToast, tapTarget } from '../lib/notification-tap';
import { logger } from '../observability/logger';
import { useNotificationReply } from '../platform/notifications';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { useToast } from '../ui/Toast';
import { dataSignal } from './data-signal';
import { useDatabase } from './DatabaseProvider';

/**
 * Spec 11.2: a tap on a notification opens the matching screen with its preset, and the buttons on
 * a monthly question ("Yes, log it", "It didn't") are applied here, with the whole app running. It
 * sits inside the monthly generator, so the month the notification is about already exists. Each
 * response is handled once, including the one that opened the app from closed.
 */
export function NotificationTaps(): null {
  const db = useDatabase();
  const router = useRouter();
  const toast = useToast();
  const reply = useNotificationReply();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (reply === null || handled.current === reply.id) return;
    handled.current = reply.id;
    const target = tapTarget(reply.data, reply.action);
    if (target === null) return;
    try {
      switch (target.kind) {
        case 'log':
          router.navigate({
            pathname: '/log',
            params:
              target.param === 'occasion' ? { occasion: target.value } : { reminder: target.value },
          });
          return;
        case 'dashboard':
          router.navigate('/dashboard');
          return;
        case 'answer': {
          const occurrenceId = findPendingOccurrence(db, target.ruleId, target.month);
          const outcome: AnswerOutcome =
            occurrenceId === null
              ? { status: 'not_found' }
              : answerPending(
                  db,
                  occurrenceId,
                  target.wentOut,
                  readSystemInstant(),
                  readSystemMillis(),
                );
          // The Dashboard and the Log read the records again when this is emitted.
          dataSignal.emit();
          const message = answerToast(outcome, t);
          if (message !== null) toast(message.message, message.tone);
          router.navigate('/dashboard');
          return;
        }
      }
    } catch (error: unknown) {
      logger.failure('notify.tap_failed', error);
    }
  }, [reply, db, router, toast]);

  return null;
}
