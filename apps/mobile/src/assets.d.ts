/** Images are imported as sources for `Image`; Metro turns the file into a registered asset. */
declare module '*.png' {
  import type { ImageSourcePropType } from 'react-native';

  const source: ImageSourcePropType;
  export default source;
}
