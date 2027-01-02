/* =====================================================================
   OVERDRIVE: ZERO — Service Worker (v14.4.2 · 자동 업데이트 전면 개편)
   · install  : 작은 정적 자산만 미리 캐시 + 즉시 self.skipWaiting()
   · activate : 현재 CACHE_VERSION(CACHE_NAME) 외의 모든 과거 캐시 전면 삭제
                + self.clients.claim() + 모든 클라이언트에 { type:'SW_UPDATED', version } 브로드캐스트
   · index.html · ./ · version.json · manifest.json → 반드시 network-first (cache: 'no-store')
     (네트워크 성공 시 최신본 반환 + 캐시 갱신 · 오프라인일 때만 캐시 폴백)
   · 그 외 정적 자산(아이콘 등) → 캐시 우선 + 백그라운드 갱신
   · CACHE_VERSION 은 build.py 가 src/00-core.js 의 BUILD_TAG 로 자동 동기화한다.
   ===================================================================== */
const CACHE_VERSION = 'v14.8.1 · 2027-01-02';
const CACHE_NAME = 'overdrive-cache-' + CACHE_VERSION;
const META_URLS = ['./manifest.json', './favicon.svg', './favicon.png', './apple-touch-icon.png', './icon-180.png', './icon-192.png', './icon-512.png'];

function abs(rel) { try { return new URL(rel, self.location.href).href; } catch (_) { return rel; } }
function scopePath() { try { return new URL('./', self.location).pathname; } catch (_) { return '/'; } }
function indexPath() { try { return new URL('./index.html', self.location).pathname; } catch (_) { return '/index.html'; } }
function indexAbs() { return abs('./index.html'); }
function scopeAbs() { return abs('./'); }

/* ---------- install : 작은 자산만 + 즉시 대기 해제 ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const c = await caches.open(CACHE_NAME);
      await Promise.all(META_URLS.map(async (u) => {
        try {
          const r = await fetch(u, { cache: 'reload' });
          if (r && r.ok) await c.put(abs(u), r.clone());
        } catch (_) { /* 자산 하나 실패해도 설치 계속 */ }
      }));
    } catch (_) { }
    try { await self.skipWaiting(); } catch (_) { }
  })());
});

/* ---------- activate : 과거 캐시 전면 삭제 + claim + SW_UPDATED 브로드캐스트 ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k).catch(() => { })));
    } catch (_) { }
    try { await self.clients.claim(); } catch (_) { }
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        try { c.postMessage({ type: 'SW_UPDATED', version: CACHE_VERSION }); } catch (_) { }
      }
    } catch (_) { }
  })());
});

self.addEventListener('message', (event) => {
  const d = event.data;
  if (d === 'SKIP_WAITING' || (d && d.type === 'SKIP_WAITING')) { try { self.skipWaiting(); } catch (_) { } return; }
  if (d && d.type === 'UPDATED') {
    try { if (event.source && event.source.postMessage) event.source.postMessage({ type: 'SW_UPDATED', version: CACHE_VERSION }); } catch (_) { }
  }
});

function offlinePage() {
  return new Response(
    '<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>OVERDRIVE: ZERO</title>' +
    '<body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding:48px 20px">' +
    '<h1 style="font-size:20px">OVERDRIVE: ZERO</h1>' +
    '<p style="font-size:14px;line-height:1.7">오프라인 캐시가 아직 없습니다.<br>인터넷에 연결된 상태에서 한 번 열어 주세요.</p>' +
    '</body></html>',
    { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

async function storeShell(res) {
  try {
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 1000) return;
    const headers = { 'Content-Type': 'text/html; charset=utf-8' };
    const c = await caches.open(CACHE_NAME);
    for (const u of [indexAbs(), scopeAbs(), abs('./index.html?app=1')]) {
      try { await c.put(u, new Response(buf, { status: 200, headers: headers })); } catch (_) { }
    }
  } catch (_) { }
}
async function matchShellCache() {
  try {
    const c = await caches.open(CACHE_NAME);
    return (await c.match(indexAbs())) || (await c.match(scopeAbs())) || null;
  } catch (_) { return null; }
}
async function matchAnyCache(url) {
  try {
    const c = await caches.open(CACHE_NAME);
    return (await c.match(url.href, { ignoreSearch: true })) || (await c.match(url.origin + url.pathname)) || null;
  } catch (_) { return null; }
}

/* ---------- network-first (앱 셸 · version.json · manifest.json) ---------- */
function networkFirst(event, kind) {
  const url = new URL(event.request.url);
  event.respondWith((async () => {
    try {
      const res = await fetch(url.href, { cache: 'no-store' });
      if (res && res.ok) {
        if (kind === 'shell') { await storeShell(res.clone()); return res; }
        try {
          const c = await caches.open(CACHE_NAME);
          await c.put(url.origin + url.pathname, res.clone());
        } catch (_) { }
        return res;
      }
      /* 응답이 정상이 아니면 캐시 폴백 */
      const hit = (kind === 'shell') ? await matchShellCache() : await matchAnyCache(url);
      if (hit) return hit;
      return res;
    } catch (_) {
      /* 오프라인일 때만 캐시 폴백 */
      const hit = (kind === 'shell') ? await matchShellCache() : await matchAnyCache(url);
      if (hit) return hit;
      if (kind === 'shell') return offlinePage();
      if (kind === 'version') return new Response('{"offline":true}', { status: 503, headers: { 'Content-Type': 'application/json' } });
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
}

/* ---------- 기타 정적 자산 : 캐시 우선 + 백그라운드 갱신 ---------- */
function metaAsset(event) {
  const req = event.request;
  const url = new URL(req.url);
  event.respondWith((async () => {
    try {
      const c = await caches.open(CACHE_NAME);
      const key = url.origin + url.pathname;
      const hit = await c.match(key);
      if (hit) {
        event.waitUntil((async () => {
          try { const r = await fetch(req); if (r && r.ok) await c.put(key, r.clone()); } catch (_) { }
        })());
        return hit;
      }
      const r = await fetch(req);
      if (r && r.ok) { try { await c.put(key, r.clone()); } catch (_) { } }
      return r;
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
  if (url.origin !== self.location.origin) return;

  const sp = scopePath(), ip = indexPath();
  const isAppShell = req.mode === 'navigate' || url.pathname === sp || url.pathname === ip;
  if (isAppShell) { networkFirst(event, 'shell'); return; }

  if (/\/version\.json$/.test(url.pathname)) { networkFirst(event, 'version'); return; }
  if (/\/manifest\.json$/.test(url.pathname)) { networkFirst(event, 'manifest'); return; }
  if (/\/sw\.js$/.test(url.pathname)) return;   /* SW 스크립트 자체는 가로채지 않는다 */
  metaAsset(event);
});
