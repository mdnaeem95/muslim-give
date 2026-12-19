# App icons and splash screen

The mark is the app's own eight-point star (two squares, one turned 45 degrees, as in `HeroStar`),
drawn as a ring with a small star and a dot in the middle. Colours come from `packages/ui-tokens`:
emerald `#0A4F35`, gold `#E3C26B`, ivory `#F7F3EA`.

| App         | Background        | Mark  | Label |
| ----------- | ----------------- | ----- | ----- |
| Production  | emerald `#0A4F35` | gold  | none  |
| Staging     | amber `#7A4A00`   | ivory | STG   |
| Development | navy `#243B66`    | ivory | DEV   |

Each folder (`production`, `staging`, `development`) holds:

- `icon.png`: the iOS icon, 1024 by 1024, **no transparency** (Apple rejects an icon with an alpha
  channel, and adds the rounded corners itself).
- `adaptive-foreground.png`: the Android adaptive icon's foreground, 1024 by 1024 on transparent.
  The mark stays inside the central two thirds, which every launcher shape keeps.
- `adaptive-monochrome.png`: the same shape in one colour, which Android 13 and later tints to the
  person's theme.

`splash.png` is shared by all three apps: the gold mark on transparent, with room around it,
because Android 12 and later crop the splash image to a circle. The emerald behind it is set in
`app.config.ts`, not in the image.

`app.config.ts` picks the folder from `APP_ENV`, and `src/lib/brand-assets.test.ts` checks the sizes
and transparency of every file, so a wrong image fails `pnpm verify`.

## Changing the artwork

Edit the files in `src/` and render them again. This needs `rsvg-convert` (`brew install librsvg`)
and ImageMagick (`brew install imagemagick`). The STG and DEV labels use the DejaVu Sans Bold font,
so install it first or the label will come out in another face.

```sh
cd apps/mobile/assets/icons
for e in production staging development; do
  rsvg-convert -w 1024 -h 1024 src/$e-icon.svg -o $e/icon.png
  convert $e/icon.png -background '#000000' -alpha off PNG24:$e/icon.png
  rsvg-convert -w 1024 -h 1024 src/$e-adaptive-foreground.svg -o $e/adaptive-foreground.png
  rsvg-convert -w 1024 -h 1024 src/$e-adaptive-monochrome.svg -o $e/adaptive-monochrome.png
done
rsvg-convert -w 1024 -h 1024 src/splash.svg -o splash.png
```

A changed icon or splash only reaches phones in a new build (`eas build`), not an update.

## Not done

iOS 18 can show dark and tinted versions of the icon. They are an `ios.icon` object with `dark`,
`light` and `tinted` images in `app.config.ts`; the single icon is used until they are made.
