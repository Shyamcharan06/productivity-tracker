/* Service worker: makes the app installable and lets the shell load offline.
   API requests always go to the network: data is never served stale. */

const CACHE = 'pt-shell-v2';
const SHELL = [
    './',
    './index.html',
    './css/features.css',
    './js/core.js',
    './js/tasks.js',
    './js/habits.js',
    './js/focus.js',
    './js/home.js',
    './js/review.js',
    './js/notes.js',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js'
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    // Never cache API calls
    if (url.pathname.startsWith('/api/') || url.hostname.endsWith('onrender.com')) return;

    // Network first for the app shell (so updates show up immediately),
    // falling back to the cache when offline.
    event.respondWith(
        fetch(request)
            .then(response => {
                if (response.ok && (url.origin === location.origin || url.hostname === 'cdn.jsdelivr.net')) {
                    const copy = response.clone();
                    caches.open(CACHE).then(cache => cache.put(request, copy));
                }
                return response;
            })
            .catch(() => caches.match(request, { ignoreSearch: true }))
    );
});

// Clicking the "session complete" notification focuses the app
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
            const open = clients.find(c => 'focus' in c);
            return open ? open.focus() : self.clients.openWindow('./');
        })
    );
});
