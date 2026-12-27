/* =====================================================================
   UNDERTALE 보스전 — Service Worker (v13.7.3 → v13.9.1 → v13.9.10)
   v13.9.10 — 완전 Cache-First + 수동 업데이트
   · 앱 셸(./ , ./index.html): **완전 Cache-First**
     - 캐시본이 있으면 즉시 반환하고 **백그라운드로 다시 받지 않는다** (11MB 자동 재다운로드 0 · 데이터 0 소모).
     - 새 버전은 앱 타이틀의 「업데이트」 버튼을 눌렀을 때만 앱이 index.html 을 내려받아
       안정 셸 캐시(undertale-boss-shell)에 저장한다 → 새로고침하면 그 캐시본으로 바로 부팅.
     - 첫 방문자(캐시 없음)만 네트워크를 기다려 받아 셸 캐시에 저장한다.
   · install: index.html 을 절대 미리 받지 않는다 (작은 정적 자산만 캐시).
     → sw.js 가 새 버전으로 바뀌어도 11MB 를 자동 다운로드하지 않는다.
   · activate: 구버전 버전별 캐시(undertale-boss-v13.9.x…)에 index.html 이 있으면
     네트워크 없이 안정 셸 캐시로 복사(마이그레이션). 셸 캐시가 확보된 경우에만 구버전 캐시 정리.
   · version.json: 가로채지 않는다 (항상 네트워크 · 앱이 no-store 로 확인).
   · index.html?dl=1 요청(수동 업데이트 다운로드)은 가로채지 않고 네트워크로 통과시킨다.
   · CACHE_VERSION 은 build.py 가 src/00-core.js 의 BUILD_TAG 로 자동 동기화한다.
   ===================================================================== */
const CACHE_VERSION = 'v13.9.10 · 2026-12-27';
const LEGACY_PREFIX = 'undertale-boss-';
const SHELL_CACHE = 'undertale-boss-shell';   // 안정 앱 셸 캐시 (버전과 무관하게 유지)
const META_CACHE = 'undertale-boss-meta';     // 작은 정적 자산
const APP_SHELL_URLS = ['./', './index.html'];
const PRECACHE_URLS = ['./manifest.json', './favicon.svg', './icon-180.png', './icon-192.png', './icon-512.png'];

function shellKeyUrl(rel) { try { return new URL(rel, self.location.href).href; } catch (_) { return rel; } }
function scopePath() { try { return new URL('./', self.location).pathname; } catch (_) { return '/'; } }
function indexPath() { try { return new URL('./index.html', self.location).pathname; } catch (_) { return '/index.html'; } }

/* ---------- install : 11MB index.html 은 받지 않는다 (작은 자산만) ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const meta = await caches.open(META_CACHE);
      await Promise.all(PRECACHE_URLS.map(async (u) => {
        try {
          const hit = await meta.match(u);
          if (hit) return;
          const r = await fetch(u, { cache: 'reload' });
          if (r && r.ok) await meta.put(u, r);
        } catch (_) { /* 작은 자산 하나 실패해도 설치 계속 */ }
      }));
    } catch (_) { }
    await self.skipWaiting();
  })());
});

/* ---------- activate : 구버전 버전별 캐시 → 안정 셸 캐시로 복사 후 정리 ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const shell = await caches.open(SHELL_CACHE);
      let keys = [];
      try { keys = await caches.keys(); } catch (_) { keys = []; }
      let has = !!(await shell.match(shellKeyUrl('./index.html')));
      if (!has) {
        for (const k of keys) {
          if (k === SHELL_CACHE || k === META_CACHE || k.indexOf(LEGACY_PREFIX) !== 0) continue;
          try {
            const c = await caches.open(k);
            const hit = (await c.match('./index.html')) || (await c.match('./'));
            if (hit) {
              let buf = null;
              try { buf = await hit.clone().arrayBuffer(); } catch (_) { buf = null; }
              if (buf && buf.byteLength > 1000) {
                const headers = { 'Content-Type': 'text/html; charset=utf-8' };
                for (const u of APP_SHELL_URLS) await shell.put(shellKeyUrl(u), new Response(buf, { status: 200, headers: headers }));
                has = true;
                break;
              }
            }
          } catch (_) { }
        }
      }
      /* 셸 캐시가 확보된 경우에만 구버전 버전별 캐시 정리 (실패/중단 시 절대 날리지 않는다) */
      if (has) {
        await Promise.all(keys
          .filter((k) => k !== SHELL_CACHE && k !== META_CACHE && k.indexOf(LEGACY_PREFIX) === 0)
          .map((k) => caches.delete(k).catch(() => { })));
      }
    } catch (_) { }
    try { await self.clients.claim(); } catch (_) { }
  })());
});

/* 페이지에서 대기 중 SW 즉시 활성화 요청 / 업데이트 완료 알림 */
self.addEventListener('message', (event) => {
  const d = event.data;
  if (d === 'SKIP_WAITING' || (d && d.type === 'SKIP_WAITING')) { try { self.skipWaiting(); } catch (_) { } }
});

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

/* ---------- 앱 셸 캐시 조회: 안정 셸 캐시 → 구버전 버전별 캐시 순 ---------- */
async function matchShell(req) {
  try {
    const shell = await caches.open(SHELL_CACHE);
    let hit =
      (await shell.match(req, { ignoreSearch: true })) ||
      (await shell.match(shellKeyUrl('./index.html'))) ||
      (await shell.match(shellKeyUrl('./')));
    if (hit) return hit;
  } catch (_) { }
  let keys = [];
  try { keys = await caches.keys(); } catch (_) { return null; }
  for (const k of keys) {
    if (k === SHELL_CACHE || k === META_CACHE || k.indexOf(LEGACY_PREFIX) !== 0) continue;
    try {
      const c = await caches.open(k);
      const hit =
        (await c.match(req, { ignoreSearch: true })) ||
        (await c.match('./index.html')) ||
        (await c.match('./'));
      if (hit) return hit;
    } catch (_) { }
  }
  return null;
}

/* ---------- 앱 셸을 안정 셸 캐시에 저장 ---------- */
async function storeShell(res) {
  try {
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 1000) return;
    const headers = { 'Content-Type': 'text/html; charset=utf-8' };
    const shell = await caches.open(SHELL_CACHE);
    for (const u of APP_SHELL_URLS) {
      try { await shell.put(shellKeyUrl(u), new Response(buf, { status: 200, headers: headers })); } catch (_) { }
    }
  } catch (_) { }
}

/* ---------- 앱 셸(내비게이션 / index.html) : 완전 Cache-First (백그라운드 갱신 없음) ---------- */
function appShell(event) {
  const req = event.request;
  event.respondWith((async () => {
    /* 1) 캐시본이 있으면 즉시 반환 — 네트워크를 기다리지도, 뒤에서 다시 받지도 않는다 */
    const hit = await matchShell(req);
    if (hit) return hit;
    /* 2) 캐시가 전혀 없는 첫 방문자만 네트워크에서 받아 저장 */
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) await storeShell(res.clone());
      return res;
    } catch (_) {
      const again = await matchShell(req);
      return again || offlinePage();
    }
  })());
}

/* ---------- 작은 정적 자산(manifest · favicon · 아이콘) : 캐시 우선 + 뒤에서 갱신 ---------- */
function metaAsset(event) {
  const req = event.request;
  event.respondWith((async () => {
    try {
      const meta = await caches.open(META_CACHE);
      const hit = await meta.match(req);
      if (hit) {
        event.waitUntil((async () => {
          try {
            const r = await fetch(req);
            if (r && r.ok) await meta.put(req, r.clone());
          } catch (_) { }
        })());
        return hit;
      }
      const r = await fetch(req);
      if (r && r.ok) { try { await meta.put(req, r.clone()); } catch (_) { } }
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

  /* version.json 은 가로채지 않는다 — 앱이 no-store 로 직접 확인 */
  if (url.pathname.slice(-13) === '/version.json' || url.pathname === '/version.json') return;

  const sp = scopePath(), ip = indexPath();
  const isAppShell =
    req.mode === 'navigate' ||
    url.pathname === sp ||
    url.pathname === ip;

  if (isAppShell) {
    /* 수동 업데이트 다운로드(index.html?dl=1 …) · no-store/reload 요청은 네트워크로 그대로 통과 */
    if (url.searchParams.has('dl') || req.cache === 'no-store' || req.cache === 'reload') return;
    appShell(event);
    return;
  }

  if (url.pathname === sp + 'sw.js' || url.pathname === sp + 'version.json') return;
  metaAsset(event);
});
