/**
 * G코드 사전 쪽(gcode-dictionary/)의 찾기 칸: 코드 표의 줄을 코드·이름·하는 일로 거른다(쪽 글은 빌드가 만든 정적 HTML — tools/gcode-page.mjs).
 * - 코드(줄의 코드 칸·다른 꼴 data-keys — G0·M3·G55 …)는 친 글로 시작하면 맞고, 두 글자부터는 코드 안에 들어 있어도 맞는다(83 → G83·CYCLE83).
 *   이름·하는 일(덧붙임 포함 — 언어 쪽은 그 언어 글)은 들어 있으면 맞는다. 로마자·숫자만 친 글은 두 글자부터(한 글자 「G」가 모든 줄에 걸리지 않게),
 *   한글·한자·가나가 든 글은 한 글자부터(「탭」·「홈」·「孔」처럼 한 글자 낱말). 대소문자는 가리지 않는다.
 * - 맞는 줄이 없는 갈래는 통째로 숨기고, 갈래가 모두 숨은 제어기도 숨긴다. 상태 칸(role=status)에 찾은 수를 쓴다.
 *   알림 글은 쪽에 숨겨 둔 글(빌드 번역기가 옮긴 그 언어 글)을 쓴다 — 사전(site/locales)을 받지 않는다.
 * - 쪽 안 링크(./#id·언어 쪽은 그 쪽 주소 + #id)는 지금 주소와 같은 쪽이면 #id만 남긴다(주소의 ?utm…·index.html이 달라 쪽을 다시 읽지 않게).
 */

interface CodeRow {
  /** 코드와 다른 꼴(NFKC·대문자) */
  keys: string[];
  /** 이름·하는 일(NFKC·작은 글자) */
  text: string;
}

/**
 * 줄이 찾는 글에 맞는가(빈 글은 모두). 찾는 글도 줄과 같이 NFKC로 맞춘다 — 중국어·일본어 입력기의 전각 글자(Ｇ０１·（)가
 * 반각과 같은 줄을 찾게(492차).
 */
export function rowMatches(row: CodeRow, query: string): boolean {
  const q = query.normalize('NFKC').trim();
  if (!q) return true;
  const up = q.toUpperCase();
  if (row.keys.some((k) => k.startsWith(up) || (q.length >= 2 && k.includes(up)))) return true;
  return (q.length >= 2 || !/^[\x00-\x7f]$/.test(q)) && row.text.includes(q.toLowerCase());
}

/** 찾기 칸을 켠다(쪽에 칸이 없으면 아무것도 하지 않는다). 쪽에 한 번 — 듣개는 쪽과 함께 간다 */
export function mountSearch(root: HTMLElement): void {
  const box = root.querySelector<HTMLElement>('#gc-search');
  const input = root.querySelector<HTMLInputElement>('#gc-q');
  const status = root.querySelector<HTMLElement>('#gc-count');
  if (!box || !input || !status) return;
  const found = root.querySelector('#gc-msg-found')?.textContent ?? '{0}';
  const none = root.querySelector('#gc-msg-none')?.textContent ?? '';
  const ctrls = [...root.querySelectorAll<HTMLElement>('.gc-ctrl')].map((ctrl) => ({
    ctrl,
    groups: [...ctrl.querySelectorAll<HTMLElement>('.gc-cat')].map((section) => ({
      section,
      rows: [...section.querySelectorAll<HTMLTableRowElement>('tbody tr')].map((tr) => ({
        tr,
        row: {
          keys: [tr.cells[0]?.textContent ?? '', ...(tr.dataset.keys ?? '').split(' ')].filter(Boolean).map((k) => k.normalize('NFKC').toUpperCase()),
          text: `${tr.cells[1]?.textContent ?? ''} ${tr.cells[2]?.textContent ?? ''}`.normalize('NFKC').toLowerCase(),
        },
      })),
    })),
  }));
  const run = (): void => {
    const q = input.value;
    let n = 0;
    for (const { ctrl, groups } of ctrls) {
      let inCtrl = 0;
      for (const { section, rows } of groups) {
        let shown = 0;
        for (const { tr, row } of rows) {
          const on = rowMatches(row, q);
          tr.hidden = !on;
          if (on) shown++;
        }
        section.hidden = !shown;
        inCtrl += shown;
      }
      ctrl.hidden = !inCtrl;
      n += inCtrl;
    }
    // 493차: 글이 같으면 다시 쓰지 않는다 — 다시 쓰면 글 마디가 갈려 화면 읽기 프로그램이 같은 결과 수·없음 글을 또 읽을 수 있다
    // (대소문자·뒤 빈칸만 바꾼 찾기, 없는 글에 한 글자 더 — 상태 칸은 role=status·aria-live=polite)
    const msg = !q.trim() ? '' : n ? found.replace('{0}', String(n)) : none;
    if (status.textContent !== msg) status.textContent = msg;
  };
  input.addEventListener('input', run);
  box.hidden = false;
}

/** 같은 쪽을 가리키는 쪽 안 링크를 #id만으로(지금 주소의 검색 글·index.html을 지킨다) */
export function localAnchors(root: ParentNode, here: Location | URL = location): void {
  const page = (u: { pathname: string }): string => u.pathname.replace(/index\.html$/, '');
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href*="#"]')) {
    const u = new URL(a.href);
    if (u.origin === here.origin && page(u) === page(here) && u.hash) a.setAttribute('href', u.hash);
  }
}
