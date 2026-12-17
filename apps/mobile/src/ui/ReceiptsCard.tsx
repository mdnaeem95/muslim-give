import { Alert as NativeAlert, Pressable, View } from 'react-native';
import { useReceipts } from '../data/useReceipts';
import { t } from '../i18n';
import { receiptNoteKey, sizeText } from '../lib/receipt-view';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { touchTarget } from './touch';
import { useTheme } from './theme';

/** The size, then why the cloud has no copy yet or "Saving…" while the file is on its way. */
function noteText(rejection: string | null, uploadState: string, sizeBytes: number): string {
  const note = receiptNoteKey(rejection, uploadState);
  return note === null ? sizeText(sizeBytes) : `${sizeText(sizeBytes)} · ${t(note)}`;
}

/** A donation's receipts: each opens on tap and can be removed; three ways to attach one (spec 10.11). */
export function ReceiptsCard({ donationId }: { readonly donationId: string }): React.JSX.Element {
  const { space } = useTheme();
  const { receipts, add, open, remove } = useReceipts(donationId);
  return (
    <Card>
      <AppText variant="heading">{t('receipts.title')}</AppText>
      {receipts.length === 0 ? (
        <AppText muted>{t('receipts.empty')}</AppText>
      ) : (
        receipts.map((receipt) => (
          <View
            key={receipt.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('receipts.open', { name: receipt.fileName })}
              onPress={() => {
                open(receipt);
              }}
              style={{ flex: 1, minHeight: touchTarget, justifyContent: 'center' }}
            >
              <AppText weight="semibold">{receipt.fileName}</AppText>
              <AppText variant="caption" muted>
                {noteText(receipt.rejection, receipt.uploadState, receipt.sizeBytes)}
              </AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('receipts.remove.label', { name: receipt.fileName })}
              onPress={() => {
                NativeAlert.alert(
                  t('receipts.remove.title'),
                  t('receipts.remove.body', { name: receipt.fileName }),
                  [
                    { text: t('receipts.remove.cancel'), style: 'cancel' },
                    {
                      text: t('receipts.remove.confirm'),
                      style: 'destructive',
                      onPress: () => {
                        remove(receipt);
                      },
                    },
                  ],
                );
              }}
              style={{ minHeight: touchTarget, justifyContent: 'center' }}
            >
              <AppText color="danger" weight="semibold">
                {t('receipts.remove')}
              </AppText>
            </Pressable>
          </View>
        ))
      )}
      <Button
        tone="secondary"
        label={t('receipts.add.camera')}
        onPress={() => {
          add('camera');
        }}
      />
      <Button
        tone="secondary"
        label={t('receipts.add.library')}
        onPress={() => {
          add('library');
        }}
      />
      <Button
        tone="secondary"
        label={t('receipts.add.file')}
        onPress={() => {
          add('file');
        }}
      />
    </Card>
  );
}
