import { Link } from 'expo-router';
import { Pressable } from 'react-native';
import { t } from '../../src/i18n';
import { canSendTestReport } from '../../src/lib/crash-reporting';
import { appEnvironment, sendTestReport } from '../../src/observability/sentry';
import { AppText } from '../../src/ui/AppText';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';

export default function ProfileScreen(): React.JSX.Element {
  const toast = useToast();
  return (
    <Screen>
      <AppText variant="title">{t('tabs.profile.label')}</AppText>
      <AppText muted>{t('placeholder.coming')}</AppText>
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
