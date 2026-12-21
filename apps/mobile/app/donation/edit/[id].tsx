import {
  draftFromDonation,
  type DonationDraft,
  type FormContext,
  type FormErrors,
} from '@muslim-give/domain';
import {
  editDonation,
  readDonation,
  recipientNames,
  type StoredProfile,
} from '@muslim-give/local-db';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert as NativeAlert, Pressable } from 'react-native';
import { useToday } from '../../../src/clock/ClockProvider';
import { useDatabase } from '../../../src/data/DatabaseProvider';
import { useProfile } from '../../../src/data/ProfileProvider';
import { DonationForm } from '../../../src/forms/DonationForm';
import { t } from '../../../src/i18n';
import { formatMinor } from '../../../src/lib/money-format';
import { logger } from '../../../src/observability/logger';
import { readSystemInstant, readSystemMillis } from '../../../src/platform/system-clock';
import { AppText } from '../../../src/ui/AppText';
import { Screen } from '../../../src/ui/Screen';
import { useToast } from '../../../src/ui/Toast';
import { touchTarget } from '../../../src/ui/touch';

/** Change a saved donation (spec 10.1, R-LOG-05): the same form as Log, filled in. */
export default function EditDonation(): React.JSX.Element {
  const { profile } = useProfile();
  if (profile === null) {
    return (
      <Screen>
        <AppText variant="title">{t('edit.title')}</AppText>
        <AppText muted>{t('db.failed.body')}</AppText>
      </Screen>
    );
  }
  return <EditForm profile={profile} />;
}

function EditForm({ profile }: { readonly profile: StoredProfile }): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const router = useRouter();
  const context: FormContext = {
    home: { homeCountry: profile.homeCountryCode, homeCurrency: profile.homeCurrency },
    maritalStatus: profile.maritalStatus,
    today,
  };
  const [saved] = useState(() => readDonation(db, id));
  const [usedCharities] = useState(() => recipientNames(db, 'charity'));
  const [draft, setDraft] = useState<DonationDraft | null>(() =>
    saved === null ? null : draftFromDonation(saved, context),
  );
  const [errors, setErrors] = useState<FormErrors>({});

  const back = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('detail.back')}
      onPress={() => {
        router.back();
      }}
      style={{ minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' }}
    >
      <AppText color="primaryText" weight="semibold">
        {t('detail.back')}
      </AppText>
    </Pressable>
  );

  if (draft === null) {
    return (
      <Screen>
        {back}
        <AppText>{t('detail.missing')}</AppText>
      </Screen>
    );
  }

  const submit = (amountConfirmed: boolean): void => {
    try {
      const outcome = editDonation(db, {
        id,
        draft,
        context,
        now: readSystemInstant(),
        wallMillis: readSystemMillis(),
        amountConfirmed,
      });
      switch (outcome.status) {
        case 'invalid':
          setErrors(outcome.errors);
          return;
        case 'confirm_amount':
          NativeAlert.alert(
            t('log.confirm.title'),
            t('log.confirm.message', {
              amount: formatMinor(outcome.amountMinor, outcome.currency),
            }),
            [
              { text: t('log.confirm.no'), style: 'cancel' },
              {
                text: t('log.confirm.yes'),
                onPress: () => {
                  submit(true);
                },
              },
            ],
          );
          return;
        case 'not_found':
          toast(t('detail.missing'), 'over');
          return;
        case 'failed':
          logger.error('donation.edit_failed', { code: outcome.code });
          toast(t('edit.failed'), 'over');
          return;
        case 'saved':
          toast(t('edit.updated'));
          router.back();
          return;
      }
    } catch (error: unknown) {
      logger.failure('donation.edit_failed', error);
      toast(t('edit.failed'), 'over');
    }
  };

  return (
    <Screen>
      {back}
      <AppText variant="title">{t('edit.title')}</AppText>
      <DonationForm
        profile={profile}
        draft={draft}
        errors={errors}
        today={today}
        amountHint={null}
        usedCharities={usedCharities}
        submitLabel={t('edit.save')}
        onChange={(next) => {
          setDraft(next);
          setErrors({});
        }}
        onSubmit={() => {
          submit(false);
        }}
      />
    </Screen>
  );
}
