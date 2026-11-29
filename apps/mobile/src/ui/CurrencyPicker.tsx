import { currencyListSections, CURRENCIES } from '@muslim-give/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { PickerField, PickerSheet, type PickerSection } from './PickerSheet';

/**
 * A currency field that opens a searchable list (spec 6.5, 10.1: "Common currencies first"). With
 * nothing typed the list shows the Common group, then every other currency; typing narrows it by
 * code or name, those that start with the text first. For overseas gifts the Log form fills the
 * currency from the country and this picker changes it. The sheet closes on a choice, on "Close"
 * and on the Android back button.
 */
export function CurrencyPicker({
  label,
  value,
  onChange,
  error,
}: {
  readonly label: string;
  /** ISO 4217 code of the chosen currency, or null when none is chosen yet. */
  readonly value: string | null;
  readonly onChange: (code: string) => void;
  readonly error?: string | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = CURRENCIES.find((currency) => currency.code === value);
  const sections = currencyListSections(query).map((section): PickerSection => {
    const titles = { common: t('currency.section.common'), all: t('currency.section.all') };
    return {
      title: section.id === 'results' ? null : titles[section.id],
      data: section.currencies.map((currency) => ({
        key: currency.code,
        label: currency.name,
        detail: currency.code,
        accessibilityLabel: `${currency.name}, ${currency.code}`,
        selected: currency.code === value,
      })),
    };
  });
  const close = (): void => {
    setOpen(false);
    setQuery('');
  };
  return (
    <View>
      <PickerField
        label={label}
        chosenText={chosen === undefined ? null : `${chosen.code} · ${chosen.name}`}
        placeholder={t('currency.none')}
        hint={t('currency.hint')}
        error={error}
        onPress={() => {
          setOpen(true);
        }}
      />
      <PickerSheet
        visible={open}
        onClose={close}
        title={t('currency.title')}
        closeLabel={t('currency.close')}
        searchLabel={t('currency.search')}
        query={query}
        onQueryChange={setQuery}
        sections={sections}
        emptyMessage={t('currency.noMatch', { query })}
        onSelect={(code) => {
          onChange(code);
          close();
        }}
      />
    </View>
  );
}
