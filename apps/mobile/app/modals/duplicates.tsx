import {
  allDonations,
  deleteDonation,
  likelyDuplicates,
  receiptFilesOf,
} from '@muslim-give/local-db';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert as NativeAlert, View } from 'react-native';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { dataSignal } from '../../src/data/data-signal';
import { t } from '../../src/i18n';
import { duplicateCards, type DuplicateEntry } from '../../src/lib/duplicates-view';
import { formatCivilDate } from '../../src/lib/format';
import { formatMinor } from '../../src/lib/money-format';
import { logger } from '../../src/observability/logger';
import { discardFile } from '../../src/platform/receipt-storage';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { Screen } from '../../src/ui/Screen';
import { useToast } from '../../src/ui/Toast';
import { useTheme } from '../../src/ui/theme';

/**
 * Entries that look the same (spec 9.5): after "Combine both", donations with the same date,
 * amount, currency and name are listed so the person can open one, delete the extra, or keep them
 * all. "Keep all" is remembered only until this screen is closed.
 */
export default function DuplicatesModal(): React.JSX.Element {
  const db = useDatabase();
  const router = useRouter();
  const toast = useToast();
  const { space } = useTheme();
  const [version, setVersion] = useState(0);
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set<string>());

  const donations = useMemo(() => allDonations(db), [db, version]);
  const cards = useMemo(
    () => duplicateCards(likelyDuplicates(db), donations, kept, t),
    [db, donations, kept],
  );

  const remove = useCallback(
    (id: string): void => {
      const donation = donations.find((row) => row.id === id);
      if (donation === undefined) return;
      try {
        // As on the donation screen (R-LOG-06): list the receipt files first, delete them only
        // once the entry is marked removed.
        const files = receiptFilesOf(db, id);
        const result = deleteDonation(db, id, readSystemInstant(), readSystemMillis());
        if (!result.ok) {
          logger.error('donation.delete_failed', { code: result.error.code });
          toast(t('detail.delete.failed'), 'over');
          return;
        }
        for (const file of files) discardFile(file);
        dataSignal.emit();
        setVersion((value) => value + 1);
        toast(t('detail.deleted'));
      } catch (failure: unknown) {
        logger.failure('donation.delete_failed', failure);
        toast(t('detail.delete.failed'), 'over');
      }
    },
    [db, donations, toast],
  );

  const confirmRemove = (entry: DuplicateEntry): void => {
    const donation = donations.find((row) => row.id === entry.id);
    if (donation === undefined) return;
    NativeAlert.alert(
      t('detail.delete.title'),
      t('detail.delete.body', {
        amount: formatMinor(donation.amountMinor, donation.currency),
        date: formatCivilDate(donation.date),
      }),
      [
        { text: t('detail.delete.cancel'), style: 'cancel' },
        {
          text: t('detail.delete.confirm'),
          style: 'destructive',
          onPress: () => {
            remove(entry.id);
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <AppText variant="title">{t('duplicates.title')}</AppText>
      {cards.length === 0 ? (
        <AppText muted>{t('duplicates.empty')}</AppText>
      ) : (
        <AppText muted>{t('duplicates.intro')}</AppText>
      )}
      {cards.map((card) => (
        <Card key={card.key}>
          <AppText variant="subheading">{card.title}</AppText>
          <View accessible accessibilityLabel={`${card.title}, ${card.spoken}`}>
            <AppText muted>{card.subtitle}</AppText>
          </View>
          {card.entries.map((entry) => (
            <View key={entry.id} style={{ gap: space.xs, paddingVertical: space.xs }}>
              <AppText weight="semibold">{entry.title}</AppText>
              <AppText muted>{entry.detail}</AppText>
              <Button
                label={t('duplicates.open')}
                tone="secondary"
                onPress={() => {
                  router.push({ pathname: '/donation/[id]', params: { id: entry.id } });
                }}
              />
              <Button
                label={t('duplicates.delete')}
                tone="danger"
                onPress={() => {
                  confirmRemove(entry);
                }}
              />
            </View>
          ))}
          <Button
            label={t('duplicates.keepAll')}
            tone="secondary"
            onPress={() => {
              setKept((previous) => new Set<string>([...previous, card.key]));
            }}
          />
        </Card>
      ))}
      <Button
        label={t('duplicates.done')}
        onPress={() => {
          router.back();
        }}
      />
    </Screen>
  );
}
