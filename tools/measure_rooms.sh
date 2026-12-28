#!/bin/sh
# Measures every room of app/src/environments.ts as the engine renders it to a head (D1 unless
# named). Needs the engine built in build/ and Node 22.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
rooms=$(node --experimental-strip-types --no-warnings -e "
  import('$root/app/src/environments.ts').then((m) =>
    console.log(m.ENVIRONMENTS.filter((r) => r.space).map((r) => r.id + ' ' + r.space.join(' ')).join(' ')))")
"$root/build/room_tool" "${1:-D1}" $rooms
