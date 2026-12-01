import { NAME_MAX, checkName, type MaritalStatus } from '@muslim-give/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { useProfile } from '../../src/data/ProfileProvider';
import { t } from '../../src/i18n';
import { welcomeToast } from '../../src/lib/profile-view';
import { AppText } from '../../src/ui/AppText';
import { ChipGroup } from '../../src/ui/Chip';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

/**
 * First open only (spec 10.12): a name and Single or Married, both skippable. It cannot be swiped
 * away; "Skip for now" is the way out, and either button marks the card as seen so it never returns.
 */
export default function WelcomeModal(): React.JSX.Element {
  const { colors, space } = useTheme();
  const { save } = useProfile();
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState('');
  const [marital, setMarital] = useState<MaritalStatus | null>(null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const finish = (savedName: string, savedMarital: MaritalStatus | null): void => {
    const kept = save(
      savedName === '' && savedMarital === null
        ? { welcomeSeen: true }
        : { name: savedName, maritalStatus: savedMarital, welcomeSeen: true },
    );
    if (!kept) {
      toast(t('profile.failed'), 'over');
      return;
    }
    const message = welcomeToast(savedName, savedMarital);
    toast(message.params === undefined ? t(message.key) : t(message.key, message.params));
    router.back();
  };

  return (
    <Screen>
      <AppText variant="title">{t('welcome.title')}</AppText>
      <AppText muted>{t('welcome.body')}</AppText>
      <TextField
        label={t('welcome.name.label')}
        value={name}
        maxLength={NAME_MAX}
        error={nameError}
        onChangeText={(next) => {
          setName(next);
          setNameError(undefined);
        }}
      />
      <ChipGroup
        accessibilityLabel={t('welcome.marital.label')}
        value={marital}
        options={[
          { value: 'single', label: t('profile.marital.single') },
          { value: 'married', label: t('profile.marital.married') },
        ]}
        onChange={setMarital}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('welcome.continue')}
        onPress={() => {
          const checked = checkName(name);
          if (!checked.ok) {
            setNameError(t('log.error.too_long'));
            return;
          }
          finish(checked.value, marital);
        }}
        style={({ pressed }) => ({
          minHeight: touchTarget,
          justifyContent: 'center',
          paddingHorizontal: space.md,
          backgroundColor: pressed ? colors.primaryDark : colors.primary,
        })}
      >
        <AppText weight="bold" color="onPrimary" center>
          {t('welcome.continue')}
        </AppText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('welcome.skip')}
        onPress={() => {
          finish('', null);
        }}
        style={{ minHeight: touchTarget, justifyContent: 'center' }}
      >
        <AppText color="primaryText" weight="semibold" center>
          {t('welcome.skip')}
        </AppText>
      </Pressable>
    </Screen>
  );
}
