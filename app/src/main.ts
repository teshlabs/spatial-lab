import { goBack } from './back.ts';
import { mount } from 'svelte';
import App from './App.svelte';
import { bridge } from './native/device.ts';
import './fonts.css';
import './theme.css';
import { keepUpToDate, watchApp } from './update.svelte.ts';

mount(App, { target: document.getElementById('app')! });

// The Android app serves its own files and needs no service worker; it replaces itself whole.
if (bridge()) watchApp();
else if (!import.meta.env.DEV) keepUpToDate();

// Asked by the Android app when its Back button or gesture is used (back.ts).
Object.assign(window, { spatialBack: goBack });
