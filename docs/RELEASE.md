# Release checklist (admin only)

**Teammates: you don't need anything in this file.** Daily development (`npm run android`) and CI use a debug signing key automatically. Releasing is done once, near submission, by the repo admin.

The release key proves every version of Tap & Swap Pay comes from the same publisher. Whoever holds it can publish updates, and if it is lost the app can't be updated under the same identity. It never goes into the repo, chat, issues or the team.

## 1. Create the signing key (one time, ~5 min)

On the admin's machine, outside the repo:

```bash
keytool -genkeypair -v -keystore tapswappay-release.keystore -alias tapswappay \
  -keyalg RSA -keysize 2048 -validity 10000
```

Back up the `.keystore` file and both passwords in a password manager. `*.keystore` is already in `.gitignore`.

## 2. Add the 4 GitHub secrets

GitHub → repo **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -i tapswappay-release.keystore \| pbcopy`, then paste |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `tapswappay` (the `-alias` above) |
| `ANDROID_KEY_PASSWORD` | the key password |

## 3. Build the release APK

1. Repo → **Actions → Release APK → Run workflow** (on `main`).
2. It builds for `arm64-v8a` (phones, Seeker) and `x86_64` (Intel/Windows emulators), against the deployed proxy `https://proxy-murex-pi.vercel.app`, with `SIMULATE_ONLY=true`, and checks the signature with `apksigner`.
3. The APK is attached to a **draft** GitHub Release.

## 4. Before publishing the release

- [ ] Install the APK on a clean emulator and run the connect + sign flow with Fake Wallet.
- [ ] Decide the `SIMULATE_ONLY` default for the submitted build (real payments need it `false`; the release workflow sets it).
- [ ] Publish the draft release.
- [ ] Put the release link in the README "Demo" section (replace the APK placeholder).

More detail on each step: [`docs/DEPLOY.md`](./DEPLOY.md) → "Release APK".
