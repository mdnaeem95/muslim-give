# iOS: the first TestFlight build

Scope: a build the author can install on an iPhone through TestFlight, and a few invited testers. Not an App Store release. Nothing here submits the app for App Review. Apple has no tester minimum and no waiting period (unlike Google's 12 testers for 14 days, `docs/play-closed-test.md`).

## 1. What TestFlight is, from Apple's page

Source: <https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview> (read 20 December 2026).

- **Internal testers:** up to 100 App Store Connect users. They are people you add to your App Store Connect team, so this is the author alone to start with. Internal builds need no review.
- **External testers:** up to 10,000 people, invited by email or a public link. The **first build** you give an external group goes to Beta App Review; later builds may not need a full review. You must give test information: a beta description, what to test, and a feedback email.
- **Builds expire after 90 days.** A build older than that cannot be installed, so upload a newer one before then.
- Testers install the free TestFlight app. A simulator cannot use TestFlight.

For now: internal testing only, with the author as the tester. External testing is a later step (section 8).

## 2. What is already in place

- The production app identity: bundle ID `sg.muslimgive.app`, name "Muslim Give", version `0.1.0`. The build number goes up by itself on every production build.
- The production Firebase iOS file (`GOOGLE_SERVICE_INFO_PLIST` in EAS, production environment).
- Sign in with Apple, Google sign-in, email sign-in, guest use, in-app account deletion and Apple token revocation on deletion.
- The privacy policy page, and the App Privacy answers (`docs/store-privacy-forms.md`, section 3).
- App Check code for iOS: App Attest with a DeviceCheck fallback in production, and debug tokens elsewhere.
- **New in this change:** the production build carries the App Attest entitlement (`com.apple.developer.devicecheck.appattest-environment` = `production`), and every iOS build says it uses no encryption beyond iOS itself (`ITSAppUsesNonExemptEncryption` = NO), so App Store Connect does not ask the export question on each upload. The second is a statement to Apple: the app only uses HTTPS and the standard iOS libraries. Change it if the app ever includes its own cipher.

## 3. One-time setup you do (the author)

Do these in order. Tell me what you see at each step if anything differs.

### 3.1 Apple Developer account

1. Check the paid Apple Developer Program membership is active (developer.apple.com, Account, Membership). It is needed for any device build.
2. **Identifiers, the App ID `sg.muslimgive.app`.** If it does not exist yet, EAS creates it on the first build. Either way, open it and check that these capabilities are on:
   - **Sign in with Apple** (a plain App ID, not a group). The server-to-server notification URL is the production `appleServerNotifications` function (`docs/firebase-setup.md`, sections 15 and 17: the same steps as staging, with the production function URL).
   - **App Attest**. If it is not listed, the build may fail to sign; tell me the error.
3. The Services ID `sg.muslimgive.app.signin` already exists for Android's Apple sign-in. It does not need changing for iOS.

### 3.2 App Store Connect

1. appstoreconnect.apple.com, Apps, the plus button, New App.
2. Platform **iOS**; name **Muslim Give** (names must be unique across the App Store; if it is taken, use "Muslim Give: Donation Tracker" and set the display name on the phone separately); primary language English (U.S.); bundle ID `sg.muslimgive.app`; SKU any private word, for example `muslimgive-ios`; user access Full Access.
3. The listing details (screenshots, description, age rating, App Privacy, support URL) are only needed to **submit for review**. A TestFlight internal build does not need them.

### 3.3 Firebase (production project `muslimgive-prod`)

1. App Check, Apps, the **iOS** app: register it with **App Attest**.
2. **DeviceCheck:** the code names it as the fallback for phones where App Attest is not available. Registering it needs an Apple key file (`.p8`), which is a secret and is never pasted into chat. For this first build, **skip it**: App Check enforcement is off in production, so a phone with no token is not refused. Decide later whether it is worth a second key.
3. Leave enforcement for Firestore and Storage **off** (the same rule as Android: only after several days of verified requests).

## 4. Make the build

From the repo root:

```sh
cd ~/muslim-give/apps/mobile
git checkout main
git pull origin main
pnpm install
eas build --profile production --platform ios
```

The first iOS build asks you to sign in to your Apple account (with two-factor authentication), and offers to create the distribution certificate and the provisioning profile. Say yes to both. EAS stores them; you do not manage them by hand. Expect 15 to 30 minutes in EAS's queue and build.

Things that can go wrong, and what they mean:

- **A capability or provisioning error:** the App ID is missing Sign in with Apple or App Attest (section 3.1). Fix it in the portal, then build again.
- **"SDK version" rejected at upload:** Apple requires builds made with Xcode 26 and the iOS 26 SDK or newer for uploads (since 28 April 2026). EAS builds on a current image by default; send me the exact message if it appears.

## 5. Upload to TestFlight

```sh
APP_ENV=production eas submit --platform ios --profile production --id <the-production-build-id>
```

**Keep the `APP_ENV=production` prefix.** `eas submit` does not read the bundle ID from the build. It reads it from this repo's `app.config.ts` on your computer, which falls back to the development app (`sg.muslimgive.app.dev`) when `APP_ENV` is not set. Without the prefix, EAS prepares the wrong App Store Connect record and Apple refuses the upload. This happened on 20 December 2026. Get the build ID from the end of the build, or from `eas build:list --platform ios --limit 5`, which also shows each build's profile. The line "Prepared App Store Connect for Muslim Give" in the output must say `sg.muslimgive.app`, not `.dev`; if it says `.dev`, press Ctrl+C before it uploads.

EAS asks which App Store Connect app (choose Muslim Give) and how to authenticate. Let it create an App Store Connect API key if it offers to. The alternative is to download the `.ipa` from the build page and upload it with Apple's **Transporter** app.

After the upload, App Store Connect **processes** the build (10 to 30 minutes), then emails you. Possible emails:

- **Missing Compliance:** should not appear, because of the encryption flag. If it does, answer "No" to non-exempt encryption.
- **A warning about missing "required reason" API declarations** (privacy manifest). It does not stop TestFlight. Forward me the text and I will fix the manifest in the next build.

## 6. Install it

1. App Store Connect, the app, TestFlight, **Internal Testing**, the plus button: make a group (for example "Me"), add yourself (you are already an App Store Connect user), and add the processed build.
2. On the iPhone: install **TestFlight** from the App Store, sign in with the same Apple ID, and install Muslim Give.

## 7. What to check on the phone

A physical iPhone is needed. The simulator cannot do App Attest or run TestFlight.

1. **App opens**, shows the production icon and splash, and the Welcome screen.
2. **Guest:** log a donation with no account.
3. **Create an account** with email and password, then sign out and in again.
4. **Sign in with Apple** (the native sheet). Then check the token was stored, as in `docs/firebase-setup.md` section 18: the log line should say `app=VALID;auth=VALID`, and `appleTokens/<uid>` should exist in production Firestore. `app=MISSING` means App Attest did not give a token; send me the log.
5. **Sign in with Google** (the full-width button), and check the privacy links under the Welcome screen and in Profile open the policy.
6. **Receipts:** choose a gallery photo (no permission prompt), take a camera photo (the camera prompt appears once), attach a file.
7. **Eid plan and budget** open and save.
8. **Export** everything, then **delete the account** and check the data is gone (including the Apple token row).
9. **Offline:** switch on airplane mode, log a donation, switch it off, and check it syncs.

Use only test data. A crash will appear in Sentry; check there too.

## 8. Later, not now

- **External testers:** App Store Connect, TestFlight, a new External group, add the testers or a public link, fill in the test information, and submit the first build to Beta App Review. Review is usually quick but Apple does not publish a time.
- **The App Store release:** the full listing (screenshots from a real device or simulator with no transparency, description from `docs/play-closed-test.md`, support URL, age-rating questions, App Privacy from `docs/store-privacy-forms.md`), the Firebase Apple SDK data-collection check, the `PrivacyInfo.xcprivacy` check, review notes (guest use means no demo account is needed), then Submit for Review.
- **App Check enforcement** and the DeviceCheck key, after verified metrics.

## 9. Not verified here

This guide was written without Xcode, an Apple account or a device. In particular: whether EAS syncs the App Attest capability onto the App ID by itself (the build log will say); the exact wording and order of screens in App Store Connect and Apple's portal; and how long processing takes. Where the screens differ from this file, follow the screens and tell me.
