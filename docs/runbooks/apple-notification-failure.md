# Sign in with Apple: when Apple's server messages fail

Spec 9.4, 9.7, 12.2; `docs/firebase-setup.md`, section 15. Apple sends a message to `appleServerNotifications` when a person withdraws the app's access to their Apple ID, or deletes their Apple ID. The function verifies it came from Apple and removes the stored Apple token for that person. It answers `200` when handled, `400` when the message was not from Apple (or was malformed), and `500` when something on our side failed and Apple should try again.

A failure here does **not** put anyone's data at risk. It means a stored, encrypted Apple token may stay longer than it should, and a deletion done in the app still revokes the token itself (`deleteAccount`). So this is a P3 unless it comes with something else.

## How you would notice

- Cloud Logging for `muslimgive-prod` shows `appleNotification` audit lines with an outcome of `failed`, or HTTP `500`s on `appleServerNotifications`.
- The function error-rate alert fires (spec 20.2).
- Someone says they withdrew the app in Apple's settings and it still shows there.

## Steps

1. **Look at the logs.** In Cloud Logging, filter on the function name `appleServerNotifications` for the last day. The audit lines show the event type, a hash of the user ID (never the ID), and the outcome: `token_removed`, `no_user`, `ignored`, `failed`.
   - `no_user`: Apple sent a message for a person we have no token for (they never linked Apple in the app, or the token was already removed). Nothing to do.
   - `ignored`: an event type we do not act on (for example, email forwarding on or off). Nothing to do.
   - `failed`: the step that removes the token or finds the user failed. Carry on below.
2. **Find the cause in the same log entry's neighbours.** The usual ones:
   - _Firestore or KMS permission error_: the functions' service account lost a role (`roles/cloudkms.cryptoKeyEncrypterDecrypter` on the `apple-tokens/refresh-token` key, or Firestore access). Put the role back (`docs/firebase-setup.md`, section 15).
   - _The signature check failing for a real message_: Apple's public keys are fetched from Apple; if Apple's key endpoint was down for a while, the function answers `500` and Apple tries again later. Check again after an hour.
   - _A deploy broke it_: look at the deploy that ran just before the first failure.
3. **Check the endpoint is still registered with Apple.** In Apple Developer, under the app's App ID (`sg.muslimgive.app`), the Sign in with Apple settings hold a server-to-server notification endpoint. It must be the URL of the `appleServerNotifications` function, which the Firebase console shows under Functions for `muslimgive-prod`. Apple's screens change, so if you cannot find the field, search Apple's documentation for "server-to-server notification endpoint" and update this step.
4. **Fix and redeploy** through a pull request, as for any change. A `500` tells Apple to try again; check Apple's documentation for how long it keeps trying, since this file cannot promise it.
5. **Repair a missed one by hand, only if a person reports it.** A person who withdrew the app and says it still shows in their Apple ID settings: the stored token is in `appleTokens/<uid>`, which only the server reads. It is removed by deleting that document in the Firebase console, after you have confirmed with the owner who the person is. Their sign-in itself is unaffected unless they have also deleted their Apple ID.

## Afterwards

If a person's data was handled wrongly, treat it as a possible personal-data incident and follow `incident-response.md`. Otherwise add a line to your ops log, and fix this file if it was wrong.
