/* OpenCAD NC 뷰어 서비스 워커 — 빌드가 만든다(tools/sw-plugin.mjs). 판 3eaff357bde5 */
'use strict';
const CACHE = 'opencad-nc-3eaff357bde5';
const PRECACHE = ["apple-touch-icon.png","assets/affine-CP7gtQ6n.js","assets/bite-CgdWoFsu.js","assets/buy-ui-CmLjqNaZ.js","assets/camera-un_Fh35M.js","assets/check-ui-jP1TjfwY.js","assets/comp-CIrgJqNz.js","assets/comp-time-CZcFjcJf.js","assets/comp-ui-COD15kJ3.js","assets/compare-panel-FBHyHHiy.js","assets/compare-ui-hvfxaMAe.js","assets/cost-ui-BDma811s.js","assets/craft-ui-8i-RN3-y.js","assets/de-BNgBqSFA.js","assets/demos-AOzbzLuC.js","assets/doc-late-5-tolYJ5.js","assets/edit-Cdbb8iD5.js","assets/edit-DHHgIumc.css","assets/edit-ui-BZ84ftzx.js","assets/en-CkeDaEjp.js","assets/engine-CdUaqRIT.js","assets/export-data-BXDg9Zm4.js","assets/feeds-BC2p__Cr.js","assets/feeds-ui-BwiBkTlR.js","assets/finish-ui-DEXP7nVr.js","assets/fixture-BMd5Dj9N.js","assets/fixture-ui-CIEmOfqD.js","assets/folder-CFGDs3HR.js","assets/form-rows-xGghvEls.js","assets/gauge-ui-Ch6FUWtx.js","assets/gcode-dictionary-7smsQqdv.js","assets/gcode-dictionary-C-_bEX5L.css","assets/hole-ui-DfeRzNiS.js","assets/holes-CZvC0mLn.js","assets/index-B8Pnqy70.css","assets/index-BPAcLu2d.js","assets/index-CZYm9DfT.js","assets/ja-Cej5YPVP.js","assets/join-turn-ui-DdF0peF9.js","assets/join-ui-Dti5E6nd.js","assets/join-words-BqjOEOZG.js","assets/kit-D-gFjJEf.js","assets/kit-ui-D1CTDBZA.js","assets/math-Deh9fKpO.js","assets/measure-CygoJ5md.js","assets/measure-tools-CA29kIEJ.js","assets/mergegl-CRUW1mLI.js","assets/nc-write-zCPCrIzH.js","assets/notices-Bg3xajtu.js","assets/number-ui-DWrcKj7a.js","assets/opencad-Ny1ViEQ9.js","assets/panel-info-DHW_dISj.js","assets/panel-xS6u8IRs.js","assets/parse.worker-DmcEo3I5.js","assets/pickpreview-DrVSIY6X.js","assets/place-DTmmvhmN.js","assets/place-ui-hIzK-vWC.js","assets/pointer-eGknAsqt.js","assets/port-BFk6YXWk.js","assets/port-ui-BnO3q7uN.js","assets/power-ui-DGd0npeY.js","assets/queue-ui-D9tt-T3D.js","assets/reach-ui-Cu646UPT.js","assets/replace-Dx9ahZX1.js","assets/rest-ui-bhv_kpEG.js","assets/rest.worker-BdwjIYjJ.js","assets/restart-Bt_hYTa5.js","assets/restart-ui--I84m5_V.js","assets/sample-Duqkue7O.js","assets/seat-doc-CrobALh_.js","assets/seat-ui-CjskzQBT.js","assets/seats-vNN3mEMz.js","assets/set-sheet-DSUnYHaf.js","assets/shape-ui-Dz0UcWJr.js","assets/shape.worker-BC4qP9hn.js","assets/share-file-BmxD3gHm.js","assets/sheet-CMYPOWpv.js","assets/sheet-atqLeaXD.css","assets/shortcuts-BvbGzpWQ.js","assets/shortcuts-DbhsHb6a.css","assets/sim-Dx4UwLds.js","assets/sim.worker-Pgur-x_J.js","assets/solid.worker-AmyomsBx.js","assets/swap-ui-BrfriMka.js","assets/swept-dVCPQ42y.js","assets/target-ui-I7QlkDJJ.js","assets/tooldir-BgZ86GhX.js","assets/tour-ui-DhfxIWOk.js","assets/turn-setup-IYi9mM6w.js","assets/turn-shape-CinKprK1.js","assets/turn-solid-BS4bp9zs.js","assets/unfold-ui-BWhpQ8r_.js","assets/unfold-words-ClFvbTOf.js","assets/url-dialog-7Qz9hITO.js","assets/viewcube-B8-NHXA4.js","assets/viewer-ui-X1rJ-EJi.js","assets/wechat-wYAD_Im2.js","assets/words-DfD1NEgQ.js","assets/xlsx-Dksalbo0.js","assets/zh-CN-BIOxH4CL.js","assets/zip-BAJrmrYz.js","de/","de/manifest.webmanifest","en/","en/manifest.webmanifest","favicon.svg","gcode-dictionary/de/","gcode-dictionary/en/","gcode-dictionary/","gcode-dictionary/ja/","gcode-dictionary/zh-CN/","guide-sample-toolpath-720.webp","icon-192.png","icon-512.png","icon-maskable-512.png","./","ja/","ja/manifest.webmanifest","manifest.webmanifest","zh-CN/","zh-CN/manifest.webmanifest"];
const SCOPE = self.registration.scope;
/** 담아 둔 것 먼저 쓸 경로(미리 담을 목록) */
const PRECACHE_PATHS = new Set(PRECACHE.map((u) => new URL(u, SCOPE).pathname));
const RECENT_DB = "opencad-nc";
const RECENT_STORE = "recent";
const RECENT_MAX = 8;
const RECENT_MAX_SIZE = 62914560;

// 289차: 맡은 판이 있는 채 새 판이 거듭 오면(A가 맡고 B가 기다리는데 C — 기다리던 B는 버려진다) 판마다 캐시가 activate까지 쌓였다(열어 둔 탭·홈 화면 앱).
// 다 담은 뒤 opencad-nc- 캐시 가운데 이 판과 맡은 판(가장 먼저 만든 것 — 옛 탭이 쓴다)만 남긴다. 맡은 판이 넘겨받는 중이면 그 activate가 지우니 두고,
// 맡은 판이 없으면(처음 설치) 이 판만. 담기가 하나라도 실패하면 지우지 않는다(옛 판 그대로)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(new URL(u, SCOPE), { cache: 'reload' }))))
      .then(() => caches.keys())
      .then((keys) => {
        const on = self.registration.active;
        if (on && on.state !== 'activated') return;
        return Promise.all(keys.filter((k) => k.startsWith('opencad-nc-') && k !== CACHE).slice(on ? 1 : 0).map((k) => caches.delete(k)));
      }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('opencad-nc-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/** 최근 문서 저장소 열기(판 1: 저장소 하나, 열쇠를 밖에 둔다 — 목록 meta:<id>, 내용 data:<id>) — 앱 recent.ts와 같은 꼴 */
function openRecent() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(RECENT_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(RECENT_STORE)) req.result.createObjectStore(RECENT_STORE);
    };
    req.onerror = () => reject(req.error || new Error('IndexedDB'));
    req.onsuccess = () => resolve(req.result);
  });
}

function finished(t) {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = t.onabort = () => reject(t.error || new Error('IndexedDB'));
  });
}

/** 파일 이름(경로 조각 없이) */
const baseName = (f, i) => String((f && f.name) || 'shared-' + (i + 1) + '.nc').replace(/^.*[\\/]/, '');

/** 파일 하나를 최근 문서에 넣고(같은 이름·크기는 한 항목) 새것부터 RECENT_MAX개만 남긴다. 열쇠(id)를 돌려준다 */
async function putRecent(file) {
  const db = await openRecent();
  try {
    const name = baseName(file, 0);
    const id = name + ':' + file.size;
    const t = db.transaction(RECENT_STORE, 'readwrite');
    const s = t.objectStore(RECENT_STORE);
    s.put(file, 'data:' + id);
    s.put({ id, name, size: file.size, time: Date.now() }, 'meta:' + id);
    // 한도: 새로 넣은 것 말고 오래된 것부터(시각이 같으면 이름 차례로 뒤의 것) 지운다 — 앱 recent.ts의 overflowIds와 같은 꼴.
    // 334차: 이름 차례는 자연 순서(숫자는 수로)·언어를 준 비교(화면 언어를 모르는 워커는 앱의 DOM 없는 기본과 같은 한국어 꼴 — 전에는 기기 기본 지역)
    const all = s.getAll(IDBKeyRange.bound('meta:', 'meta:\uffff'));
    all.onsuccess = () => {
      const rest = (all.result || []).filter((e) => e && e.id !== id);
      const by = new Intl.Collator('ko', { numeric: true }).compare;
      rest.sort((a, b) => b.time - a.time || by(String(a.name), String(b.name)));
      for (const e of rest.slice(RECENT_MAX - 1)) {
        s.delete('meta:' + e.id);
        s.delete('data:' + e.id);
      }
    };
    await finished(t);
    return id;
  } finally {
    db.close();
  }
}

/** 여러 파일·큰 파일을 한 번 쓸 자리에 둔다(앱이 읽자마자 지운다). 열쇠를 돌려준다 */
async function putShare(files) {
  const db = await openRecent();
  try {
    const key = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const t = db.transaction(RECENT_STORE, 'readwrite');
    t.objectStore(RECENT_STORE).put({ time: Date.now(), files: files.map((f, i) => ({ name: baseName(f, i), data: f })) }, 'share:' + key);
    await finished(t);
    return key;
  } finally {
    db.close();
  }
}

/**
 * 공유 받기: 파일을 최근 문서(하나)나 한 번 쓸 자리(여럿·큰 파일)에 넣고 그 언어 페이지에서 연다(실패하면 까닭을 붙여 페이지로).
 * 545차: 크기로 거절하지 않는다(사용자 원칙 2026-11-02 — 고르기·끌어 놓기·연결 프로그램·넣은 화면·주소처럼). 전에는 모두 합쳐 512MB를 넘으면 too-big이었다.
 * 저장소가 담지 못하면(QuotaExceededError — 기기 저장 공간) too-big(「너무 커서 받지 못했습니다」), 그 밖의 실패는 store
 */
async function shareTarget(request) {
  const page = new URL('./', request.url);
  try {
    const form = await request.formData();
    const files = form.getAll('file').filter((f) => f && typeof f === 'object' && typeof f.size === 'number');
    if (!files.length) page.searchParams.set('share-error', 'no-file');
    else if (files.length === 1 && files[0].size > 0 && files[0].size <= RECENT_MAX_SIZE) page.searchParams.set('recent', await putRecent(files[0]));
    else page.searchParams.set('share', await putShare(files));
  } catch (e) {
    page.searchParams.set('share-error', e && e.name === 'QuotaExceededError' ? 'too-big' : 'store');
  }
  return Response.redirect(page.href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 앱 범위 밖(같은 출처의 다른 앱·파일 — GitHub Pages 프로젝트 사이트는 출처 하나를 함께 쓴다)은 손대지 않는다
  if (!url.href.startsWith(SCOPE)) return;
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(shareTarget(req));
    return;
  }
  if (req.method !== 'GET') return;
  // HTML: 네트워크 먼저(새 배포가 바로 보이게), 안 되면 담아 둔 것(주소 인자 없이 같은 경로, 그것도 없으면 앱 첫 페이지)
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    const key = new Request(url.origin + url.pathname);
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && PRECACHE_PATHS.has(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(key, copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(key)
            .then((hit) => hit || caches.match(new URL('./', SCOPE).href))
            .then((hit) => hit || Response.error()),
        ),
    );
    return;
  }
  // 미리 담을 목록(아이콘·앱 정보 등)과 내용 지문 이름의 빌드 결과(assets/)만: 담아 둔 것 먼저, 없으면 받아서 담는다.
  // 그 밖(?open=으로 받는 NC 파일 등)은 손대지 않는다 — 네트워크 그대로, 담지 않는다
  const rel = url.pathname.slice(new URL(SCOPE).pathname.length);
  if (!PRECACHE_PATHS.has(url.pathname) && !rel.startsWith('assets/')) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: url.pathname.endsWith('.webmanifest') }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
