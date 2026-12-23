<script lang="ts">
  // The Tesh Labs mark: two ears and the image between them. Its shape and colours are fixed.
  let { width = 34 }: { width?: number } = $props();
</script>

<svg aria-hidden="true" {width} height={(width * 70) / 98} viewBox="11 25 98 70">
  <g fill="none" stroke="#e8e6e1" stroke-width="10">
    <circle cx="46" cy="60" r="30" />
    <circle cx="74" cy="60" r="30" />
  </g>
  <path d="M60 33.5A30 30 0 0 1 60 86.5A30 30 0 0 1 60 33.5Z" fill="#ffb000" />
</svg>
