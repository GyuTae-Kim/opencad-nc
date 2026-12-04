/**
 * 가상 목록: 줄이 수백만 개여도 보이는 줄만 DOM으로 만든다(NC 코드 보기·가공 목록).
 *
 * 브라우저는 요소 높이에 한계가 있어(Firefox 약 1,790만 화소) 줄 높이 × 줄 수가 maxPx를 넘으면
 * 스크롤 위치를 비율로 줄 번호에 잇는다(스크롤 막대 1화소 = 여러 줄). 계산은 listWindow·scrollTopForRow(순수 함수).
 */

/** 화면에 둘 줄 범위 [first, last)와 first 줄의 내용 안 y(화소), 내용 높이 */
export interface ListWindow {
  first: number;
  last: number;
  top: number;
  height: number;
}

export const LIST_MAX_PX = 8_000_000;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 내용 높이(화소) */
export function listHeight(count: number, rowH: number, maxPx = LIST_MAX_PX): number {
  return Math.min(Math.max(0, count) * rowH, maxPx);
}

/** 스크롤 위치 → 맨 위에 보이는 줄(소수) */
export function topRowAt(scrollTop: number, viewH: number, rowH: number, count: number, maxPx = LIST_MAX_PX): number {
  const height = listHeight(count, rowH, maxPx);
  const maxTop = Math.max(0, height - viewH);
  const span = Math.max(0, count - viewH / rowH);
  return maxTop > 0 ? (clamp(scrollTop, 0, maxTop) / maxTop) * span : 0;
}

/** 보이는 범위(앞뒤로 overscan 줄 더) */
export function listWindow(scrollTop: number, viewH: number, rowH: number, count: number, overscan = 8, maxPx = LIST_MAX_PX): ListWindow {
  const height = listHeight(count, rowH, maxPx);
  if (count <= 0 || rowH <= 0) return { first: 0, last: 0, top: 0, height };
  const maxTop = Math.max(0, height - viewH);
  const st = clamp(scrollTop, 0, maxTop);
  const topRow = topRowAt(st, viewH, rowH, count, maxPx);
  const first = Math.max(0, Math.floor(topRow) - overscan);
  const last = Math.min(count, Math.ceil(topRow + viewH / rowH) + overscan);
  // 줄 topRow가 화면 맨 위(st)에 오게: first 줄은 그보다 (topRow-first)줄 위
  const top = st - (topRow - first) * rowH;
  return { first, last, top, height };
}

/** 247차: 맨 위에 보이는 줄(소수)이 top이 되는 스크롤 위치(topRowAt의 거꾸로 — 높이가 바뀌어도 맨 위 줄을 지킬 때) */
export function scrollTopForTop(top: number, viewH: number, rowH: number, count: number, maxPx = LIST_MAX_PX): number {
  const maxTop = Math.max(0, listHeight(count, rowH, maxPx) - viewH);
  const span = Math.max(0, count - viewH / rowH);
  return span > 0 ? (clamp(top, 0, span) / span) * maxTop : 0;
}

/** 줄 row가 화면 가운데쯤 오는 스크롤 위치 */
export function scrollTopForRow(row: number, viewH: number, rowH: number, count: number, maxPx = LIST_MAX_PX): number {
  return scrollTopForTop(row + 0.5 - viewH / rowH / 2, viewH, rowH, count, maxPx);
}

/** 줄 row가 지금 화면 안에 다 보이는지 */
export function rowVisible(row: number, scrollTop: number, viewH: number, rowH: number, count: number, maxPx = LIST_MAX_PX): boolean {
  const top = topRowAt(scrollTop, viewH, rowH, count, maxPx);
  return row >= top - 1e-6 && row + 1 <= top + viewH / rowH + 1e-6;
}

// ───────────────────────── DOM ─────────────────────────

export interface VirtualListOptions {
  rowHeight: number;
  /** 줄 하나 채우기(요소는 다시 쓴다) */
  render: (row: number, el: HTMLElement) => void;
  onClick?: (row: number, ev: MouseEvent) => void;
  className?: string;
  /** 247차: 높이가 바뀌어도 보이던 채로 둘 줄(고른 줄·재생 줄 — 없으면 음수) */
  keep?: () => number;
}

export class VirtualList {
  readonly el: HTMLDivElement;
  private readonly inner: HTMLDivElement;
  private readonly rows: HTMLDivElement;
  private count = 0;
  private raf = 0;
  private pool: HTMLDivElement[] = [];
  private shown: { first: number; last: number } = { first: 0, last: 0 };
  /** 247차: 마지막으로 그린 때의 높이(모르면 0)·스크롤 위치·줄 수 — 높이만 바뀌었는지 render가 가른다 */
  private h = 0;
  private st = 0;
  private n = 0;

  constructor(private readonly opts: VirtualListOptions) {
    this.el = document.createElement('div');
    this.el.className = `vlist ${opts.className ?? ''}`;
    this.el.tabIndex = 0;
    this.inner = document.createElement('div');
    this.inner.className = 'vlist-inner';
    this.rows = document.createElement('div');
    this.rows.className = 'vlist-rows';
    // 338차(WCAG 1.3.1·4.1.2): 보이는 줄만 DOM이라 화면 낭독기가 몇 줄 가운데 몇째인지 몰랐다 — 줄 묶음은 목록, 줄은 항목에 전체 줄 수·자리(aria-setsize·posinset — render·setCount)
    this.rows.setAttribute('role', 'list');
    this.inner.append(this.rows);
    this.el.append(this.inner);
    this.el.addEventListener('scroll', () => this.schedule(), { passive: true });
    this.el.addEventListener('click', (ev) => {
      const r = (ev.target as HTMLElement).closest<HTMLElement>('.vlist-row');
      if (!r || !this.el.contains(r)) return;
      const row = Number(r.dataset.row);
      if (Number.isFinite(row)) this.opts.onClick?.(row, ev);
    });
    new ResizeObserver(() => this.schedule()).observe(this.el);
  }

  get rowCount(): number {
    return this.count;
  }

  setCount(n: number): void {
    this.count = Math.max(0, n | 0);
    this.inner.style.height = `${listHeight(this.count, this.opts.rowHeight)}px`;
    // 338차: 남는 줄 마디의 전체 수도 새 줄 수로(자리는 줄 번호 그대로라 같다)
    for (const r of this.pool) r.setAttribute('aria-setsize', String(this.count));
    this.render();
  }

  /** 보이는 줄을 다시 채운다(강조가 바뀌었을 때) */
  refresh(): void {
    this.render();
  }

  /**
   * 266차: 줄 높이를 바꾼다(입력 방식이 바뀔 때 — 코드 목록 손가락 24·마우스 18, panel.ts onPointer). 맨 위 줄을 지키고,
   * 지켜 둘 줄(keep)이 보였으면 새 높이에서도 보이게(247차 높이 바뀜 render와 같은 셈 — reveal). 내용 높이를 먼저 바꿔 굴림 자리가 잘리지 않게
   */
  setRowHeight(px: number): void {
    // 284차: 잰 글 줄 높이(lh — render)보다 낮게 두지 않는다
    px = Math.max(px, this.lh);
    const rh = this.opts.rowHeight;
    const h = this.el.clientHeight;
    const c = this.count;
    const st = this.el.scrollTop;
    const k = this.opts.keep?.() ?? -1;
    const kept = k >= 0 && rowVisible(k, st, h, rh, c);
    this.opts.rowHeight = px;
    for (const r of this.pool) r.style.height = `${px}px`;
    this.inner.style.height = `${listHeight(c, px)}px`;
    this.scrollTop = scrollTopForTop(topRowAt(st, h, rh, c), h, px, c);
    if (kept) this.reveal(k);
  }

  /** 줄이 보이게 스크롤한다(이미 보이면 그대로, center면 늘 가운데로) */
  reveal(row: number, center = false): void {
    if (row < 0 || row >= this.count) return;
    const viewH = this.el.clientHeight;
    if (!viewH) return;
    if (!center && rowVisible(row, this.el.scrollTop, viewH, this.opts.rowHeight, this.count)) return;
    this.el.scrollTop = scrollTopForRow(row, viewH, this.opts.rowHeight, this.count);
    this.render();
  }

  get scrollTop(): number {
    return this.el.scrollTop;
  }

  set scrollTop(v: number) {
    this.el.scrollTop = v;
    this.render();
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  /** 284차: 잰 글 줄 높이(0 = 아직 — 목록이 처음 보일 때 한 번, 못 재면 -1) */
  private lh = 0;

  private render(): void {
    const h = this.el.clientHeight;
    // 284차(브라우저 최소 글꼴 크기 — 크롬·파이어폭스 설정): 12px 글이 16~24px로 커지면 고정 줄 높이(마우스 18·손가락 24)가 줄 글 위아래를 잘랐다
    // (줄은 overflow hidden, 자리는 줄 번호 × 줄 높이). 처음 보일 때 높이를 주지 않은 줄 마디 하나로 글 줄을 재어, 크면 줄 높이를 그만큼(기본 글꼴 17.4 → 18 그대로)
    if (h && !this.lh) {
      const p = this.rows.appendChild(document.createElement('div'));
      p.className = 'vlist-row';
      p.textContent = '0';
      this.lh = Math.ceil(p.getBoundingClientRect().height) || -1;
      p.remove();
      if (this.lh > this.opts.rowHeight) return this.setRowHeight(this.opts.rowHeight);
    }
    const rh = this.opts.rowHeight;
    const c = this.count;
    // 247차: 높이만 바뀌었으면(휴대폰 돌림·시트 크기·화면 나누기 — 굴림 위치·줄 수 그대로) 맨 위 줄을 지킨다(전에는 위치 화소 그대로라 비율로 잇는 긴 목록은
    // 다른 줄을 가리켰다 — 400만 줄 600 → 300px면 약 67줄). 지켜 둘 줄(keep)이 앞 높이에서 보였으면 새 높이에서도 보이게(가운데로 — reveal 꼴).
    // 사용자가 굴렸거나 앱이 위치를 정한 그리기(reveal·scrollTop)·줄 수가 바뀐 그리기는 그대로
    if (h > 0 && this.h > 0 && h !== this.h && this.el.scrollTop === this.st && c === this.n) {
      const k = this.opts.keep?.() ?? -1;
      let to = scrollTopForTop(topRowAt(this.st, this.h, rh, c), h, rh, c);
      if (k >= 0 && rowVisible(k, this.st, this.h, rh, c) && !rowVisible(k, to, h, rh, c)) to = scrollTopForRow(k, h, rh, c);
      this.el.scrollTop = to;
    }
    this.h = h;
    this.n = c;
    const w = listWindow((this.st = this.el.scrollTop), h || 300, rh, c);
    this.rows.style.transform = `translateY(${w.top}px)`;
    // 269차: 창 안에 남는 줄은 그 마디를 옮기지도 다른 줄로 다시 쓰지도 않는다 — 나간 줄만 떼고 새 줄은 남은 줄 앞·뒤에 붙인다. 전에는 i번째 마디에 first + i 줄을 다시 써
    // 굴리면 고른 글(Selection)이 든 마디가 다른 줄이 되어 엉뚱한 줄이 복사됐다(뗀 줄의 고른 끝은 브라우저가 남은 줄 가장자리로 옮긴다)
    const kept = [...this.rows.children].filter((el) => {
      const r = Number((el as HTMLElement).dataset.row);
      return (r >= w.first && r < w.last) || void el.remove();
    }) as HTMLDivElement[];
    const k0 = kept.length ? Number(kept[0]!.dataset.row) : w.last;
    const free = this.pool.filter((el) => !el.parentElement);
    for (let row = w.first; row < w.last; row++) {
      let el: HTMLDivElement | undefined = kept[row - k0];
      if (!el) {
        el = free.pop();
        if (!el) {
          const r = document.createElement('div');
          r.className = 'vlist-row';
          r.setAttribute('role', 'listitem');
          r.style.height = `${this.opts.rowHeight}px`;
          this.pool.push((el = r));
        }
        el.dataset.row = String(row);
        el.setAttribute('aria-posinset', String(row + 1));
        el.setAttribute('aria-setsize', String(c));
        this.rows.insertBefore(el, row < k0 ? (kept[0] ?? null) : null);
      }
      this.opts.render(row, el);
    }
    this.shown = { first: w.first, last: w.last };
  }

  /** 지금 DOM에 있는 줄 범위 */
  get window(): { first: number; last: number } {
    return this.shown;
  }
}
