import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';
import { t } from '../i18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { touchTarget } from './touch';
import { useTheme } from './theme';

interface ProviderButtonsProps {
  /** Which providers this build offers (spec 9.4); with none, nothing is drawn. */
  readonly google: boolean;
  readonly apple: boolean;
  readonly working: boolean;
  readonly onGoogle: () => void;
  readonly onApple: () => void;
}

/**
 * "Continue with Google" and "Continue with Apple", then "or use your email" (spec 9.4). On iOS
 * Apple's own button is drawn by the system, as Apple's guidelines ask: black, with Apple's logo
 * and its wording for "Continue", the same height as the app's buttons and a pill like them.
 */
export function ProviderButtons({
  google,
  apple,
  working,
  onGoogle,
  onApple,
}: ProviderButtonsProps): React.JSX.Element | null {
  const { space } = useTheme();
  if (!google && !apple) return null;
  const idle = (): void => undefined;
  const height = touchTarget + space.xxs;
  return (
    <>
      {google ? (
        <Button
          label={working ? t('account.google.working') : t('account.google.button')}
          onPress={working ? idle : onGoogle}
        />
      ) : null}
      {apple && Platform.OS === 'ios' ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={height / 2}
          style={{ width: '100%', height }}
          onPress={working ? idle : onApple}
        />
      ) : null}
      {apple && Platform.OS !== 'ios' ? (
        <Button
          label={working ? t('account.apple.working') : t('account.apple.button')}
          onPress={working ? idle : onApple}
        />
      ) : null}
      <AppText muted>{t('account.google.or')}</AppText>
    </>
  );
}
