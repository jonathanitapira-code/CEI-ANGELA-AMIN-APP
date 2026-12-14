/* global self, caches, fetch */
'use strict';

// ---------------------------------------------------------------------------
// Service Worker do app da CEI Angela Amin.
//
// Objetivo: permitir "Instalar" o app no celular (PWA) e deixar a abertura
// mais rapida guardando em cache os arquivos que NAO mudam a cada acesso
// (html/css/js/logo). Dados sensiveis (mensagens, anexos, fotos, financeiro,
// etc.) NUNCA sao guardados em cache aqui - toda rota "/api/*" e o socket.io
// sempre vao direto para o servidor, para nao guardar informacao antiga nem
// burlar a protecao de "somente visualizar" dos anexos.
//
// IMPORTANTE: sempre que os arquivos do app forem atualizados, mude o
// CACHE_VERSION abaixo (ex: 'v1' -> 'v2'). Isso faz o navegador dos usuarios
// baixar tudo de novo automaticamente, em vez de continuar usando uma copia
// antiga guardada no celular.
// ---------------------------------------------------------------------------
const CACHE_VERSION = 'cei-angela-amin-v10';

const APP_SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/logo.png',
  '/logo-icon.png',
  '/icon-192.png',
  '/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names.filter((n) => n !== CACHE_VERSION).map((n) => caches.delete(n))
      )
    ).then(() => self.clients.claim())
  );
});

function isApi(url) {
  return url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // POST/PUT/DELETE sempre vao direto pro servidor

  const url = new URL(req.url);

  // Nunca cachear API, socket.io, anexos ou fotos - sempre dado fresco do servidor.
  if (isApi(url)) return;

  // Navegacao (abrir o app / dar F5): tenta a rede primeiro pra sempre pegar a
  // versao mais nova; se estiver offline, cai pro index.html guardado em cache.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html'))
    );
    return;
  }

  // HTML/CSS/JS do proprio app: rede primeiro (sempre a versao mais nova);
  // se estiver sem internet, usa a copia guardada.
  const isAppFile = url.origin === self.location.origin && /\.(css|js|html)$|^\/$/.test(url.pathname);
  if (isAppFile) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // Imagens e bibliotecas do cdn: responde do cache na hora e atualiza por baixo dos panos.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

// ---------------------------------------------------------------------------
// Notificacoes push (mensagem recebida com o app fechado ou em segundo plano)
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let data = { title: 'CEI Ângela Amin', body: 'Voce tem uma nova mensagem.', url: '/' };
  if (event.data) {
    try { data = Object.assign(data, event.data.json()); } catch (e) { /* usa o padrao acima */ }
  }
  // Atualiza o numerinho do icone do app (o servidor manda o total em "badge")
  let badgePromise = Promise.resolve();
  try {
    if (typeof data.badge === 'number' && self.navigator) {
      if (data.badge > 0 && self.navigator.setAppBadge) badgePromise = self.navigator.setAppBadge(data.badge);
      else if (self.navigator.clearAppBadge) badgePromise = self.navigator.clearAppBadge();
    }
  } catch (e) { /* sem suporte: ignora */ }
  event.waitUntil(Promise.all([
    Promise.resolve(badgePromise).catch(() => {}),
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: data.url || '/' },
      tag: data.url || undefined // mensagens novas da mesma conversa substituem a notificacao anterior, em vez de empilhar
    })
  ]));
});

// Ao clicar na notificacao: foca uma aba ja aberta do app (levando para a
// conversa certa) ou abre uma aba nova, se nao tiver nenhuma aberta.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'notification-click', url: targetUrl });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
