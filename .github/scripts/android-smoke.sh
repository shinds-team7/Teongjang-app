#!/usr/bin/env bash
# Starts the release APK on an emulator and fails if the app process dies or logs a fatal exception.
# Used for Android 7.0/7.1 (API 24/25): the Gemini Nano library needs API 26, the app still supports 24.
set -euo pipefail
APK="$1"
PKG=com.flexable.app
adb install -r "$APK"
adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1
sleep 40
pid=$(adb shell pidof "$PKG" | tr -d '\r' || true)
# Open the AI 메이트 route: below API 26 the module must answer "UNAVAILABLE" without touching ML Kit.
adb shell am start -W -a android.intent.action.VIEW -d "flexable:///chatbot" "$PKG" || true
sleep 20
pid2=$(adb shell pidof "$PKG" | tr -d '\r' || true)
adb logcat -d > logcat.txt || true
if grep -E "FATAL EXCEPTION|AndroidRuntime: Process: $PKG|java.lang.(NoClassDefFoundError|VerifyError|NoSuchMethodError)" logcat.txt; then
  echo "앱이 비정상 종료됐다"
  exit 1
fi
if [ -z "$pid" ] || [ -z "$pid2" ]; then
  echo "앱 프로세스가 없다 (start=$pid, after chatbot=$pid2)"
  exit 1
fi
echo "API $(adb shell getprop ro.build.version.sdk | tr -d '\r'): 시작·AI 메이트 진입 후에도 실행 중 (pid $pid2)"
