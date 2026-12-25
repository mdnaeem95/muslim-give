# Publishing a mosque or charity list, and rolling it back

Spec 11.4, 12.6, D-07. The lists are `mosques-SG`, `charities-SG` and `mosques-SA-symbolic`. The app ships with a copy of each, and a published list replaces it on the phone without a new release. A list holds up to 1000 items, each with an `id`, a `name` and `active`.

## When to use it

Adding a mosque or charity, fixing a name, or retiring one. A charity is a name in a list, not a recommendation, and nothing in the app moves money, so changes are about accuracy and spelling. If a charity asks to be removed, retire it (below), and ask why.

## Steps

1. Open `https://muslimgive.app/staff` and sign in with your password and an authenticator code.
2. In **Reference lists**, choose the list and press **Load the published list**. (**Load the list built into the app** is for a list that was never published.) The console shows the current items. Edit that, not a list you typed from memory.
3. Add an item with a new, never-used `id` (lower case, no spaces, short), the `name` as the organisation writes it, and `"active": true`. To remove one, **do not delete it**: set `"active": false`. The server refuses a draft that drops an item the published list has (or, before the first publish, an item the list built into the app has), because retired items must stay so old records keep their name.
4. Press **Save draft**. Wait 15 minutes. Use the wait to check each changed name against the organisation's own site, spelling included.
5. Tick the three points (`names-checked-against-source`, `spelling-checked`, `no-name-reused`) and press **Publish the draft**. The console shows the new version number.

## Check that it worked

1. Firestore: `reference/<list>` has the new version and items. `config/app.referenceVersions` names the same version. `adminAudit` has the entry.
2. On your phone, open the app and then the Log tab, choose Mosque or Charity: the change is in the picker. Phones refresh on opening the app and in the daily task.

## If it is wrong

Use the **Roll back** card: the list, and the version to put back, which must be lower than the current one. It needs no wait, and it publishes the old items again as a new, higher version. Retired items stay in the list, as `"active": false`, so nobody's old records lose their name.

Known quirk: the version box in the console will not accept 1, although the server would; if you need version 1's items, load the published list, edit it to match and publish it as a new draft.

## Not covered by the console

Changing the **structure** of a list (new fields, a new country list) needs a code change and a release, because the app only reads the fields it knows. A new list id such as `mosques-MY` needs the list id to be allowed in `functions/src/reference-admin.ts` and the app to ask for it.
