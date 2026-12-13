#!/usr/bin/env bash
set -euo pipefail

export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

AVD_NAME="${PL_AVD_NAME:-nolift_pixel}"
OUT_DIR="${PL_ANDROID_SCREENSHOT_DIR:-utils/imgs/mobile}"
SCREEN_NAME="${1:-home}"

mkdir -p "$OUT_DIR"

if ! adb devices | awk 'NR>1 && $2=="device" {found=1} END {exit !found}'; then
  if [ -r /dev/kvm ] && [ -w /dev/kvm ]; then
    nohup emulator -avd "$AVD_NAME" -no-window -no-audio -no-boot-anim -no-metrics -gpu swiftshader_indirect >/tmp/nolift-emulator.log 2>&1 &
  elif id -Gn | tr ' ' '\n' | grep -qx kvm || getent group kvm | grep -qw "$USER"; then
    nohup sg kvm -c "emulator -avd '$AVD_NAME' -no-window -no-audio -no-boot-anim -no-metrics -gpu swiftshader_indirect" >/tmp/nolift-emulator.log 2>&1 &
  else
    export ANDROID_I_WANT_MY_TCG=yes
    nohup emulator -avd "$AVD_NAME" -no-window -no-audio -no-boot-anim -no-metrics -accel off -gpu swiftshader_indirect >/tmp/nolift-emulator.log 2>&1 &
  fi
  adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do
    sleep 2
  done
  adb shell cmd uimode night yes >/dev/null 2>&1 || true
fi

adb exec-out screencap -p > "$OUT_DIR/${SCREEN_NAME}.png"
echo "Captured $OUT_DIR/${SCREEN_NAME}.png"
