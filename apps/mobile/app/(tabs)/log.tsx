import {
  CATEGORIES,
  GIVING_TYPES,
  OCCASIONS,
  ON_BEHALF,
  RELATIONSHIPS,
  availableRelationships,
  changeCategory,
  changeWhere,
  chooseCountry,
  chooseCurrency,
  currencyName,
  findCountry,
  FIELD_LIMITS,
  initialDraft,
  isMarried,
  parseCivilDate,
  relationshipLabel,
  relationshipUsesLine,
  relationshipUsesSide,
  resetAfterSave,
  type DonationDraft,
  type FormContext,
  type FormErrors,
  type FormField,
} from '@muslim-give/domain';
import {
  allDonations,
  latestDonations,
  readBudget,
  saveDonation,
  type StoredDonation,
  type StoredProfile,
} from '@muslim-give/local-db';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert as NativeAlert, Pressable, View } from 'react-native';
import { useToday } from '../../src/clock/ClockProvider';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useProfile } from '../../src/data/ProfileProvider';
import { t } from '../../src/i18n';
import {
  buildBudgetView,
  liveBudgetHint,
  savedToast,
  type BudgetView,
} from '../../src/lib/budget-view';
import { toDashboardEntry } from '../../src/lib/dashboard-view';
import { formatCivilDate } from '../../src/lib/format';
import {
  AMOUNT_CHIPS,
  describeDonation,
  errorKey,
  occasionGroups,
  pick,
  plainGroup,
  relationshipText,
  shiftDate,
} from '../../src/lib/log-view';
import { formatMinor, spokenMinor } from '../../src/lib/money-format';
import { logger } from '../../src/observability/logger';
import { newId } from '../../src/platform/random';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { ChoicePicker } from '../../src/ui/ChoicePicker';
import { CountryPicker } from '../../src/ui/CountryPicker';
import { CurrencyPicker } from '../../src/ui/CurrencyPicker';
import { EmptyState } from '../../src/ui/EmptyState';
import { ListRow } from '../../src/ui/ListRow';
import { MoneyInput } from '../../src/ui/MoneyInput';
import { Screen } from '../../src/ui/Screen';
import { Segmented } from '../../src/ui/Segmented';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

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
  const router = useRouter();
  const { colors, space } = useTheme();
  const context: FormContext = {
    home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
    maritalStatus: profile.maritalStatus,
    today,
  };
  const [draft, setDraft] = useState<DonationDraft>(() => initialDraft(context));
  const [errors, setErrors] = useState<FormErrors>({});
  const [recent, setRecent] = useState<readonly StoredDonation[]>(() =>
    latestDonations(db, RECENT_COUNT),
  );

  const update = (next: DonationDraft): void => {
    setDraft(next);
    setErrors({});
  };
  const message = (field: FormField): string | undefined => {
    const code = errors[field];
    return code === undefined ? undefined : t(errorKey(code));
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
  useFocusEffect(
    useCallback(() => {
      setMonthBudget(budgetNow());
      setRecent(latestDonations(db, RECENT_COUNT));
    }, [budgetNow, db]),
  );

  const overseas = draft.where === 'overseas';
  const currency = overseas ? draft.currency : profile.homeCurrency;
  const budgetHint =
    currency === null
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
  const homeName = findCountry(profile.homeCountryCode)?.name ?? profile.homeCountryCode;
  const married = isMarried(profile.maritalStatus);
  const usesSide =
    draft.relationship !== null && married && relationshipUsesSide(draft.relationship);
  const usesLine = draft.relationship !== null && relationshipUsesLine(draft.relationship);
  const savedAs =
    draft.relationship === null
      ? null
      : relationshipText(
          relationshipLabel(
            draft.relationship,
            usesSide ? (draft.side ?? 'mine') : null,
            usesLine ? (draft.line ?? 'paternal') : null,
          ),
          t,
        );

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
          toast(savedMessage.message, savedMessage.tone);
          return;
        }
      }
    } catch (error: unknown) {
      logger.failure('log.save_failed', error);
      toast(t('log.failed'), 'over');
    }
  };

  const dateText = ((): string => {
    const parsed = parseCivilDate(draft.date);
    return parsed.ok ? formatCivilDate(parsed.value) : draft.date;
  })();

  return (
    <Screen>
      <AppText variant="title">{t('tabs.log.label')}</AppText>

      <Card>
        <Segmented
          accessibilityLabel={t('log.where.label')}
          value={draft.where}
          options={[
            { value: 'home', label: t('log.where.home', { country: homeName }) },
            { value: 'overseas', label: t('log.where.overseas') },
          ]}
          onChange={(where) => {
            update(changeWhere(draft, where));
          }}
        />
        {overseas ? (
          <>
            <CountryPicker
              label={t('log.country.label')}
              value={draft.countryCode}
              excludeCode={profile.homeCountryCode}
              error={message('country')}
              onChange={(code) => {
                update(chooseCountry(draft, code));
              }}
            />
            <CurrencyPicker
              label={t('log.currency.label')}
              value={draft.currency}
              error={message('currency')}
              onChange={(code) => {
                update(chooseCurrency(draft, code));
              }}
            />
          </>
        ) : null}
        {currency === null ? null : (
          <>
            <MoneyInput
              label={t('log.amount.label')}
              value={draft.amountText}
              currency={currency}
              error={message('amount')}
              onChangeText={(amountText) => {
                update({ ...draft, amountText });
              }}
            />
            {budgetHint === null ? null : (
              <AppText variant="caption" muted>
                {budgetHint}
              </AppText>
            )}
            <ChipGroup
              accessibilityLabel={t('log.amount.chips')}
              value={draft.amountText}
              options={AMOUNT_CHIPS.map((amount) => ({
                value: String(amount),
                label: String(amount),
                accessibilityLabel: `${String(amount)} ${currencyName(currency)}`,
              }))}
              onChange={(amountText) => {
                update({ ...draft, amountText });
              }}
            />
          </>
        )}
      </Card>

      <Card>
        <Segmented
          accessibilityLabel={t('log.category.label')}
          value={draft.category}
          options={CATEGORIES.map((category) => ({
            value: category,
            label: t(`log.category.${category}`),
          }))}
          onChange={(category) => {
            update(changeCategory(draft, category));
          }}
        />
        {draft.category === 'individual' ? (
          <>
            <ChoicePicker
              label={t('log.relationship.label')}
              title={t('log.relationship.title')}
              placeholder={t('log.relationship.placeholder')}
              groups={plainGroup(
                availableRelationships(profile.maritalStatus),
                (code) => `relationship.${code}`,
                t,
              )}
              value={draft.relationship}
              error={message('relationship')}
              onChange={(key) => {
                const relationship = pick(RELATIONSHIPS, key);
                if (relationship !== undefined) update({ ...draft, relationship });
              }}
            />
            {usesSide ? (
              <Segmented
                accessibilityLabel={t('log.side.label')}
                value={draft.side ?? 'mine'}
                options={[
                  { value: 'mine', label: t('log.side.mine') },
                  { value: 'spouse', label: t('log.side.spouse') },
                ]}
                onChange={(side) => {
                  update({ ...draft, side });
                }}
              />
            ) : null}
            {usesLine ? (
              <Segmented
                accessibilityLabel={t('log.line.label')}
                value={draft.line ?? 'paternal'}
                options={[
                  { value: 'paternal', label: t('log.line.paternal') },
                  { value: 'maternal', label: t('log.line.maternal') },
                ]}
                onChange={(line) => {
                  update({ ...draft, line });
                }}
              />
            ) : null}
            {savedAs === null ? null : (
              <AppText variant="caption" muted>
                {t('log.savedAs', { label: savedAs })}
              </AppText>
            )}
          </>
        ) : null}
        <TextField
          label={t(`log.recipient.${draft.category}`)}
          value={draft.recipientName}
          maxLength={
            draft.category === 'individual'
              ? FIELD_LIMITS.individualName
              : FIELD_LIMITS.organisationName
          }
          error={message('recipient')}
          onChangeText={(recipientName) => {
            update({ ...draft, recipientName });
          }}
        />
      </Card>

      <Card>
        <ChoicePicker
          label={t('log.occasion.label')}
          title={t('log.occasion.title')}
          placeholder={t('occasion.none')}
          groups={occasionGroups(t)}
          value={draft.occasion}
          onChange={(key) => {
            const occasion = pick(OCCASIONS, key);
            if (occasion !== undefined) update({ ...draft, occasion });
          }}
        />
        {draft.occasion === 'other' ? (
          <TextField
            label={t('log.occasionOther.label')}
            value={draft.occasionOther}
            maxLength={FIELD_LIMITS.occasionOther}
            error={message('occasionOther')}
            onChangeText={(occasionOther) => {
              update({ ...draft, occasionOther });
            }}
          />
        ) : null}
        <ChoicePicker
          label={t('log.givingType.label')}
          title={t('log.givingType.title')}
          placeholder={t('givingType.sadaqah')}
          groups={plainGroup(GIVING_TYPES, (code) => `givingType.${code}`, t)}
          value={draft.givingType}
          onChange={(key) => {
            const givingType = pick(GIVING_TYPES, key);
            if (givingType !== undefined) update({ ...draft, givingType });
          }}
        />
        <ChoicePicker
          label={t('log.onBehalf.label')}
          title={t('log.onBehalf.title')}
          placeholder={t('onBehalf.self')}
          groups={plainGroup(ON_BEHALF, (code) => `onBehalf.${code}`, t)}
          value={draft.onBehalf}
          onChange={(key) => {
            const onBehalf = pick(ON_BEHALF, key);
            if (onBehalf !== undefined) update({ ...draft, onBehalf });
          }}
        />
        {draft.onBehalf === 'other' ? (
          <TextField
            label={t('log.onBehalfName.label')}
            value={draft.onBehalfName}
            maxLength={FIELD_LIMITS.onBehalfName}
            error={message('onBehalf')}
            onChangeText={(onBehalfName) => {
              update({ ...draft, onBehalfName });
            }}
          />
        ) : null}
        <View style={{ gap: space.xxs }}>
          <AppText variant="caption" color="textSecondary" weight="semibold">
            {t('log.date.label')}
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('log.date.previous')}
              onPress={() => {
                update({ ...draft, date: shiftDate(draft.date, -1, today) });
              }}
              style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
            >
              <AppText weight="bold" color="primaryText" center>
                {'‹'}
              </AppText>
            </Pressable>
            <View style={{ flex: 1 }}>
              <AppText weight="semibold" center>
                {dateText}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('log.date.next')}
              accessibilityState={{ disabled: draft.date >= today }}
              onPress={() => {
                update({ ...draft, date: shiftDate(draft.date, 1, today) });
              }}
              style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
            >
              <AppText weight="bold" color="primaryText" center>
                {'›'}
              </AppText>
            </Pressable>
          </View>
          {message('date') === undefined ? null : (
            <AppText variant="caption" color="dangerText">
              {message('date')}
            </AppText>
          )}
        </View>
        <TextField
          label={t('log.note.label')}
          value={draft.note}
          maxLength={FIELD_LIMITS.note}
          error={message('note')}
          onChangeText={(note) => {
            update({ ...draft, note });
          }}
        />
      </Card>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('log.save')}
        onPress={() => {
          submit(false);
        }}
        style={({ pressed }) => ({
          minHeight: touchTarget,
          justifyContent: 'center',
          paddingHorizontal: space.md,
          backgroundColor: pressed ? colors.primaryDark : colors.primary,
        })}
      >
        <AppText weight="bold" color="onPrimary" center>
          {t('log.save')}
        </AppText>
      </Pressable>

      <Card>
        <AppText variant="heading">{t('log.recent.title')}</AppText>
        {recent.length === 0 ? (
          <EmptyState message={t('log.recent.empty')} />
        ) : (
          recent.map((donation, index) => {
            const line = describeDonation(donation, t);
            return (
              <ListRow
                key={donation.id}
                title={line.title}
                subtitle={line.subtitle}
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
