#!/usr/bin/env bash
# Build a release APK locally (no EAS account needed).
# Requires: Android SDK (ANDROID_HOME), JDK 17, Node 18+.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
export NODE_ENV=production
[ -d android ] || npx expo prebuild --platform android --no-install
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
cd android
./gradlew assembleRelease \
  -PreactNativeArchitectures="${ABIS:-arm64-v8a,armeabi-v7a,x86_64}" \
  --init-script ../scripts/maven-mirror.init.gradle \
  -Dorg.gradle.internal.repository.max.retries=8 \
  -Dorg.gradle.internal.repository.initial.backoff=3000 \
  "$@"
echo "APK: $(pwd)/app/build/outputs/apk/release/app-release.apk"
