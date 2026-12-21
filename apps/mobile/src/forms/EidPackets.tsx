import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { amountFieldText, parseBudgetText } from '../lib/budget-view';
import {
  PACKET_DEFAULT_AMOUNT,
  chipMinor,
  packetCounter,
  type EidPacketRow,
} from '../lib/eid-view';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { MoneyInput } from '../ui/MoneyInput';
import { Stepper } from '../ui/Stepper';
import { useTheme } from '../ui/theme';

/** R-EID-07: at most 999 packets in a group. */
const MAX_PACKETS = 999;

/**
 * R-EID-07: "People I may meet". Each group has packets to prepare, an amount for each, and a
 * running "{given} / {count}". The screen owns what happens on Save, "+ Gave one" and "Undo one".
 */
export function EidPackets({
  rows,
  currency,
  onSave,
  onGive,
  onUndo,
}: {
  readonly rows: readonly EidPacketRow[];
  readonly currency: string;
  readonly onSave: (key: EidPacketRow['key'], count: number, amountEachMinor: number) => void;
  readonly onGive: (key: EidPacketRow['key'], amountEachMinor: number) => void;
  readonly onUndo: (key: EidPacketRow['key']) => void;
}): React.JSX.Element {
  const { space } = useTheme();
  return (
    <Card>
      <AppText variant="heading">{t('eid.packets.title')}</AppText>
      <AppText variant="caption" muted>
        {t('eid.packets.hint')}
      </AppText>
      <View style={{ gap: space.md }}>
        {rows.map((row) => (
          <PacketGroup
            key={row.key}
            row={row}
            currency={currency}
            onSave={onSave}
            onGive={onGive}
            onUndo={onUndo}
          />
        ))}
      </View>
    </Card>
  );
}

function PacketGroup({
  row,
  currency,
  onSave,
  onGive,
  onUndo,
}: {
  readonly row: EidPacketRow;
  readonly currency: string;
  readonly onSave: (key: EidPacketRow['key'], count: number, amountEachMinor: number) => void;
  readonly onGive: (key: EidPacketRow['key'], amountEachMinor: number) => void;
  readonly onUndo: (key: EidPacketRow['key']) => void;
}): React.JSX.Element {
  const { space } = useTheme();
  const [count, setCount] = useState(row.count);
  const [amountText, setAmountText] = useState(
    amountFieldText(
      row.amountEachMinor > 0
        ? row.amountEachMinor
        : chipMinor(PACKET_DEFAULT_AMOUNT[row.key], currency),
      currency,
    ),
  );
  const [error, setError] = useState<string | undefined>(undefined);
  const title = t(`eid.packets.group.${row.key}`);

  const save = (): void => {
    const amount = parseBudgetText(amountText, currency);
    if (amount === null) {
      setError(t('eid.error.amount_invalid'));
      return;
    }
    setError(undefined);
    onSave(row.key, count, amount);
  };

  return (
    <View style={{ gap: space.sm }}>
      <View
        accessible
        accessibilityLabel={`${title}, ${t('eid.packets.counter.label', {
          given: row.progress.given,
          count: row.progress.count,
        })}`}
        style={{ flexDirection: 'row', justifyContent: 'space-between' }}
      >
        <AppText weight="semibold">{title}</AppText>
        <AppText weight="bold">{packetCounter(row, t)}</AppText>
      </View>
      <Stepper
        label={t('eid.packets.count')}
        valueText={String(count)}
        previousLabel={t('eid.packets.count.less')}
        nextLabel={t('eid.packets.count.more')}
        previousDisabled={count <= 0}
        nextDisabled={count >= MAX_PACKETS}
        onPrevious={() => {
          setCount((value) => Math.max(0, value - 1));
        }}
        onNext={() => {
          setCount((value) => Math.min(MAX_PACKETS, value + 1));
        }}
      />
      <MoneyInput
        label={t('eid.packets.each')}
        value={amountText}
        onChangeText={setAmountText}
        currency={currency}
        error={error}
      />
      <Button label={t('eid.packets.save')} tone="secondary" onPress={save} />
      {row.needsAmount ? (
        <AppText variant="caption" muted>
          {t('eid.packets.needs_amount')}
        </AppText>
      ) : row.allGiven ? (
        <AppText variant="caption" muted>
          {t('eid.packets.all')}
        </AppText>
      ) : (
        <Button
          label={t('eid.packets.gave')}
          onPress={() => {
            onGive(row.key, row.amountEachMinor);
          }}
        />
      )}
      {row.progress.canUndoOne ? (
        <Button
          label={t('eid.packets.undo')}
          tone="secondary"
          onPress={() => {
            onUndo(row.key);
          }}
        />
      ) : null}
    </View>
  );
}
