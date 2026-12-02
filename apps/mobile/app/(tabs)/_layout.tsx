import { radius } from '@muslim-give/ui-tokens';
import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { View } from 'react-native';
import { t } from '../../src/i18n';
import { TABS } from '../../src/lib/tabs';
import { useTheme } from '../../src/ui/theme';

const ICON_SIZE = 24;
const PILL_WIDTH = 56;
const PILL_HEIGHT = 32;

/**
 * The five tabs in the order of spec 6.4. Labels are short; the full names are the accessibility
 * labels. There is no top bar: each screen shows its own heading, which scales with the system
 * text size, where a fixed-height bar would clip it (spec 6.6). This is the JavaScript tab bar for
 * now; the native tab bar replaces it when its Expo Router API is confirmed stable (see ADR 012).
 */
export default function TabsLayout(): React.JSX.Element {
  const { colors, fontFamily } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primaryText,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line },
        tabBarLabelStyle: { fontFamily: fontFamily.semibold },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: t(tab.labelKey),
            tabBarAccessibilityLabel: t(tab.accessibilityKey),
            // The active tab shows a soft emerald pill behind its icon, as Material 3 does. A
            // background on the whole tab cannot be rounded or inset in the JavaScript tab bar.
            tabBarIcon: ({ color, focused }) => (
              <View
                style={{
                  width: PILL_WIDTH,
                  height: PILL_HEIGHT,
                  borderRadius: radius.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: focused ? colors.primaryTint : 'transparent',
                }}
              >
                <SymbolView
                  name={{ ios: tab.icon.ios, android: tab.icon.android }}
                  tintColor={color}
                  size={ICON_SIZE}
                />
              </View>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
