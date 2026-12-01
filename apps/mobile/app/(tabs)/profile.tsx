import { NAME_MAX, checkName, findCountry, type MaritalStatus } from '@muslim-give/domain';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { useProfile } from '../../src/data/ProfileProvider';
import { t } from '../../src/i18n';
import { canSendTestReport } from '../../src/lib/crash-reporting';
import { homeFor } from '../../src/lib/profile-view';
import { appEnvironment, sendTestReport } from '../../src/observability/sentry';
import { AppText } from '../../src/ui/AppText';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { CountryPicker } from '../../src/ui/CountryPicker';
import { CurrencyPicker } from '../../src/ui/CurrencyPicker';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

export default function ProfileScreen(): React.JSX.Element {
  const toast = useToast();
  const { colors, space } = useTheme();
  const { profile, save } = useProfile();
  const [name, setName] = useState(profile?.name ?? '');
  const [marital, setMarital] = useState<MaritalStatus | null>(profile?.maritalStatus ?? null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const saved = (kept: boolean): void => {
    toast(kept ? t('profile.saved') : t('profile.failed'), kept ? 'default' : 'over');
  };

  return (
    <Screen>
      <AppText variant="title">{t('tabs.profile.label')}</AppText>
      {profile === null ? (
        <AppText muted>{t('db.failed.body')}</AppText>
      ) : (
        <>
          <Card>
            <AppText variant="heading">{t('profile.about.title')}</AppText>
            <TextField
              label={t('profile.name.label')}
              value={name}
              maxLength={NAME_MAX}
              error={nameError}
              onChangeText={(next) => {
                setName(next);
                setNameError(undefined);
              }}
            />
            <ChipGroup
              accessibilityLabel={t('profile.marital.label')}
              value={marital}
              options={[
                { value: 'single', label: t('profile.marital.single') },
                { value: 'married', label: t('profile.marital.married') },
              ]}
              onChange={setMarital}
            />
            <AppText variant="caption" muted>
              {t('profile.marital.hint')}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('profile.save')}
              onPress={() => {
                const checked = checkName(name);
                if (!checked.ok) {
                  setNameError(t('log.error.too_long'));
                  return;
                }
                saved(save({ name: checked.value, maritalStatus: marital }));
              }}
              style={({ pressed }) => ({
                minHeight: touchTarget,
                justifyContent: 'center',
                paddingHorizontal: space.md,
                backgroundColor: pressed ? colors.primaryDark : colors.primary,
              })}
            >
              <AppText weight="bold" color="onPrimary" center>
                {t('profile.save')}
              </AppText>
            </Pressable>
          </Card>
          <Card>
            <AppText variant="heading">{t('profile.country.title')}</AppText>
            <CountryPicker
              label={t('profile.country.label')}
              value={profile.homeCountryCode}
              onChange={(code) => {
                const home = homeFor(code);
                if (home !== null) saved(save(home));
              }}
            />
            <CurrencyPicker
              label={t('profile.currency.label')}
              value={profile.homeCurrency}
              onChange={(homeCurrency) => {
                saved(save({ homeCurrency }));
              }}
            />
            <AppText variant="caption" muted>
              {t('profile.country.hint', {
                country: findCountry(profile.homeCountryCode)?.name ?? profile.homeCountryCode,
              })}
            </AppText>
          </Card>
        </>
      )}
      {canSendTestReport(appEnvironment()) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('diagnostics.testReport')}
          onPress={() => {
            toast(sendTestReport() ? t('diagnostics.sent') : t('diagnostics.off'));
          }}
          style={{ minHeight: touchTarget, justifyContent: 'center' }}
        >
          <AppText color="primaryText" weight="semibold">
            {t('diagnostics.testReport')}
          </AppText>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        <Link href="/gallery" asChild>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t('dev.gallery')}
            style={{ minHeight: touchTarget, justifyContent: 'center' }}
          >
            <AppText color="primaryText" weight="semibold">
              {t('dev.gallery')}
            </AppText>
          </Pressable>
        </Link>
      ) : null}
    </Screen>
  );
}
