# 4. Phone app

`apps/mobile` is an Expo app (SDK 58) for iOS and Android. It shows the BODY ID web app full screen and adds what a
browser cannot do:

- Links from shops open in the app, also when it was closed
- Camera access for body and try-on photos
- Downloads (your data, your avatar) go to the share sheet, and the copy in the app is deleted afterwards
- Shops and other websites open in the normal browser, never inside the app

> **State of testing.** The rules for links and files have automated tests, the full journey was tested in a browser that
> imitates the app, and both release bundles build. The app **has not run on a real phone or simulator yet**, because
> none was available. Plan an hour for this before you show it to anyone.

## Try it on your phone

Computer and phone must be in the same Wi-Fi.

```bash
npm run dev:phone                  # starts everything and prints an address like http://192.168.1.20:3000
```

In a second terminal:

```bash
cd apps/mobile
npm install                        # about 400 MB
cp .env.example .env               # put the printed address into EXPO_PUBLIC_BODYID_URL
npx expo start
```

Open the QR code with **Expo Go**. To open a shop link in Expo Go, take the token from the link (`…/t/TOKEN`) and run
`npx uri-scheme open "exp://YOUR-ADDRESS:8081/--/t/TOKEN" --ios` (or `--android`).

Two things need **https** and therefore do not work on a plain `http://192.168…` address: the camera inside web pages,
and links that open the app by themselves. For these, use a test server with https, or a tunnel to your computer.
Choosing existing photos works everywhere.

Without the app, `http://192.168…:3000` in the phone's browser runs the same product.

## Links that open the app

A shop always links to `https://YOUR-ADDRESS/t/TOKEN`. If the app is installed, the phone opens it there. If not, the
browser shows the same page. Nothing changes for the shop.

For this, the phone compares your app with a file on your server. Set these on the **server** (`.env`):

| Variable | Where to find it |
|---|---|
| `IOS_TEAM_ID` | Apple Developer account, membership details |
| `IOS_BUNDLE_ID`, `ANDROID_PACKAGE` | You choose them, for example `com.yourcompany.bodyid` |
| `ANDROID_SHA256_FINGERPRINTS` | Google Play Console, app signing, or `npx eas-cli credentials`. Separate several with commas |

Use the same `IOS_BUNDLE_ID` and `ANDROID_PACKAGE` for the app, and set `EXPO_PUBLIC_BODYID_URL` to your https address.
Then check that both files are served:

- `https://YOUR-ADDRESS/.well-known/apple-app-site-association`
- `https://YOUR-ADDRESS/.well-known/assetlinks.json`

Only one-time links from shops are accepted by the app. Any other address is ignored, so no other site or app can send
someone to a page of its choice.

## Build it for the stores

You need an Expo account, an Apple Developer account and a Google Play account.

```bash
cd apps/mobile
npx eas-cli init
npx eas-cli build --profile preview --platform android      # an APK for your own phone
npx eas-cli build --profile production --platform all
```

Your local `.env` is not uploaded. Add `EXPO_PUBLIC_BODYID_URL`, `IOS_BUNDLE_ID` and `ANDROID_PACKAGE` as environment
variables of the EAS project.

## Before you submit

- **Risk: too close to a website.** Apple can reject apps that mainly show a website (App Review Guideline 4.2). Links
  from shops, camera and sharing help, but this is not certain to pass. A native tab bar and push notifications would
  lower the risk.
- Privacy details in both stores must mention body measurements and photos.
- Deleting the account inside the app is already possible (Settings).
- Replace the icon and splash screen in `apps/mobile/assets` if your brand changes.
