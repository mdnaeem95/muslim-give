import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert as NativeAlert, View } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { useExportData } from '../../src/data/useExportData';
import { t } from '../../src/i18n';
import { PASSWORD_MAX } from '../../src/lib/account';
import { deleteFailureKey } from '../../src/lib/delete-account';
import type { CopyKey } from '../../src/lib/log-view';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';

const ITEMS: readonly CopyKey[] = [
  'delete.item.donations',
  'delete.item.receipts',
  'delete.item.reminders',
  'delete.item.monthly',
  'delete.item.eid',
  'delete.item.profile',
  'delete.item.login',
];

/**
 * Delete my account & data (spec 9.7): says what goes, offers an export first, asks a linked
 * person for their password, then asks the server. Nothing is removed from the phone until the
 * server confirms. A person who signs in with Google or Apple confirms by choosing that account again.
 */
export default function DeleteAccountModal(): React.JSX.Element {
  const router = useRouter();
  const toast = useToast();
  const account = useAccount();
  const exportData = useExportData();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [working, setWorking] = useState(false);

  const run = (): void => {
    setFailure(undefined);
    setWorking(true);
    void account.deleteAccount(password).then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        setFailure(t(deleteFailureKey(result.failure)));
        return;
      }
      toast(t('delete.done'));
      router.dismissAll();
    });
  };

  const submit = (): void => {
    const missing = account.method === 'password' && password === '';
    setPasswordError(missing ? t('delete.password.empty') : undefined);
    if (missing) return;
    NativeAlert.alert(t('delete.title'), t('delete.warning'), [
      { text: t('signout.confirm.cancel'), style: 'cancel' },
      { text: t('delete.button'), style: 'destructive', onPress: run },
    ]);
  };

  return (
    <Screen>
      <AppText variant="title">{t('delete.title')}</AppText>
      <AppText muted>{t('delete.intro')}</AppText>
      <Card>
        {ITEMS.map((key) => (
          <AppText key={key}>{t(key)}</AppText>
        ))}
        <AppText weight="semibold">{t('delete.warning')}</AppText>
        <Button label={t('delete.export')} tone="secondary" onPress={exportData} />
      </Card>
      <Card>
        {account.method === 'google' ? <AppText muted>{t('delete.google.hint')}</AppText> : null}
        {account.method === 'apple' ? <AppText muted>{t('delete.apple.hint')}</AppText> : null}
        {account.method === 'password' ? (
          <>
            <AppText muted>{t('delete.password.hint')}</AppText>
            <TextField
              label={t('account.create.password')}
              value={password}
              onChangeText={setPassword}
              maxLength={PASSWORD_MAX}
              error={passwordError}
              kind="password"
            />
          </>
        ) : null}
        {failure === undefined ? null : (
          <View accessibilityLiveRegion="polite">
            <AppText color="dangerText">{failure}</AppText>
          </View>
        )}
        <Button
          label={working ? t('delete.working') : t('delete.button')}
          tone="danger"
          onPress={working ? () => undefined : submit}
        />
      </Card>
      <Button
        label={t('account.create.close')}
        tone="secondary"
        onPress={() => {
          router.back();
        }}
      />
    </Screen>
  );
}
