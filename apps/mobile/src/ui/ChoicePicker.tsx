import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { filterGroups, type ChoiceGroup } from '../lib/log-view';
import { PickerField, PickerSheet, type PickerSection } from './PickerSheet';

/**
 * A field that opens a searchable, grouped list of choices (spec 6.5), for lists the app owns such
 * as relationships and occasions. Typing narrows the list; the sheet closes on a choice, on
 * "Close" and on the Android back button.
 */
export function ChoicePicker({
  label,
  title,
  placeholder,
  groups,
  value,
  onChange,
  error,
}: {
  readonly label: string;
  readonly title: string;
  readonly placeholder: string;
  readonly groups: readonly ChoiceGroup[];
  /** The chosen row's key, or null when nothing is chosen yet. */
  readonly value: string | null;
  readonly onChange: (key: string) => void;
  readonly error?: string | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = groups.flatMap((group) => group.rows).find((row) => row.key === value);
  const sections = filterGroups(groups, query).map(
    (group): PickerSection => ({
      title: group.title,
      data: group.rows.map((row) => ({
        key: row.key,
        label: row.label,
        detail: '',
        accessibilityLabel: row.label,
        selected: row.key === value,
      })),
    }),
  );
  const close = (): void => {
    setOpen(false);
    setQuery('');
  };
  return (
    <View>
      <PickerField
        label={label}
        chosenText={chosen?.label ?? null}
        placeholder={placeholder}
        hint={t('log.choice.hint')}
        error={error}
        onPress={() => {
          setOpen(true);
        }}
      />
      <PickerSheet
        visible={open}
        onClose={close}
        title={title}
        closeLabel={t('log.choice.close')}
        searchLabel={t('log.choice.search')}
        query={query}
        onQueryChange={setQuery}
        sections={sections}
        emptyMessage={t('log.choice.noMatch', { query })}
        onSelect={(key) => {
          onChange(key);
          close();
        }}
      />
    </View>
  );
}
