# Hosting for muslimgive.app

The site is static pages in `firebase/hosting/public`, configured in `firebase/firebase.json` (spec 14.4, 19.1, decision D-24). Today it holds a landing page, the privacy policy (drafted from the spec's data inventory, awaiting review by a data-protection professional) and the working account deletion page.

## Why Firebase Hosting

It is in the Firebase projects already, free at this size, serves HTTPS, and keeps the deletion page next to the `deleteAccount` function (Phase 2). The pages load no outside fonts or images, and a strict content security policy is sent with every page. Only two pages run a script, each its own: the deletion page (`delete-account-page.js`) and the staff console at `/staff` (`staff-page.js`, see `docs/firebase-setup.md` section 11). Their policies let them talk to Google's sign-in service, Firestore (the console only, to read a list) and our own functions in Singapore, nothing else.

## Author steps

1. Preview on the dev project first (no domain needed). The two pages' scripts are built from `firebase/web/src` and are not committed, so build before every hosting deploy:
   ```sh
   cd ~/muslim-give
   pnpm install
   pnpm build
   cd firebase
   npx firebase deploy --only hosting --project dev
   ```
   Open `https://muslimgive-dev.web.app` and check the four pages: `/`, `/privacy`, `/delete-account` and a wrong address for the 404.
2. Connect the domain to the **production** project only: Firebase console > `muslimgive-prod` > **Hosting > Add custom domain** > `muslimgive.app`. The console shows DNS records (or, when Cloudflare has already added them, goes straight to Connected and shows none).
3. In Cloudflare > `muslimgive.app` > **DNS**, add exactly the records the console shows. Set each record to **DNS only** (grey cloud), not proxied, so Firebase can issue and renew the certificate. Wait for the console to show the domain as connected. Then add `www.muslimgive.app` the same way, ticking **Redirect to an existing website** > `muslimgive.app`; without that step `www` answers with a certificate error even when its DNS record exists.
4. Production hosting is deployed by CI only (spec 12.1): the `deploy-production` job builds the deletion page's script and publishes these pages after you approve it (`docs/firebase-setup.md` section 16). Step 2 can be done before or after the first deploy.

## What is set up (done 19 December 2026)

| Piece                        | State                                                                                                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://muslimgive.app`     | Firebase Hosting, project `muslimgive-prod`, status Connected, answers 200 with the headers from `firebase.json` and no Cloudflare headers                                                                                                    |
| `https://www.muslimgive.app` | Firebase custom domain that redirects (301) to `https://muslimgive.app/`                                                                                                                                                                      |
| Cloudflare DNS               | `A` `muslimgive.app` to Firebase's address and `TXT` `hosting-site=...` (both **DNS only**), `CNAME` `www` to `muslimgive-prod.web.app` (**DNS only**), plus the MX, SPF and DKIM records Cloudflare Email Routing added (locked, leave them) |
| `support@muslimgive.app`     | Cloudflare Email Routing rule "custom address `support`, send to an email", forwarding to the author's own inbox; the catch-all rule stays disabled so other addresses are dropped. A test message arrived                                    |

Check it again with `curl -I https://muslimgive.app` (no `server: cloudflare` or `cf-ray` line should appear; if they do, the `A` record has been switched back to Proxied) and `curl -I https://www.muslimgive.app` (301 and a `location` header).

Email Routing, in the Cloudflare screens of December 2026: **Email > Email Routing > Destination addresses** takes an inbox you can already open (not the `support@` address itself) and sends it a verification link; **Routing rules > Create routing rule** makes the `support` address. This only receives mail; sending replies as `support@` is not set up.

## The app link files

Both files are in `firebase/hosting/public/.well-known/` and are served as JSON (`firebase.json`, checked by `firebase/test/hosting.test.ts`).

- `assetlinks.json` names the Android package `sg.muslimgive.app` and four SHA-256 certificates: the three that Google Play can sign the app with (Play App Signing, "quantum-ready" hybrid signing gives three keys, so a phone on Android 16 or older and one on Android 17 or newer can see different certificates; Play Console > Protected with Play > App signing), and the upload key from EAS (so a copy installed straight from an EAS build also verifies). If Play ever shows a new certificate (a key change), add its SHA-256 here.
- `apple-app-site-association` (no file extension) names the app `RF3P52KUZA.sg.muslimgive.app` (Team ID, then bundle ID) and claims only `/app/*`. The site's own pages (`/`, `/privacy`, `/delete-account`) are outside it on purpose: they must always open in the browser, because Google Play needs the deletion page to be reachable.

**The files only declare what the site allows.** The apps claim links through their own config, and that is not turned on yet: the app has no link handling beyond its `muslimgive://` scheme, and the spec's security table asks for links to be checked against an allow-list of routes first. When that is built, add Associated Domains (`applinks:muslimgive.app`) and verified Android intent filters for `/app/` to the production entry in `app.config.ts`; that needs a new production build.

Check a deployed file with `curl -s https://muslimgive.app/.well-known/assetlinks.json` and `curl -sI https://muslimgive.app/.well-known/apple-app-site-association` (the `content-type` must be `application/json`).

## Still to add (needs the store accounts)

- Review of the privacy policy by a data-protection professional (spec 14).

### Privacy policy: lines to add back when a feature ships

The policy describes the app as it is today and a test fails if it mentions features that are not built. When one of these ships, add its wording to `firebase/hosting/public/privacy/index.html`, update the test, and tell users in the app (the policy promises this for changes that matter):

| When this ships                       | Add to the policy                                                                                                                                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firebase Analytics (D-18)             | In "What we collect": a bullet on a small number of usage counts with no amount, recipient or text, and advertising IDs switched off. In "Where it is kept": Google counts these. In "How long": usage counts, 14 months at most |
| Reminders and notifications (Phase 3) | A "Notifications" section: reminders are scheduled on the phone, amounts never appear in them, names only with "Show names in notifications", and the silent message that refreshes official dates carries no personal data      |

Three settings the policy relies on, to be checked in the consoles: Sentry, Settings, Security and Privacy, **Prevent Storing of IP Addresses** is on; the production Storage bucket's soft delete is 7 days (`gcloud storage buckets describe gs://muslimgive-prod.firebasestorage.app --format="value(soft_delete_policy)"`); and the production database keeps a daily backup for 35 days and 7 days of point-in-time recovery (`docs/firebase-setup.md`, section 19).

The header rules for both link files are already in `firebase.json` and tested.

## The account deletion page

`/delete-account` lets a person with an email-and-password account delete it from a browser, which Google Play requires. It signs in through Google's sign-in service, then calls the `deleteAccount` function with that person's own token, so it can only delete the account whose password was typed. Nothing is sent anywhere else and no cookie or storage is used.

It needs each project's **web API key** (Firebase console > Project settings > General > Web API key). The key is public by design (it ships in every app) and only names the project. The three keys are in `ENVIRONMENTS` in `firebase/web/src/delete-account-core.ts` (web apps were registered in each project to get them). If an environment's key is ever empty, the page answers "not available right now" and calls nothing. The page picks the environment from its address (`muslimgive-<env>.web.app`, and `muslimgive.app` for production).

People who signed up with Google or Apple, or who use the app without an account, are told to delete from the app or to email `support@muslimgive.app`. Google and Apple sign-in on this page come with those sign-in methods in the app.
