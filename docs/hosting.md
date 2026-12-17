# Hosting for muslimgive.app

The site is static pages in `firebase/hosting/public`, configured in `firebase/firebase.json` (spec 14.4, 19.1, decision D-24). Today it holds a landing page, a placeholder for the privacy policy ("being finalised", kept out of search results) and the working account deletion page.

## Why Firebase Hosting

It is in the Firebase projects already, free at this size, serves HTTPS, and keeps the deletion page next to the `deleteAccount` function (Phase 2). The pages load no outside fonts or images, and a strict content security policy is sent with every page. Only the deletion page runs a script (its own, `delete-account-page.js`), and its policy lets it talk to Google's sign-in service and our own functions in Singapore, nothing else.

## Author steps

1. Preview on the dev project first (no domain needed). The deletion page's script is built from `firebase/web/src` and is not committed, so build before every hosting deploy:
   ```sh
   cd ~/muslim-give
   pnpm install
   pnpm build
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
- Real privacy policy (reviewed by a data-protection professional, spec 14).
- `support@muslimgive.app`: Cloudflare > Email > Email Routing, forward to the author's inbox.

The header rules for both link files are already in `firebase.json` and tested.

## The account deletion page

`/delete-account` lets a person with an email-and-password account delete it from a browser, which Google Play requires. It signs in through Google's sign-in service, then calls the `deleteAccount` function with that person's own token, so it can only delete the account whose password was typed. Nothing is sent anywhere else and no cookie or storage is used.

It needs each project's **web API key** (Firebase console > Project settings > General > Web API key). The key is public by design (it ships in every app) and only names the project. The three keys are in `ENVIRONMENTS` in `firebase/web/src/delete-account-core.ts` (web apps were registered in each project to get them). If an environment's key is ever empty, the page answers "not available right now" and calls nothing. The page picks the environment from its address (`muslimgive-<env>.web.app`, and `muslimgive.app` for production).

People who signed up with Google or Apple, or who use the app without an account, are told to delete from the app or to email `support@muslimgive.app`. Google and Apple sign-in on this page come with those sign-in methods in the app.
