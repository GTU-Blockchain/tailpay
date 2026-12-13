# Release checklist (admin only)

**Teammates: you don't need anything in this file.** Daily development (`npm run android`) and CI use a debug signing key automatically. Releasing is done once, near submission, by the repo admin.

The release key proves every version of tailpay comes from the same publisher. Whoever holds it can publish updates, and **if it is lost the Solana dApp Store listing can never be updated**. It must live outside the repo, be backed up immediately, and never go into git, chat, issues, or shared folders.

## 1. Create the signing key (one time, ~5 min)

On the admin's machine, **outside the repo** (for example in `~/.keystores/`):

```bash
mkdir -p ~/.keystores
keytool -genkeypair -v -storetype PKCS12 \
  -keystore ~/.keystores/tailpay-release.keystore \
  -alias tailpay \
  -keyalg RSA -keysize 2048 -validity 10000
```

Back up `tailpay-release.keystore` and both passwords in a password manager / secrets vault immediately (losing the keystore means the dApp Store listing can never be updated). `*.keystore` is already in `.gitignore`.

Also print the public SHA-256 certificate fingerprint and paste it into `ANDROID_RELEASE_CERT_SHA256` in `proxy/src/routes/public.ts` so `/.well-known/assetlinks.json` serves the release cert:

```bash
keytool -list -v -keystore ~/.keystores/tailpay-release.keystore -alias tailpay | grep SHA256:
```

## 2. Add the 4 GitHub secrets

GitHub → repo **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -i ~/.keystores/tailpay-release.keystore \| tr -d '\n' \| pbcopy`, then paste |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `tailpay` (the `-alias` above) |
| `ANDROID_KEY_PASSWORD` | the key password |

## 3. Build the release APK

1. Before any new store release, bump **both** `expo.version` and `expo.android.versionCode` in `app/app.json`. Every store update must increment `versionCode`, bump `version`, and be signed with the exact same `tailpay-release.keystore`.
2. Repo → **Actions → Release APK → Run workflow** (on `main`).
3. It builds a signed APK (`:app:assembleRelease`, never `.aab`) for `arm64-v8a` only (phones, Seeker, Apple Silicon emulators; Intel/Windows x86 emulators should use a debug build), against the deployed proxy `https://tailpaysol.vercel.app`, with `SIMULATE_ONLY=true`, and checks the signature with `apksigner`.
4. The APK is attached to a **draft** GitHub Release.

## 4. Before publishing the release

- [ ] Install the APK on a clean emulator and run the connect + sign flow with Fake Wallet.
- [ ] Decide the `SIMULATE_ONLY` default for the submitted build (real payments need it `false`; the release workflow sets it).
- [ ] Verify the APK signature locally (must **not** contain `CN=Android Debug`):
  ```bash
  apksigner verify --print-certs <path-to-apk>
  ```
- [ ] Publish the draft GitHub release.
- [ ] Put the release link in the README "Demo" section (replace the APK placeholder).

## 5. Solana dApp Store

The Solana dApp Store accepts **signed APKs only** (`assembleRelease`, never `.aab`).

1. **Create the publisher keypair (one time, outside the repo, lead only):**
   ```bash
   solana-keygen new --silent -o ~/.keystores/tailpay-publisher.json
   ```
   Back up the publisher keypair securely alongside the Android keystore. Fund it with **~0.2 SOL** on mainnet for on-chain app/publisher registration and release NFT minting.
2. **Verify the APK signature:**
   ```bash
   apksigner verify --print-certs <apk>
   ```
   Confirm the signer certificate is the `tailpay` release key and **not** `CN=Android Debug`.
3. **Register & submit on the Publisher Portal:** https://publish.solanamobile.com (listing copy and screenshots live in [`docs/dapp-store-listing.md`](./dapp-store-listing.md) and [`docs/store/`](./store/)).
4. **Publish a release with the CLI:**
   ```bash
   npx @solana-mobile/dapp-store-cli@latest --apk-file <apk> --keypair <publisher.json> --whats-new "Initial release"
   ```
5. **Future updates:** bump both `expo.android.versionCode` and `expo.version` in `app/app.json`, build and sign with the **same** `tailpay-release.keystore`, verify with `apksigner verify --print-certs`, and submit with the same publisher keypair.

More detail on each step: [`docs/DEPLOY.md`](./DEPLOY.md) → "Release APK".
