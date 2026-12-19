# Google's G for the "Sign in with Google" button

`g-android*.png` (40 x 40 points) and `g-ios*.png` (44 x 44 points), each at 1x, 2x and 3x, are
Google's own files from its branding pack (`signin-assets`): theme **Neutral**, **Show text = No**,
**Shape = Square**, for "Android + Web" and "iOS". They are copied byte for byte. The G is 20
points square with the same empty space on all four sides (10 on Android, 12 on iOS), on the
neutral fill `#F2F2F2`.

The app draws the button itself, at the width of its column, which Google allows for a custom
button (`src/ui/GoogleButton.tsx`, `src/lib/google-button.ts`):

- the G image is used as it is: never scaled, recoloured or redrawn, and not stretched
- the fill is `#F2F2F2` with no stroke, so it meets the image background without a seam
- the wording is "Sign in with Google" (Google also permits "Sign up with Google" and "Continue with
  Google"); nothing else
- the text is Google Sans Medium 14/20 in `#1F1F1F` (`assets/fonts/google-sans`)
- the padding is Google's: Android and Web 12 before the G, 10 after it, 12 after the text; iOS 16, 12, 16

Do not edit these images. To change the look (theme, shape), take other files from Google's pack
and update the layout numbers in `src/lib/google-button.ts`; its tests check the sizes.
