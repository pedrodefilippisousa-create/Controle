// Service worker: guarda o app no aparelho para abrir offline.
// Ao publicar mudanças, suba o número da versão.
const VERSION = 'controle-v4';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/ui.js', 'js/store.js', 'js/calc.js', 'js/format.js', 'js/sync.js', 'js/forms.js', 'js/importer.js', 'js/import-form.js',
  'js/views/home.js', 'js/views/transactions.js', 'js/views/wallet.js', 'js/views/recurring.js',
  'js/views/plan.js', 'js/views/report.js', 'js/views/invest.js', 'js/views/settings.js',
  'js/vendor/preact-htm.js', 'js/vendor/supabase.js', 'icons/icon.svg', 'icons/icon-192.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Dados do Supabase nunca passam pelo cache.
  if (url.hostname.endsWith('supabase.co')) return;

  // Arquivos do app: rede primeiro (pega atualizações), cache se offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
    );
    return;
  }

  // Fontes: cache primeiro.
  if (url.hostname.includes('fonts.g')) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    })));
  }
});
