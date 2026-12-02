# Hosting for muslimgive.app

The site is static pages in `firebase/hosting/public`, configured in `firebase/firebase.json` (spec 14.4, 19.1, decision D-24). Today it holds a landing page and placeholders for the privacy policy and the account deletion page. The placeholders say "being finalised" and are kept out of search results.

## Why Firebase Hosting

It is in the Firebase projects already, free at this size, serves HTTPS, and keeps the deletion page next to the `deleteAccount` function (Phase 2). The pages load no outside scripts, fonts or images, and a strict content security policy is sent with every page.

## Author steps

1. Preview on the dev project first (no domain needed):
   ```sh
   cd firebase
   npx firebase deploy --only hosting --project dev
   ```
   Open `https://muslimgive-dev.web.app` and check the four pages: `/`, `/privacy`, `/delete-account` and a wrong address for the 404.
2. Connect the domain to the **production** project only: Firebase console > `muslimgive-prod` > **Hosting > Add custom domain** > `muslimgive.app`. The console shows DNS records.
3. In Cloudflare > `muslimgive.app` > **DNS**, add exactly the records the console shows. Set each record to **DNS only** (grey cloud), not proxied, so Firebase can issue the certificate. Wait for the console to show the domain as connected.
4. Production hosting is deployed by CI only (spec 12.1). A deploy job for hosting is not built yet; until it is, step 2 serves the console's first release, so deploy the placeholder pages once with `--project prod` only if you accept that one manual exception, and tell me so it is recorded.

## Still to add (needs the store accounts)

- `.well-known/apple-app-site-association`: needs the Apple Team ID (Apple Developer account > Membership) and the bundle ID `sg.muslimgive.app`.
- `.well-known/assetlinks.json`: needs the SHA-256 fingerprint of the Play app signing key (Play Console > App integrity) and the package `sg.muslimgive.app`.
- Real privacy policy (reviewed by a data-protection professional, spec 14) and the working deletion page (Phase 2).
- `support@muslimgive.app`: Cloudflare > Email > Email Routing, forward to the author's inbox.

The header rules for both link files are already in `firebase.json` and tested.
