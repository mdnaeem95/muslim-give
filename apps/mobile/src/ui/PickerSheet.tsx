import { radius, ruleWidth } from '@muslim-give/ui-tokens';
import { Modal, Pressable, SectionList, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from './AppText';
import { EmptyState } from './EmptyState';
import { Icon } from './Icon';
import { touchTarget } from './touch';
import { useTheme } from './theme';

const ICON_SIZE = 18;

/** One choice in a picker list. */
export interface PickerRow {
  readonly key: string;
  readonly label: string;
  /** Shown at the end of the row, such as a currency code. */
  readonly detail: string;
  /** What a screen reader says for the row; it is also told whether the row is selected. */
  readonly accessibilityLabel: string;
  readonly selected: boolean;
}

/** A group of rows. A null title shows no heading (a list of search results). */
export interface PickerSection {
  readonly title: string | null;
  readonly data: readonly PickerRow[];
}

/**
 * The field a picker shows in a form: its label, the current choice and a chevron. `chosenText` is
 * null while nothing is chosen, which shows `placeholder` in the muted colour (spec 6.5).
 */
export function PickerField({
  label,
  chosenText,
  placeholder,
  hint,
  error,
  onPress,
}: {
  readonly label: string;
  readonly chosenText: string | null;
  readonly placeholder: string;
  readonly hint: string;
  readonly error?: string | undefined;
  readonly onPress: () => void;
}): React.JSX.Element {
  const { colors, space } = useTheme();
  return (
    <View style={{ gap: space.xxs }}>
      <AppText variant="caption" color="textSecondary" weight="semibold">
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${chosenText ?? placeholder}`}
        accessibilityHint={hint}
        onPress={onPress}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: touchTarget,
          gap: space.xs,
          paddingHorizontal: space.sm,
          borderWidth: 1.5,
          borderRadius: radius.control,
          borderColor: error === undefined ? colors.fieldBorder : colors.danger,
          backgroundColor: colors.surface,
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText weight="semibold" muted={chosenText === null}>
            {chosenText ?? placeholder}
          </AppText>
        </View>
        <Icon
          name={{ ios: 'chevron.down', android: 'keyboard_arrow_down' }}
          color={colors.textSecondary}
          size={ICON_SIZE}
        />
      </Pressable>
      {error === undefined ? null : (
        <AppText variant="caption" color="dangerText">
          {error}
        </AppText>
      )}
    </View>
  );
}

/**
 * A full sheet with a title, a search box and a sectioned list (spec 6.5, 10.1), shared by the
 * country and currency pickers. It closes on "Close" and on the Android back button; choosing a
 * row is the caller's to handle, and the caller closes the sheet.
 */
export function PickerSheet({
  visible,
  onClose,
  title,
  closeLabel,
  searchLabel,
  query,
  onQueryChange,
  sections,
  emptyMessage,
  onSelect,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly closeLabel: string;
  readonly searchLabel: string;
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly sections: readonly PickerSection[];
  readonly emptyMessage: string;
  readonly onSelect: (key: string) => void;
}): React.JSX.Element {
  const { colors, space, fontFamily, fontSize, maxFontScale } = useTheme();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: space.sm,
            paddingHorizontal: space.md,
            paddingTop: space.sm,
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText variant="heading">{title}</AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            style={{ minHeight: touchTarget, justifyContent: 'center' }}
          >
            <AppText color="primaryText" weight="semibold">
              {closeLabel}
            </AppText>
          </Pressable>
        </View>
        <View style={{ padding: space.md }}>
          <TextInput
            value={query}
            onChangeText={onQueryChange}
            placeholder={searchLabel}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={searchLabel}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            returnKeyType="search"
            maxFontSizeMultiplier={maxFontScale}
            style={{
              minHeight: touchTarget,
              paddingHorizontal: space.sm,
              borderWidth: 1.5,
              borderRadius: radius.control,
              borderColor: colors.fieldBorder,
              backgroundColor: colors.surface,
              color: colors.text,
              fontFamily: fontFamily.regular,
              fontSize: fontSize.body,
            }}
          />
        </View>
        <SectionList<PickerRow, PickerSection>
          sections={sections}
          keyExtractor={(row: PickerRow) => row.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}
          ListEmptyComponent={<EmptyState message={emptyMessage} />}
          renderSectionHeader={({ section }) =>
            section.title === null ? null : (
              <View style={{ paddingTop: space.sm, backgroundColor: colors.background }}>
                <AppText variant="small" color="textSecondary" weight="bold">
                  {section.title}
                </AppText>
              </View>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.accessibilityLabel}
              accessibilityState={{ selected: item.selected }}
              onPress={() => {
                onSelect(item.key);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.sm,
                minHeight: touchTarget,
                paddingVertical: space.xs,
                borderBottomWidth: ruleWidth,
                borderBottomColor: colors.line,
                backgroundColor: pressed ? colors.surface : 'transparent',
              })}
            >
              <View style={{ flex: 1 }}>
                <AppText weight={item.selected ? 'bold' : 'regular'}>{item.label}</AppText>
              </View>
              <AppText variant="caption" muted>
                {item.detail}
              </AppText>
              {item.selected ? (
                <Icon
                  name={{ ios: 'checkmark', android: 'check' }}
                  color={colors.primaryText}
                  size={ICON_SIZE}
                />
              ) : null}
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}
