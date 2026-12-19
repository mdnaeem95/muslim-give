import { Pressable } from 'react-native';
import { t } from '../i18n';
import { openPrivacyPolicy } from '../platform/privacy-link';
import { AppText } from './AppText';
import { touchTarget } from './touch';
import { useToast } from './Toast';

/** "Read our privacy policy": opens the policy on the website (spec 14.2). */
export function PrivacyLink(): React.JSX.Element {
  const toast = useToast();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t('privacy.link')}
      onPress={() => {
        void openPrivacyPolicy().then((opened) => {
          if (!opened) toast(t('privacy.openFailed'), 'over');
        });
      }}
      style={{ minHeight: touchTarget, justifyContent: 'center' }}
    >
      <AppText color="primaryText" weight="semibold">
        {t('privacy.link')}
      </AppText>
    </Pressable>
  );
}
