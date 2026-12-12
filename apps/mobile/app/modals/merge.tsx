import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert as NativeAlert, BackHandler, View } from 'react-native';
import { useMerge } from '../../src/auth/MergeProvider';
import { t } from '../../src/i18n';
import type { CopyKey } from '../../src/lib/log-view';
import { mergeFailureKey, type MergeChoiceName } from '../../src/lib/merge-flow';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';

/**
 * "This account already has records" (spec 9.5): the person signed in to an account while this
 * phone has records of its own. They choose what happens to the two sets, or cancel; it cannot
 * be dismissed any other way. Nothing on the phone changes until a choice is made.
 */
export default function MergeModal(): React.JSX.Element {
  const router = useRouter();
  const toast = useToast();
  const merge = useMerge();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const { session } = merge;

  // Android's back button must not leave the screen with sync paused.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      subscription.remove();
    };
  }, []);

  const choose = (choice: MergeChoiceName): void => {
    setFailure(undefined);
    setWorking(true);
    const result = merge.choose(choice);
    setWorking(false);
    if (result.status === 'failed') {
      setFailure(t(mergeFailureKey(result.failure)));
      return;
    }
    const groups = result.duplicateGroups;
    toast(
      groups === 0
        ? t('merge.done')
        : groups === 1
          ? t('merge.done.duplicates.one')
          : t('merge.done.duplicates.other', { count: groups }),
    );
    router.dismissAll();
  };

  const keepPhone = (): void => {
    NativeAlert.alert(t('merge.keepPhone.confirmTitle'), t('merge.keepPhone.confirmBody'), [
      { text: t('merge.keepPhone.cancel'), style: 'cancel' },
      {
        text: t('merge.keepPhone.confirm'),
        style: 'destructive',
        onPress: () => {
          choose('keep_phone');
        },
      },
    ]);
  };

  const cancel = (): void => {
    setFailure(undefined);
    setWorking(true);
    void merge.cancel().then((result) => {
      setWorking(false);
      if (result.status === 'failed') {
        setFailure(t(mergeFailureKey(result.failure)));
        return;
      }
      router.dismissAll();
    });
  };

  const failureText =
    failure === undefined ? null : (
      <View accessibilityLiveRegion="polite">
        <AppText color="dangerText">{failure}</AppText>
      </View>
    );
  const cancelButton = (
    <Button
      label={t('merge.cancel')}
      tone="secondary"
      onPress={working ? () => undefined : cancel}
    />
  );

  if (session.status === 'idle') {
    return (
      <Screen>
        <AppText variant="title">{t('merge.title')}</AppText>
        <Button
          label={t('account.create.close')}
          onPress={() => {
            router.dismissAll();
          }}
        />
      </Screen>
    );
  }

  if (session.status === 'loading') {
    return (
      <Screen>
        <AppText variant="title">{t('merge.title')}</AppText>
        <AppText muted>{t('merge.loading')}</AppText>
      </Screen>
    );
  }

  if (session.status === 'error') {
    return (
      <Screen>
        <AppText variant="title">{t('merge.title')}</AppText>
        <AppText color="dangerText">{t('account.fail.offline')}</AppText>
        <Button
          label={t('merge.retry')}
          onPress={() => {
            void merge.begin(session.uid, merge.guestToken);
          }}
        />
        {failureText}
        {cancelButton}
      </Screen>
    );
  }

  const phoneCount = session.phone.donations;
  const accountCount = session.account.donations;
  const plural = (count: number, one: CopyKey, other: CopyKey): string =>
    count === 1 ? t(one) : t(other, { count });
  return (
    <Screen>
      <AppText variant="title">{t('merge.title')}</AppText>
      <AppText>{plural(phoneCount, 'merge.phone.one', 'merge.phone.other')}</AppText>
      <AppText>{plural(accountCount, 'merge.account.one', 'merge.account.other')}</AppText>
      <Card>
        <AppText variant="subheading">{t('merge.combine.title')}</AppText>
        <AppText muted>{t('merge.combine.body')}</AppText>
        <Button
          label={working ? t('merge.working') : t('merge.combine.title')}
          onPress={
            working
              ? () => undefined
              : () => {
                  choose('combine');
                }
          }
        />
      </Card>
      <Card>
        <AppText variant="subheading">{t('merge.keepAccount.title')}</AppText>
        <AppText muted>
          {plural(phoneCount, 'merge.keepAccount.one', 'merge.keepAccount.other')}
        </AppText>
        <Button
          label={t('merge.keepAccount.title')}
          tone="secondary"
          onPress={
            working
              ? () => undefined
              : () => {
                  choose('keep_account');
                }
          }
        />
      </Card>
      <Card>
        <AppText variant="subheading">{t('merge.keepPhone.title')}</AppText>
        <AppText muted>{t('merge.keepPhone.body')}</AppText>
        <Button
          label={t('merge.keepPhone.title')}
          tone="secondary"
          onPress={working ? () => undefined : keepPhone}
        />
      </Card>
      {failureText}
      {cancelButton}
    </Screen>
  );
}
