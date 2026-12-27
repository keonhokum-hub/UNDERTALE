/* =====================================================================
   UNDERTALE 보스전 — Service Worker (오프라인 PWA · 저속/무데이터 즉시 부팅 · v13.7.3 → v13.9.1)
   · 앱 셸(./ , ./index.html): Cache-First(SWR) + 전 캐시 Fallback
     - 캐시본(현재 CACHE_NAME → 구버전 undertale-boss-* 전체)이 하나라도 있으면
       **0.1초 내로 즉시 반환**하고, 최신 index.html 은 백그라운드에서 받아 캐시만 갱신한다.
       → 데이터가 느리거나 끊겨도 홈 화면 PWA 스플래시에서 절대 멈추지 않는다. (v13.9.1)
     - 캐시가 전혀 없는 첫 방문자만 네트워크를 끝까지 기다린다.
     - 백그라운드 갱신은 180초 타임아웃(AbortController)으로 영원히 매달리지 않는다.
   · 정적 자산(manifest.json, favicon.svg, icon-*.png): Stale-While-Revalidate
     - 캐시본을 즉시 주고, 뒤에서 최신본을 받아 캐시 갱신.
   · install: 사전 캐시가 **완전히 성공한 뒤에만** skipWaiting()
     · activate: 새 CACHE_NAME 에 './index.html' 이 온전히 저장돼 있을 때에만 구버전 캐시 삭제
       (설치가 실패/중단되면 구버전 캐시를 절대 날리지 않는다)
   · CACHE_VERSION 은 build.py 가 src/00-core.js 의 BUILD_TAG 로 자동 동기화한다.
   ===================================================================== */
const CACHE_VERSION = 'v13.9.9 · 2026-12-27';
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
const SHELL_REFRESH_TIMEOUT_MS = 180000;   // 백그라운드 갱신 상한 (응답은 이미 캐시로 반환됨)

/* ---------- install : 사전 캐시 완료 후에만 즉시 활성화 대기 ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 하나라도 실패하면 여기서 throw → skipWaiting() 에 도달하지 않아 새 SW 가 활성화되지 않는다.
    await cache.addAll(PRECACHE_URLS.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

/* ---------- activate : 새 캐시에 index.html 이 온전히 있을 때만 구버전 캐시 정리 ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    let ready = false;
    try {
      const cur = await caches.open(CACHE_NAME);
      const idx = await cur.match('./index.html');
      ready = !!(idx && idx.ok);
    } catch (_) { ready = false; }
    if (ready) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
    }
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

/* ---------- 앱 셸 캐시 조회: 현재 버전 → 모든 undertale-boss-* 캐시 순 ---------- */
async function matchAppShell(req) {
  try {
    const cur = await caches.open(CACHE_NAME);
    let hit =
      (await cur.match(req, { ignoreSearch: true })) ||
      (await cur.match('./index.html')) ||
      (await cur.match('./'));
    if (hit) return hit;
  } catch (_) {}
  let keys = [];
  try { keys = await caches.keys(); } catch (_) { return null; }
  // 구버전 캐시라도 캐시본이 있으면 즉시 부팅 (새 CACHE_NAME 이 아직 비어 있을 때)
  for (const k of keys) {
    if (k.indexOf(CACHE_PREFIX) !== 0 || k === CACHE_NAME) continue;
    try {
      const c = await caches.open(k);
      const hit =
        (await c.match(req, { ignoreSearch: true })) ||
        (await c.match('./index.html')) ||
        (await c.match('./'));
      if (hit) return hit;
    } catch (_) {}
  }
  return null;
}

/* ---------- 앱 셸을 현재 CACHE_NAME 에 저장 ---------- */
async function storeAppShell(res) {
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const u of APP_SHELL_URLS) {
      try { await cache.put(u, res.clone()); } catch (_) {}
    }
  } catch (_) {}
}

/* ---------- 백그라운드 최신본 갱신 (응답을 붙잡지 않음) ---------- */
async function refreshAppShell(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, SHELL_REFRESH_TIMEOUT_MS);
  try {
    const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
    if (!res || !res.ok) return;
    const ct = res.headers.get('content-type') || '';
    if (ct && ct.toLowerCase().indexOf('text/html') < 0) return;
    await storeAppShell(res);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 앱 셸(내비게이션 / index.html) : Cache-First + 백그라운드 재검증 ---------- */
function appShell(event) {
  const req = event.request;
  event.respondWith((async () => {
    // 1) 캐시본이 있으면 즉시 반환 (네트워크를 기다리지 않는다)
    const hit = await matchAppShell(req);
    if (hit) return hit;
    // 2) 캐시가 전혀 없는 첫 방문자만 네트워크를 끝까지 기다린다
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) await storeAppShell(res.clone());
      return res;
    } catch (_) {
      const again = await matchAppShell(req);
      return again || offlinePage();
    }
  })());
  // 3) 캐시본이 있을 때만 백그라운드에서 최신본을 받아 캐시 갱신 (다음 실행에 새 버전)
  event.waitUntil((async () => {
    const hit = await matchAppShell(req);
    if (!hit) return;
    try { await refreshAppShell(req); } catch (_) {}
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
    appShell(event);
    return;
  }

  staleWhileRevalidate(event);
});
