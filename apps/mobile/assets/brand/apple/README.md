# Apple's logo for the Android sign-in button

Apple's own artwork from Apple Design Resources ("Sign in with Apple Logo"): the left-aligned
logo for a button with a title, white logo on black, Large, at 1x, 2x and 3x (39 x 44 points).
Apple asks for these rules, which `ProviderButtons.tsx` follows:

- Use the file as it is: never redraw, crop or recolour the logo, and match its height (44 points)
  to the button's height.
- The title is only "Sign in with Apple", "Sign up with Apple" or "Continue with Apple" (the app
  uses "Continue with Apple", as on iOS), in the system font at 43% of the button's height, and
  white with the white logo on the black button.
- Keep at least 8% of the button's width between the title and the button's right edge.
- The PNG files are for buttons exactly 44 points tall.

On iOS the system draws Apple's button itself; these files are used on Android only.
