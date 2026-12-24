import {
  initialDraft,
  initialMonthly,
  initialReminder,
  resetAfterSave,
  resolveReminderLabel,
  turnMonthly,
  type DonationDraft,
  type FormContext,
  type FormErrors,
  type MonthlyDraft,
  type ReminderDraft,
} from '@muslim-give/domain';
import {
  allDonations,
  latestDonations,
  readBudget,
  readDonation,
  readReminder,
  recipientNames,
  saveDonation,
  saveMonthly,
  type StoredDonation,
  type StoredProfile,
} from '@muslim-give/local-db';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert as NativeAlert } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { useToday } from '../../src/clock/ClockProvider';
import { useDataVersion } from '../../src/data/data-signal';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useNotifications } from '../../src/data/Notifications';
import { useProfile } from '../../src/data/ProfileProvider';
import { useReceiptCounts } from '../../src/data/useReceiptCounts';
import { DonationForm } from '../../src/forms/DonationForm';
import { t } from '../../src/i18n';
import {
  buildBudgetView,
  liveBudgetHint,
  savedToast,
  type BudgetView,
} from '../../src/lib/budget-view';
import { toDashboardEntry } from '../../src/lib/dashboard-view';
import { fridayIdFromParam, presetFromFriday } from '../../src/lib/friday-view';
import { occasionFromParam } from '../../src/lib/islamic-view';
import { describeDonation } from '../../src/lib/log-view';
import { backfillQuestion, setupMessage } from '../../src/lib/monthly-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import { entryTag } from '../../src/lib/receipt-view';
import {
  monthDayText,
  presetFromReminder,
  reminderIdFromParam,
  suggestedLabel,
} from '../../src/lib/reminder-view';
import { logger } from '../../src/observability/logger';
import { newId } from '../../src/platform/random';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Card } from '../../src/ui/Card';
import { EmptyState } from '../../src/ui/EmptyState';
import { ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';

const RECENT_COUNT = 5;

export default function LogScreen(): React.JSX.Element {
  const { profile } = useProfile();
  if (profile === null) {
    return (
      <Screen>
        <AppText variant="title">{t('tabs.log.label')}</AppText>
        <AppText muted>{t('db.failed.body')}</AppText>
      </Screen>
    );
  }
  return <LogForm profile={profile} />;
}

function LogForm({ profile }: { readonly profile: StoredProfile }): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const account = useAccount();
  const router = useRouter();
  const notifications = useNotifications();
  const context: FormContext = {
    home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
    maritalStatus: profile.maritalStatus,
    today,
  };
  const [draft, setDraft] = useState<DonationDraft>(() => initialDraft(context));
  const [monthly, setMonthly] = useState<MonthlyDraft>(() => initialMonthly(today));
  const [reminder, setReminder] = useState<ReminderDraft>(initialReminder);
  // Set while the form came from a yearly reminder, so the saved entry says so (R-LOG-07).
  const [source, setSource] = useState<'reminder' | 'repeat_friday' | undefined>(undefined);
  const [errors, setErrors] = useState<FormErrors>({});
  const [recent, setRecent] = useState<readonly StoredDonation[]>(() =>
    latestDonations(db, RECENT_COUNT),
  );

  // The special-day card on the Dashboard opens this tab with an occasion (spec 10.3). It is used
  // once and then cleared, so it never overwrites what the person chooses later.
  const { occasion: occasionParam } = useLocalSearchParams<{ occasion?: string }>();
  useEffect(() => {
    const preset = occasionFromParam(occasionParam);
    if (preset === undefined) return;
    setDraft((current) => ({ ...current, occasion: preset }));
    router.setParams({ occasion: undefined });
  }, [occasionParam, router]);

  // "Log donation" on a yearly reminder opens this tab with the reminder's ID (R-LOG-07). It is read
  // once and then cleared, like the occasion above.
  const { reminder: reminderParam } = useLocalSearchParams<{ reminder?: string }>();
  useEffect(() => {
    const id = reminderIdFromParam(reminderParam);
    if (id === undefined) return;
    router.setParams({ reminder: undefined });
    const found = readReminder(db, id);
    if (found === null) {
      toast(t('reminder.preset.missing'), 'over');
      return;
    }
    const preset = presetFromReminder(found, {
      home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
      maritalStatus: profile.maritalStatus,
      today,
    });
    setDraft(preset.draft);
    setReminder(preset.reminder);
    setSource('reminder');
    setErrors({});
  }, [reminderParam, db, router, toast, profile, today]);

  // "Log {amount} to {recipient} again" on the Friday card opens this tab with last Friday's gift.
  const { friday: fridayParam } = useLocalSearchParams<{ friday?: string }>();
  useEffect(() => {
    const id = fridayIdFromParam(fridayParam);
    if (id === undefined) return;
    router.setParams({ friday: undefined });
    const found = readDonation(db, id);
    if (found === null) {
      toast(t('friday.preset.missing'), 'over');
      return;
    }
    setDraft(
      presetFromFriday(found, {
        home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
        maritalStatus: profile.maritalStatus,
        today,
      }),
    );
    setReminder(initialReminder);
    setSource('repeat_friday');
    setErrors({});
  }, [fridayParam, db, router, toast, profile, today]);

  const update = (next: DonationDraft): void => {
    setDraft(next);
    setErrors({});
  };
  const homeCountry = profile.homeCountryCode;
  const homeCurrency = profile.homeCurrency;
  const budgetNow = useCallback(
    (): BudgetView =>
      buildBudgetView(
        allDonations(db).map(toDashboardEntry),
        readBudget(db),
        { homeCountry, homeCurrency },
        today,
      ),
    [db, homeCountry, homeCurrency, today],
  );
  const [monthBudget, setMonthBudget] = useState<BudgetView>(budgetNow);
  // The tabs stay mounted, so a budget changed on the Budget tab, or an entry deleted from its detail, is read again when this tab shows.
  const dataVersion = useDataVersion();
  const receiptsByEntry = useReceiptCounts();
  // A charity typed on an earlier gift is offered again under "Used before" (spec 10.1).
  const usedCharities = useMemo(() => recipientNames(db, 'charity'), [db, dataVersion]);
  useFocusEffect(
    useCallback(() => {
      setMonthBudget(budgetNow());
      setRecent(latestDonations(db, RECENT_COUNT));
    }, [budgetNow, db, dataVersion]),
  );

  const monthlyOn = monthly.on;
  const overseas = draft.where === 'overseas';
  const currency = overseas ? draft.currency : profile.homeCurrency;
  const budgetHint =
    currency === null || monthlyOn
      ? null
      : liveBudgetHint({
          view: monthBudget,
          amountText: draft.amountText,
          currency,
          countsTowardsBudget: !overseas,
          date: draft.date,
          today,
          tell: t,
        });

  const submit = (amountConfirmed: boolean): void => {
    try {
      const before = monthBudget;
      const wallMillis = readSystemMillis();
      const outcome = saveDonation(db, {
        draft,
        context,
        id: newId(wallMillis),
        now: readSystemInstant(),
        wallMillis,
        amountConfirmed,
        ...(source === undefined ? {} : { source }),
        ...(reminder.on
          ? {
              reminder: {
                id: newId(wallMillis),
                label: resolveReminderLabel(reminder.label, suggestedLabel(draft, t)),
              },
            }
          : {}),
      });
      switch (outcome.status) {
        case 'invalid':
          setErrors(outcome.errors);
          return;
        case 'confirm_amount':
          NativeAlert.alert(
            t('log.confirm.title'),
            t('log.confirm.message', {
              amount: formatMinor(outcome.amountMinor, outcome.currency),
            }),
            [
              { text: t('log.confirm.no'), style: 'cancel' },
              {
                text: t('log.confirm.yes'),
                onPress: () => {
                  submit(true);
                },
              },
            ],
          );
          return;
        case 'failed':
          logger.error('log.save_failed', { code: outcome.code });
          toast(t('log.failed'), 'over');
          return;
        case 'saved': {
          setDraft(resetAfterSave(draft, context));
          setReminder(initialReminder);
          setSource(undefined);
          setErrors({});
          setRecent(latestDonations(db, RECENT_COUNT));
          const after = budgetNow();
          setMonthBudget(after);
          const savedMessage = savedToast(
            formatMinor(outcome.amountMinor, outcome.currency),
            before,
            after,
            profile.homeCurrency,
            t,
          );
          const reminderNote =
            outcome.reminder === null
              ? ''
              : ` ${t(
                  outcome.reminder.action === 'created'
                    ? 'reminder.saved.created'
                    : 'reminder.saved.updated',
                  { date: monthDayText(outcome.reminder.monthDay) },
                )}`;
          toast(`${savedMessage.message}${reminderNote}`, savedMessage.tone);
          account.evaluatePrompt();
          return;
        }
      }
    } catch (error: unknown) {
      logger.failure('log.save_failed', error);
      toast(t('log.failed'), 'over');
    }
  };

  const submitMonthly = (amountConfirmed: boolean, backfill: boolean | null): void => {
    try {
      const wallMillis = readSystemMillis();
      const outcome = saveMonthly(db, {
        draft,
        monthly,
        context,
        id: newId(wallMillis),
        now: readSystemInstant(),
        wallMillis,
        amountConfirmed,
        backfill,
      });
      switch (outcome.status) {
        case 'invalid':
          setErrors(outcome.errors);
          return;
        case 'confirm_amount':
          NativeAlert.alert(
            t('log.confirm.title'),
            t('log.confirm.message', {
              amount: formatMinor(outcome.amountMinor, outcome.currency),
            }),
            [
              { text: t('log.confirm.no'), style: 'cancel' },
              {
                text: t('log.confirm.yes'),
                onPress: () => {
                  submitMonthly(true, backfill);
                },
              },
            ],
          );
          return;
        case 'ask_backfill': {
          const question = backfillQuestion(outcome.startMonth, outcome.months, t);
          NativeAlert.alert(question.title, question.message, [
            {
              text: t('monthly.backfill.no'),
              onPress: () => {
                submitMonthly(amountConfirmed, false);
              },
            },
            {
              text: t('monthly.backfill.yes'),
              onPress: () => {
                submitMonthly(amountConfirmed, true);
              },
            },
          ]);
          return;
        }
        case 'failed':
          logger.error('log.save_failed', { code: outcome.code });
          toast(t('log.failed'), 'over');
          return;
        case 'saved':
          setDraft(resetAfterSave(draft, context));
          setReminder(initialReminder);
          setSource(undefined);
          setMonthly(initialMonthly(today));
          setErrors({});
          setRecent(latestDonations(db, RECENT_COUNT));
          setMonthBudget(budgetNow());
          toast(setupMessage(outcome, t));
          // Spec 11.1: a month that waits for "Did it go out?" can only remind through a notification.
          if (monthly.mode === 'confirm') void notifications.ensure('monthly');
          return;
      }
    } catch (error: unknown) {
      logger.failure('log.save_failed', error);
      toast(t('log.failed'), 'over');
    }
  };

  return (
    <Screen>
      <AppText variant="title">{t('tabs.log.label')}</AppText>

      <DonationForm
        profile={profile}
        draft={draft}
        errors={errors}
        today={today}
        amountHint={budgetHint}
        usedCharities={usedCharities}
        submitLabel={monthlyOn ? t('monthly.save') : t('log.save')}
        monthly={{
          value: monthly,
          onToggle: (on) => {
            const next = turnMonthly(draft, monthly, on);
            setDraft(next.draft);
            setMonthly(next.monthly);
            setErrors({});
          },
          onChange: (next) => {
            setMonthly(next);
            setErrors({});
          },
        }}
        reminder={{
          value: reminder,
          suggested: suggestedLabel(draft, t),
          onToggle: (on) => {
            setReminder((current) => ({ ...current, on }));
            // Spec 11.1: the first time "Remind me every year" is ticked, ask in context.
            if (on) void notifications.ensure('yearly');
          },
          onChange: (label) => {
            setReminder((current) => ({ ...current, label }));
          },
        }}
        onChange={update}
        onSubmit={() => {
          if (monthlyOn) submitMonthly(false, null);
          else submit(false);
        }}
      />

      <Card>
        <AppText variant="heading">{t('log.recent.title')}</AppText>
        {recent.length === 0 ? (
          <EmptyState message={t('log.recent.empty')} />
        ) : (
          recent.map((donation, index) => {
            const line = describeDonation(donation, t);
            const tag = entryTag(
              {
                recurring: donation.source === 'recurring',
                receipts: receiptsByEntry.get(donation.id),
              },
              t,
            );
            return (
              <ListRow
                key={donation.id}
                title={line.title}
                subtitle={line.subtitle}
                tag={tag?.text}
                tagSpoken={tag?.spoken}
                trailing={formatMinor(donation.amountMinor, donation.currency)}
                trailingSpoken={spokenMinor(donation.amountMinor, donation.currency)}
                onPress={() => {
                  router.push({ pathname: '/donation/[id]', params: { id: donation.id } });
                }}
                divider={index < recent.length - 1}
              />
            );
          })
        )}
      </Card>
    </Screen>
  );
}
