/* =====================================================================
   UNDERTALE 보스전 — Service Worker (오프라인 PWA 지원 · v13.7.3)
   · 앱 셸(./ , ./index.html): Network-First + Cache Fallback
     - 온라인일 때는 항상 네트워크에서 최신 배포를 받고(no-cache 재검증),
       성공하면 캐시를 갱신 → 새 버전 배포가 바로 반영된다.
     - 오프라인/네트워크 실패 시 캐시된 index.html 을 즉시 반환.
   · 정적 자산(manifest.json, favicon.svg, icon-*.png): Stale-While-Revalidate
     - 캐시본을 즉시 주고, 뒤에서 최신본을 받아 캐시 갱신.
   · install: 사전 캐시 + skipWaiting() / activate: 구버전 캐시 정리 + clients.claim()
   · CACHE_VERSION 은 build.py 가 src/00-core.js 의 BUILD_TAG 로 자동 동기화한다.
   ===================================================================== */
const CACHE_VERSION = 'v13.7.6 · 2026-12-26';
const CACHE_PREFIX = 'undertale-boss-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION.replace(/[^\w.-]+/g, '_');
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './favicon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png'
];
const APP_SHELL_URLS = ['./', './index.html'];

/* ---------- install : 사전 캐시 후 즉시 활성화 대기 ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE_URLS.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

/* ---------- activate : 구버전 캐시 삭제 + 페이지 제어 ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

/* 새 버전 대기 중인 SW 를 페이지에서 바로 활성화할 때 */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) self.skipWaiting();
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function offlinePage() {
  return new Response(
    '<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>언더테일 보스전</title>' +
    '<body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding:48px 20px">' +
    '<h1 style="font-size:20px">언더테일 보스전</h1>' +
    '<p style="font-size:14px;line-height:1.7">오프라인 캐시가 아직 없습니다.<br>인터넷에 연결된 상태에서 한 번 열어 주세요.</p>' +
    '</body></html>',
    { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* ---------- 앱 셸(내비게이션 / index.html) : Network-First ---------- */
function networkFirstPage(event) {
  const req = event.request;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) {
        for (const u of APP_SHELL_URLS) {
          try { await cache.put(u, res.clone()); } catch (_) {}
        }
      }
      return res;
    } catch (_) {
      const hit =
        (await cache.match(req, { ignoreSearch: true })) ||
        (await cache.match('./index.html')) ||
        (await cache.match('./'));
      return hit || offlinePage();
    }
  })());
}

/* ---------- 정적 자산 : Stale-While-Revalidate ---------- */
function staleWhileRevalidate(event) {
  const req = event.request;
  const update = (async () => {
    const cache = await caches.open(CACHE_NAME);
    const res = await fetch(req);
    if (res && res.ok) await cache.put(req, res.clone());
    return res;
  })();
  event.waitUntil(update.catch(() => {}));
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      return await update;
    } catch (_) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
}

/* ---------- fetch 라우팅 ---------- */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (!isSameOrigin(url)) return;

  const scopePath = new URL('./', self.location).pathname;
  const indexPath = new URL('./index.html', self.location).pathname;
  const isAppShell =
    req.mode === 'navigate' ||
    url.pathname === scopePath ||
    url.pathname === indexPath;
  if (isAppShell) {
    networkFirstPage(event);
    return;
  }

  staleWhileRevalidate(event);
});
