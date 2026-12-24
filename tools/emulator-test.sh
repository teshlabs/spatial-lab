#!/bin/sh
# Runs the app's test in the running emulator. The device's log is written as it happens,
# because an emulator that dies takes its own copy with it.
adb logcat -v time > logcat.txt &
log=$!
gradle -p android connectedDebugAndroidTest -Pabis=x86_64 -Pkeystore="$PWD/signing/debug.keystore"
status=$?
kill "$log" 2>/dev/null
if [ "$status" -ne 0 ]; then
    grep -E "DemoTest|AndroidRuntime|DEBUG|chromium|spatiallab|lowmemory|Fatal signal" logcat.txt | tail -150
    echo "--- last lines from the device"
    tail -40 logcat.txt
    echo "--- the test's report"
    cat android/app/build/outputs/androidTest-results/connected/debug/*.xml | head -80
    echo "--- the host"
    free -m
    df -h /
    sudo dmesg | grep -iE "out of memory|oom|segfault|qemu" | tail -20
fi
exit "$status"
