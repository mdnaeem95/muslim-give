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
  isMarried,
  shiftDay,
  shiftStartMonth,
  parseCivilDate,
  relationshipLabel,
  relationshipUsesLine,
  relationshipUsesSide,
  type CivilDate,
  type DonationDraft,
  type FormErrors,
  type FormField,
  type MonthlyDraft,
  type ReminderDraft,
  REMINDER_LABEL_MAX,
} from '@muslim-give/domain';
import type { StoredProfile } from '@muslim-give/local-db';
import { Pressable, Switch, View } from 'react-native';
import { useReferenceLists } from '../data/ReferenceLists';
import { t } from '../i18n';
import { formatCivilDate } from '../lib/format';
import {
  AMOUNT_CHIPS,
  errorKey,
  occasionGroups,
  pick,
  plainGroup,
  relationshipText,
  shiftDate,
} from '../lib/log-view';
import { dayText, monthYearText } from '../lib/monthly-view';
import { recipientSetup } from '../lib/recipient-view';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ChipGroup } from '../ui/Chip';
import { ChoicePicker } from '../ui/ChoicePicker';
import { CountryPicker } from '../ui/CountryPicker';
import { CurrencyPicker } from '../ui/CurrencyPicker';
import { DateButton } from '../ui/DateButton';
import { MoneyInput } from '../ui/MoneyInput';
import { Segmented } from '../ui/Segmented';
import { Stepper } from '../ui/Stepper';
import { TextField } from '../ui/TextField';
import { touchTarget } from '../ui/touch';
import { useTheme } from '../ui/theme';
import { RecipientField } from './RecipientField';

/**
 * The donation form (spec 10.1) shared by Log, where it starts empty, and Edit, where it starts
 * from a saved entry. It keeps no state of its own: the screen owns the draft and what happens on
 * Save, so both screens behave the same way field by field.
 */
export function DonationForm({
  profile,
  draft,
  errors,
  today,
  amountHint,
  usedCharities,
  submitLabel,
  monthly,
  reminder,
  onChange,
  onSubmit,
}: {
  readonly profile: StoredProfile;
  readonly draft: DonationDraft;
  readonly errors: FormErrors;
  readonly today: CivilDate;
  /** The live budget line under the amount (R-LOG-02), or null for none. */
  readonly amountHint: string | null;
  /** The person's own earlier charity names, newest first ("Used before", spec 10.1). */
  readonly usedCharities: readonly string[];
  readonly submitLabel: string;
  /** "Repeats every month" (R-REC-01); only the Log screen offers it. */
  readonly monthly?: {
    readonly value: MonthlyDraft;
    readonly onToggle: (on: boolean) => void;
    readonly onChange: (next: MonthlyDraft) => void;
  };
  /** "Remind me every year on this date" (R-YR-01); only the Log screen offers it. */
  readonly reminder?: {
    readonly value: ReminderDraft;
    /** The name the app suggests from the form, shown while the box is empty. */
    readonly suggested: string;
    readonly onToggle: (on: boolean) => void;
    readonly onChange: (label: string) => void;
  };
  readonly onChange: (next: DonationDraft) => void;
  readonly onSubmit: () => void;
}): React.JSX.Element {
  const { colors, space } = useTheme();
  const overseas = draft.where === 'overseas';
  const currency = overseas ? draft.currency : profile.homeCurrency;
  const homeName = findCountry(profile.homeCountryCode)?.name ?? profile.homeCountryCode;
  const lists = useReferenceLists();
  const setup = recipientSetup(
    draft.category,
    draft.where,
    profile.homeCountryCode,
    draft.countryCode,
    lists,
  );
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
  const message = (field: FormField): string | undefined => {
    const code = errors[field];
    return code === undefined ? undefined : t(errorKey(code));
  };
  const repeats = monthly?.value.on === true;
  const dateText = ((): string => {
    const parsed = parseCivilDate(draft.date);
    return parsed.ok ? formatCivilDate(parsed.value) : draft.date;
  })();

  return (
    <>
      <Card>
        <Segmented
          accessibilityLabel={t('log.where.label')}
          value={draft.where}
          options={[
            { value: 'home', label: t('log.where.home', { country: homeName }) },
            { value: 'overseas', label: t('log.where.overseas') },
          ]}
          onChange={(where) => {
            onChange(changeWhere(draft, where));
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
                onChange(chooseCountry(draft, code));
              }}
            />
            <CurrencyPicker
              label={t('log.currency.label')}
              value={draft.currency}
              error={message('currency')}
              onChange={(code) => {
                onChange(chooseCurrency(draft, code));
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
                onChange({ ...draft, amountText });
              }}
            />
            {amountHint === null ? null : (
              <AppText variant="caption" muted>
                {amountHint}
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
                onChange({ ...draft, amountText });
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
            onChange(changeCategory(draft, category));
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
                if (relationship !== undefined) onChange({ ...draft, relationship });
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
                  onChange({ ...draft, side });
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
                  onChange({ ...draft, line });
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
        <RecipientField
          key={`${draft.category}-${setup?.list?.id ?? 'typed'}`}
          category={draft.category}
          setup={setup}
          value={draft.recipientName}
          used={usedCharities}
          error={message('recipient')}
          onChange={(recipientName) => {
            onChange({ ...draft, recipientName });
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
            if (occasion !== undefined) onChange({ ...draft, occasion });
          }}
        />
        {draft.occasion === 'other' ? (
          <TextField
            label={t('log.occasionOther.label')}
            value={draft.occasionOther}
            maxLength={FIELD_LIMITS.occasionOther}
            error={message('occasionOther')}
            onChangeText={(occasionOther) => {
              onChange({ ...draft, occasionOther });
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
            if (givingType !== undefined) onChange({ ...draft, givingType });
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
            if (onBehalf !== undefined) onChange({ ...draft, onBehalf });
          }}
        />
        {draft.onBehalf === 'other' ? (
          <TextField
            label={t('log.onBehalfName.label')}
            value={draft.onBehalfName}
            maxLength={FIELD_LIMITS.onBehalfName}
            error={message('onBehalf')}
            onChangeText={(onBehalfName) => {
              onChange({ ...draft, onBehalfName });
            }}
          />
        ) : null}
        {repeats ? null : (
          <View style={{ gap: space.xxs }}>
            <AppText variant="caption" color="textSecondary" weight="semibold">
              {t('log.date.label')}
            </AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('log.date.previous')}
                onPress={() => {
                  onChange({ ...draft, date: shiftDate(draft.date, -1, today) });
                }}
                style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
              >
                <AppText weight="bold" color="primaryText" center>
                  {'‹'}
                </AppText>
              </Pressable>
              <View style={{ flex: 1 }}>
                <DateButton
                  date={draft.date}
                  today={today}
                  text={dateText}
                  label={t('log.date.label')}
                  hint={t('log.date.open')}
                  onPick={(date) => {
                    onChange({ ...draft, date });
                  }}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('log.date.next')}
                accessibilityState={{ disabled: draft.date >= today }}
                onPress={() => {
                  onChange({ ...draft, date: shiftDate(draft.date, 1, today) });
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
        )}
        {monthly === undefined ? null : (
          <>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: space.sm,
                minHeight: touchTarget,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText weight="semibold">{t('monthly.toggle')}</AppText>
              </View>
              <Switch
                accessibilityLabel={t('monthly.toggle')}
                value={monthly.value.on}
                trackColor={{ true: colors.primary }}
                onValueChange={monthly.onToggle}
              />
            </View>
            {monthly.value.on ? (
              <>
                <Stepper
                  label={t('monthly.day.label')}
                  valueText={dayText(monthly.value.day, t)}
                  previousLabel={t('monthly.day.previous')}
                  nextLabel={t('monthly.day.next')}
                  previousDisabled={monthly.value.day <= 1}
                  nextDisabled={monthly.value.day >= 31}
                  onPrevious={() => {
                    monthly.onChange({ ...monthly.value, day: shiftDay(monthly.value.day, -1) });
                  }}
                  onNext={() => {
                    monthly.onChange({ ...monthly.value, day: shiftDay(monthly.value.day, 1) });
                  }}
                />
                <Stepper
                  label={t('monthly.start.label')}
                  valueText={monthYearText(monthly.value.startMonth, t)}
                  previousLabel={t('monthly.start.previous')}
                  nextLabel={t('monthly.start.next')}
                  previousDisabled={false}
                  nextDisabled={monthly.value.startMonth >= today.slice(0, 7)}
                  error={message('startMonth')}
                  onPrevious={() => {
                    monthly.onChange({
                      ...monthly.value,
                      startMonth: shiftStartMonth(monthly.value.startMonth, -1, today),
                    });
                  }}
                  onNext={() => {
                    monthly.onChange({
                      ...monthly.value,
                      startMonth: shiftStartMonth(monthly.value.startMonth, 1, today),
                    });
                  }}
                />
                <Segmented
                  accessibilityLabel={t('monthly.mode.label')}
                  value={monthly.value.mode}
                  options={[
                    { value: 'auto', label: t('monthly.mode.auto') },
                    { value: 'confirm', label: t('monthly.mode.confirm') },
                  ]}
                  onChange={(mode) => {
                    monthly.onChange({ ...monthly.value, mode });
                  }}
                />
              </>
            ) : null}
          </>
        )}
        {reminder === undefined || repeats ? null : (
          <>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: space.sm,
                minHeight: touchTarget,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText weight="semibold">{t('reminder.toggle')}</AppText>
                <AppText variant="caption" muted>
                  {t('reminder.toggle.hint')}
                </AppText>
              </View>
              <Switch
                accessibilityLabel={t('reminder.toggle')}
                value={reminder.value.on}
                trackColor={{ true: colors.primary }}
                onValueChange={reminder.onToggle}
              />
            </View>
            {reminder.value.on ? (
              <>
                <TextField
                  label={t('reminder.name.label')}
                  value={reminder.value.label}
                  maxLength={REMINDER_LABEL_MAX}
                  placeholder={reminder.suggested}
                  onChangeText={reminder.onChange}
                />
                <AppText variant="caption" muted>
                  {t('reminder.name.hint')}
                </AppText>
              </>
            ) : null}
          </>
        )}
        <TextField
          label={t('log.note.label')}
          value={draft.note}
          maxLength={FIELD_LIMITS.note}
          error={message('note')}
          onChangeText={(note) => {
            onChange({ ...draft, note });
          }}
        />
      </Card>

      <Button
        label={submitLabel}
        onPress={() => {
          onSubmit();
        }}
      />
    </>
  );
}
