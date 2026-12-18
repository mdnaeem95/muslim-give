import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { t } from '../../src/i18n';
import {
  checkEmail,
  checkPassword,
  EMAIL_MAX,
  linkFailureKey,
  PASSWORD_MAX,
} from '../../src/lib/account';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { ProviderButtons } from '../../src/ui/ProviderButtons';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';

type Step = 'intro' | 'email';

/**
 * "Create free account" (spec 9.2, 9.3). Opened by the prompt after the 5th entry (it starts with
 * the explanation and a "Not now") or from Profile and the Dashboard bar (it starts at the form).
 * Google and Apple are offered where the build has them set up.
 */
export default function CreateAccountModal(): React.JSX.Element {
  const { source } = useLocalSearchParams<{ source?: string }>();
  const router = useRouter();
  const toast = useToast();
  const account = useAccount();
  const [step, setStep] = useState<Step>(source === 'prompt' ? 'intro' : 'email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [working, setWorking] = useState(false);

  const continueWithGoogle = (): void => {
    setFailure(undefined);
    setWorking(true);
    void account.linkGoogle().then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        // Closing the Google sheet is not an error: nothing is said (spec 9.3).
        if (result.failure !== 'cancelled') setFailure(t(linkFailureKey(result.failure)));
        return;
      }
      const count = account.liveCount;
      toast(count === 1 ? t('account.created.one') : t('account.created.other', { count }));
      router.back();
    });
  };

  const continueWithApple = (): void => {
    setFailure(undefined);
    setWorking(true);
    void account.linkApple().then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        // Closing the Apple sheet is not an error: nothing is said (spec 9.3).
        if (result.failure !== 'cancelled') setFailure(t(linkFailureKey(result.failure)));
        return;
      }
      const count = account.liveCount;
      toast(count === 1 ? t('account.created.one') : t('account.created.other', { count }));
      router.back();
    });
  };

  const notNow = (): void => {
    // Spec 9.2: only the first "Not now" gets the reassurance; the second is the last ask.
    if (account.promptState.timesAsked === 1) toast(t('account.prompt.notNowToast'));
    router.back();
  };

  const submit = (): void => {
    const emailKey = checkEmail(email);
    const passwordKey = checkPassword(password);
    setEmailError(emailKey === null ? undefined : t(emailKey));
    setPasswordError(passwordKey === null ? undefined : t(passwordKey));
    setFailure(undefined);
    if (emailKey !== null || passwordKey !== null) return;
    setWorking(true);
    void account.linkEmail(email, password).then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        setFailure(t(linkFailureKey(result.failure)));
        return;
      }
      const count = account.liveCount;
      toast(count === 1 ? t('account.created.one') : t('account.created.other', { count }));
      router.back();
    });
  };

  if (step === 'intro') {
    return (
      <Screen>
        <AppText variant="title">{t('account.prompt.title')}</AppText>
        <AppText>{t('account.prompt.body', { count: account.liveCount })}</AppText>
        <Button
          label={t('account.prompt.create')}
          onPress={() => {
            setStep('email');
          }}
        />
        <Button label={t('account.prompt.notNow')} tone="secondary" onPress={notNow} />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppText variant="title">{t('account.create.title')}</AppText>
      <AppText muted>{t('account.create.intro')}</AppText>
      <Card>
        <ProviderButtons
          google={account.googleAvailable}
          apple={account.appleAvailable}
          working={working}
          onGoogle={continueWithGoogle}
          onApple={continueWithApple}
        />
        <TextField
          label={t('account.create.email')}
          value={email}
          onChangeText={setEmail}
          maxLength={EMAIL_MAX}
          error={emailError}
          kind="email"
        />
        <TextField
          label={t('account.create.password')}
          value={password}
          onChangeText={setPassword}
          maxLength={PASSWORD_MAX}
          error={passwordError}
          kind="password"
        />
        {failure === undefined ? null : (
          <View accessibilityLiveRegion="polite">
            <AppText color="dangerText">{failure}</AppText>
          </View>
        )}
        <Button
          label={working ? t('account.create.working') : t('account.create.submit')}
          onPress={working ? () => undefined : submit}
        />
      </Card>
      <Button
        label={t('account.create.haveAccount')}
        tone="secondary"
        onPress={() => {
          router.replace('/modals/sign-in');
        }}
      />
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
