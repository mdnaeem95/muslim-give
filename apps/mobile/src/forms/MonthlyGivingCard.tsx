import {
  changeRuleAmount,
  pauseRule,
  resumeRule,
  stopRule,
  type RuleChangeOutcome,
  type StoredRule,
} from '@muslim-give/local-db';
import { useState } from 'react';
import { Alert as NativeAlert, Pressable, View } from 'react-native';
import { useToday } from '../clock/ClockProvider';
import { useDatabase } from '../data/DatabaseProvider';
import { t } from '../i18n';
import { amountFieldText } from '../lib/budget-view';
import {
  amountChangedMessage,
  monthlyTotalText,
  parseRuleAmount,
  ruleRows,
  type RuleRow,
} from '../lib/monthly-view';
import { logger } from '../observability/logger';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { AppText } from '../ui/AppText';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { MoneyInput } from '../ui/MoneyInput';
import { useToast } from '../ui/Toast';
import { touchTarget } from '../ui/touch';
import { useTheme } from '../ui/theme';

interface Editing {
  readonly id: string;
  readonly text: string;
  readonly error: string | undefined;
}

/**
 * The Monthly giving card (R-REC-10): every rule that is not stopped, with its amount, day, mode
 * and whether it is paused, the monthly total, and Pause or Resume, Change amount and Stop for
 * each (R-REC-07 to 09).
 */
export function MonthlyGivingCard({
  rules,
  homeCurrency,
  onChanged,
}: {
  readonly rules: readonly StoredRule[];
  readonly homeCurrency: string;
  /** Called after any change, so the screen reads the rules again. */
  readonly onChanged: () => void;
}): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const { colors, space } = useTheme();
  const [editing, setEditing] = useState<Editing | null>(null);
  const rows = ruleRows(rules, today, t);
  const total = monthlyTotalText(rules, homeCurrency, t);

  const run = (change: () => RuleChangeOutcome, message: string): boolean => {
    try {
      const outcome = change();
      onChanged();
      switch (outcome.status) {
        case 'saved':
          toast(message);
          return true;
        case 'not_found':
        case 'invalid_amount':
          return false;
        case 'failed':
          logger.error('monthly.change_failed', { code: outcome.code });
          toast(t('monthly.change.failed'), 'over');
          return false;
      }
    } catch (error: unknown) {
      logger.failure('monthly.change_failed', error);
      toast(t('monthly.change.failed'), 'over');
      return false;
    }
  };

  const confirmStop = (row: RuleRow): void => {
    NativeAlert.alert(t('monthly.stop.title'), t('monthly.stop.message'), [
      { text: t('monthly.stop.no'), style: 'cancel' },
      {
        text: t('monthly.stop.yes'),
        style: 'destructive',
        onPress: () => {
          run(
            () => stopRule(db, row.id, readSystemInstant(), readSystemMillis()),
            t('monthly.stopped.toast'),
          );
        },
      },
    ]);
  };

  const saveAmount = (current: Editing, row: RuleRow): void => {
    const amount = parseRuleAmount(current.text, row.currency);
    if (amount === null) {
      setEditing({ ...current, error: t('monthly.list.amountError') });
      return;
    }
    const saved = run(
      () => changeRuleAmount(db, row.id, amount, readSystemInstant(), readSystemMillis()),
      amountChangedMessage(amount, row.currency, t),
    );
    if (saved) setEditing(null);
  };

  const link = (
    label: string,
    onPress: () => void,
    color: 'primaryText' | 'dangerText',
  ): React.JSX.Element => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: touchTarget, justifyContent: 'center', paddingRight: space.md }}
    >
      <AppText color={color} weight="semibold">
        {label}
      </AppText>
    </Pressable>
  );

  return (
    <Card>
      <AppText variant="heading">{t('monthly.list.title')}</AppText>
      {rows.length === 0 ? (
        <EmptyState message={t('monthly.list.empty')} />
      ) : (
        rows.map((row) => (
          <View
            key={row.id}
            style={{
              gap: space.xs,
              paddingVertical: space.sm,
              borderBottomWidth: 1,
              borderBottomColor: colors.line,
            }}
          >
            <View accessible accessibilityLabel={`${row.title}, ${row.detailSpoken}`}>
              <AppText weight="semibold">{row.title}</AppText>
              <AppText variant="caption" muted>
                {row.detail}
              </AppText>
            </View>
            {editing?.id === row.id ? (
              <>
                <MoneyInput
                  label={t('monthly.list.amount')}
                  value={editing.text}
                  currency={row.currency}
                  error={editing.error}
                  onChangeText={(text) => {
                    setEditing({ id: row.id, text, error: undefined });
                  }}
                />
                <View style={{ flexDirection: 'row' }}>
                  {link(
                    t('monthly.list.save'),
                    () => {
                      saveAmount(editing, row);
                    },
                    'primaryText',
                  )}
                  {link(
                    t('monthly.list.cancel'),
                    () => {
                      setEditing(null);
                    },
                    'primaryText',
                  )}
                </View>
              </>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {row.status === 'paused'
                  ? link(
                      t('monthly.list.resume'),
                      () => {
                        run(
                          () =>
                            resumeRule(db, row.id, today, readSystemInstant(), readSystemMillis()),
                          t('monthly.resumed.toast'),
                        );
                      },
                      'primaryText',
                    )
                  : link(
                      t('monthly.list.pause'),
                      () => {
                        run(
                          () => pauseRule(db, row.id, readSystemInstant(), readSystemMillis()),
                          t('monthly.paused.toast'),
                        );
                      },
                      'primaryText',
                    )}
                {link(
                  t('monthly.list.change'),
                  () => {
                    setEditing({
                      id: row.id,
                      text: amountFieldText(row.amountMinor, row.currency),
                      error: undefined,
                    });
                  },
                  'primaryText',
                )}
                {link(
                  t('monthly.list.stop'),
                  () => {
                    confirmStop(row);
                  },
                  'dangerText',
                )}
              </View>
            )}
          </View>
        ))
      )}
      {total === null ? null : <AppText weight="semibold">{total}</AppText>}
    </Card>
  );
}
