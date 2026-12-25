# Rotating keys and secrets

Spec 20.5; `docs/firebase-setup.md`, sections 14, 15 and 16. Rotate when a key may have leaked, when someone who had access leaves (not applicable while you are the only operator), or once a year as hygiene. After every rotation, write the date in your ops log.

Do not put any key, token or `.p8` text in chat, issues, commits or the PR description. Secrets live in Secret Manager, EAS or GitHub, and nowhere else.

## What there is

| What                                   | Where it lives                                                                                                             | Used by                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Sign in with Apple private key (`.p8`) | Secret Manager `APPLE_SIGN_IN_KEY`; its Key ID in `functions/.env.<alias>` (staging `5B4WLD498Y`, production `X78658ZY42`) | `storeAppleToken`, `deleteAccount` (revoke) |
| Token encryption key                   | Cloud KMS `apple-tokens/refresh-token`, `asia-southeast1`                                                                  | encrypts `appleTokens/<uid>`                |
| Sentry upload token                    | EAS environment variable `SENTRY_AUTH_TOKEN` (preview, production)                                                         | EAS builds, to upload source maps           |
| GitHub to Google deploys               | Workload Identity Federation (no key file exists)                                                                          | CI `deploy-*` jobs                          |
| Staff sign-in                          | Firebase Authentication users with a custom claim, plus an authenticator app                                               | the staff console                           |

## Sign in with Apple key

1. Apple Developer, Keys: create a new key with Sign in with Apple enabled, for the app's primary App ID. Download it once. Note the new Key ID.
2. Store it: from a terminal, `gcloud secrets versions add APPLE_SIGN_IN_KEY --project muslimgive-prod --data-file=<path to the .p8>`. Delete the downloaded file afterwards.
3. Change the Key ID in `functions/.env.production` (and `.env.staging` for staging) in a pull request, merge it, and let the deploy run, so the functions use the new Key ID and read the latest secret version.
4. Check: sign in with Apple on a test account, then delete it (that revokes the token, which uses the key). Look for errors in the functions' logs.
5. Only then revoke the old key in Apple Developer, Keys.

## KMS key

Rotation of the KMS key adds a new version; old versions must stay enabled, because they decrypt tokens stored earlier. **Never destroy an old key version.** Set an automatic rotation period on the key in the Google Cloud console (Security, Key Management) if you want one, or create a new version by hand there. New tokens use the primary version; old ones still decrypt.

## Sentry token

1. In Sentry, Settings, create a new auth token with the same scopes as the old one.
2. `eas env:update` for `SENTRY_AUTH_TOKEN` in the `preview` and `production` environments (or the website: expo.dev, the project, Environment variables). Type the value into the prompt; do not put it on a command line.
3. Run a staging build and check that source maps upload. Then delete the old token in Sentry.

## Staff accounts

To remove a person's access: Firebase console, Authentication, find the user and either remove the custom claim `role` or delete the user. A signed-in console session lasts until its token expires (about an hour); to cut it off sooner, revoke the user's refresh tokens (disable the user, then enable again). Until you are not the only staff member, this is a rare step.

## If a key leaked

Treat it as an incident (`incident-response.md`) first: rotate, then assess what the key could do and whether personal data could have been reached. The Apple key can revoke tokens; the KMS key can decrypt refresh tokens only for someone who also has Firestore read access to `appleTokens`. The Sentry token can read crash reports. None of them can read donation records.
