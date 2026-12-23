import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { precache } from './precache.ts';

export default defineConfig({
  // Relative paths, so the build works under any folder on the host.
  base: './',
  plugins: [svelte(), precache()],
  build: { target: 'es2022' },
  worker: { format: 'es' },
});
