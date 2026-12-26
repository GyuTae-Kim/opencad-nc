/* OpenCAD NC 뷰어 서비스 워커 — 빌드가 만든다(tools/sw-plugin.mjs). 판 bf4039f64d8c */
'use strict';
const CACHE = 'opencad-nc-bf4039f64d8c';
const PRECACHE = ["apple-touch-icon.png","assets/affine-CehZ06-t.js","assets/arrays-WRjJUIgX.js","assets/camera-2JCueKPh.js","assets/comp-DxW2GP-Z.js","assets/comp-time-DdpXWh-O.js","assets/comp-ui-6Xv5yJNA.js","assets/compare-panel-BuHqU7G1.js","assets/compare-ui-BU3Fninp.js","assets/de-BozLmTEU.js","assets/demos-AOzbzLuC.js","assets/doc-late-ClL2l0D8.js","assets/edit-Bpzb3Byn.css","assets/edit-Xt6dLQlq.js","assets/edit-ui-Dc31pfJA.js","assets/en-DrfeHc2j.js","assets/encoding-CLvHAuLz.js","assets/export-data-CxnKBWV8.js","assets/feeds-ui-Bg2Fxxg6.js","assets/fixture-ui-ChY8LNkV.js","assets/folder-BdFeZwq5.js","assets/gcode-dictionary-C-_bEX5L.css","assets/gcode-dictionary-YJjOi-W_.js","assets/hole-ui-CUd1Mjma.js","assets/index-0FFYvYFj.js","assets/index-CpQhl9GH.js","assets/index-cSM6cNPr.css","assets/ja-DfhIUsle.js","assets/join-turn-ui-Bx7L7Ufe.js","assets/join-ui-24domODT.js","assets/join-words-CjO2ZE2L.js","assets/kit-Bu0PEwQW.js","assets/kit-ui-C43m9zkI.js","assets/math-Deh9fKpO.js","assets/measure-CRgRPaU5.js","assets/measure-tools-Dl9VHtMs.js","assets/mergegl-CU7W0ExP.js","assets/notices-UsBCIJPq.js","assets/number-ui-D6iIzCIR.js","assets/opencad-Ny1ViEQ9.js","assets/panel-BonJZtHH.js","assets/panel-info-BEEMdBM2.js","assets/parse.worker-Bu3gB5w4.js","assets/pickpreview-DrVSIY6X.js","assets/place-BtjWy1vU.js","assets/place-ui-D95G0jNT.js","assets/pointer-eGknAsqt.js","assets/port-BFk6YXWk.js","assets/port-ui-XTuMw8kS.js","assets/reach-ui-CslOUx2M.js","assets/replace-Dx9ahZX1.js","assets/restart-3S0-0ouc.js","assets/restart-ui-DToRsRSu.js","assets/sample-k58HlOsz.js","assets/set-sheet-C6EXWXTR.js","assets/shape-ui-CkVsrRzn.js","assets/shape.worker-BVC2pW_3.js","assets/share-file-Bw6nOezU.js","assets/sheet-CDAtArEu.css","assets/sheet-gBUfKn3L.js","assets/shortcuts-CeVjtMjl.js","assets/shortcuts-DbhsHb6a.css","assets/sim-PMr9Q4Us.js","assets/sim.worker-DvwNc7CH.js","assets/target-ui-C_NXzZHC.js","assets/tooldir-C7usVO0R.js","assets/turn-setup-BqN6g-EG.js","assets/turn-shape-CinKprK1.js","assets/unfold-DN7DrmQA.js","assets/unfold-ui-Bnt8vH0D.js","assets/unfold-words-Cgx3XlA8.js","assets/url-dialog-BaSuWua9.js","assets/viewcube-B8-NHXA4.js","assets/viewer-ui-1a0OQqpE.js","assets/wechat-wYAD_Im2.js","assets/zh-CN-BKiNmBBq.js","de/","de/manifest.webmanifest","en/","en/manifest.webmanifest","favicon.svg","gcode-dictionary/de/","gcode-dictionary/en/","gcode-dictionary/","gcode-dictionary/ja/","gcode-dictionary/zh-CN/","guide-sample-toolpath-720.webp","icon-192.png","icon-512.png","icon-maskable-512.png","./","ja/","ja/manifest.webmanifest","manifest.webmanifest","zh-CN/","zh-CN/manifest.webmanifest"];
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
