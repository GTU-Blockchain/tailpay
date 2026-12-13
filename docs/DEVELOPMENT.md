# Local Development Guide

Goal: clone the repository and run **tailpay** on an Android emulator (with either the deployed proxy or a local proxy) in ~15 minutes.

> **Architecture overview:** `app/` is an Expo + React Native + TypeScript native Android app (`expo-kit-minimal` template). `proxy/` is a Hono + TypeScript backend deployed on Vercel at `https://proxy-murex-pi.vercel.app`. All API keys live strictly in `proxy/` — never in `app/`.

---

## 1. Prerequisites

| Tool | Required Version | Notes |
| --- | --- | --- |
| **Node.js** | **24** (see `.nvmrc`; min `>= 22.13` for RN Testing Library v14) | Install via `nvm` (`nvm install && nvm use`) |
| **Java JDK** | **17** (Temurin / OpenJDK 17) | React Native 0.88 / `@react-native/gradle-plugin` pins `JavaVersion.VERSION_17` and `jvmToolchain(17)`; Gradle 9 / AGP 9 require JDK 17+ |
| **Android Studio & SDK** | Latest stable + SDK Platform-Tools + Emulator | Export `ANDROID_HOME` and add `platform-tools` + `emulator` to `PATH` |

### Export Android SDK & JDK Environment Variables

**macOS (`~/.zshrc`):**
```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
```

**Linux (`~/.bashrc` or `~/.zshrc`):**
```bash
export JAVA_HOME="/usr/lib/jvm/java-17-openjdk-amd64"
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
```

Restart your shell after editing your profile, then verify your toolchain:

```bash
npm run doctor
```

For deeper Android/Solana toolchain checks, you can also run:

```bash
npx solana-mobile@latest doctor
```

---

## 2. Clone, Install, and Configure `.env`

```bash
git clone https://github.com/GTU-Blockchain/tap-swap-pay.git
cd tap-swap-pay
npm run install:all
```

### App Environment (`app/.env`)

```bash
cp app/.env.example app/.env
```

Choose how the app talks to the proxy:

- **App-only work (fastest — no API keys needed):** point `EXPO_PUBLIC_PROXY_URL` to the deployed Vercel proxy:
  ```env
  EXPO_PUBLIC_PROXY_URL=https://proxy-murex-pi.vercel.app
  EXPO_PUBLIC_SOLANA_CLUSTER=mainnet-beta
  EXPO_PUBLIC_SIMULATE_ONLY=true
  EXPO_PUBLIC_USE_MOCKS=true
  ```
  - Keep `EXPO_PUBLIC_USE_MOCKS=true` for offline UI/screen iteration (uses deterministic fixtures in `app/src/api/mockFixtures.ts` and avoids burning the shared Jupiter 1 req/s rate limit).
  - Switch `EXPO_PUBLIC_USE_MOCKS=false` when testing live proxy calls.
  - Keep `EXPO_PUBLIC_SIMULATE_ONLY=true` unless explicitly running an approved live payment test.

- **Local proxy from Android Emulator:** Android emulators map the host machine's `localhost` to **`10.0.2.2`**. Set:
  ```env
  EXPO_PUBLIC_PROXY_URL=http://10.0.2.2:8787
  ```
  *(On a physical USB device instead of an emulator, forward the port with `adb reverse tcp:8787 tcp:8787` and use `http://localhost:8787`, or point directly to the deployed Vercel URL.)*

> **Security rule:** Every `EXPO_PUBLIC_*` variable is embedded into the compiled APK and readable by anyone. **Never** put `COINGECKO_API_KEY`, `JUPITER_API_KEY`, or `SOLANA_RPC_URL` in `app/.env`.

### Proxy Environment (`proxy/.env`, optional for app-only work)

Only needed if you are editing or running `proxy/` locally:

```bash
cp proxy/.env.example proxy/.env
```

Each teammate should obtain their own free/dev API keys (never commit `proxy/.env` or share/print its contents):

| Service | Env Variable(s) | Where to Get a Key |
| --- | --- | --- |
| **CoinGecko** | `COINGECKO_API_KEY`, `COINGECKO_KEY_TYPE` (`demo` or `pro`) | https://www.coingecko.com/en/api/pricing |
| **Jupiter** (Swap V2 `/build`) | `JUPITER_API_KEY` | https://developers.jup.ag/portal |
| **Helius** (Mainnet Solana RPC) | `SOLANA_RPC_URL` | https://dashboard.helius.dev |

Start the local proxy (listens on `http://localhost:8787`):

```bash
npm run dev:proxy
# Verify:
curl -sS http://localhost:8787/health
```

---

## 3. Android Emulator & Wallet Setup (MWA)

> **Important:** Mobile Wallet Adapter (MWA) requires native Android modules. **Expo Go will not work.** Always build and run the development client (`cd app && npm run android`).

### Create & Boot an Emulator

Either create an AVD in **Android Studio → Device Manager** (e.g., Pixel 9, API 35/36), or use the Solana Mobile CLI:

```bash
npx solana-mobile@latest emu create local_phone --device pixel_9 --start --tune
```

To boot an existing AVD with first-run dialogs and animations disabled:

```bash
npx solana-mobile@latest emu start local_phone --tune
```

### Install a Wallet on the Emulator

MWA needs at least one compatible wallet installed on the emulator; without one, tapping **Connect** silently does nothing.

**Option A — Fake Wallet (recommended for fast MWA & failure-path testing):**
Download from the official Mobile Wallet Adapter releases page: https://github.com/solana-mobile/mobile-wallet-adapter/releases

Fastest via the Solana Mobile CLI:
```bash
npx solana-mobile@latest device install fakewallet
```

Or manually via GitHub CLI / browser APK download:
```bash
gh release download v2.1.1 -R solana-mobile/mobile-wallet-adapter -p fakewallet-v1-debug.apk
adb install -r fakewallet-v1-debug.apk
```

**Option B — Phantom (for testing with a real wallet UI):**
- On a Google Play emulator image, sign in to Play Store and install **Phantom** (or install it on a USB-connected Android device).
- **One wallet at a time:** If both Fake Wallet and Phantom are installed, Android shows an app chooser that can cause MWA association timeouts. Temporarily disable the one you are not testing:
  ```bash
  adb shell pm disable-user --user 0 app.phantom   # restore with: pm enable
  ```

### Verify MWA Independently (Optional)

Before debugging app code, confirm the emulator + wallet handshake works on its own:

```bash
npx solana-mobile@latest playground
```

---

## 4. Run the App on the Emulator

With the emulator booted and a wallet installed:

```bash
# First run (generates android/ via Expo CNG prebuild, builds dev client, installs & launches):
cd app && npm run android
```

Once the development client APK is installed on the emulator, subsequent JS-only sessions only need Metro:

```bash
# From repo root:
npm run dev:app
```

*(If you add or update native modules, re-run `cd app && npx expo prebuild --clean -p android && npm run android`.)*

> **Package name (`com.gtublockchain.tailpay`):** The Android package ID is `com.gtublockchain.tailpay` (scheme `tailpay`). If you previously installed an older dev build (`com.anonymous.app` or `com.gtublockchain.tapswappay`), rebuild and reinstall once (`cd app && npm run android`, or `npx expo prebuild --clean -p android && npm run android` if `app/android/` already exists locally), and uninstall the old package from your emulator/device (`adb uninstall com.gtublockchain.tapswappay` / `adb uninstall com.anonymous.app`).

---

## 5. Root Commands Reference

Run these from the repository root:

| Command | What it does |
| --- | --- |
| `npm run install:all` | Installs dependencies in `proxy/` and `app/` (keeps each package's own lockfile) |
| `npm run doctor` | Checks Node, JDK 17, `ANDROID_HOME`, `adb`/emulator, `.env` keys (without printing values), and proxy `/health` |
| `npm run dev:proxy` | Starts local proxy (`tsx watch`) on `http://localhost:8787` |
| `npm run dev:app` | Starts Expo dev client Metro bundler (`expo start --clear --dev-client --reset-cache`) |
| `npm run typecheck` | Runs TypeScript check in `proxy/` and `app/` |
| `npm run lint` | Runs ESLint checks in `proxy/` and `app/` |
| `npm run format:check` | Verifies Prettier formatting in `proxy/` and `app/` |
| `npm test` | Runs Vitest suites in `proxy/` then `app/` (no keys or emulator needed) |

---

## 6. Common Errors & Fixes

| Symptom | Cause & Fix |
| --- | --- |
| **Wallet Connect does nothing (no error)** | Either running in **Expo Go** (unsupported — use `cd app && npm run android`) or **no wallet is installed** on the emulator (`npx solana-mobile@latest device install fakewallet`). |
| **`SDK location not found` during Gradle build** | `ANDROID_HOME` is not exported in the current shell. Export `ANDROID_HOME` in `~/.zshrc` / `~/.bashrc` and open a new terminal. |
| **App on emulator cannot reach local proxy at `localhost:8787`** | Inside the emulator, `localhost` is the emulator itself. Set `EXPO_PUBLIC_PROXY_URL=http://10.0.2.2:8787` in `app/.env` and restart Metro with `--clear`. |
| **Gradle fails with Java / JVM toolchain error** | React Native 0.88 / Gradle 9 requires **JDK 17**. Install OpenJDK 17 and point `JAVA_HOME` to it. |
| **MWA association times out when multiple wallets are installed** | Android opens an intent chooser. Disable extra wallets with `adb shell pm disable-user --user 0 <package>`. |
| **Build fails after adding a native dependency** | Native changes require a fresh prebuild & compile: `cd app && npx expo prebuild --clean -p android && npm run android`. |
| **Proxy returns `503 UPSTREAM_NOT_CONFIGURED`** | One or more of `COINGECKO_API_KEY`, `JUPITER_API_KEY`, or `SOLANA_RPC_URL` is missing in `proxy/.env`. Check `npm run doctor` or point `app/.env` to `https://proxy-murex-pi.vercel.app`. |
| **`adb` shows device as `unauthorized`** | Unlock the physical phone, accept the USB debugging prompt, and re-run `adb devices`. |

---

## Related Docs

- Team onboarding & rate limits: [`docs/TEAM.md`](./TEAM.md)
- Proxy Vercel deployment & Release APK signing: [`docs/DEPLOY.md`](./DEPLOY.md)
- Architecture & payment instruction order: [`docs/TECHNICAL.md`](./TECHNICAL.md)
- Proxy HTTP contract: [`docs/proxy-api.md`](./proxy-api.md)
