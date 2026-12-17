import { useEffect } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { useExportEverything } from '../../src/data/useExportEverything';
import { t } from '../../src/i18n';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Screen } from '../../src/ui/Screen';
import { useTheme } from '../../src/ui/theme';

/**
 * "Export everything" (R-EXP-04): the ZIP is made while this screen is open, with the number of
 * receipts done so far and a Cancel button. It closes itself when the export ends.
 */
export default function ExportEverythingModal(): React.JSX.Element {
  const { colors } = useTheme();
  const { progress, cancelling, cancel } = useExportEverything();

  // Android's back button must not leave a half-made export running unseen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      subscription.remove();
    };
  }, []);

  return (
    <Screen>
      <AppText variant="title">{t('exportAll.title')}</AppText>
      <ActivityIndicator accessibilityLabel={t('exportAll.working')} color={colors.primary} />
      <AppText muted>{t('exportAll.working')}</AppText>
      {progress.total > 0 ? (
        <View accessibilityLiveRegion="polite">
          <AppText>
            {t('exportAll.progress', { done: progress.done, total: progress.total })}
          </AppText>
        </View>
      ) : null}
      <Button
        label={cancelling ? t('exportAll.cancelling') : t('exportAll.cancel')}
        tone="secondary"
        onPress={cancelling ? () => undefined : cancel}
      />
    </Screen>
  );
}
