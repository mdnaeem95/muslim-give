import { deleteDonation, readDonation, receiptFilesOf } from '@muslim-give/local-db';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert as NativeAlert, Pressable, View } from 'react-native';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { t } from '../../src/i18n';
import { detailRows } from '../../src/lib/donation-detail';
import { formatCivilDate } from '../../src/lib/format';
import { formatMinor } from '../../src/lib/money-format';
import { logger } from '../../src/observability/logger';
import { discardFile } from '../../src/platform/receipt-storage';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { ReceiptsCard } from '../../src/ui/ReceiptsCard';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

/** One saved donation (spec 10.1, R-LOG-06): its details, and Delete after a confirmation. */
export default function DonationDetail(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDatabase();
  const router = useRouter();
  const toast = useToast();
  const { space } = useTheme();
  const [donation, setDonation] = useState(() => readDonation(db, id));
  // Coming back from Edit, the entry is read again so the details show what was saved.
  useFocusEffect(
    useCallback(() => {
      setDonation(readDonation(db, id));
    }, [db, id]),
  );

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

  if (donation === null) {
    return (
      <Screen>
        {back}
        <AppText>{t('detail.missing')}</AppText>
      </Screen>
    );
  }

  const remove = (): void => {
    try {
      // R-LOG-06: the receipt files go with the entry. They are listed first, because the rows
      // are marked removed by the delete, and the files are deleted only once that succeeded.
      const files = receiptFilesOf(db, donation.id);
      const result = deleteDonation(db, donation.id, readSystemInstant(), readSystemMillis());
      if (!result.ok) {
        logger.error('donation.delete_failed', { code: result.error.code });
        toast(t('detail.delete.failed'), 'over');
        return;
      }
      for (const file of files) discardFile(file);
      toast(t('detail.deleted'));
      router.back();
    } catch (failure: unknown) {
      logger.failure('donation.delete_failed', failure);
      toast(t('detail.delete.failed'), 'over');
    }
  };

  return (
    <Screen>
      {back}
      <AppText variant="title">{t('detail.title')}</AppText>
      <Card>
        {detailRows(donation, t).map((row) => (
          <View
            key={row.label}
            accessible
            accessibilityLabel={`${row.label}: ${row.spoken ?? row.value}`}
            style={{ paddingVertical: space.xs }}
          >
            <AppText variant="caption" muted>
              {row.label}
            </AppText>
            <AppText weight="semibold">{row.value}</AppText>
          </View>
        ))}
      </Card>
      <ReceiptsCard donationId={donation.id} />
      <Button
        label={t('detail.edit')}
        onPress={() => {
          router.push({ pathname: '/donation/edit/[id]', params: { id: donation.id } });
        }}
      />
      <Button
        tone="danger"
        label={t('detail.delete')}
        onPress={() => {
          NativeAlert.alert(
            t('detail.delete.title'),
            t('detail.delete.body', {
              amount: formatMinor(donation.amountMinor, donation.currency),
              date: formatCivilDate(donation.date),
            }),
            [
              { text: t('detail.delete.cancel'), style: 'cancel' },
              { text: t('detail.delete.confirm'), style: 'destructive', onPress: remove },
            ],
          );
        }}
      />
    </Screen>
  );
}
