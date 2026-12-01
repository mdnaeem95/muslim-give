import { DEFAULT_SHARE_STEPS, MAX_SHARE_STEPS } from '@muslim-give/domain';
import {
  allDonations,
  readBudget,
  readRules,
  saveBudget,
  type StoredBudget,
  type StoredDonation,
  type StoredProfile,
  type StoredRule,
} from '@muslim-give/local-db';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useToday } from '../../src/clock/ClockProvider';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useProfile } from '../../src/data/ProfileProvider';
import { MonthlyGivingCard } from '../../src/forms/MonthlyGivingCard';
import { t } from '../../src/i18n';
import {
  SHARE_PRESET_STEPS,
  amountFieldText,
  budgetMessage,
  buildBudgetView,
  moveShare,
  parseBudgetText,
  sharePercentText,
  suggestedBudget,
} from '../../src/lib/budget-view';
import { protectScreen } from '../../src/platform/screen-privacy';
import { toDashboardEntry } from '../../src/lib/dashboard-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import { committedLine } from '../../src/lib/monthly-view';
import { logger } from '../../src/observability/logger';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { Meter } from '../../src/ui/Meter';
import { MoneyInput } from '../../src/ui/MoneyInput';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

export default function BudgetScreen(): React.JSX.Element {
  const { profile } = useProfile();
  if (profile === null) {
    return (
      <Screen>
        <AppText variant="title">{t('tabs.budget.label')}</AppText>
        <AppText muted>{t('db.failed.body')}</AppText>
      </Screen>
    );
  }
  return <BudgetForm profile={profile} />;
}

/** What the budget box starts with: the saved amount, unless it was set in another currency. */
function startingText(budget: StoredBudget | null, currency: string): string {
  return budget !== null && budget.currency === currency && budget.monthlyAmountMinor > 0
    ? amountFieldText(budget.monthlyAmountMinor, currency)
    : '';
}

function BudgetForm({ profile }: { readonly profile: StoredProfile }): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const { colors, space } = useTheme();
  const currency = profile.homeCurrency;
  const [donations, setDonations] = useState<readonly StoredDonation[]>(() => allDonations(db));
  const [budget, setBudget] = useState(() => readBudget(db));
  const [rules, setRules] = useState<readonly StoredRule[]>(() => readRules(db));
  const [text, setText] = useState(() => startingText(budget, currency));
  const [error, setError] = useState<string | undefined>(undefined);
  // The income lives here and nowhere else (R-BUD-05): never saved, never logged.
  const [income, setIncome] = useState('');
  const [shareSteps, setShareSteps] = useState(DEFAULT_SHARE_STEPS);
  // The tabs stay mounted, so gifts logged elsewhere are read again when this tab shows, and the
  // income is cleared as soon as it is left (R-BUD-05).
  useFocusEffect(
    useCallback(() => {
      setDonations(allDonations(db));
      setRules(readRules(db));
      // The calculator shows an income, so the screen stays out of screenshots, recordings and the
      // app switcher while it is in front (spec 20.1, R-BUD-05).
      const release = protectScreen('budget-calculator');
      return () => {
        release();
        setIncome('');
        setShareSteps(DEFAULT_SHARE_STEPS);
      };
    }, [db]),
  );
  const view = useMemo(
    () =>
      buildBudgetView(
        donations.map(toDashboardEntry),
        budget,
        { homeCountry: profile.homeCountryCode, homeCurrency: currency },
        today,
      ),
    [donations, budget, profile.homeCountryCode, currency, today],
  );
  const suggestion = suggestedBudget(income, shareSteps, currency);
  const committed = committedLine(rules, view.budgetMinor, currency, t);

  const save = (): void => {
    const amount = parseBudgetText(text, currency);
    if (amount === null) {
      setError(t('budget.error.amount'));
      return;
    }
    setError(undefined);
    try {
      const result = saveBudget(
        db,
        { monthlyAmountMinor: amount, currency },
        readSystemInstant(),
        readSystemMillis(),
      );
      if (!result.ok) {
        logger.error('budget.save_failed', { code: result.error.code });
        toast(t('budget.failed'), 'over');
        return;
      }
      setBudget(readBudget(db));
      toast(amount === 0 ? t('budget.removed') : t('budget.saved'));
    } catch (failure: unknown) {
      logger.failure('budget.save_failed', failure);
      toast(t('budget.failed'), 'over');
    }
  };

  return (
    <Screen>
      <AppText variant="title">{t('tabs.budget.label')}</AppText>

      {view.paused && budget !== null ? (
        <Card accent>
          <AppText>{t('budget.paused', { old: budget.currency, home: currency })}</AppText>
        </Card>
      ) : null}

      <Card>
        <AppText variant="heading">{t('budget.month.title')}</AppText>
        <View
          accessible
          accessibilityLabel={t('budget.month.given', {
            spent: spokenMinor(view.spentMinor, currency),
          })}
        >
          <AppText>
            {t('budget.month.given', { spent: formatMinor(view.spentMinor, currency) })}
          </AppText>
        </View>
        {view.budgetMinor > 0 ? (
          <AppText muted>
            {t('budget.month.of', { budget: formatMinor(view.budgetMinor, currency) })}
          </AppText>
        ) : null}
        <Meter
          level={view.status.level}
          usedPercent={view.status.usedPercent}
          greenPercent={view.status.meterGreenPercent}
          redPercent={view.status.meterRedPercent}
        />
        <AppText>{budgetMessage(view, currency, t)}</AppText>
        {committed === null ? null : <AppText muted>{committed}</AppText>}
      </Card>

      <MonthlyGivingCard
        rules={rules}
        homeCurrency={currency}
        onChanged={() => {
          setRules(readRules(db));
          setDonations(allDonations(db));
        }}
      />

      <Card>
        <AppText variant="heading">{t('budget.set.title')}</AppText>
        <MoneyInput
          label={t('budget.set.label')}
          value={text}
          onChangeText={setText}
          currency={currency}
          error={error}
        />
        <AppText variant="caption" muted>
          {t('budget.set.hint')}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('budget.save')}
          onPress={save}
          style={({ pressed }) => ({
            minHeight: touchTarget,
            justifyContent: 'center',
            paddingHorizontal: space.md,
            backgroundColor: pressed ? colors.primaryDark : colors.primary,
          })}
        >
          <AppText weight="bold" color="onPrimary" center>
            {t('budget.save')}
          </AppText>
        </Pressable>
      </Card>

      <Card>
        <AppText variant="heading">{t('budget.calc.title')}</AppText>
        <MoneyInput
          label={t('budget.calc.income')}
          value={income}
          onChangeText={setIncome}
          currency={currency}
          private
        />
        <AppText weight="semibold">
          {t('budget.calc.share', { percent: sharePercentText(shareSteps) })}
        </AppText>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {([-1, 1] as const).map((delta) => (
            <Pressable
              key={delta}
              accessibilityRole="button"
              accessibilityLabel={t(delta < 0 ? 'budget.calc.less' : 'budget.calc.more')}
              accessibilityState={{
                disabled: shareSteps + delta < 0 || shareSteps + delta > MAX_SHARE_STEPS,
              }}
              onPress={() => {
                setShareSteps((steps) => moveShare(steps, delta));
              }}
              style={{
                minHeight: touchTarget,
                minWidth: touchTarget,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.surface,
              }}
            >
              <AppText weight="bold">{delta < 0 ? '−' : '+'}</AppText>
            </Pressable>
          ))}
        </View>
        <ChipGroup
          accessibilityLabel={t('budget.calc.presets')}
          options={SHARE_PRESET_STEPS.map((steps) => ({
            value: String(steps),
            label: t('budget.calc.percent', { percent: sharePercentText(steps) }),
          }))}
          value={String(shareSteps)}
          onChange={(value) => {
            setShareSteps(Number(value));
          }}
        />
        {suggestion === null ? null : (
          <>
            <View
              accessible
              accessibilityLabel={t('budget.calc.result', {
                amount: spokenMinor(suggestion, currency),
              })}
            >
              <AppText variant="heading">
                {t('budget.calc.result', { amount: formatMinor(suggestion, currency) })}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('budget.calc.use')}
              onPress={() => {
                setText(amountFieldText(suggestion, currency));
                setError(undefined);
              }}
              style={{ minHeight: touchTarget, justifyContent: 'center' }}
            >
              <AppText color="primaryText" weight="semibold">
                {t('budget.calc.use')}
              </AppText>
            </Pressable>
          </>
        )}
        <AppText variant="caption" muted>
          {t('budget.calc.note')}
        </AppText>
      </Card>
    </Screen>
  );
}
