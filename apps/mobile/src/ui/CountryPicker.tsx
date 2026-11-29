import { countryListSections, currencyName, findCountry } from '@muslim-give/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { PickerField, PickerSheet, type PickerSection } from './PickerSheet';

/**
 * A country field that opens a searchable list (spec 6.5, 10.1). With nothing typed the list shows
 * the Common group, then every other country; typing narrows it, names starting with the text
 * first and accents ignored. `excludeCode` hides the home country (R-CTY-04). The sheet closes on
 * a choice, on "Close" and on the Android back button.
 */
export function CountryPicker({
  label,
  value,
  onChange,
  excludeCode,
  error,
}: {
  readonly label: string;
  /** ISO 3166-1 code of the chosen country, or null when none is chosen yet. */
  readonly value: string | null;
  readonly onChange: (code: string) => void;
  readonly excludeCode?: string | undefined;
  readonly error?: string | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = value === null ? null : findCountry(value);
  const sections = countryListSections(query, excludeCode).map((section): PickerSection => {
    const titles = { common: t('country.section.common'), all: t('country.section.all') };
    return {
      title: section.id === 'results' ? null : titles[section.id],
      data: section.countries.map((country) => ({
        key: country.code,
        label: country.name,
        detail: country.currency,
        accessibilityLabel: `${country.name}, ${currencyName(country.currency)}`,
        selected: country.code === value,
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
        chosenText={chosen?.name ?? null}
        placeholder={t('country.none')}
        hint={t('country.hint')}
        error={error}
        onPress={() => {
          setOpen(true);
        }}
      />
      <PickerSheet
        visible={open}
        onClose={close}
        title={t('country.title')}
        closeLabel={t('country.close')}
        searchLabel={t('country.search')}
        query={query}
        onQueryChange={setQuery}
        sections={sections}
        emptyMessage={t('country.noMatch', { query })}
        onSelect={(code) => {
          onChange(code);
          close();
        }}
      />
    </View>
  );
}
