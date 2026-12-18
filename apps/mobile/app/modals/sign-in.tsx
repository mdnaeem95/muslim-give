import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { useMerge } from '../../src/auth/MergeProvider';
import { t } from '../../src/i18n';
import { checkEmail, EMAIL_MAX, PASSWORD_MAX } from '../../src/lib/account';
import { signInFailureKey } from '../../src/lib/sign-in';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { ProviderButtons } from '../../src/ui/ProviderButtons';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';

type Step = 'signin' | 'reset';

/**
 * Sign in to an account made on another phone (spec 9.5, empty-phone case), and "Forgot
 * password" (spec 9.4). A phone that already has records is told so before anything is sent; the
 * merge screen for that case comes in a later change.
 */
export default function SignInModal(): React.JSX.Element {
  const router = useRouter();
  const toast = useToast();
  const account = useAccount();
  const merge = useMerge();
  const [step, setStep] = useState<Step>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [working, setWorking] = useState(false);

  const submit = (): void => {
    const emailKey = checkEmail(email);
    // A sign-in only needs a password to be typed: the account's own rules decide the rest.
    const passwordMissing = password === '';
    setEmailError(emailKey === null ? undefined : t(emailKey));
    setPasswordError(passwordMissing ? t('signin.password.empty') : undefined);
    setFailure(undefined);
    if (emailKey !== null || passwordMissing) return;
    setWorking(true);
    void account.signIn(email, password).then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        setFailure(t(signInFailureKey(result.failure)));
        return;
      }
      if (result.status === 'needs_merge') {
        void merge.begin(result.uid, result.guestToken);
        router.replace('/modals/merge');
        return;
      }
      toast(t('signin.welcome'));
      router.dismissAll();
    });
  };

  const continueWithGoogle = (): void => {
    setFailure(undefined);
    setWorking(true);
    void account.signInWithGoogle().then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        // Closing the Google sheet is not an error: nothing is said (spec 9.4).
        if (result.failure !== 'cancelled') setFailure(t(signInFailureKey(result.failure)));
        return;
      }
      if (result.status === 'needs_merge') {
        void merge.begin(result.uid, result.guestToken);
        router.replace('/modals/merge');
        return;
      }
      toast(t('signin.welcome'));
      router.dismissAll();
    });
  };

  const continueWithApple = (): void => {
    setFailure(undefined);
    setWorking(true);
    void account.signInWithApple().then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        // Closing the Apple sheet is not an error: nothing is said (spec 9.4).
        if (result.failure !== 'cancelled') setFailure(t(signInFailureKey(result.failure)));
        return;
      }
      if (result.status === 'needs_merge') {
        void merge.begin(result.uid, result.guestToken);
        router.replace('/modals/merge');
        return;
      }
      toast(t('signin.welcome'));
      router.dismissAll();
    });
  };

  const sendReset = (): void => {
    const emailKey = checkEmail(email);
    setEmailError(emailKey === null ? undefined : t(emailKey));
    setFailure(undefined);
    if (emailKey !== null) return;
    setWorking(true);
    void account.sendReset(email).then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        setFailure(t(signInFailureKey(result.failure)));
        return;
      }
      toast(t('reset.sent'));
      setStep('signin');
    });
  };

  const emailField = (
    <TextField
      label={t('account.create.email')}
      value={email}
      onChangeText={setEmail}
      maxLength={EMAIL_MAX}
      error={emailError}
      kind="email"
    />
  );
  const failureText =
    failure === undefined ? null : (
      <View accessibilityLiveRegion="polite">
        <AppText color="dangerText">{failure}</AppText>
      </View>
    );

  if (step === 'reset') {
    return (
      <Screen>
        <AppText variant="title">{t('reset.title')}</AppText>
        <AppText muted>{t('reset.intro')}</AppText>
        <Card>
          {emailField}
          {failureText}
          <Button label={t('reset.submit')} onPress={working ? () => undefined : sendReset} />
        </Card>
        <Button
          label={t('account.create.close')}
          tone="secondary"
          onPress={() => {
            setStep('signin');
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppText variant="title">{t('signin.title')}</AppText>
      <AppText muted>{t('signin.intro')}</AppText>
      <Card>
        <ProviderButtons
          google={account.googleAvailable}
          apple={account.appleAvailable}
          working={working}
          onGoogle={continueWithGoogle}
          onApple={continueWithApple}
        />
        {emailField}
        <TextField
          label={t('account.create.password')}
          value={password}
          onChangeText={setPassword}
          maxLength={PASSWORD_MAX}
          error={passwordError}
          kind="password"
        />
        {failureText}
        <Button
          label={working ? t('signin.working') : t('signin.submit')}
          onPress={working ? () => undefined : submit}
        />
        <Button
          label={t('signin.forgot')}
          tone="secondary"
          onPress={() => {
            setFailure(undefined);
            setStep('reset');
          }}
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
