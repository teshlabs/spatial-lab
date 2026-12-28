#!/bin/sh
# Runs the app's tests in the running emulator, then updates the published version 227 to this
# build over a song made in it. The device's log is written as it happens, because an emulator
# that dies takes its own copy with it. BUILD_NUMBER must be above 227; v227.apk is made by
# tools/fetch-227.sh.
adb logcat -v time > logcat.txt &
log=$!
key="$PWD/signing/debug.keystore"
gradle -p android connectedDebugAndroidTest -Pabis=x86_64 -Pkeystore="$key" -PbuildNumber="${BUILD_NUMBER:-228}"
status=$?

part() {
    out=$(adb shell am instrument -w -e class "com.teshlabs.spatiallab.UpgradeTest#$1" -e upgrade "$1" \
        com.teshlabs.spatiallab.test/androidx.test.runner.AndroidJUnitRunner)
    echo "$out"
    echo "$out" | grep -q "^OK (1 test)" && return 0
    echo "--- the crash, if it was one"
    adb logcat -b crash -d | tail -60
    adb logcat -d -t 2000 | grep -E "TestRunner|UpgradeTest|AndroidRuntime|spatiallab" | grep -vE "\sat (org|androidx)\." | tail -40
    return 1
}
upgrade() {
    new=android/app/build/outputs/apk/debug/app-debug.apk
    test=android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
    adb uninstall com.teshlabs.spatiallab > /dev/null 2>&1
    adb uninstall com.teshlabs.spatiallab.test > /dev/null 2>&1
    # The published app is built for Arm only; this emulator image translates it. Version 227 can
    # crash in its helper threads when one wakes for nothing, which translation makes likely, so
    # the song is made with one core online, where it starts none.
    adb install v227.apk && adb install -t "$test" || return 1
    cores 0
    part make
    made=$?
    cores 1
    [ "$made" -eq 0 ] && adb install -r "$new" && part check
}
# Takes all cores but the first offline (0) or brings them back (1).
cores() {
    # The daemon restarts to become root, and the device can stay offline past wait-for-device.
    for try in 1 2 3 4 5 6 7 8 9 10 11 12; do
        adb root > /dev/null
        adb wait-for-device
        [ "$(adb shell id -u | tr -d '\r')" = 0 ] && break
        adb reconnect offline > /dev/null
        sleep 5
    done
    # Becoming root restarts the daemon, which ends the log being written.
    kill "$log" 2>/dev/null
    adb logcat -v time >> logcat.txt &
    log=$!
    adb shell "for c in /sys/devices/system/cpu/cpu[1-9]*/online; do echo $1 > \$c; done"
    echo "cores online: $(adb shell nproc)"
}
if [ "$status" -eq 0 ]; then
    upgrade
    status=$?
fi

kill "$log" 2>/dev/null
# The times the phone check took, old way beside new, printed whether or not the run passed.
echo "--- what the tests measured"
grep -E "I/DemoTest" logcat.txt
if [ "$status" -ne 0 ]; then
    grep -E "DemoTest|UpgradeTest|TestRunner|AndroidRuntime|DEBUG|chromium|spatiallab|lowmemory|Fatal signal" logcat.txt | tail -150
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
