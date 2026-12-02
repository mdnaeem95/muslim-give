import { View } from 'react-native';
import { useTheme } from './theme';

const SIZE = 132;

/**
 * The one Islamic motif of the design: an eight-point star (two squares, one turned 45 degrees),
 * drawn as a faint gold outline in the corner of a hero panel. Pure decoration, so it is hidden
 * from screen readers and ignores touches.
 */
export function HeroStar(): React.JSX.Element {
  const { colors } = useTheme();
  const square = {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderWidth: 1.5,
    borderColor: colors.heroAccent,
    borderRadius: 6,
  } as const;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        top: -36,
        right: -36,
        width: SIZE,
        height: SIZE,
        opacity: 0.22,
      }}
    >
      <View style={square} />
      <View style={[square, { transform: [{ rotate: '45deg' }] }]} />
    </View>
  );
}
