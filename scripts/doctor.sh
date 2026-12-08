#!/usr/bin/env bash
# Local environment doctor for Tap & Swap Pay (macOS and Linux).
# Checks toolchain, env files (variable names only — never reads or prints values),
# emulator/device status, and proxy /health reachability.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

DEPLOYED_PROXY_URL="https://proxy-murex-pi.vercel.app"
LOCAL_PROXY_URL="http://localhost:8787"
EMULATOR_PROXY_URL="http://10.0.2.2:8787"

PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0

OS_NAME="$(uname -s)"
if [ "$OS_NAME" = "Darwin" ]; then
  DEFAULT_ANDROID_SDK="\$HOME/Library/Android/sdk"
  JAVA_FIX="brew install openjdk@17 && export JAVA_HOME=\$(/usr/libexec/java_home -v 17)"
else
  DEFAULT_ANDROID_SDK="\$HOME/Android/Sdk"
  JAVA_FIX="Install OpenJDK 17 (e.g. sudo apt install openjdk-17-jdk) and set JAVA_HOME"
fi

pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '[PASS] %s\n' "$1"
}

warn() {
  WARN_COUNT=$((WARN_COUNT + 1))
  printf '[WARN] %s\n' "$1"
  if [ -n "${2:-}" ]; then
    printf '       Fix: %s\n' "$2"
  fi
}

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  printf '[FAIL] %s\n' "$1"
  if [ -n "${2:-}" ]; then
    printf '       Fix: %s\n' "$2"
  fi
}

# Extract variable names (left of '=') from a .env.example file.
extract_env_var_names() {
  local example_file="$1"
  awk -F= '/^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=/ { gsub(/^[[:space:]]+/, "", $1); print $1 }' "$example_file"
}

# Test whether a variable is set non-empty in an env file without ever printing values.
env_var_is_set() {
  local env_file="$1"
  local var_name="$2"
  grep -Eq "^[[:space:]]*${var_name}=[^[:space:]#]" "$env_file"
}

printf 'Tap & Swap Pay — Environment Doctor\n'
printf '===================================\n\n'

# 1. Node.js vs .nvmrc
EXPECTED_NODE=""
if [ -f "$ROOT_DIR/.nvmrc" ]; then
  EXPECTED_NODE="$(tr -d '[:space:]' < "$ROOT_DIR/.nvmrc" | sed 's/^v//')"
fi

if command -v node >/dev/null 2>&1; then
  NODE_VERSION="$(node -v | sed 's/^v//')"
  NODE_MAJOR="$(printf '%s\n' "$NODE_VERSION" | awk -F. '{ print $1 }')"
  if [ -n "$EXPECTED_NODE" ] && [ "$NODE_MAJOR" = "$EXPECTED_NODE" ]; then
    pass "Node.js v${NODE_VERSION} (matches .nvmrc: ${EXPECTED_NODE})"
  elif [ "$NODE_MAJOR" -ge 22 ] 2>/dev/null; then
    warn "Node.js v${NODE_VERSION} (project .nvmrc expects ${EXPECTED_NODE:-24})" \
      "nvm install ${EXPECTED_NODE:-24} && nvm use ${EXPECTED_NODE:-24}"
  else
    fail "Node.js v${NODE_VERSION} is too old (RN Testing Library needs >=22.13, .nvmrc expects ${EXPECTED_NODE:-24})" \
      "nvm install ${EXPECTED_NODE:-24} && nvm use ${EXPECTED_NODE:-24}"
  fi
else
  fail "Node.js not found" \
    "Install Node ${EXPECTED_NODE:-24} via nvm (https://github.com/nvm-sh/nvm) and run: nvm use"
fi

# 2. Java / JDK (RN 0.88 / Expo 58 / Gradle 9 / AGP 9 pin Java 17 toolchain)
if command -v java >/dev/null 2>&1 && JAVA_OUT="$(java -version 2>&1)"; then
  JAVA_LINE="$(printf '%s\n' "$JAVA_OUT" | head -n 1)"
  JAVA_VER="$(printf '%s\n' "$JAVA_LINE" | sed -n 's/.*"\([^"]*\)".*/\1/p')"
  JAVA_MAJOR="$(printf '%s\n' "$JAVA_VER" | awk -F. '{ if ($1 == "1") print $2; else print $1 }')"
  if [ "$JAVA_MAJOR" = "17" ]; then
    pass "Java JDK ${JAVA_VER} (matches React Native / Gradle toolchain JDK 17)"
  elif [ -n "$JAVA_MAJOR" ] && [ "$JAVA_MAJOR" -gt 17 ] 2>/dev/null; then
    warn "Java JDK ${JAVA_VER} detected (template Gradle plugin pins jvmToolchain(17); JDK 17 is recommended)" \
      "$JAVA_FIX"
  else
    fail "Java JDK ${JAVA_VER:-unknown} is unsupported (Android Gradle 9 / RN 0.88 requires JDK 17)" \
      "$JAVA_FIX"
  fi
else
  fail "Java JDK 17 not found" "$JAVA_FIX"
fi

# 3. ANDROID_HOME / Android SDK
if [ -n "${ANDROID_HOME:-}" ]; then
  if [ -d "$ANDROID_HOME" ]; then
    if [ -d "$ANDROID_HOME/platform-tools" ]; then
      pass "ANDROID_HOME is set and valid ($ANDROID_HOME)"
    else
      warn "ANDROID_HOME exists ($ANDROID_HOME) but platform-tools is missing" \
        "Open Android Studio -> SDK Manager -> SDK Tools -> install Android SDK Platform-Tools"
    fi
  else
    fail "ANDROID_HOME points to a missing directory ($ANDROID_HOME)" \
      "Install Android SDK in Android Studio and export ANDROID_HOME=\"${DEFAULT_ANDROID_SDK}\""
  fi
elif [ -n "${ANDROID_SDK_ROOT:-}" ] && [ -d "$ANDROID_SDK_ROOT" ]; then
  fail "ANDROID_SDK_ROOT is set ($ANDROID_SDK_ROOT) but ANDROID_HOME is unset (Gradle requires ANDROID_HOME)" \
    "export ANDROID_HOME=\"$ANDROID_SDK_ROOT\" && export PATH=\"\$PATH:\$ANDROID_HOME/platform-tools:\$ANDROID_HOME/emulator\""
else
  fail "ANDROID_HOME is not set" \
    "Install Android Studio SDK, then add: export ANDROID_HOME=\"${DEFAULT_ANDROID_SDK}\" && export PATH=\"\$PATH:\$ANDROID_HOME/platform-tools:\$ANDROID_HOME/emulator\""
fi

# 4. adb + running emulator/device
ADB_BIN=""
if command -v adb >/dev/null 2>&1; then
  ADB_BIN="$(command -v adb)"
elif [ -n "${ANDROID_HOME:-}" ] && [ -x "$ANDROID_HOME/platform-tools/adb" ]; then
  ADB_BIN="$ANDROID_HOME/platform-tools/adb"
fi

if [ -z "$ADB_BIN" ]; then
  fail "adb not found on PATH" \
    "export PATH=\"\$PATH:\$ANDROID_HOME/platform-tools\" (after installing Android SDK Platform-Tools)"
else
  if command -v adb >/dev/null 2>&1; then
    pass "adb available ($ADB_BIN)"
  else
    warn "adb found at $ADB_BIN but not on PATH" \
      "export PATH=\"\$PATH:\$ANDROID_HOME/platform-tools\""
  fi

  ADB_OUT="$("$ADB_BIN" devices 2>/dev/null || true)"
  READY_DEVICES="$(printf '%s\n' "$ADB_OUT" | awk 'NR > 1 && $2 == "device" { count++ } END { print count + 0 }')"
  UNAUTH_DEVICES="$(printf '%s\n' "$ADB_OUT" | awk 'NR > 1 && $2 == "unauthorized" { count++ } END { print count + 0 }')"

  if [ "$READY_DEVICES" -ge 1 ]; then
    pass "Android emulator/device connected (${READY_DEVICES} ready)"
  elif [ "$UNAUTH_DEVICES" -ge 1 ]; then
    warn "Android device detected but unauthorized" \
      "Accept the USB debugging prompt on the device, then re-run adb devices"
  else
    warn "No running Android emulator or connected device" \
      "Start an emulator via Android Studio or run: npx solana-mobile@latest emu start <avd_name> --tune"
  fi
fi

# 5. app/.env (existence + non-empty variable names from app/.env.example — never prints values)
APP_ENV="$ROOT_DIR/app/.env"
APP_ENV_EXAMPLE="$ROOT_DIR/app/.env.example"

if [ ! -f "$APP_ENV_EXAMPLE" ]; then
  fail "app/.env.example is missing from repository" "Restore app/.env.example from git"
elif [ ! -f "$APP_ENV" ]; then
  fail "app/.env does not exist" \
    "cp app/.env.example app/.env (set EXPO_PUBLIC_PROXY_URL=${DEPLOYED_PROXY_URL} for deployed proxy or ${EMULATOR_PROXY_URL} for local proxy)"
else
  APP_MISSING=""
  while IFS= read -r var_name; do
    [ -z "$var_name" ] && continue
    if ! env_var_is_set "$APP_ENV" "$var_name"; then
      if [ -z "$APP_MISSING" ]; then
        APP_MISSING="$var_name"
      else
        APP_MISSING="${APP_MISSING}, ${var_name}"
      fi
    fi
  done < <(extract_env_var_names "$APP_ENV_EXAMPLE")

  if [ -z "$APP_MISSING" ]; then
    pass "app/.env exists and all variables from app/.env.example are set"
  else
    fail "app/.env is missing non-empty values for: ${APP_MISSING}" \
      "Set these variable names in app/.env (see app/.env.example; never put API keys in app/.env)"
  fi
fi

# 6. proxy/.env (warning only when missing, since app can use deployed proxy — never prints values)
PROXY_ENV="$ROOT_DIR/proxy/.env"
PROXY_ENV_EXAMPLE="$ROOT_DIR/proxy/.env.example"

if [ ! -f "$PROXY_ENV_EXAMPLE" ]; then
  warn "proxy/.env.example is missing from repository" "Restore proxy/.env.example from git"
elif [ ! -f "$PROXY_ENV" ]; then
  warn "proxy/.env does not exist (optional for app-only work; app can use ${DEPLOYED_PROXY_URL})" \
    "For local proxy work: cp proxy/.env.example proxy/.env and add your own keys (see docs/DEVELOPMENT.md)"
else
  PROXY_MISSING=""
  while IFS= read -r var_name; do
    [ -z "$var_name" ] && continue
    # ALLOWED_ORIGINS is intentionally empty by default for mobile/emulator requests.
    if [ "$var_name" = "ALLOWED_ORIGINS" ]; then
      continue
    fi
    if ! env_var_is_set "$PROXY_ENV" "$var_name"; then
      if [ -z "$PROXY_MISSING" ]; then
        PROXY_MISSING="$var_name"
      else
        PROXY_MISSING="${PROXY_MISSING}, ${var_name}"
      fi
    fi
  done < <(extract_env_var_names "$PROXY_ENV_EXAMPLE")

  if [ -z "$PROXY_MISSING" ]; then
    pass "proxy/.env exists and all required variables from proxy/.env.example are set"
  else
    warn "proxy/.env is missing non-empty values for: ${PROXY_MISSING}" \
      "Fill these variable names in proxy/.env for local proxy routes (see docs/DEVELOPMENT.md)"
  fi
fi

# 7. Proxy /health check (local :8787 if running, otherwise deployed Vercel URL)
if ! command -v curl >/dev/null 2>&1; then
  warn "curl not found; skipping proxy /health check" "Install curl to verify proxy health"
else
  if curl -fsS --max-time 2 "${LOCAL_PROXY_URL}/health" >/dev/null 2>&1; then
    pass "Local proxy /health is OK (${LOCAL_PROXY_URL}/health; from emulator use ${EMULATOR_PROXY_URL})"
  elif curl -fsS --max-time 5 "${DEPLOYED_PROXY_URL}/health" >/dev/null 2>&1; then
    pass "Deployed proxy /health is OK (${DEPLOYED_PROXY_URL}/health; local :8787 not running)"
  else
    warn "Neither local (${LOCAL_PROXY_URL}/health) nor deployed (${DEPLOYED_PROXY_URL}/health) proxy responded" \
      "Run 'npm run dev:proxy' locally, check network access, or keep EXPO_PUBLIC_USE_MOCKS=true for offline UI work"
  fi
fi

printf '\nNotes:\n'
printf '  - Emulator -> local host proxy URL: %s\n' "$EMULATOR_PROXY_URL"
printf '  - Deployed proxy URL (app-only work): %s\n' "$DEPLOYED_PROXY_URL"
printf '  - Extra Solana Mobile diagnostics: npx solana-mobile@latest doctor\n'
printf '\nSummary: %d passed, %d warnings, %d failures\n' "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  exit 1
fi
exit 0
