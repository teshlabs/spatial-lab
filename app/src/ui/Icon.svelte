<script lang="ts">
  // The app's one family of icons: drawn on a 24 px grid with a 1.8 px line, and always beside
  // a word unless everyone knows the sign.
  const PATHS = {
    session: 'M3 6h11M8 12h13M3 18h8',
    stage: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M3 12c0 2 4 3.5 9 3.5s9-1.5 9-3.5-4-3.5-9-3.5S3 10 3 12M17 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3',
    console: 'M5 3v18M12 3v18M19 3v18M2.5 15h5M9.5 8h5M16.5 13h5',
    rack: 'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h.1M7 17.5h.1M12 6.5h5M12 17.5h5',
    listen: 'M4 15v-3a8 8 0 0 1 16 0v3M3 14h4v7H3zM17 14h4v7h-4z',
    notes: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
    render: 'M12 3v11M7.5 10l4.5 4.5L16.5 10M4 15v5h16v-5',
    songs: 'M9 17V5l11-2v12M6.5 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M17.500 12.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5',
    learn: 'M12 6c-2-1.500-5-2-8-1.5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500v-13c-3-.5-6 0-8 1.500zM12 6v13',
    settings: 'M4 7h9M18 7h2M4 17h3M12 17h8M15.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M9.5 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5',
  } as const;

  let { name, size = 24 }: { name: keyof typeof PATHS; size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d={PATHS[name]} />
</svg>
