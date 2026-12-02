import type { MeterLevel } from '@muslim-give/ui-tokens';
import { radius } from '@muslim-give/ui-tokens';
import { useContext } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { meterModel, METER_ICONS } from '../lib/meter';
import { AppText, OnHeroContext } from './AppText';
import { Icon } from './Icon';
import { useTheme } from './theme';

const BAR_HEIGHT = 12;
const ICON_SIZE = 18;

/**
 * The budget meter (R-BUD-03): ok and done are green, near is amber, over shows the budget share
 * green and the excess red. The percentage and an icon are always shown beside the bar, so colour
 * is never the only signal (spec 6.5). It is a progress bar for screen readers and does not animate.
 */
export function Meter({
  level,
  usedPercent,
  greenPercent,
  redPercent,
}: {
  readonly level: MeterLevel;
  readonly usedPercent: number;
  readonly greenPercent: number;
  readonly redPercent: number;
}): React.JSX.Element {
  const { colors, space } = useTheme();
  const onHero = useContext(OnHeroContext);
  const model = meterModel(level, usedPercent, greenPercent, redPercent);
  // On the emerald panel the bar and icon use the light fills made for it; the words stay white.
  const fill = onHero
    ? level === 'near'
      ? colors.heroMeterNear
      : colors.heroMeterOk
    : colors[model.colors.fill];
  const overFill = onHero ? colors.heroMeterOver : colors.danger;
  const track = onHero ? 'rgba(255,255,255,0.22)' : colors.meterTrack;
  const iconColor = onHero
    ? level === 'over'
      ? colors.heroMeterOver
      : fill
    : colors[model.colors.text];
  const icon = model.colors.icon === 'none' ? null : METER_ICONS[model.colors.icon];
  const percentText =
    model.percentUsed === null ? null : t('meter.percent', { percent: model.percentUsed });
  const label = t(model.labelKey);
  const spoken = percentText === null ? label : `${label}. ${percentText}`;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spoken}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(model.greenWidth + model.redWidth) }}
      style={{ gap: space.xs }}
    >
      <View
        style={{
          flexDirection: 'row',
          height: BAR_HEIGHT,
          backgroundColor: track,
          borderRadius: radius.pill,
          overflow: 'hidden',
        }}
      >
        <View style={{ flex: model.greenWidth, backgroundColor: fill }} />
        <View style={{ flex: model.redWidth, backgroundColor: overFill }} />
        <View style={{ flex: 100 - model.greenWidth - model.redWidth }} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {icon === null ? null : <Icon name={icon} color={iconColor} size={ICON_SIZE} />}
        <View style={{ flex: 1 }}>
          <AppText
            variant="caption"
            weight="semibold"
            color={onHero ? 'onHero' : model.colors.text}
          >
            {percentText === null ? label : `${label} · ${percentText}`}
          </AppText>
        </View>
      </View>
    </View>
  );
}
