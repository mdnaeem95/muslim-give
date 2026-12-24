import {
  CATEGORIES,
  buildDashboard,
  islamicDay,
  showDashboardAccountBar,
} from '@muslim-give/domain';
import {
  allDonations,
  answerPending,
  listReminders,
  pendingMonths,
  readBudget,
  type PendingMonth,
  type StoredDonation,
  type StoredReminder,
  type StoredProfile,
} from '@muslim-give/local-db';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { useToday } from '../../src/clock/ClockProvider';
import { useDataVersion } from '../../src/data/data-signal';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useReceiptCounts } from '../../src/data/useReceiptCounts';
import { useNotifications } from '../../src/data/Notifications';
import { useOfficialStarts } from '../../src/data/OfficialDates';
import { useProfile } from '../../src/data/ProfileProvider';
import { t } from '../../src/i18n';
import { budgetMessage, buildBudgetView } from '../../src/lib/budget-view';
import {
  categoryRows,
  countKey,
  currentMonthIndex,
  greetingKey,
  historyRows,
  monthNameKey,
  monthRows,
  occasionRows,
  overseasDetail,
  recipientRows,
  relationshipRows,
  toDashboardEntry,
  yearTotalKey,
  type HistoryFilter,
} from '../../src/lib/dashboard-view';
import { formatCivilDate, formatHijriDate } from '../../src/lib/format';
import { fridayCard } from '../../src/lib/friday-view';
import { specialCard, upcomingLine } from '../../src/lib/islamic-view';
import { joinLabel } from '../../src/lib/labels';
import { heroTone } from '../../src/lib/meter';
import { describeDonation } from '../../src/lib/log-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import { entryTag } from '../../src/lib/receipt-view';
import { confirmQuestion, confirmSpoken } from '../../src/lib/monthly-view';
import { dueCards } from '../../src/lib/reminder-view';
import { logger } from '../../src/observability/logger';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import type { ChartRow } from '../../src/lib/chart';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { BarChart } from '../../src/ui/BarChart';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { ColumnChart } from '../../src/ui/ColumnChart';
import { EmptyState } from '../../src/ui/EmptyState';
import { Kpi } from '../../src/ui/Kpi';
import { ListRow } from '../../src/ui/ListRow';
import { Meter } from '../../src/ui/Meter';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

/** How many entries the History list shows (spec 10.3). */
const HISTORY_COUNT = 10;

export default function DashboardScreen(): React.JSX.Element {
  const { profile } = useProfile();
  const router = useRouter();
  // Spec 9.1 step 3: the Dashboard shows first, then the Welcome card opens over it, once.
  const needsWelcome = profile !== null && !profile.welcomeSeen;
  useEffect(() => {
    if (needsWelcome) router.push('/modals/welcome');
  }, [needsWelcome, router]);
  if (profile === null) {
    return (
      <Screen>
        <AppText variant="title">{t('tabs.dashboard.label')}</AppText>
        <AppText muted>{t('db.failed.body')}</AppText>
      </Screen>
    );
  }
  return <Dashboard profile={profile} />;
}

function Dashboard({ profile }: { readonly profile: StoredProfile }): React.JSX.Element {
  const { save } = useProfile();
  const notifications = useNotifications();
  const db = useDatabase();
  const today = useToday();
  const officialStarts = useOfficialStarts();
  const { space } = useTheme();
  const [donations, setDonations] = useState<readonly StoredDonation[]>(() => allDonations(db));
  const [budget, setBudget] = useState(() => readBudget(db));
  const [pending, setPending] = useState<readonly PendingMonth[]>(() => pendingMonths(db));
  const [reminders, setReminders] = useState<readonly StoredReminder[]>(() => listReminders(db));
  const toast = useToast();
  const [year, setYear] = useState(() => Number(today.slice(0, 4)));
  const [filter, setFilter] = useState<HistoryFilter>('all');
  // The tabs stay mounted, so entries saved on the Log tab are read again whenever this one shows.
  // `dataVersion` changes when records arrive from the account, so they show without a tab switch.
  const dataVersion = useDataVersion();
  const receiptsByEntry = useReceiptCounts();
  useFocusEffect(
    useCallback(() => {
      setDonations(allDonations(db));
      setBudget(readBudget(db));
      setPending(pendingMonths(db));
      setReminders(listReminders(db));
    }, [db, dataVersion]),
  );
  const currency = profile.homeCurrency;
  const view = useMemo(
    () =>
      buildDashboard(
        donations.map(toDashboardEntry),
        { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
        today,
        year,
      ),
    [donations, profile.homeCountryCode, profile.homeCurrency, today, year],
  );
  const month = useMemo(
    () =>
      buildBudgetView(
        donations.map(toDashboardEntry),
        budget,
        { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
        today,
      ),
    [donations, budget, profile.homeCountryCode, profile.homeCurrency, today],
  );
  const router = useRouter();
  const account = useAccount();
  // Rule R-HIJ-06: outside the table there is no Hijri date, never a wrong one.
  const day = islamicDay(today, profile.hijriAdjust, officialStarts);
  const hijri = day.hijri;
  const card = specialCard(day, profile.homeCountryCode, t);
  const upcoming = upcomingLine(day, t);
  const dates = dueCards(reminders, today, t);
  const friday = fridayCard(
    {
      donations,
      profile,
      home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
      today,
    },
    t,
  );
  const greeting = t(greetingKey(profile.name), { name: profile.name });
  const history = historyRows(donations, filter, HISTORY_COUNT);

  // R-REC-06: "Yes, log it" and "It didn't" for a month of an Ask-me-each-month rule.
  const answer = (item: PendingMonth, wentOut: boolean): void => {
    try {
      const outcome = answerPending(
        db,
        item.occurrenceId,
        wentOut,
        readSystemInstant(),
        readSystemMillis(),
      );
      setDonations(allDonations(db));
      setPending(pendingMonths(db));
      switch (outcome.status) {
        case 'logged':
          toast(t('log.saved', { amount: formatMinor(outcome.amountMinor, outcome.currency) }));
          return;
        case 'declined':
          toast(t('monthly.confirm.skipped'));
          return;
        case 'not_found':
          return;
        case 'failed':
          logger.error('monthly.answer_failed', { code: outcome.code });
          toast(t('monthly.confirm.failed'), 'over');
          return;
      }
    } catch (error: unknown) {
      logger.failure('monthly.answer_failed', error);
      toast(t('monthly.confirm.failed'), 'over');
    }
  };

  return (
    <Screen>
      <AppText variant="title">{greeting}</AppText>
      <AppText>{formatCivilDate(today)}</AppText>
      {hijri === null ? null : (
        <AppText muted>
          {upcoming === null ? formatHijriDate(hijri) : `${formatHijriDate(hijri)} ${upcoming}`}
        </AppText>
      )}

      {card === null ? null : (
        <Card tone="hero">
          <AppText variant="heading" color="heroAccent">
            {card.title}
          </AppText>
          <AppText>{card.body}</AppText>
          {card.expectedNote === null ? null : (
            <AppText variant="caption" muted>
              {card.expectedNote}
            </AppText>
          )}
          <Button
            label={t('islamic.log')}
            tone="onHero"
            accessibilityLabel={t('islamic.log.accessibility', { name: card.title })}
            onPress={() => {
              router.push({ pathname: '/log', params: { occasion: card.occasion } });
            }}
          />
          {notifications.permission === 'undetermined' ? (
            <Button
              label={t('notify.islamic.remind')}
              tone="onHero"
              onPress={() => {
                // Spec 11.1: one of the four places where notifications are asked for, in context.
                void notifications.ensure('islamic');
              }}
            />
          ) : null}
        </Card>
      )}

      {friday === null ? null : (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <AppText variant="heading">{friday.title}</AppText>
              <AppText>{friday.body}</AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('friday.dismiss.accessibility')}
              onPress={() => {
                // R-FRI-02: stays away for the rest of today, and is back on the next Friday.
                save({ fridayDismissedDate: today });
              }}
              style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
            >
              <AppText color="primaryText" weight="semibold" center>
                {t('friday.dismiss')}
              </AppText>
            </Pressable>
          </View>
          <Button
            label={friday.action}
            accessibilityLabel={friday.actionSpoken}
            onPress={() => {
              router.push(
                friday.repeatId === null
                  ? '/log'
                  : { pathname: '/log', params: { friday: friday.repeatId } },
              );
            }}
          />
        </Card>
      )}

      {dates.length === 0 ? null : (
        <Card>
          <AppText variant="heading">{t('reminder.dashboard.title')}</AppText>
          {dates.map((item) => (
            <View key={item.id} style={{ gap: space.xs }}>
              <View
                accessible
                accessibilityLabel={joinLabel([
                  item.title,
                  item.dateText,
                  item.lastSpoken,
                  item.when,
                ])}
              >
                <AppText weight="semibold">{item.title}</AppText>
                <AppText variant="caption" muted>
                  {item.dateText}
                </AppText>
                {item.lastText === null ? null : (
                  <AppText variant="caption" muted>
                    {item.lastText}
                  </AppText>
                )}
                <AppText weight="bold" color={item.isToday ? 'primaryText' : 'textSecondary'}>
                  {item.when}
                </AppText>
              </View>
              <Button
                label={t('reminder.log')}
                tone={item.isToday ? 'primary' : 'secondary'}
                accessibilityLabel={t('reminder.log.accessibility', { name: item.title })}
                onPress={() => {
                  router.push({ pathname: '/log', params: { reminder: item.id } });
                }}
              />
            </View>
          ))}
        </Card>
      )}

      {showDashboardAccountBar(donations.length, account.linked) ? (
        <Card>
          <AppText>{t('account.bar.text')}</AppText>
          <Button
            label={t('account.bar.action')}
            tone="secondary"
            onPress={() => {
              router.push('/modals/create-account');
            }}
          />
        </Card>
      ) : null}

      {pending.map((item) => (
        <Card key={item.occurrenceId}>
          <View accessible accessibilityLabel={confirmSpoken(item.donation, t)}>
            <AppText weight="semibold">{confirmQuestion(item.donation, t)}</AppText>
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              flex
              label={t('monthly.confirm.yes')}
              onPress={() => {
                answer(item, true);
              }}
            />
            <Button
              flex
              tone="secondary"
              label={t('monthly.confirm.no')}
              onPress={() => {
                answer(item, false);
              }}
            />
          </View>
        </Card>
      ))}

      <Card tone={heroTone(month.status.level)}>
        <AppText variant="heading" color="heroAccent">
          {t('dashboard.month.title', { month: t(monthNameKey(today)) })}
        </AppText>
        <View
          accessible
          accessibilityLabel={t('budget.month.given', {
            spent: spokenMinor(month.spentMinor, currency),
          })}
        >
          <AppText>
            {t('budget.month.given', { spent: formatMinor(month.spentMinor, currency) })}
          </AppText>
        </View>
        {month.budgetMinor > 0 ? (
          <AppText muted>
            {t('dashboard.month.of', { budget: formatMinor(month.budgetMinor, currency) })}
          </AppText>
        ) : null}
        <Meter
          level={month.status.level}
          usedPercent={month.status.usedPercent}
          greenPercent={month.status.meterGreenPercent}
          redPercent={month.status.meterRedPercent}
        />
        <AppText>{budgetMessage(month, currency, t)}</AppText>
        <Button
          tone="onHero"
          label={t(month.budgetMinor > 0 ? 'dashboard.month.change' : 'dashboard.month.set')}
          onPress={() => {
            router.navigate('/budget');
          }}
        />
      </Card>

      {donations.length === 0 ? (
        <Card>
          <EmptyState message={t('dashboard.empty')} />
        </Card>
      ) : (
        <>
          <ChipGroup
            accessibilityLabel={t('dashboard.year.label')}
            options={view.years.map((value) => ({ value: String(value), label: String(value) }))}
            value={String(year)}
            onChange={(value) => {
              setYear(Number(value));
            }}
          />
          <Kpi
            label={t(yearTotalKey(view.hasOtherCurrencies), { year, currency })}
            value={formatMinor(view.yearTotalMinor, currency)}
            valueSpoken={spokenMinor(view.yearTotalMinor, currency)}
            sub={t(countKey(view.yearCount), { count: view.yearCount })}
          />
          <Kpi
            label={t('dashboard.kpi.allTime')}
            value={formatMinor(view.allTimeTotalMinor, currency)}
            valueSpoken={spokenMinor(view.allTimeTotalMinor, currency)}
            sub={t(countKey(view.allTimeCount), { count: view.allTimeCount })}
          />

          {view.overseas.length === 0 ? null : (
            <Card>
              <AppText variant="heading">{t('dashboard.overseas.title', { year })}</AppText>
              {view.overseas.map((tile, index) => (
                <ListRow
                  key={tile.currency}
                  title={formatMinor(tile.amountMinor, tile.currency)}
                  subtitle={overseasDetail(tile, t)}
                  trailingSpoken={spokenMinor(tile.amountMinor, tile.currency)}
                  divider={index < view.overseas.length - 1}
                />
              ))}
              <AppText variant="caption" muted>
                {t('dashboard.overseas.note')}
              </AppText>
            </Card>
          )}

          <Card>
            <AppText variant="heading">{t('dashboard.months.title')}</AppText>
            <ColumnChart
              rows={monthRows(view.months, currency, t)}
              highlightIndex={currentMonthIndex(today, year)}
            />
          </Card>

          <Breakdown
            title={t('dashboard.breakdown.category')}
            rows={categoryRows(view, currency, t)}
          />
          <Breakdown
            title={t('dashboard.breakdown.occasion')}
            rows={occasionRows(view, currency, t)}
          />
          <Breakdown
            title={t('dashboard.breakdown.relationship')}
            rows={relationshipRows(view, currency, t)}
          />
          <Breakdown
            title={t('dashboard.breakdown.recipients')}
            rows={recipientRows(view, currency)}
          />

          <Card>
            <AppText variant="heading">{t('dashboard.history.title')}</AppText>
            <View style={{ marginVertical: space.sm }}>
              <ChipGroup<HistoryFilter>
                accessibilityLabel={t('dashboard.filter.label')}
                options={[
                  { value: 'all', label: t('dashboard.filter.all') },
                  ...CATEGORIES.map((category) => ({
                    value: category,
                    label: t(`log.category.${category}`),
                  })),
                ]}
                value={filter}
                onChange={setFilter}
              />
            </View>
            {history.length === 0 ? (
              <EmptyState message={t('chart.empty')} />
            ) : (
              history.map((donation, index) => {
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
                    divider={index < history.length - 1}
                  />
                );
              })
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}

function Breakdown({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly ChartRow[];
}): React.JSX.Element {
  return (
    <Card>
      <AppText variant="heading">{title}</AppText>
      <BarChart rows={rows} />
    </Card>
  );
}
