import {
  relationshipUsesLine,
  relationshipUsesSide,
  type EidPersonDraft,
  type EidPersonGroup,
  type MaritalStatus,
  type Relationship,
  type RelationshipLine,
  type RelationshipSide,
} from '@muslim-give/domain';
import { useState } from 'react';
import { t } from '../i18n';
import {
  EID_CHIP_AMOUNTS,
  EID_DEFAULT_AMOUNT,
  PERSON_GROUPS,
  chipForAmount,
  eidRelationships,
  personAmountMinor,
  type PersonFormErrors,
} from '../lib/eid-view';
import { pick, plainGroup } from '../lib/log-view';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { MoneyInput } from '../ui/MoneyInput';
import { ChipGroup } from '../ui/Chip';
import { ChoicePicker } from '../ui/ChoicePicker';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';

/**
 * R-EID-04: the Add someone form. The name, relationship, side, line, group and amount are the
 * person's own; `onAdd` returns the errors to show (or nothing when the person was added), and the
 * form clears itself only then.
 */
export function EidPersonForm({
  maritalStatus,
  currency,
  onAdd,
}: {
  readonly maritalStatus: MaritalStatus | null;
  readonly currency: string;
  readonly onAdd: (draft: EidPersonDraft) => PersonFormErrors | undefined;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [side, setSide] = useState<RelationshipSide | null>(null);
  const [line, setLine] = useState<RelationshipLine | null>(null);
  const [group, setGroup] = useState<EidPersonGroup>('kids');
  const [amountText, setAmountText] = useState(String(EID_DEFAULT_AMOUNT));
  const [errors, setErrors] = useState<PersonFormErrors>({});
  const usesSide =
    relationship !== null && maritalStatus === 'married' && relationshipUsesSide(relationship);
  const usesLine = relationship !== null && relationshipUsesLine(relationship);

  const submit = (): void => {
    const failed = onAdd({
      name,
      relationship,
      side,
      line,
      group,
      amountMinor: personAmountMinor(amountText, currency),
    });
    setErrors(failed ?? {});
    if (failed !== undefined) return;
    setName('');
    setRelationship(null);
    setSide(null);
    setLine(null);
    setGroup('kids');
    setAmountText(String(EID_DEFAULT_AMOUNT));
  };

  return (
    <Card>
      <AppText variant="heading">{t('eid.add.title')}</AppText>
      <TextField
        label={t('eid.add.name')}
        value={name}
        onChangeText={setName}
        maxLength={40}
        error={errors.name}
      />
      <ChoicePicker
        label={t('log.relationship.label')}
        title={t('log.relationship.title')}
        placeholder={t('log.relationship.placeholder')}
        groups={plainGroup(eidRelationships(maritalStatus), (code) => `relationship.${code}`, t)}
        value={relationship}
        error={errors.relationship}
        onChange={(key) => {
          const picked = pick(eidRelationships(maritalStatus), key);
          if (picked !== undefined) setRelationship(picked);
        }}
      />
      {usesSide ? (
        <Segmented
          accessibilityLabel={t('log.side.label')}
          value={side ?? 'mine'}
          options={[
            { value: 'mine', label: t('log.side.mine') },
            { value: 'spouse', label: t('log.side.spouse') },
          ]}
          onChange={setSide}
        />
      ) : null}
      {usesLine ? (
        <Segmented
          accessibilityLabel={t('log.line.label')}
          value={line ?? 'paternal'}
          options={[
            { value: 'paternal', label: t('log.line.paternal') },
            { value: 'maternal', label: t('log.line.maternal') },
          ]}
          onChange={setLine}
        />
      ) : null}
      <Segmented
        accessibilityLabel={t('eid.add.group')}
        value={group}
        options={PERSON_GROUPS.map((value) => ({ value, label: t(`eid.group.${value}`) }))}
        onChange={setGroup}
      />
      <ChipGroup
        accessibilityLabel={t('eid.add.amount.chips')}
        options={EID_CHIP_AMOUNTS.map((value) => ({
          value: String(value),
          label: String(value),
        }))}
        value={chipForAmount(amountText, currency)}
        onChange={setAmountText}
      />
      <MoneyInput
        label={t('eid.add.amount')}
        value={amountText}
        onChangeText={setAmountText}
        currency={currency}
        error={errors.amount}
      />
      <Button label={t('eid.add.button')} onPress={submit} />
    </Card>
  );
}
