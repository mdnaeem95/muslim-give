# Google Sans Medium

Google's branding guidelines set the text of the "Sign in with Google" button in Google Sans
Medium, so the app bundles it for that one button (`src/ui/GoogleButton.tsx`).

`GoogleSans-Medium.ttf` is made from Google's variable font `GoogleSans[GRAD,opsz,wght].ttf`
(google/fonts, `ofl/googlesans`, licence in `OFL.txt`, which has no Reserved Font Name) in two
steps, so the file is 61 KB and not 5 MB, and so Android can use it (React Native cannot choose a
weight from a variable font):

```sh
python3 - <<'PY'
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
f = TTFont('GoogleSans[GRAD,opsz,wght].ttf')
instancer.instantiateVariableFont(f, {'wght': 500, 'opsz': 18, 'GRAD': 0}).save('GoogleSans-Medium-full.ttf')
PY
pyftsubset GoogleSans-Medium-full.ttf --output-file=GoogleSans-Medium.ttf --no-hinting --desubroutinize \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0100-017F,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026" \
  --layout-features='kern,liga,calt,ccmp,locl,mark,mkmk'
```

It holds Basic Latin, Latin-1 and Latin Extended-A, which covers the three wordings Google allows
in English. If the app is ever translated into another script, make a file for that script the
same way. The licence requires `OFL.txt` to travel with the font; "Google" and "Google Sans" are
trademarks of Google LLC and are not used here as names for anything of ours.
