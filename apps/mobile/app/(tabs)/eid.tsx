import {
  budgetStatus,
  type AppError,
  type CivilDate,
  type EidPacketGroupKey,
  type EidPersonDraft,
  type Result,
} from '@muslim-give/domain';
import {
  addEidPerson,
  copyEidPeople,
  createEidPlan,
  giveOnePacket,
  packetsGiven,
  readEidGivenMinor,
  readEidPeople,
  readEidPlanByYear,
  readEidPlans,
  readPacketGroups,
  removeEidPersonWithGift,
  setEidBudget,
  setPacketGroup,
  tickEidPerson,
  undoOnePacket,
  untickEidPerson,
  type SqlExecutor,
  type StoredEidPerson,
  type StoredEidPlan,
  type StoredPacketGroup,
  type StoredProfile,
} from '@muslim-give/local-db';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useToday } from '../../src/clock/ClockProvider';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useDataVersion } from '../../src/data/data-signal';
import { useProfile } from '../../src/data/ProfileProvider';
import { EidPackets } from '../../src/forms/EidPackets';
import { EidPersonForm } from '../../src/forms/EidPersonForm';
import { t } from '../../src/i18n';
import { amountFieldText, parseBudgetText } from '../../src/lib/budget-view';
import {
  budgetLine,
  buildEidView,
  copyOffer,
  eidAlert,
  eidErrorKey,
  eidYears,
  givenLine,
  isOverBudget,
  personFieldErrors,
  personLabel,
  plannedLine,
  type PersonFormErrors,
} from '../../src/lib/eid-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import { logger } from '../../src/observability/logger';
import { newId } from '../../src/platform/random';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { Alert } from '../../src/ui/Alert';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { ConfirmButton } from '../../src/ui/ConfirmButton';
import { Kpi } from '../../src/ui/Kpi';
import { Meter } from '../../src/ui/Meter';
import { MoneyInput } from '../../src/ui/MoneyInput';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

export default function EidScreen(): React.JSX.Element {
  const { profile } = useProfile();
  if (profile === null) {
    return (
      <Screen>
        <AppText variant="title">{t('tabs.eid.label')}</AppText>
        <AppText muted>{t('db.failed.body')}</AppText>
      </Screen>
    );
  }
  return <EidPlanner profile={profile} />;
}

/** Everything the tab shows for one year, read from the database in one go. */
interface Snapshot {
  readonly year: number;
  readonly plans: readonly StoredEidPlan[];
  readonly detail: PlanDetail | null;
}

interface PlanDetail {
  readonly plan: StoredEidPlan;
  readonly people: readonly StoredEidPerson[];
  readonly groups: readonly StoredPacketGroup[];
  readonly givenMinor: number;
  readonly packetsGiven: Readonly<Record<EidPacketGroupKey, number>>;
  readonly lastYearPlan: StoredEidPlan | null;
  readonly lastYearPeople: number;
}

function load(db: SqlExecutor, year: number): Snapshot {
  const plans = readEidPlans(db);
  const plan = readEidPlanByYear(db, year);
  if (plan === null) return { year, plans, detail: null };
  const lastYearPlan = readEidPlanByYear(db, year - 1);
  return {
    year,
    plans,
    detail: {
      plan,
      people: readEidPeople(db, plan.id),
      groups: readPacketGroups(db, plan.id),
      givenMinor: readEidGivenMinor(db, plan.id),
      packetsGiven: {
        kids: packetsGiven(db, plan.id, 'kids'),
        elderly: packetsGiven(db, plan.id, 'elderly'),
      },
      lastYearPlan,
      lastYearPeople: lastYearPlan === null ? 0 : readEidPeople(db, lastYearPlan.id).length,
    },
  };
}

type Attempt = (
  event: string,
  action: () => Result<unknown, AppError>,
  onDone?: () => void,
) => boolean;

function EidPlanner({ profile }: { readonly profile: StoredProfile }): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const thisYear = Number(today.slice(0, 4));
  const [snapshot, setSnapshot] = useState(() => load(db, thisYear));
  const dataVersion = useDataVersion();
  const refresh = useCallback((): void => {
    setSnapshot((current) => load(db, current.year));
  }, [db]);
  // The tabs stay mounted, so gifts logged or deleted on other tabs, and records arriving from
  // the account, are read again here.
  useFocusEffect(refresh);
  useEffect(() => {
    refresh();
  }, [dataVersion, refresh]);

  /** Runs one change; says in words if it failed, and reads again after a success. */
  const attempt: Attempt = (event, action, onDone) => {
    try {
      const result = action();
      if (!result.ok) {
        logger.error(event, { code: result.error.code });
        toast(t(eidErrorKey(result.error.code)), 'over');
        return false;
      }
    } catch (failure: unknown) {
      logger.failure(event, failure);
      toast(t('eid.error.generic'), 'over');
      return false;
    }
    refresh();
    onDone?.();
    return true;
  };

  return (
    <Screen>
      <AppText variant="title">{t('tabs.eid.label')}</AppText>
      <ChipGroup
        accessibilityLabel={t('eid.year.label')}
        options={eidYears(thisYear, snapshot.plans).map((value) => ({
          value: String(value),
          label: t('eid.year.option', { year: value }),
        }))}
        value={String(snapshot.year)}
        onChange={(value) => {
          setSnapshot(load(db, Number(value)));
        }}
      />
      {snapshot.detail === null ? (
        <Card>
          <AppText variant="heading">{t('eid.start.title', { year: snapshot.year })}</AppText>
          <AppText muted>{t('eid.start.body')}</AppText>
          <Button
            label={t('eid.start.button', { year: snapshot.year })}
            onPress={() => {
              attempt('eid.start_failed', () =>
                createEidPlan(db, {
                  id: newId(readSystemMillis()),
                  year: snapshot.year,
                  budgetMinor: 0,
                  currency: profile.homeCurrency,
                  now: readSystemInstant(),
                  wallMillis: readSystemMillis(),
                }),
              );
            }}
          />
        </Card>
      ) : (
        <PlanView
          key={snapshot.detail.plan.id}
          detail={snapshot.detail}
          profile={profile}
          today={today}
          attempt={attempt}
          refresh={refresh}
        />
      )}
    </Screen>
  );
}

function PlanView({
  detail,
  profile,
  today,
  attempt,
  refresh,
}: {
  readonly detail: PlanDetail;
  readonly profile: StoredProfile;
  readonly today: CivilDate;
  readonly attempt: Attempt;
  readonly refresh: () => void;
}): React.JSX.Element {
  const db = useDatabase();
  const toast = useToast();
  const { colors, space } = useTheme();
  const { plan } = detail;
  const { currency } = plan;
  const view = buildEidView(
    {
      plan,
      people: detail.people,
      groups: detail.groups,
      givenMinor: detail.givenMinor,
      packetsGiven: detail.packetsGiven,
    },
    t,
  );
  const meter = budgetStatus(view.plannedMinor, view.budgetMinor);
  const offer = copyOffer(detail.lastYearPlan, detail.lastYearPeople, detail.people.length);
  const alert = eidAlert(view);
  const [budgetText, setBudgetText] = useState(
    plan.budgetMinor > 0 ? amountFieldText(plan.budgetMinor, currency) : '',
  );
  const [budgetError, setBudgetError] = useState<string | undefined>(undefined);

  const saveBudget = (): void => {
    const amount = parseBudgetText(budgetText, currency);
    if (amount === null) {
      setBudgetError(t('eid.error.budget_invalid'));
      return;
    }
    setBudgetError(undefined);
    attempt(
      'eid.budget_failed',
      () => setEidBudget(db, plan.id, amount, currency, readSystemInstant(), readSystemMillis()),
      () => {
        toast(t('eid.budget.saved'));
      },
    );
  };

  /** R-EID-04: returns the errors to show under the fields, or nothing when the person was added. */
  const addPerson = (draft: EidPersonDraft): PersonFormErrors | undefined => {
    try {
      const result = addEidPerson(db, {
        id: newId(readSystemMillis()),
        planId: plan.id,
        draft,
        now: readSystemInstant(),
        wallMillis: readSystemMillis(),
      });
      if (!result.ok) {
        const fields = personFieldErrors(result.error.code, t);
        if (fields !== null) return fields;
        logger.error('eid.add_failed', { code: result.error.code });
        toast(t(eidErrorKey(result.error.code)), 'over');
        return {};
      }
    } catch (failure: unknown) {
      logger.failure('eid.add_failed', failure);
      toast(t('eid.error.generic'), 'over');
      return {};
    }
    const over = isOverBudget(view.plannedMinor + draft.amountMinor, view.budgetMinor);
    toast(
      over ? t('eid.over.toast') : t('eid.add.done', { name: draft.name.trim() }),
      over ? 'over' : 'default',
    );
    refresh();
    return undefined;
  };

  const toggle = (id: string, name: string, ticked: boolean, amountMinor: number): void => {
    if (ticked) {
      attempt(
        'eid.untick_failed',
        () => untickEidPerson(db, id, readSystemInstant(), readSystemMillis()),
        () => {
          toast(t('eid.untick.toast'));
        },
      );
      return;
    }
    attempt(
      'eid.tick_failed',
      () =>
        tickEidPerson(db, {
          personId: id,
          date: today,
          now: readSystemInstant(),
          wallMillis: readSystemMillis(),
        }),
      () => {
        toast(t('eid.tick.toast', { amount: formatMinor(amountMinor, currency), name }));
      },
    );
  };

  return (
    <>
      <Card tone="hero">
        <AppText variant="heading" color="heroAccent">
          {t('eid.kpi.budget.label')}
        </AppText>
        <AppText variant="title">{formatMinor(view.budgetMinor, currency)}</AppText>
        <Meter
          level={meter.level}
          usedPercent={meter.usedPercent}
          greenPercent={meter.meterGreenPercent}
          redPercent={meter.meterRedPercent}
        />
        <AppText>{budgetLine(view, currency, t)}</AppText>
      </Card>

      {alert === null ? null : <Alert level={alert.level}>{t(alert.key)}</Alert>}

      <Kpi
        label={t('eid.kpi.planned.label')}
        value={formatMinor(view.plannedMinor, currency)}
        valueSpoken={spokenMinor(view.plannedMinor, currency)}
        sub={plannedLine(view, t)}
      />
      <Kpi
        label={t('eid.kpi.given.label')}
        value={formatMinor(view.givenMinor, currency)}
        valueSpoken={spokenMinor(view.givenMinor, currency)}
        sub={givenLine(view, t)}
        tone="good"
      />

      <Card>
        <AppText variant="heading">{t('eid.budget.title')}</AppText>
        <MoneyInput
          label={t('eid.budget.label', { year: plan.year })}
          value={budgetText}
          onChangeText={setBudgetText}
          currency={currency}
          error={budgetError}
        />
        <AppText variant="caption" muted>
          {t('eid.budget.hint')}
        </AppText>
        <Button label={t('eid.budget.save')} onPress={saveBudget} />
      </Card>

      {offer === null ? null : (
        <Card>
          <AppText variant="heading">{t('eid.copy', { year: offer.fromYear })}</AppText>
          <AppText variant="caption" muted>
            {t('eid.copy.hint')}
          </AppText>
          <Button
            label={t('eid.copy', { year: offer.fromYear })}
            tone="secondary"
            onPress={() => {
              attempt(
                'eid.copy_failed',
                () =>
                  copyEidPeople(db, {
                    fromPlanId: offer.fromPlanId,
                    toPlanId: plan.id,
                    newId: () => newId(readSystemMillis()),
                    now: readSystemInstant(),
                    wallMillis: readSystemMillis(),
                  }),
                () => {
                  toast(t('eid.copy.done', { count: offer.people, year: offer.fromYear }));
                },
              );
            }}
          />
        </Card>
      )}

      <Card>
        <AppText variant="heading">{t('eid.people.title')}</AppText>
        {view.sections.length === 0 ? <AppText muted>{t('eid.people.empty')}</AppText> : null}
        {view.sections.map((section) => (
          <View key={section.group} style={{ gap: space.xs }}>
            <AppText variant="small" weight="semibold" muted>
              {t(`eid.group.${section.group}`)}
            </AppText>
            {section.rows.map((row) => (
              <View key={row.id} style={{ gap: space.xxs }}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: row.ticked }}
                  accessibilityLabel={personLabel(row, currency, t)}
                  accessibilityHint={t(row.ticked ? 'eid.untick.label' : 'eid.tick.label', {
                    name: row.name,
                  })}
                  onPress={() => {
                    toggle(row.id, row.name, row.ticked, row.amountMinor);
                  }}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.sm,
                    minHeight: touchTarget,
                  }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderWidth: 2,
                      borderColor: colors.primary,
                      backgroundColor: row.ticked ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {row.ticked ? (
                      <AppText weight="bold" color="onPrimary">
                        ✓
                      </AppText>
                    ) : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText weight="semibold">{row.name}</AppText>
                    <AppText variant="caption" muted>
                      {row.relationship}
                    </AppText>
                  </View>
                  <AppText weight="bold">{formatMinor(row.amountMinor, currency)}</AppText>
                </Pressable>
                <ConfirmButton
                  label={t('eid.remove.label', { name: row.name })}
                  confirmTitle={t('eid.remove.title', { name: row.name })}
                  confirmMessage={t(
                    row.ticked ? 'eid.remove.message.ticked' : 'eid.remove.message',
                    { name: row.name },
                  )}
                  confirmLabel={t('eid.remove.confirm')}
                  cancelLabel={t('eid.remove.cancel')}
                  onConfirm={() => {
                    attempt(
                      'eid.remove_failed',
                      () =>
                        removeEidPersonWithGift(
                          db,
                          row.id,
                          readSystemInstant(),
                          readSystemMillis(),
                        ),
                      () => {
                        toast(t('eid.remove.done'));
                      },
                    );
                  }}
                />
              </View>
            ))}
          </View>
        ))}
      </Card>

      <EidPersonForm maritalStatus={profile.maritalStatus} currency={currency} onAdd={addPerson} />

      <EidPackets
        rows={view.packets}
        currency={currency}
        onSave={(key, count, amountEachMinor) => {
          attempt(
            'eid.packets_failed',
            () =>
              setPacketGroup(db, {
                id: newId(readSystemMillis()),
                planId: plan.id,
                draft: { groupKey: key, count, amountEachMinor },
                now: readSystemInstant(),
                wallMillis: readSystemMillis(),
              }),
            () => {
              toast(t('eid.packets.saved'));
            },
          );
        }}
        onGive={(key, amountEachMinor) => {
          attempt(
            'eid.give_failed',
            () =>
              giveOnePacket(db, {
                donationId: newId(readSystemMillis()),
                planId: plan.id,
                groupKey: key,
                date: today,
                now: readSystemInstant(),
                wallMillis: readSystemMillis(),
              }),
            () => {
              toast(
                t('eid.packets.gave.toast', { amount: formatMinor(amountEachMinor, currency) }),
              );
            },
          );
        }}
        onUndo={(key) => {
          attempt(
            'eid.undo_failed',
            () => undoOnePacket(db, plan.id, key, readSystemInstant(), readSystemMillis()),
            () => {
              toast(t('eid.packets.undo.toast'));
            },
          );
        }}
      />
    </>
  );
}
