import { mount } from 'svelte';
import App from './App.svelte';
import './fonts.css';
import './theme.css';
import { keepUpToDate } from './update.svelte.ts';

mount(App, { target: document.getElementById('app')! });

if (!import.meta.env.DEV) keepUpToDate();
