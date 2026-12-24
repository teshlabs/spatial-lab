import { mount } from 'svelte';
import App from './App.svelte';
import { bridge } from './native/device.ts';
import './fonts.css';
import './theme.css';

mount(App, { target: document.getElementById('app')! });

// The Android app serves its own files and needs no service worker.
if (!import.meta.env.DEV && !bridge()) void navigator.serviceWorker?.register('sw.js');
