import { boot } from './app.js';

boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
