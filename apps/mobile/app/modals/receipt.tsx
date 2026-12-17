import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image, Pressable, View } from 'react-native';
import { t } from '../../src/i18n';
import { AppText } from '../../src/ui/AppText';
import { Screen } from '../../src/ui/Screen';
import { touchTarget } from '../../src/ui/touch';
import { useTheme } from '../../src/ui/theme';

/** A receipt photo, full size, from the phone's private storage (R-RCP-05). */
export default function ReceiptViewer(): React.JSX.Element {
  const { uri, name } = useLocalSearchParams<{ uri: string; name: string }>();
  const router = useRouter();
  const { space } = useTheme();
  return (
    <Screen>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('receipts.viewer.close')}
        onPress={() => {
          router.back();
        }}
        style={{ minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' }}
      >
        <AppText color="primaryText" weight="semibold">
          {t('receipts.viewer.close')}
        </AppText>
      </Pressable>
      <View style={{ gap: space.sm }}>
        <Image
          source={{ uri }}
          accessibilityLabel={name}
          resizeMode="contain"
          style={{ width: '100%', aspectRatio: 3 / 4 }}
        />
        <AppText variant="caption" muted>
          {name}
        </AppText>
      </View>
    </Screen>
  );
}
