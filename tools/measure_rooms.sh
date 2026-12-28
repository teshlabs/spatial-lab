#!/bin/sh
# Measures every room of app/src/environments.ts as the engine renders it to a head (D1 unless
# named). Needs the engine built in build/ and Node 22. With --write it writes the figures the app
# shows, app/src/roomFigures.ts.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
list() {
  node --experimental-strip-types --no-warnings -e "
    import('$root/app/src/environments.ts').then((m) =>
      console.log(m.ENVIRONMENTS.filter((r) => r.space).map((r) => {
        const n = m.spaceOfEnvironment(r.id, true);
        return r.id + ' ' + [...n, ...Array(16 - n.length).fill(0)].join(' ');
      }).join(' ')))"
}
if [ "${1:-}" = --write ]; then
  {
    echo '// Made by tools/measure_rooms.sh --write from the engine. Do not edit.'
    echo '// Each room heard through head D1 from a sound 20 degrees right: the distance of the sound in'
    echo '// metres, the decay time at 500 Hz and 1 kHz, the clarity C80 from 500 Hz to 2 kHz, and the'
    echo '// width, 1 less the interaural correlation of the first 80 ms.'
    echo 'export const ROOM_FIGURES: Record<string, { at: number; decay: number; clarity: number; width: number }> = {'
    FIGURES=1 "$root/build/room_tool" D1 $(list) |
      grep -v '^diffuse' | awk '{ printf "  \047%s\047: { at: %s, decay: %s, clarity: %s, width: %s },\n", $1, $2 + 0, $3, $4, $5 }'
    echo '};'
  } > "$root/app/src/roomFigures.ts"
  exit
fi
[ $# -gt 0 ] && head=$1 || head=D1
"$root/build/room_tool" "$head" $(list | awk '{ for (i = 1; i <= NF; i += 17) { printf "%s ", $i; for (j = 1; j <= 9; j++) printf "%s ", $(i + j) } }')
