# Firebase setup runbook (Phase 0)

What the author does, once, to create the three projects in Singapore and prove the rules. The rules and config are in `firebase/` (ADR 018).

## 1. Tools

```sh
brew install --cask temurin@21   # Java 21 or newer, for the emulators
java -version                    # should say 21 or higher
pnpm install                     # installs firebase-tools and the test packages
```

## 2. Prove the rules on your machine

```sh
pnpm test           # structure checks, no emulator
pnpm test:rules     # starts the emulators, runs every allow and deny path, stops them
```

The first `test:rules` downloads the emulator jars (about 100 MB), so it is slow once.

## 3. Create the projects

Project IDs are global, so one may be taken. If `firebase projects:create` says so, pick another ID and tell Claude so `.firebaserc` and spec 19.1 can be changed together.

Display names may contain only letters, numbers, spaces, hyphens, single quotes and exclamation marks. Parentheses are refused (HTTP 400, "project display name contains invalid characters").

```sh
pnpm --filter @muslim-give/firebase exec firebase login
cd firebase
npx firebase projects:create muslimgive-dev --display-name "Muslim Give Dev"
npx firebase projects:create muslimgive-staging --display-name "Muslim Give Staging"
npx firebase projects:create muslimgive-prod --display-name "Muslim Give Prod"
```

## 4. In the Firebase console, for each project (dev, staging, prod)

1. Upgrade to the **Blaze** plan (needed for Cloud Storage and Functions). Add a **budget alert** at 50%, 90% and 100% of the monthly ceiling, SGD 50 (decision D-25, spec 22.4; if the Google Cloud billing account is in another currency, set the equivalent and tell the author).
2. **Firestore Database > Create database**, location **asia-southeast1 (Singapore)**, production mode. The location cannot be changed later.
3. **Storage > Get started**, location **asia-southeast1 (Singapore)**, production mode.
4. **Authentication > Get started**, enable **Anonymous** for now. Google, Apple and email come in Phase 2.

## 5. Deploy the rules

```sh
cd firebase
npx firebase deploy --only firestore:rules,firestore:indexes,storage --project dev
```

Do the same with `--project staging` when staging is ready. Production is deployed by CI only (spec 12.1); do not deploy it by hand.

## 6. Check

- Firestore and Storage show **asia-southeast1** in their settings.
- In the console's Rules tab, the deployed rules equal `firebase/firestore.rules` and `firebase/storage.rules`.
- Tell Claude the three project IDs and that the console shows Singapore, and it will fill them into the evidence entry.
- Overwrite check, once, on the dev project (the emulator cannot test this, see ADR 018): upload a receipt, then upload to the same path again. The second upload must be refused. Claude will give you the exact steps when the app can upload receipts.

## 7. Give EAS the app config files

Registering the apps (iOS and Android, in each project) gives you `GoogleService-Info.plist` and `google-services.json`. They stay out of the repository (`.gitignore` already lists them). EAS holds each as a file variable and hands the build its path through `GOOGLE_SERVICE_INFO_PLIST` and `GOOGLE_SERVICES_JSON`, which `app.config.ts` reads.

The EAS environments line up with the Firebase projects:

| EAS environment | Build profiles                         | Firebase project     | App IDs                     |
| --------------- | -------------------------------------- | -------------------- | --------------------------- |
| `development`   | `development`, `development-simulator` | `muslimgive-dev`     | `sg.muslimgive.app.dev`     |
| `preview`       | `staging`                              | `muslimgive-staging` | `sg.muslimgive.app.staging` |
| `production`    | `production`                           | `muslimgive-prod`    | `sg.muslimgive.app`         |

Run these from `apps/mobile`, once per environment, with the two files of the matching project. Replace the paths with where you saved them (the files can stay in Downloads; only the path matters while the command runs).

```sh
cd apps/mobile
npx eas-cli env:create --name GOOGLE_SERVICES_JSON --type file --value ~/Downloads/dev/google-services.json --environment development --visibility sensitive
npx eas-cli env:create --name GOOGLE_SERVICE_INFO_PLIST --type file --value ~/Downloads/dev/GoogleService-Info.plist --environment development --visibility sensitive

npx eas-cli env:create --name GOOGLE_SERVICES_JSON --type file --value ~/Downloads/staging/google-services.json --environment preview --visibility sensitive
npx eas-cli env:create --name GOOGLE_SERVICE_INFO_PLIST --type file --value ~/Downloads/staging/GoogleService-Info.plist --environment preview --visibility sensitive

npx eas-cli env:create --name GOOGLE_SERVICES_JSON --type file --value ~/Downloads/prod/google-services.json --environment production --visibility sensitive
npx eas-cli env:create --name GOOGLE_SERVICE_INFO_PLIST --type file --value ~/Downloads/prod/GoogleService-Info.plist --environment production --visibility sensitive
```

Not `--visibility secret`: a config plugin cannot read a secret variable, and these files are app configuration, not credentials.

Check:

```sh
npx eas-cli env:list --environment development
npx eas-cli env:list --environment preview
npx eas-cli env:list --environment production
```

Each should list `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST` (as files, so no value is shown). Delete the downloaded files when you are done, or keep them somewhere private; never commit them.

## 8. Deploy the functions (staging)

The two callable functions, `deleteGuest` and `deleteAccount`, are built from `functions/` and deployed with the rest of the Firebase config. Once the CI deploy job is set up (section 12), merging to `main` deploys staging by itself and these commands are only for a manual deploy. Production is never deployed by hand (spec 12.1).

The first deploy asks Google to turn on the Cloud Functions, Cloud Build, Artifact Registry and Cloud Run APIs for the project. The project must be on the Blaze plan (step 4).

```sh
cd ~/muslim-give
pnpm install
pnpm prepare:functions
cd firebase
npx firebase deploy --only functions --project staging
```

If the CLI asks how long to keep old container images, answer `1` (one day) to keep storage costs near zero.

`pnpm prepare:functions` builds `functions/` and lays out what Google uploads in `firebase/functions-deploy/` (compiled code, a trimmed `package.json`, the `.env.*` files) and installs the dependencies there with `npm install`, because the CLI loads the code to find the functions. The Firebase CLI only accepts a functions folder inside the folder that holds `firebase.json`, so it cannot read `functions/` directly. Run it again before every deploy; the folder is not committed.

**App Check.** The app does not send App Check tokens yet, so staging turns the check off with `functions/.env.staging` (`ENFORCE_APP_CHECK=false`). That file is read only when deploying with `--project staging`. Production has no such file, so it always enforces App Check (spec 12.2, threat T11). Delete `functions/.env.staging` once the app sends App Check tokens.

**Check it worked.** With no sign-in the function must answer `unauthenticated`, not crash:

```sh
curl -s -X POST -H 'Content-Type: application/json' -d '{"data":{}}' \
  https://asia-southeast1-muslimgive-staging.cloudfunctions.net/deleteAccount
```

Expect `{"error":{"message":"unauthenticated","status":"UNAUTHENTICATED"}}`. In the Firebase console under Functions, the functions show region `asia-southeast1` and Node.js 22.

**First deploy of a Storage trigger (`onReceiptUploaded`).** The first deploy on a project creates the Eventarc service identity, and Google takes a few minutes to give it access to the bucket. The deploy then fails for that one function with `Permission "storage.buckets.get" denied on "Bucket ... could not be validated"` (HTTP 403). Nothing is wrong with the code: wait about five minutes and run the same deploy again (this was enough on staging). If it still fails, grant `roles/pubsub.publisher` to the Cloud Storage service account (`service-<project number>@gs-project-accounts.iam.gserviceaccount.com`) and `roles/eventarc.serviceAgent` to the Eventarc one (`service-<project number>@gcp-sa-eventarc.iam.gserviceaccount.com`), then deploy again. Do the same wait on dev and production.

## 9. App Check (spec 12.5)

The app now attests itself to Firebase. Nothing enforces it yet, so turning it on changes nothing the person sees; enforcement is switched on later, one service at a time, after the metrics look right.

| Build                | Android                           | iOS                                          |
| -------------------- | --------------------------------- | -------------------------------------------- |
| development, staging | debug provider with a debug token | debug provider with a debug token            |
| production           | Play Integrity                    | App Attest, with DeviceCheck as the fallback |

**Staging debug token (once).** A staging build is not on the Play Store or TestFlight's attested path, so it proves itself with a debug token that you register and keep secret:

1. Make a token: `uuidgen` (any random UUID).
2. Firebase console for **staging**, App Check, Apps: for the Android app and for the iOS app, open the menu on the app's row, choose Manage debug tokens, add the token with the name `staging builds`. (If the app is not listed, register it first: choose the debug provider is not needed at that step, pick Play Integrity or App Attest and Save.)
3. Give EAS the token as a secret for the staging profile (EAS environment `preview`):

```sh
npx eas-cli env:create --name APP_CHECK_DEBUG_TOKEN --value <the-uuid> --environment preview --visibility secret
```

The config reads it only for development and staging builds and never for production (`app.config.ts`). Anyone who has a staging build can pull the token out of it, so use a different token for each project and never register one in production.

**Development builds** need no token: the first run logs one (search the device log for `Firebase App Check debug token`); add that one in the dev project's console the same way.

**Production (later, before the first store build).** Register the Android app with Play Integrity (needs the app on Google Play and the SHA-256 of **all three** of Play's signing certificates; section 18 explains why one missing key gives a 403) and the iOS app with App Attest in the production project's console. iOS also needs the App Attest capability on the bundle ID. The entitlement `com.apple.developer.devicecheck.appattest-environment: production` is now in `app.config.ts` for the production build; check that EAS syncs the capability onto the App ID (the first iOS build log says), and see `docs/ios-testflight.md`.

**Turning enforcement on.** Staging: App Check, Apps, the console's per-service enforcement for Cloud Firestore and Cloud Storage, only after the App Check metrics show the staging app's requests as verified. For the functions, delete `functions/.env.staging` and redeploy. Note for production: the web deletion page (`/delete-account`) cannot send App Check tokens, so `deleteAccount` is the one function that does not enforce it (decision D-27). A linked account still needs a password sign-in within five minutes; a guest's call must carry a verified token wherever the other functions enforce App Check.

## 10. The daily retention job (spec 12.2, D-23)

`retentionSweep` runs every day at 03:00 Singapore time. It removes guests (anonymous users) with no activity for 365 days, with their Firestore data and Storage files, and purges tombstones (deleted records) older than 90 days. A guest is removed only when the Auth record's creation, sign-in and token-refresh times and `users/{uid}.lastSeenAt` are all older than a year; a guest with no usable time at all is kept. Linked accounts are never touched. At most 200 guests are removed per run; the rest wait for the next day.

**Deploy it (staging first).** The tombstone query needs a Firestore index, so deploy the indexes before the function, from the repo root:

```
cd ~/muslim-give/firebase
npx firebase deploy --only firestore:indexes --project staging
```

Wait until the Firebase console, Firestore, Indexes shows the eight collection-group indexes as Enabled (a few minutes while empty). Then deploy the functions as in section 8. The first deploy of a scheduled function turns on the Cloud Scheduler API for the project; if the CLI asks to enable it, answer yes. If the deploy fails with a permission error, wait about five minutes and run it again (same as section 8).

**Try it on staging.** The job only finds old data, so staging has nothing to remove for a year. To see it work, put these two lines in `functions/.env.staging` (staging only, never in production), redeploy the functions, and run the job from the Cloud Scheduler page in the Google Cloud console (the job named `firebase-schedule-retentionSweep-asia-southeast1`, menu, Force run):

```
RETENTION_GUEST_DAYS=1
RETENTION_TOMBSTONE_DAYS=1
```

Then, in Logs, search for `retentionSweep`: each removed guest is one `audit` line with a hashed ID, and the last line is a summary with the counts. Guests whose last activity was more than a day ago are really removed, so only do this when the staging test phones are not needed. **Remove the two lines and redeploy afterwards.** Production has no such file and always uses 365 and 90 days.

## 11. Receipt files the server refuses (spec 12.2, 12.4)

`onReceiptUploaded` deletes an uploaded receipt that is over 10 MB, of a type that is not allowed, whose first bytes do not match its type, or that takes the owner over 500 MB. It records the refusal in `users/{uid}/receiptRejections/{receiptId}`, and the app marks that receipt "Not backed up". The new Firestore rule has to be live before the app can read the records:

```
cd ~/muslim-give/firebase
npx firebase deploy --only firestore:rules --project staging
```

Then deploy the functions as in section 8.

**Try the storage-full message on staging.** Nobody can upload 500 MB by hand, so staging can lower the limit. Put this line in `functions/.env.staging` (staging only, never in production), redeploy the functions, and attach two or three photos to a staging account (a 100 KB limit is used up by the first photo or two):

```
RECEIPT_QUOTA_BYTES=100000
```

About half a minute after the upload the receipt that went over shows "Not backed up: your receipt storage is full." **Remove the line and redeploy afterwards.** Production has no such file and always uses 500 MB.

## 12. The CI deploy job (spec 12.1, 19.2)

After every check passes on `main`, the `deploy-staging` job in `.github/workflows/ci.yml` builds the functions and runs `firebase deploy --only firestore,storage,functions --project staging`: Firestore rules and indexes, Storage rules and the functions. It then calls `deleteAccount` with no sign-in and fails unless the answer is `UNAUTHENTICATED`. It uses Workload Identity Federation, so no key file or secret exists: GitHub proves to Google that the request comes from this repository's `main` branch, and Google lets it act as a deploy service account. Until the two variables in step 3 are set, the job is skipped and `main` stays green. It does not deploy hosting; production has its own job (section 16). A removed function is never deleted by CI (the deploy stops and asks for `--force` by hand).

**1. Create the identity (once, in a terminal where `gcloud` is signed in as an owner of `muslimgive-staging`).**

```sh
PROJECT=muslimgive-staging
REPO=mdnaeem95/muslim-give
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
SA=github-deploy@$PROJECT.iam.gserviceaccount.com

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com --project $PROJECT

gcloud iam service-accounts create github-deploy --project $PROJECT --display-name "GitHub Actions deploy (staging)"

gcloud iam workload-identity-pools create github --project $PROJECT --location global --display-name "GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc github-main \
  --project $PROJECT --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref' \
  --attribute-condition "assertion.repository == '$REPO' && assertion.ref == 'refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"
```

The provider's condition means only a run of `main` in this repository can use the identity: a pull request, a fork or another branch cannot.

**2. Let the service account deploy.**

```sh
for ROLE in roles/firebase.admin roles/cloudfunctions.admin roles/run.admin roles/iam.serviceAccountUser \
  roles/cloudbuild.builds.editor roles/artifactregistry.writer roles/serviceusage.serviceUsageConsumer \
  roles/cloudscheduler.admin; do
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $ROLE --condition=None
done
```

These are the roles a Firebase deploy of rules, indexes and functions normally needs, on staging only (`cloudscheduler.admin` is for `retentionSweep`'s schedule). If the first deploy fails with a permission error, the log names the missing permission: send it to me and I will name the one role to add. Production has its own, narrower identity (section 16).

**3. Tell GitHub (two variables, not secrets; neither is sensitive).**

```sh
PROVIDER=$(gcloud iam workload-identity-pools providers describe github-main --project $PROJECT --location global --workload-identity-pool github --format 'value(name)')
gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo $REPO --body "$PROVIDER"
gh variable set GCP_DEPLOY_SERVICE_ACCOUNT --repo $REPO --body "$SA"
```

Or in GitHub: the repository, Settings, Secrets and variables, Actions, Variables, New repository variable. The first value looks like `projects/123456789/locations/global/workloadIdentityPools/github/providers/github-main`; the second is `github-deploy@muslimgive-staging.iam.gserviceaccount.com`.

**4. First run.** Merge anything to `main` (or re-run the latest `CI` run on `main` from the Actions tab). The `deploy-staging` job appears after `verify`, `rules` and `bundle`. The first Storage-trigger deploy can fail once while Google settles permissions (section 8): re-run the job.

**Turning it off.** Delete the variable `GCP_DEPLOY_SERVICE_ACCOUNT`; the job is skipped again.

## 13. Google sign-in (spec 9.4)

Per Firebase project (staging and production are done; dev follows the same steps):

1. Firebase console, Authentication, Sign-in method, Google: enable it, set the public-facing name and a support email, save, and copy the **Web client ID** (it ends in `.apps.googleusercontent.com`; it is not a secret).
2. Project settings, the Android app: add the **SHA-1 and SHA-256** of every keystore that signs builds of that app (`npx eas-cli credentials --platform android` shows the EAS one; a local debug keystore has its own).
3. Download `google-services.json` and `GoogleService-Info.plist` again. Enabling Google adds the iOS reversed client ID to the plist and the OAuth clients to the JSON, so the old files are out of date.
4. Give EAS the new files: from `apps/mobile`, `npx eas-cli env:update --environment preview` (use `development` or `production` for the others), choose `GOOGLE_SERVICES_JSON`, give the new file's path, then the same for `GOOGLE_SERVICE_INFO_PLIST`. `eas env:list --environment preview` should still list both.
5. Put the Web client ID in `ENVIRONMENTS` in `apps/mobile/app.config.ts` (`googleWebClientId`). An environment with no ID has no "Continue with Google" button.
6. Build again: Google sign-in is a native package, so `eas build --profile staging --platform all`.

The app asks Google for an ID token only and never keeps it: Firebase turns it into the sign-in. Closing the Google sheet changes nothing and shows no message. A Google account that already has a Muslim Give account is not linked to a guest; the person chooses "I already have an account" and signs in with it, which brings the merge screen if the phone has records.

**Deleting an account that signs in with Google.** There is no password to confirm with, so the delete screen asks the person to choose their Google account again (Firebase re-authentication), and the server's 5-minute rule (`auth_time`) is met in the same way. Choosing a different Google account is refused ("That isn't the Google account you signed in with").

**Apple.** Apple guideline 4.8 needs Sign in with Apple wherever Google is offered (spec 9.4). Google is offered on staging builds only until Apple sign-in is built; no store build may carry Google without it.

## 14. Sign in with Apple (spec 9.4)

Per environment (staging and production are done):

1. Apple Developer, Identifiers: the app's App ID (`sg.muslimgive.app.staging`) has **Sign in with Apple** enabled.
2. A **Services ID** (`sg.muslimgive.app.staging.signin`) with Sign in with Apple enabled, the App ID as its primary App ID, the domain `<project>.firebaseapp.com` and the return URL `https://<project>.firebaseapp.com/__/auth/handler`.
3. A **Sign in with Apple key** (Keys): download the `.p8` once; note its Key ID.
4. Firebase console, Authentication, Sign-in method, Apple: enable it, enter the Services ID, and under "OAuth code flow configuration" the Apple team ID, the Key ID and the private key (the `.p8` text). Save.
5. Set `appleSignIn: true` for that environment in `ENVIRONMENTS` in `apps/mobile/app.config.ts`. That also adds the Sign in with Apple entitlement to the iOS build (`usesAppleSignIn`), so only an environment whose App ID has the capability should have it.
6. Build again: `expo-apple-authentication` is a native package.

On iOS the app shows the system sheet, gives Apple the SHA-256 of a random nonce and Firebase the nonce itself, and asks for the email only. On Android the app opens Apple's sign-in page in a browser tab and gets the answer back through the `appleAuthCallback` function (section 15), with the same nonce rule. The person may hide their email; Firebase then holds a private relay address, which is fine. Deleting an account that signs in with Apple asks the person to sign in with Apple again. Revoking Apple's token on deletion is set up in section 15: **no store build may ship Apple sign-in without it.**

## 15. Revoking Apple's token (spec 9.4, 9.7, 12.2)

Apple requires that deleting an account also revokes the person's Sign in with Apple token. On iOS the app sends the one-time code from the Apple sheet to `storeAppleToken`, which swaps it for a refresh token and keeps it encrypted; `deleteAccount` revokes it. Apple's own server messages (the person withdrew the app's access, or deleted their Apple ID) arrive at `appleServerNotifications`, which removes the stored token and logs it. On Android the app runs Apple's browser sign-in itself (decision D-29), because Firebase's own browser flow never hands over the code; the code is then issued to the Services ID instead of the bundle ID, and the same two functions store and revoke it.

The pieces, per project (staging is described; production repeats it with its own names):

- **Settings that are not secret** are in `functions/.env.<alias>`: `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_APP_ID` (the bundle ID, which iOS codes are issued to), `APPLE_SERVICES_ID` (which Android's browser codes are issued to) and `APPLE_ANDROID_PACKAGE` (where `appleAuthCallback` sends the person back to).
- **The Sign in with Apple key** (the `.p8` file) is a Secret Manager secret, `APPLE_SIGN_IN_KEY`. Functions use it to sign the short-lived `client_secret` Apple asks for. It is never in the repository, in an environment file or in chat.
- **A Cloud KMS key** `apple-tokens/refresh-token` in `asia-southeast1` encrypts each refresh token. The user's ID is bound to the ciphertext, so a token copied to another user's record does not decrypt. Tokens live in `appleTokens/{uid}`, which no client rule allows anyone to read.

Setup, in this order, before the change that adds these functions is merged (the deploy job needs the secret to exist):

```
gcloud config set project muslimgive-staging
gcloud services enable cloudkms.googleapis.com secretmanager.googleapis.com
gcloud kms keyrings create apple-tokens --location asia-southeast1
gcloud kms keys create refresh-token --keyring apple-tokens --location asia-southeast1 --purpose encryption
```

Give the functions' own service account the right to use the key. First look up which account that is (it is the project's default Compute account unless it was changed; `deleteaccount` exists from the earlier deploy):

```
PROJECT_NUMBER=$(gcloud projects describe muslimgive-staging --format='value(projectNumber)')
gcloud run services describe deleteaccount --region asia-southeast1 --format='value(spec.template.spec.serviceAccountName)'
```

Expect `${PROJECT_NUMBER}-compute@developer.gserviceaccount.com`. Then, using the account that was printed:

```
gcloud kms keys add-iam-policy-binding refresh-token --keyring apple-tokens --location asia-southeast1 --member "serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role roles/cloudkms.cryptoKeyEncrypterDecrypter
```

Store the key from the file on your computer (use the real path of the `.p8` you downloaded; do not paste its text anywhere):

```
cd ~/muslim-give/firebase
npx firebase functions:secrets:set APPLE_SIGN_IN_KEY --project staging --data-file ~/Downloads/AuthKey_5B4WLD498Y.p8
```

Let the CI deploy identity (section 12) manage that one secret, which deploying a function that uses it needs:

```
gcloud secrets add-iam-policy-binding APPLE_SIGN_IN_KEY --member "serviceAccount:github-deploy@muslimgive-staging.iam.gserviceaccount.com" --role roles/secretmanager.admin
```

After the deploy, tell Apple where to send its messages: Apple Developer, Certificates, Identifiers, the App ID `sg.muslimgive.app.staging`, Sign in with Apple, Edit, **Server-to-Server Notification Endpoint**: `https://asia-southeast1-muslimgive-staging.cloudfunctions.net/appleServerNotifications`. Save.

What to expect: after linking Apple on an iPhone, Firestore has an `appleTokens/<uid>` document holding only `ciphertext`, `clientId` and `updatedAt`. Deleting the account removes it, and the app no longer appears under Settings, your name, Sign-In & Security, Sign in with Apple. The logs hold audit entries with a hash of the user ID and an outcome, never a code, a token or an ID. If revocation cannot reach Apple, deleting the account stops with an error and can be tried again; nothing is deleted half way.

### Android's browser sign-in: the return URL (once per environment)

Apple sends the person back to the `appleAuthCallback` function, so Apple must be told about it. Apple Developer, Identifiers, Services IDs, `sg.muslimgive.app.staging.signin`, Configure (next to Sign in with Apple):

1. Under **Domains and Subdomains** add `asia-southeast1-muslimgive-staging.cloudfunctions.net` (no `https://`).
2. Under **Return URLs** add `https://asia-southeast1-muslimgive-staging.cloudfunctions.net/appleAuthCallback`. Keep the existing `https://muslimgive-staging.firebaseapp.com/__/auth/handler` line; the app no longer uses it, and it does no harm.
3. Next, Done, Continue, Save.

The app's side is `appleWeb` in `ENVIRONMENTS` in `apps/mobile/app.config.ts` (the Services ID and that URL; neither is secret). A build with no `appleWeb` has no Apple button on Android. `expo-web-browser` is a native package, so the Android app must be built again.

## 16. Deploying production (spec 12.1, 19.2)

Production is deployed by CI only, by the `deploy-production` job in `.github/workflows/ci.yml`. It runs after `deploy-staging` succeeded on `main`, then **waits for your approval** in GitHub, and deploys Firestore rules and indexes, Storage rules, the functions and hosting to `muslimgive-prod`. It then calls `deleteAccount` with no sign-in and fails unless the answer is `UNAUTHENTICATED`. Until the repository variable in step 6 is set, the job is skipped and `main` stays green.

Its identity is narrower than staging's: only a run of the `production` environment (which needs an approval and only runs from `main`) can use it, and it has no project-wide `firebase.admin` role. Nothing is ever deployed to production by hand, except the secret in step 4.

**1. Prepare the project (once, signed in to `gcloud` as an owner of `muslimgive-prod`).** The Firebase console steps in section 4 (Blaze plan, budget alert, Firestore and Storage in Singapore) are done. Also enable Authentication's **Anonymous** and **Email/Password** sign-in as on staging. Then turn on the Google APIs a deploy uses, which the first deploy on staging switched on by hand:

```sh
PROJECT=muslimgive-prod
REPO=mdnaeem95/muslim-give
gcloud config set project $PROJECT
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com \
  serviceusage.googleapis.com compute.googleapis.com cloudfunctions.googleapis.com run.googleapis.com \
  cloudbuild.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com pubsub.googleapis.com \
  cloudscheduler.googleapis.com firebaserules.googleapis.com firebasehosting.googleapis.com \
  secretmanager.googleapis.com cloudkms.googleapis.com cloudbilling.googleapis.com
```

`cloudbilling.googleapis.com` is easy to miss: the deploy checks that billing is on and the deploy identity is not allowed to switch an API on, so without it the deploy stops with "Permissions denied enabling cloudbilling.googleapis.com".

**2. Create the deploy identity.** The Workload Identity condition must match the exact subject GitHub sends. This repository uses GitHub's immutable subject (it contains the owner's and the repository's numeric IDs), so read the prefix from GitHub instead of writing it by hand. In zsh (the Mac default) write `${REPO}` with braces whenever a colon follows it: `$REPO:environment` is read as a zsh modifier and silently drops letters.

```sh
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
SA=github-deploy@$PROJECT.iam.gserviceaccount.com

gcloud iam service-accounts create github-deploy --display-name "GitHub Actions deploy (production)"

gcloud iam workload-identity-pools create github --location global --display-name "GitHub Actions"

PREFIX=$(gh api repos/${REPO}/actions/oidc/customization/sub --jq .sub_claim_prefix)
SUBJECT="${PREFIX}:environment:production"
echo "$SUBJECT"   # for this repository: repo:mdnaeem95@69131452/muslim-give@1474039507:environment:production

gcloud iam workload-identity-pools providers create-oidc github-production \
  --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository=assertion.repository' \
  --attribute-condition "assertion.repository == '${REPO}' && assertion.sub == '${SUBJECT}'"

gcloud iam service-accounts add-iam-policy-binding $SA \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"
```

The provider's condition means only a run of the `production` environment in this repository can use the identity: not a pull request, not another branch, not even a run of `main` that has not been approved.

**3. Let it deploy, and nothing wider.** These replace the project-wide `firebase.admin` of staging. Acting as the functions' own service account is allowed for that one account only:

```sh
for ROLE in roles/firebaserules.admin roles/datastore.indexAdmin roles/firebasehosting.admin roles/firebase.viewer \
  roles/cloudfunctions.admin roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.writer \
  roles/serviceusage.serviceUsageConsumer roles/cloudscheduler.admin roles/eventarc.admin; do
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $ROLE --condition=None
done

# Acting as the two accounts the functions can run as (Compute's default and App Engine's default):
RUNTIME_SA=${PROJECT_NUMBER}-compute@developer.gserviceaccount.com
for TARGET in $RUNTIME_SA $PROJECT@appspot.gserviceaccount.com; do
  gcloud iam service-accounts add-iam-policy-binding $TARGET \
    --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser
done

# One-time grants to Google's service agents and the runtime account, which a first functions deploy
# needs and the deploy identity must not be able to make itself (it has no role-granting rights):
gcloud projects add-iam-policy-binding $PROJECT --condition=None \
  --member "serviceAccount:service-${PROJECT_NUMBER}@gs-project-accounts.iam.gserviceaccount.com" --role roles/pubsub.publisher
gcloud projects add-iam-policy-binding $PROJECT --condition=None \
  --member "serviceAccount:service-${PROJECT_NUMBER}@gcp-sa-pubsub.iam.gserviceaccount.com" --role roles/iam.serviceAccountTokenCreator
gcloud projects add-iam-policy-binding $PROJECT --condition=None \
  --member "serviceAccount:$RUNTIME_SA" --role roles/run.invoker
gcloud projects add-iam-policy-binding $PROJECT --condition=None \
  --member "serviceAccount:$RUNTIME_SA" --role roles/eventarc.eventReceiver
```

If one of the service agents does not exist yet, wait a minute and run that command again (the first deploy creates them). If a deploy fails with a permission error, the log names the permission: send it to me and I will name the one role to add.

**4. The Apple key and token encryption (section 15, for production).** The functions list `APPLE_SIGN_IN_KEY` as a secret, so it must exist before the first deploy, even though Apple is not offered in a production build yet. The Sign in with Apple key is the team's, so the same `.p8` file serves production; its Key ID and the team ID are already in `functions/.env.prod`. Use the same commands as section 15 with these changes: the project is `muslimgive-prod` (`--project prod` for `firebase`), and the service account to give the key is the one printed for production's functions, which is the `RUNTIME_SA` above:

```sh
gcloud kms keyrings create apple-tokens --location asia-southeast1
gcloud kms keys create refresh-token --keyring apple-tokens --location asia-southeast1 --purpose encryption
gcloud kms keys add-iam-policy-binding refresh-token --keyring apple-tokens --location asia-southeast1 \
  --member "serviceAccount:$RUNTIME_SA" --role roles/cloudkms.cryptoKeyEncrypterDecrypter

cd ~/muslim-give/firebase
npx firebase functions:secrets:set APPLE_SIGN_IN_KEY --project prod --data-file ~/Downloads/AuthKey_5B4WLD498Y.p8

gcloud secrets add-iam-policy-binding APPLE_SIGN_IN_KEY --member "serviceAccount:$SA" --role roles/secretmanager.admin
```

(Use the real path of your `.p8` file; never paste its text anywhere.) The Apple identifiers for production in `functions/.env.prod` (`sg.muslimgive.app`, `sg.muslimgive.app.signin`) do not exist in Apple's portal yet; they are created when Apple and Google sign-in are switched on for production, and until then no production build offers either.

**5. Make the approval gate (GitHub).** The repository, Settings, Environments, New environment, name **`production`**. Tick **Required reviewers** and add yourself (leave "Prevent self-review" off if you are the only reviewer). Under **Deployment branches and tags** choose **Selected branches and tags** and add `main`. Save. (If Required reviewers is missing, the repository is private on a plan without it: tell me, and production deploys can be started by hand from the Actions tab instead.)

**6. Tell GitHub the identity (two variables, not secrets; neither is sensitive).**

```sh
PROVIDER=$(gcloud iam workload-identity-pools providers describe github-production --location global --workload-identity-pool github --format 'value(name)')
gh variable set GCP_PROD_WORKLOAD_IDENTITY_PROVIDER --repo $REPO --body "$PROVIDER"
gh variable set GCP_PROD_DEPLOY_SERVICE_ACCOUNT --repo $REPO --body "$SA"
```

**7. First run.** Merge anything to `main`. After `deploy-staging` passes, `deploy-production` appears as **Waiting**; open it, **Review deployments**, choose `production`, **Approve and deploy**. The first Storage-trigger deploy can fail once while Google settles permissions (section 8): re-run the job. Then check `https://asia-southeast1-muslimgive-prod.cloudfunctions.net/deleteAccount` answers (a POST with no sign-in answers `UNAUTHENTICATED`), and in the Firebase console that Hosting shows a release.

**Production differences, on purpose.** There is no `ENFORCE_APP_CHECK=false` for production (`functions/.env.prod` has none), so `deleteGuest` and `storeAppleToken` require an App Check token, which production builds get from Play Integrity on Android (section 18) and, later, App Attest on iOS (section 9, "Production"). On Android, `storeAppleToken` is called after every Apple sign-in. The domain is connected by hand in the console (`docs/hosting.md` steps 2 and 3); the deploy then publishes the pages to it.

**What went wrong on the first production deploy, and the fix.** Each of these happened once; the steps above now prevent them. Keep the table: any new project will meet the same errors.

| Error in the job log                                                                                                              | Cause                                                                                                                                                                                                                                                            | Fix                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in step: `unauthorized_client`, "rejected by the attribute condition"                                                        | The provider's condition did not match the token. First time: zsh turned `$REPO:environment` into `repo:nvironment` (see step 2). Second time: this repository's subject is GitHub's immutable form with owner and repository IDs, not `repo:owner/name:...`     | Read the prefix with `gh api repos/<repo>/actions/oidc/customization/sub`, then `gcloud iam workload-identity-pools providers update-oidc github-production ... --attribute-condition "..."`. Check it with `providers describe ... --format "value(attributeCondition)"`                                                                                          |
| `iam.serviceAccounts.ActAs` on `muslimgive-prod@appspot.gserviceaccount.com`                                                      | The functions can run as the App Engine default account too, and `serviceAccountUser` was only on the Compute account                                                                                                                                            | `serviceAccountUser` on both accounts (step 3)                                                                                                                                                                                                                                                                                                                     |
| "Failed to verify the project has the correct IAM bindings", then "failed to modify the IAM policy"                               | A first functions deploy needs four roles on Google's service agents and the runtime account; the deploy identity cannot grant roles                                                                                                                             | An owner runs the four grants in step 3, once                                                                                                                                                                                                                                                                                                                      |
| `Permissions denied enabling cloudbilling.googleapis.com`                                                                         | The Cloud Billing API was off and the deploy identity cannot enable APIs                                                                                                                                                                                         | Enable it as an owner (step 1)                                                                                                                                                                                                                                                                                                                                     |
| `onReceiptUploaded` fails: `storage.buckets.get` denied on the bucket, "Eventarc service account"                                 | Google creates the Eventarc service agent during the first deploy and its permissions can take a few minutes to settle, so the Storage-trigger function cannot be validated yet. All other functions are created                                                 | Wait a few minutes and re-run the job (it only creates the missing function). If it fails again, an owner grants the agent its role: `gcloud projects add-iam-policy-binding $PROJECT --condition=None --member "serviceAccount:service-${PROJECT_NUMBER}@gcp-sa-eventarc.iam.gserviceaccount.com" --role roles/eventarc.serviceAgent`                             |
| Apple sign-in on Android ends on a blank page from `...cloudfunctions.net` with a 405 (and Apple token storage or deletion fails) | `functions/.env.prod` was never committed: `.gitignore` ignores `.env.*` and only `functions/.env.staging` had an exception, so the production deploy ran without the Apple settings and `appleAuthCallback` answers 405 when `APPLE_ANDROID_PACKAGE` is missing | The file is committed now (`!functions/.env.prod` in `.gitignore`) and `functions/src/env-files.test.ts` fails if either env file is ignored or incomplete; redeploy production (approve the job)                                                                                                                                                                  |
| "Functions successfully deployed but could not set up cleanup policy in location asia-southeast1" (the job still exits 1)         | Firebase wants a rule that deletes old container images, and the deploy identity may not set it                                                                                                                                                                  | An owner runs `cd firebase && npx firebase functions:artifacts:setpolicy --project prod --location asia-southeast1` once (without `--location` it checks `us-central1`, finds nothing and says to deploy first) and keeps the image age it suggests; later deploys pass. Do not add `--force` to the CI deploy (it also changes how removed functions are handled) |

Harmless lines in the log: "package.json indicates an outdated version of firebase-functions" and "missing required API firebaseextensions.googleapis.com ... Failed to fetch the list of extensions" (the app uses no extensions).

**Turning it off.** Delete the variable `GCP_PROD_DEPLOY_SERVICE_ACCOUNT`; the job is skipped again.

## 17. Production sign-in (Google and Apple)

Done for `muslimgive-prod`, following sections 13 to 15 with production's own names. What exists, so nothing is guessed later:

| Piece                                        | Value                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple App ID (primary, Sign in with Apple)   | `sg.muslimgive.app`                                                                                                                                                                                                                                                                                                  |
| Apple Services ID                            | `sg.muslimgive.app.signin`, primary App ID `sg.muslimgive.app`                                                                                                                                                                                                                                                       |
| Services ID domains                          | `muslimgive-prod.firebaseapp.com`, `asia-southeast1-muslimgive-prod.cloudfunctions.net`                                                                                                                                                                                                                              |
| Services ID return URLs                      | `https://muslimgive-prod.firebaseapp.com/__/auth/handler`, `https://asia-southeast1-muslimgive-prod.cloudfunctions.net/appleAuthCallback`                                                                                                                                                                            |
| Server notification endpoint (on the App ID) | `https://asia-southeast1-muslimgive-prod.cloudfunctions.net/appleServerNotifications`                                                                                                                                                                                                                                |
| Sign in with Apple key                       | A production key of its own (Key ID `X78658ZY42` in `functions/.env.prod`), with `sg.muslimgive.app` as its primary App ID. Staging's key (`5B4WLD498Y`) is not used by production. Its `.p8` is the Secret Manager secret `APPLE_SIGN_IN_KEY` in `muslimgive-prod` and the private key in Firebase's Apple provider |
| Google                                       | Enabled in Firebase; the Web client ID is in `ENVIRONMENTS.production` in `apps/mobile/app.config.ts`                                                                                                                                                                                                                |

A key is tied to a primary App ID group, so production has its own key rather than sharing staging's: a shared key could be refused for the production identifiers, and that would only show in a production build.

Changing the secret asks "Do you want to re-deploy the functions and destroy the stale version?" Answer **No**: production is deployed by CI after your approval (section 16), not from a terminal.

**Still to do before a store build:**

- Android has no signing key until EAS makes one (`npx eas-cli credentials --platform android`, profile `production`). Its SHA-1 and SHA-256 go in Firebase, Project settings, the Android app `sg.muslimgive.app`. Download a backup of the keystore and keep it safe.
- After the first upload to Google Play, add Play's app signing certificates (Play Console, Protected with Play, App signing) to the same Firebase Android app. A new app has **three** Play signing certificates (quantum-ready hybrid signing), and a phone may see any of them, so register the SHA-256 of **all three** in Firebase's Project settings **and** in App Check, Play Integrity: with one missing, App Check answers 403 and no App Check token reaches the functions (section 18, which also covers the five-fingerprint limit and which SHA-1 values to keep for Google sign-in). The same SHA-256 values go in `assetlinks.json` (`docs/hosting.md`), which has no such limit.
- A production build needs the production `google-services.json` and `GoogleService-Info.plist` in EAS's `production` environment (step 4 of section 13).
- Test on a real production build: Apple and Google sign-in, then delete the account and check that `appleTokens/<uid>` is removed in the production Firestore.

## 18. App Check on Android: register all three Play signing keys

**What happened (19 December 2026).** The first production build from Google Play never got an App Check token. The phone obtained a Play Integrity token, then Firebase answered `403 App attestation failed` and the SDK backed off ("Too many attempts"). Every callable function logged `app=MISSING`, so `storeAppleToken` answered 401 and an Apple account on Android could be neither stored nor deleted. Nothing was wrong in the app. The Firebase and Play settings looked right, and still every exchange failed.

**Cause.** App Check matches the SHA-256 of the certificate that signed the APK on the phone. Play signs a new app with three certificates (quantum-ready hybrid signing): a classical one, a post-quantum one, and a separate classical "previous" key. Which one a phone gets depends on the phone (its Android version, as far as we can tell). We had registered the first two SHA-256 values, and only the SHA-1 of the third. This Android 13 phone was verified only after the third key's SHA-256 was added. Play labelled that key "Previous app signing keys" with 0% of installs, which is misleading: register it anyway.

**Fix, and the rule from now on.** Put the SHA-256 of **all three** Play signing certificates (Play Console, Protected with Play, App signing) in both lists below. Keep the two lists identical.

1. Firebase console, Project settings, the Android app `sg.muslimgive.app`, Your apps, fingerprints.
2. Firebase console, App Check, Apps, the Android app, Play Integrity, SHA-256 certificate fingerprints.
3. `assetlinks.json` (`docs/hosting.md`) lists the same three, plus the upload key.

Whenever Play shows a new certificate (a key change, "Change key"), add its SHA-256 in all three places **before** the next release reaches people.

| Play signing certificate                             | SHA-256                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Classical                                            | `01:8D:A6:C9:60:C8:F3:C2:24:CA:0C:C7:11:58:A5:96:AC:68:5E:AC:59:6C:47:BC:17:CF:CB:46:90:A7:C9:98` |
| Post-quantum                                         | `36:55:DC:D1:D6:0A:B2:CE:6A:3F:E3:F1:33:41:54:3E:88:1C:08:A2:9F:48:FF:A0:35:66:62:4D:76:DA:4A:44` |
| Previous (the Android 13 test phone needed this one) | `04:BE:48:EA:B9:A6:2B:27:48:7B:D6:8D:39:17:11:B5:66:9B:41:68:90:89:56:AD:1F:4A:76:E8:85:3E:AC:ED` |

**The five-fingerprint limit.** Firebase takes five fingerprints per app, in total for SHA-1 and SHA-256. Three SHA-256 values leave room for two SHA-1 values. Google sign-in matches on SHA-1, so we kept the classical (`12:79:53:28:C5:45:1C:AC:4A:00:E2:D1:81:DE:E9:D9:82:8B:8F:1F`) and the previous key's (`F7:F2:44:D5:02:1D:10:7A:E6:D2:E0:A9:DC:6B:3C:51:DA:53:A2:93`). The post-quantum SHA-1 (`EE:7C:13:E6:10:6D:D9:0C:A1:CF:A3:BE:5F:48:3E:89:62:E2:A5:AA`) and the upload key's SHA-1 were removed to make room. Known gap: Google sign-in may fail on a phone that uses the post-quantum certificate (Android 17 and newer), and on an APK installed straight from an EAS build (upload key). App Check is not affected, because it uses the SHA-256 list. If a test phone like that fails Google sign-in, swap one SHA-1 back in.

**Check that it works.** After a change, wait 15 to 30 minutes, close the app completely (the SDK backs off after failures), open it, sign in with Apple, then:

```sh
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="storeappletoken" AND jsonPayload.message="Callable request verification passed"' --project muslimgive-prod --freshness=15m --format='value(timestamp,jsonPayload.verifications)'
```

`app=VALID;auth=VALID` is a working exchange; `app=MISSING` means the phone sent no App Check token. The Firestore row `appleTokens/<uid>` appears, and deleting the account removes it. On 19 December this was confirmed on a phone from the Play internal test: `app=VALID`, the token stored, and the account deleted with all its data.

**If it fails again, what we ruled out and how we saw it.** These were all correct and were not the cause: `playintegrity.googleapis.com` enabled, the Play Console link to the Firebase project (Play Integrity API settings, project number `653957660262`, responses "Managed by Google"), the Android app registered in App Check with Play Integrity, `PLAY_RECOGNIZED` required, and `google-services.json` for the right project and package. The signs of this failure: `adb logcat` shows `App attestation failed` after `requestIntegrityToken`; Google Cloud, APIs, Play Integrity API metrics show 403 on `DecodeIntegrityToken`; Firebase App Check metrics show requests as "Unverified: invalid". Do not turn App Check enforcement on for Firestore or Storage until the metrics show the app's requests as verified (section 9).

## 19. Backups and restore (production)

Decision D-31 (spec 20.3). The production database has two protections, both Firestore's own:

- **Point-in-time recovery (PITR):** every version of every document for the past 7 days, readable to the minute. It protects against a bad write or an accidental delete.
- **A daily backup schedule, kept 35 days:** a full copy of the database each day, stored in Singapore with the database. It protects against losing or corrupting the whole database. Google allows up to 14 weeks of retention and one daily schedule per database, and picks the time of day itself.

Backups are billed by the amount stored. At this size the cost is small, and the budget alerts (D-25) will show it.

**What is not covered:** the receipt files (Cloud Storage; their only protection is the 7-day soft delete), and the accounts themselves (Firebase Authentication). A deleted account cannot be brought back from a Firestore backup, and a restore brings back the records of accounts deleted after the backup was taken (see "After a restore").

### Turn it on (once, as project owner)

Run each command from any folder. The database is `(default)`, in `asia-southeast1`.

```sh
gcloud firestore databases describe --database='(default)' --project muslimgive-prod --format='value(locationId,type,pointInTimeRecoveryEnablement)'
gcloud firestore databases update --database='(default)' --enable-pitr --project muslimgive-prod
gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=35d --project muslimgive-prod
```

The first prints `asia-southeast1`, `FIRESTORE_NATIVE` and the PITR setting (it should show disabled before you start). The last prints the schedule it created. PITR only starts keeping versions from the moment it is switched on, so the full 7 days exist a week later.

Optional, cheap, and worth it: stop the database being deleted by a mistaken command (backups would survive, but a restore takes time).

```sh
gcloud firestore databases update --database='(default)' --delete-protection --project muslimgive-prod
```

### Check it (monthly, and the day after turning it on)

```sh
gcloud firestore databases describe --database='(default)' --project muslimgive-prod --format='value(pointInTimeRecoveryEnablement,versionRetentionPeriod)'
gcloud firestore backups schedules list --database='(default)' --project muslimgive-prod
gcloud firestore backups list --location=asia-southeast1 --project muslimgive-prod --format='table(name,state,snapshotTime,expireTime)'
```

You want: PITR enabled with a retention of 7 days (`604800s`); one schedule, daily, 35 days (`3024000s`); and a newest backup less than about 36 hours old whose `expireTime` is 35 days after its `snapshotTime`. There is no alert for a missed backup, so this check is the safeguard. Record the date you did it in the evidence file for the phase.

### Restore (never over the live database)

A backup restores only into a **new** database in the same project, so the live database is never touched.

```sh
gcloud firestore backups list --location=asia-southeast1 --project muslimgive-prod --format='table(name,snapshotTime)'
gcloud firestore databases restore \
  --source-backup=projects/muslimgive-prod/locations/asia-southeast1/backups/BACKUP_ID \
  --destination-database=restore-YYYYMMDD --project muslimgive-prod
gcloud firestore operations list --database=restore-YYYYMMDD --project muslimgive-prod
```

When the operation is done, look at the restored database in the Firebase console (choose it from the database list), find what is needed, and bring only that back into `(default)`, by the owner-approved runbook for a user's records (spec 20.5). Bringing back a whole database means exporting the restored one and importing it into `(default)`; rehearse that in the drill below before relying on it. Delete the temporary database when finished:

```sh
gcloud firestore databases delete --database=restore-YYYYMMDD --project muslimgive-prod
```

Whole-database recovery from a PITR window is also possible (read at a past time, or export and import from it); use PITR for "something was deleted or overwritten in the last 7 days" and a backup for anything older.

### After a restore: repeat the deletions

A restored database contains people who deleted their accounts after the backup date, and the law and our own policy say their data must stay gone. Before anyone is let back in, the restored `users/{uid}` documents whose Firebase Auth user no longer exists (people who deleted their account, and guests removed by `retentionSweep` since the backup) are deleted from the restored database. `functions/src/repeat-deletions-cli.ts` does this: it defaults to a dry run, never runs on `(default)`, and refuses when the numbers look wrong. The receipt files need nothing, because they were deleted from Storage at the time and a Firestore restore does not bring them back. The steps, the safety stops and a rehearsal are in `docs/runbooks/restore-and-drill.md`; **rehearse it in the first drill**.

### Quarterly drill

Follow `docs/runbooks/restore-and-drill.md` ("Quarterly drill"): restore the newest backup into `restore-drill`, check that a known account's records are there and complete, run the repeat-deletions script on it, rehearse the export and import into a second throwaway database, delete both, and record the date, the backup used and the time it took.

## 20. App Check on iOS: the module must be registered before Firebase starts

**What happened (20 December 2026).** The first production build from TestFlight created an Apple account, but `appleTokens/<uid>` never appeared and the account could not be deleted. The function log said `app=MISSING;auth=VALID`. The phone's system log (Console app, search `AppCheck`) said Firestore's App Check failed on `exchangeDeviceCheckToken` with `App not registered` (HTTP 400). So the phone used **DeviceCheck**, which is not registered, although App Attest is.

**Cause (the most likely one; the next build confirms it).** React Native Firebase's App Check provider is chosen in JavaScript, which runs after the native Firebase SDKs have started. For Expo, its config plugin `@react-native-firebase/app-check` registers the App Check module before `FirebaseApp.configure()`, and Firebase requires that order. The plugin was missing from `app.config.ts`, so the native calls used the default provider, which is DeviceCheck. Android was not affected.

**Fix.** The plugin is in the plugins list for every environment, and a test checks that. The change is native, so it needs a new iOS build:

```sh
cd ~/muslim-give/apps/mobile
eas build --profile production --platform ios
APP_ENV=production eas submit --platform ios --profile production --id <the-new-build-id>
```

**Check it.** Create an Apple account in the new TestFlight build, then run the log command from section 18. It must say `app=VALID;auth=VALID`, and `appleTokens/<uid>` must appear. Deleting the account must then work and remove the row. If the log still says `app=MISSING`, read the phone's system log again before changing anything.

**What was ruled out.** The build has the `appattest-environment=production` entitlement and the provisioning profile allows it; the Firebase iOS app is registered with App Attest (Team ID `RF3P52KUZA`); the build's `GoogleService-Info.plist` is the registered iOS app's (`BUNDLE_ID` `sg.muslimgive.app`, `PROJECT_ID` `muslimgive-prod`).

**If it still fails.** The DeviceCheck fallback would need an Apple DeviceCheck key (a secret `.p8`, uploaded to Firebase's App Check, DeviceCheck row; never pasted into chat). Do this only if the system log shows App Attest itself failing.

## 11. Staff roles for the reference-list and official-dates functions (spec 12.6, 12.7, D-07)

`saveReferenceDraft`, `publishReferenceList`, `rollbackReferenceList`, `saveOfficialDraft`, `publishOfficialDates` and `rollbackOfficialDates` only answer a signed-in user whose token has a `role` claim: `editor` (may save drafts) or `reviewer` (may also publish and roll back). As the only operator you hold `reviewer`. Publishing needs a draft at least 15 minutes old and every point of the checklist (`names-checked-against-source`, `spelling-checked`, `no-name-reused`), which stand in for the second reviewer (recorded as a deviation from D-07).

**The console** is at `/staff` on each project's address (`https://muslimgive-staging.web.app/staff`, and `https://muslimgive.app/staff` for production). It is not linked from anywhere and asks to be left out of search results, but the protection is the sign-in, the role and the second factor, not the address. The functions refuse a token that did not use a second factor (`second-factor-needed`).

Set it up once per project, in this order:

1. Firebase console > Authentication > **Sign-in method** > upgrade to **Identity Platform** (it needs the project on the Blaze plan; sign-in at this size stays in the free tier). SMS is not needed. There is no console switch for the authenticator app (TOTP): turn it on once with the Admin SDK, from `functions/` and with your Google sign-in set up as below:

   ```sh
   cd ~/muslim-give/functions
   GOOGLE_CLOUD_PROJECT=<project-id> node --input-type=module -e "
   import { initializeApp } from 'firebase-admin/app';
   import { getAuth } from 'firebase-admin/auth';
   initializeApp();
   await getAuth().projectConfigManager().updateProjectConfig({
     multiFactorConfig: {
       state: 'ENABLED',
       providerConfigs: [{ state: 'ENABLED', totpProviderConfig: { adjacentIntervals: 5 } }],
     },
   });
   "
   ```

   Without it, **Start** in the console answers "That did not work", now with the service's error code in brackets after it.

2. Authentication > **Users** > Add user: your email and a strong password. This is a staff account, separate from your donor account in the app if you have one.
3. Give the user the role (below), then sign in at `/staff`. It says the account has no authenticator yet: press **Send verification email**, open the link in the email, press **Start**, type the setup key into your authenticator app ("enter a setup key"), type its first code and press **Add authenticator**. Then sign in again with your password and a code.

Give your own user the role once per project, from `functions/`, with your Google sign-in set up for the Admin SDK (`gcloud auth application-default login`). `<uid>` is the user's ID in the Firebase console, under Authentication:

```sh
cd ~/muslim-give/functions
GOOGLE_CLOUD_PROJECT=<project-id> node --input-type=module -e "
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
initializeApp();
await getAuth().setCustomUserClaims('<uid>', { role: 'reviewer' });
"
```

The user signs out and in again for the claim to reach their token. Every publish and rollback writes an `adminAudit` entry (a hash of your ID, the list, the version, the time) and keeps the version in `referenceHistory/{listId}_{version}`.

**Official dates** (spec 10.9) use the same sign-in, roles, 15-minute wait and audit. In the console, pick the country code and Hijri year, type the month starts the authority announced (`{ "9": "2027-02-08" }`, 9 being Ramadan), the source, and press **Save draft**. A start up to 2 days from the calculated one is taken as it is. Three to 5 days away needs a written reason in the reason box. More than 5 days is refused, because the app would not use it. Two months in a row must start 29 or 30 days apart, and a published month cannot be dropped from a later draft (change it, or roll back). The checklist for publishing is `dates-checked-against-announcement`, `country-and-year-checked`, `source-recorded`. The first publish is version 1. Each publish is kept in `officialHistory/{key}_{version}`, and `config/app.officialDatesVersions` names the current version, which is what the app looks at.
