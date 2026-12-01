import { CATEGORIES, buildDashboard, toHijri } from '@muslim-give/domain';
import { allDonations, type StoredDonation, type StoredProfile } from '@muslim-give/local-db';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useToday } from '../../src/clock/ClockProvider';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useProfile } from '../../src/data/ProfileProvider';
import { t } from '../../src/i18n';
import {
  categoryRows,
  countKey,
  currentMonthIndex,
  greetingKey,
  historyRows,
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
import { describeDonation } from '../../src/lib/log-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import type { ChartRow } from '../../src/lib/chart';
import { AppText } from '../../src/ui/AppText';
import { BarChart } from '../../src/ui/BarChart';
import { Card } from '../../src/ui/Card';
import { ChartFrame } from '../../src/ui/ChartFrame';
import { ChipGroup } from '../../src/ui/Chip';
import { ColumnChart } from '../../src/ui/ColumnChart';
import { EmptyState } from '../../src/ui/EmptyState';
import { Kpi } from '../../src/ui/Kpi';
import { ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';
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
  const db = useDatabase();
  const today = useToday();
  const { space } = useTheme();
  const [donations, setDonations] = useState<readonly StoredDonation[]>(() => allDonations(db));
  const [year, setYear] = useState(() => Number(today.slice(0, 4)));
  const [filter, setFilter] = useState<HistoryFilter>('all');
  // The tabs stay mounted, so entries saved on the Log tab are read again whenever this one shows.
  useFocusEffect(
    useCallback(() => {
      setDonations(allDonations(db));
    }, [db]),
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
  // Rule R-HIJ-06: outside the table there is no Hijri date, never a wrong one.
  const hijri = toHijri(today, 0);
  const greeting = t(greetingKey(profile.name), { name: profile.name });
  const history = historyRows(donations, filter, HISTORY_COUNT);

  return (
    <Screen>
      <AppText variant="title">{greeting}</AppText>
      <AppText>{formatCivilDate(today)}</AppText>
      {hijri === null ? null : <AppText muted>{formatHijriDate(hijri)}</AppText>}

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
            <ChartFrame rows={monthRows(view.months, currency, t)}>
              <ColumnChart
                rows={monthRows(view.months, currency, t)}
                highlightIndex={currentMonthIndex(today, year)}
              />
            </ChartFrame>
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
                return (
                  <ListRow
                    key={donation.id}
                    title={line.title}
                    subtitle={line.subtitle}
                    trailing={formatMinor(donation.amountMinor, donation.currency)}
                    trailingSpoken={spokenMinor(donation.amountMinor, donation.currency)}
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
      <ChartFrame rows={rows}>
        <BarChart rows={rows} />
      </ChartFrame>
    </Card>
  );
}
