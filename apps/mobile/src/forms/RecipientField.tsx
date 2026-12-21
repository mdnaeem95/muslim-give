import { FIELD_LIMITS, type Category } from '@muslim-give/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import {
  isTypedName,
  recipientChoice,
  recipientSections,
  type RecipientSetup,
} from '../lib/recipient-view';
import { AppText } from '../ui/AppText';
import { PickerField, PickerSheet } from '../ui/PickerSheet';
import { TextField } from '../ui/TextField';

/**
 * Who the gift went to (spec 10.1). An individual, and a mosque or charity where there is no list
 * for the country, are typed, with a note about the lists for a mosque or charity (R-CTY-05).
 * Where there is a list it opens a searchable sheet, with "Used before" for charities and "Other"
 * to type a name that is not listed. Choosing fills in the name only; the form keeps no state.
 */
export function RecipientField({
  category,
  setup,
  value,
  used,
  error,
  onChange,
}: {
  readonly category: Category;
  readonly setup: RecipientSetup | null;
  readonly value: string;
  /** The person's own earlier charity names, newest first. */
  readonly used: readonly string[];
  readonly error: string | undefined;
  readonly onChange: (name: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(() => setup !== null && isTypedName(setup, value, used));
  const textField = (
    <TextField
      label={t(`log.recipient.${category}`)}
      value={value}
      maxLength={
        category === 'individual' ? FIELD_LIMITS.individualName : FIELD_LIMITS.organisationName
      }
      error={error}
      onChangeText={onChange}
    />
  );
  if (setup === null) return textField;
  if (setup.list === null) {
    return (
      <View>
        {textField}
        <AppText variant="caption" muted>
          {t('recipient.listNote')}
        </AppText>
      </View>
    );
  }
  const close = (): void => {
    setOpen(false);
    setQuery('');
  };
  return (
    <View>
      <PickerField
        label={t(`log.recipient.${category}`)}
        chosenText={typing ? t('recipient.other') : value === '' ? null : value}
        placeholder={t(`recipient.placeholder.${setup.kind}`)}
        hint={t('recipient.hint')}
        error={typing ? undefined : error}
        onPress={() => {
          setOpen(true);
        }}
      />
      {typing ? textField : null}
      <PickerSheet
        visible={open}
        onClose={close}
        title={t(`recipient.title.${setup.kind}`)}
        closeLabel={t('recipient.close')}
        searchLabel={t('recipient.search')}
        query={query}
        onQueryChange={setQuery}
        sections={recipientSections(setup, query, used, value, t)}
        emptyMessage={t('recipient.noMatch', { query })}
        onSelect={(key) => {
          const choice = recipientChoice(setup, key, used);
          if (choice === null) return;
          if (choice.kind === 'other') {
            setTyping(true);
            onChange('');
          } else {
            setTyping(false);
            onChange(choice.name);
          }
          close();
        }}
      />
    </View>
  );
}
