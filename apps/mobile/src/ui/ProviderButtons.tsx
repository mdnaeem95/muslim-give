import { t } from '../i18n';
import { AppText } from './AppText';
import { Button } from './Button';

interface ProviderButtonsProps {
  /** Which providers this build offers (spec 9.4); with none, nothing is drawn. */
  readonly google: boolean;
  readonly apple: boolean;
  readonly working: boolean;
  readonly onGoogle: () => void;
  readonly onApple: () => void;
}

/** "Continue with Google" and "Continue with Apple", then "or use your email" (spec 9.4). */
export function ProviderButtons({
  google,
  apple,
  working,
  onGoogle,
  onApple,
}: ProviderButtonsProps): React.JSX.Element | null {
  if (!google && !apple) return null;
  const idle = (): void => undefined;
  return (
    <>
      {google ? (
        <Button
          label={working ? t('account.google.working') : t('account.google.button')}
          onPress={working ? idle : onGoogle}
        />
      ) : null}
      {apple ? (
        <Button
          label={working ? t('account.apple.working') : t('account.apple.button')}
          onPress={working ? idle : onApple}
        />
      ) : null}
      <AppText muted>{t('account.google.or')}</AppText>
    </>
  );
}
