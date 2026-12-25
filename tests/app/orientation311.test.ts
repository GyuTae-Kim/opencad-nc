// @vitest-environment jsdom
/**
 * 311차: 화면 방향 감사(WCAG 1.3.4 — 휠체어에 붙인 태블릿처럼 기기를 한 방향으로만 둘 수 있는 사람). 감사 표는 .runtime/r311/orientation.md 표 A1·A2.
 * - 고친 것: 휴대폰 가로 폭 760 이상(손가락 기기에 높이 500 미만 — 800×360·844×390·896×414·932×430)은 옆 패널인데 굴림 상자가 아니고 머리·재생 막대(재생 상태 두 줄이면 147px)·
 *   찾기 줄·아래 띠(고른 줄 네 줄 — 패널의 34%까지)가 줄지 않아, 한 이동씩 걸으면(← → — 재생 상태 + 고른 줄) 코드 목록이 0px였다. 세로는 아래 시트를 손잡이로 키울 수 있고
 *   폭 760 미만 가로는 186차 낮은 창 규칙이 시트째 굴리지만, 높이를 바꿀 길이 없는 옆 패널은 「세로로 돌리기」밖에 길이 없었다 — 186차 규칙의 조건을 app.ts PHONE_QUERY의
 *   둘째 갈래(손가락·낮은 창)로 넓혀 옆 패널도 패널째 굴리고 몸통은 96px에서 멈춘다. 굴림 상자는 x도 굴림이라 손잡이 바깥 반(left −4px)을 잘라 손잡이는 패널 안쪽 끝(left 0 — 시트는 이미 0).
 * - 소스 글: 매니페스트·HTML·코드에 화면 방향 잠금·방향 미디어 조건이 없고(265차 O1~O4 위에), 높이 조건 미디어 덩이는 표 둘뿐 — 숨기는 것은 휴대폰 막대의 글·넓은 전용 단추·문서 없는 막대.
 * - 크기 표(CSS 손셈 — jsdom은 배치를 못 함, 186차 view-tools 꼴을 덩이 조건 셈으로): 창 여덟(휴대폰 세로 1·가로 5·태블릿 2) × 탭 둘 × 상태 넷에서 굴려 볼 수 있는 몸통이 48px
 *   (손가락 코드 줄 둘) 이상 — 시트는 손잡이로 키울 수 있어 가장 큰 크기(85%)로, 옆 패널은 그 높이 그대로. 상태 줄 수는 아래 실제 앱이 한 이동 걷기 뒤 만든 줄 수.
 * - 실제 앱(jsdom): 휴대폰 세로 → 가로 → 세로, 태블릿 세로 → 가로, 휴대폰 가로 800×360으로 돌려도(matchMedia change·resize·orientationchange) 패널·고른 탭·코드 목록·
 *   재생 칸·아래 띠가 숨지 않고, 그 꼴 CSS가 숨기는 막대 단추의 일(투영·그리기·격자·뷰 큐브·좌표축·소재 깎기·PNG 저장)은 그 꼴에서 보이는 단추·메뉴에 있다.
 * 어긴 것은 목록 전체를 메시지로. 기다림은 마감 시간 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 창 듣개·스텁·창 크기는 시험 끝에 되돌린다(18·19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    groups(): unknown[] {
      return [];
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 이 파일은 깎기를 켜지 않지만 메뉴의 「소재 깎기」 낱말을 읽는다 — 새 시험 파일은 맨 위에 둔다
useSimTimers();

const ROOT = join(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`, ext) : ext.test(n) ? [`${dir}/${n}`] : []));

/** 186차 낮은 창 조건(좁고 낮은 창 — 아래 시트)과 311차에 더한 둘째 갈래(손가락 낮은 창 — 휴대폰 가로 옆 패널) */
const LOW186 = '(max-width: 759.98px) and (max-height: 499.98px)';
const LOW311 = `${LOW186}, (pointer: coarse) and (max-height: 499.98px)`;
/** 휴대폰 막대(app.ts PHONE_QUERY와 같은 조건 — 세로·가로 모두 참) */
const PHONE_BAR = '(max-width: 759.98px), (pointer: coarse) and (max-height: 499.98px)';

// ───────────────────────── CSS 글(덩이 차례 그대로) ─────────────────────────

interface Rule {
  readonly file: string;
  readonly media: string;
  readonly sels: readonly string[];
  readonly d: Readonly<Record<string, string>>;
}
const decl = (b: string): Record<string, string> =>
  Object.fromEntries(b.split(';').map((x) => x.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
/** 주석을 뺀 CSS의 규칙(맨 바깥과 @media 덩이 안 — 글 차례 그대로, 덩이는 조건 글과 함께) */
function rulesOf(file: string, css: string): Rule[] {
  const raw = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const push = (media: string, sel: string, body: string): void => void out.push({ file, media, sels: sel.split(',').map((s) => s.trim()), d: decl(body) });
  for (const m of raw.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) push(m[1].trim(), r[1]!, r[2]!);
    else push('', m[3]!, m[4]!);
  }
  return out;
}

interface Win {
  readonly name: string;
  readonly vw: number;
  readonly vh: number;
  readonly touch: boolean;
  /** 보기 도구 막대 줄 수(휴대폰 막대 한 줄, 태블릿 넓은 막대는 글 이름이 있어 두 줄로 어림) */
  readonly bars: number;
  /** 패널 재생 막대 줄 수(단추 여섯·속도·시간 — 폭 380 옆 패널·390 시트는 두 줄, 740 시트는 한 줄) */
  readonly rows: number;
}
/** 미디어 조건(쉼표 = 또는, and = 그리고, 앞 「not all and」 = 아님): 폭·높이·pointer만 셈, 그 밖(display-mode·prefers-*·forced-colors·print)은 거짓 */
function mq(media: string, w: { vw: number; vh: number; touch: boolean }): boolean {
  if (!media) return true;
  return media.split(',').some((part) => {
    const neg = /^not all and /.test(part.trim());
    const ok = part
      .trim()
      .replace(/^not all and /, '')
      .split(/\s+and\s+/)
      .every((c) => {
        const m = /^\(([a-z-]+):\s*([^)]+)\)$/.exec(c.trim());
        if (!m) return false;
        const v = m[2]!.trim();
        if (m[1] === 'max-width') return w.vw <= parseFloat(v);
        if (m[1] === 'min-width') return w.vw >= parseFloat(v);
        if (m[1] === 'max-height') return w.vh <= parseFloat(v);
        if (m[1] === 'min-height') return w.vh >= parseFloat(v);
        if (m[1] === 'pointer') return (v === 'coarse') === w.touch;
        return false;
      });
    return neg ? !ok : ok;
  });
}
/** 그 창에서 그 선택자(고르개 목록에 그 글 그대로)가 받는 선언(글 차례대로 겹침) */
const style = (rules: readonly Rule[], sel: string, w: Win): Record<string, string> =>
  Object.assign({}, ...rules.filter((r) => r.sels.includes(sel) && mq(r.media, w)).map((r) => r.d));

const STYLES = 'src/app/styles.css';
/** 재생 상태 줄 수(「이동 · 모달 G」 / 「끝점」 — pre-line)와 한 이동 걷기 뒤 아래 띠 줄 수(줄 글·이동·모달·끝점) — 아래 실제 앱 시험이 센다 */
const STATE_LINES = 2;
const FOOT_LINES = 4;
/** 위치 막대(input range)의 Chrome 기본 높이 어림 — CSS에 없음(186차 값) */
const RANGE = 16;
/** 닿는다고 볼 몸통 높이(186차 — 손가락 코드 줄 24 두 줄) */
const SEEN_MIN = 48;

const WINS: readonly Win[] = [
  { name: '휴대폰 세로 390×844', vw: 390, vh: 844, touch: true, bars: 1, rows: 2 },
  { name: '휴대폰 가로 740×360', vw: 740, vh: 360, touch: true, bars: 1, rows: 1 },
  { name: '휴대폰 가로 800×360', vw: 800, vh: 360, touch: true, bars: 1, rows: 2 },
  { name: '휴대폰 가로 844×390', vw: 844, vh: 390, touch: true, bars: 1, rows: 2 },
  { name: '휴대폰 가로 896×414', vw: 896, vh: 414, touch: true, bars: 1, rows: 2 },
  { name: '휴대폰 가로 932×430', vw: 932, vh: 430, touch: true, bars: 1, rows: 2 },
  { name: '태블릿 세로 768×1024', vw: 768, vh: 1024, touch: true, bars: 2, rows: 2 },
  { name: '태블릿 가로 1024×768', vw: 1024, vh: 768, touch: true, bars: 2, rows: 2 },
];
const STATES = [
  { name: '기본', state: 0, foot: 0 },
  { name: '재생 상태', state: STATE_LINES, foot: 0 },
  { name: '고른 줄', state: 0, foot: FOOT_LINES },
  { name: '한 이동 걷기', state: STATE_LINES, foot: FOOT_LINES },
] as const;

const px = (v: string | undefined): number => parseFloat(v ?? '0') || 0;
const vert = (pad: string | undefined): number => {
  const t = (pad ?? '0').split(/\s+/).map(px);
  return t[0]! + (t[2] ?? t[0]!);
};
/** 높이: height, 없으면 min-height(284차 — 글에 맞춰 느는 칸의 기본 높이) */
const hh = (r: Record<string, string>): number => px(r.height ?? r['min-height']);

/** 창 w·시트 몫 frac(옆 패널이면 쓰지 않음)·탭·상태에서 굴려 볼 수 있는 몸통 글 높이와 3D 보기 높이(186차 view-tools 손셈에 아래 띠를 더함) */
function lay(rules: readonly Rule[], w: Win, frac: number, tab: 'code' | 'info', st: { state: number; foot: number }) {
  const s = (sel: string): Record<string, string> => style(rules, sel, w);
  const bar = vert(s('.toolbar').padding) + px(s('.toolbar')['border-bottom']) + w.bars * hh(s('.tbtn')) + (w.bars - 1) * px(s('.toolbar').gap);
  const ws = w.vh - px(s('.titlebar').height) - bar - hh(s('.statusbar')) - px(s('.statusbar')['border-top']);
  const sheet = s('.workspace')['flex-direction'] === 'column';
  const panelH = sheet ? frac * ws : ws;
  const head = px(s('.panel-head')['padding-top']) + Math.max(hh(s('.panel-tab')), px(s('.icon-btn').height)) + px(s('.panel-head')['border-bottom']);
  const ps = s('.play-state');
  const lines = st.state ? px(s('.play').gap) + px(ps['margin-top']) + st.state * px(ps['font-size']) * Number(ps['line-height']) : 0;
  const strip =
    vert(s('.play').padding) + px(s('.play')['border-bottom']) + w.rows * hh(s('.btn.small')) + (w.rows - 1) * px(s('.play-row').gap) + px(s('.play').gap) + RANGE + px(s(".play input[type='range']").margin) + lines;
  const f = s('.panel-foot');
  const foot = st.foot ? Math.min(vert(f.padding) + px(f['border-top']) + st.foot * px(f['font-size']) * Number(f['line-height']), (px(f['max-height']) / 100) * panelH) : 0;
  const chrome = tab === 'code' ? vert(s('.code-search').padding) + hh(s('.code-search input')) + px(s('.code-search')['border-bottom']) : vert(s('.panel-body').padding);
  const scrolls = s('.panel')['overflow-y'] === 'auto';
  const room = panelH - head - strip - foot;
  const box = Math.max(px(s('.panel-body')['min-height']), room);
  // 패널이 굴림 상자면 몸통 칸 어느 자리든 패널 높이만큼 굴려 보이고, 아니면 패널 아래 끝(작업 영역이 자름)까지만
  const seen = scrolls ? Math.min(box - chrome, panelH) : Math.max(0, room - chrome);
  return { seen, view: ws - (sheet ? panelH : 0), ws, sheet, scrolls };
}

/** 창마다 닿지 않는 몸통(시트는 손잡이로 키울 수 있어 46%·85% 가운데 큰 쪽)·작은 3D 보기·손잡이를 자르는 굴림 상자, 그리고 표 줄 */
function audit(rules: readonly Rule[]): { bad: string[]; rows: string[] } {
  const bad: string[] = [];
  const rows: string[] = [];
  for (const w of WINS) {
    const at = (frac: number, tab: 'code' | 'info', st: (typeof STATES)[number]) => lay(rules, w, frac, tab, st);
    const base = at(0.46, 'code', STATES[0]);
    const fracs = base.sheet ? [0.46, 0.85] : [1];
    const cells: string[] = [];
    for (const tab of ['code', 'info'] as const)
      cells.push(
        `${tab === 'code' ? '코드' : '정보'} ${STATES.map((st) => {
          const now = at(fracs[0]!, tab, st);
          const best = Math.max(...fracs.map((fr) => at(fr, tab, st).seen));
          if (best < SEEN_MIN) bad.push(`${w.name} ${base.sheet ? '시트(85%까지 키워도)' : '옆 패널'} ${tab === 'code' ? '코드 목록' : '정보 탭'} ${st.name}: ${Math.round(best)}px < ${SEEN_MIN}`);
          return `${Math.round(now.seen)}${best > now.seen + 0.5 ? `(키우면 ${Math.round(best)})` : ''}`;
        }).join('/')}`,
      );
    if (base.view < 96) bad.push(`${w.name}: 기본 크기에서 3D 보기 ${Math.round(base.view)}px < 96`);
    // 굴림 상자(overflow-y auto)는 x도 굴림이라 패널 밖으로 나간 손잡이 몫을 자른다 — 옆 패널 손잡이는 안쪽에(left ≥ 0)
    if (!base.sheet && base.scrolls && px(style(rules, '.panel-grip', w).left) < 0) bad.push(`${w.name}: 굴리는 옆 패널이 손잡이 바깥(left ${style(rules, '.panel-grip', w).left})을 자름`);
    rows.push(`${w.name} ${base.sheet ? '시트 46%' : '옆 패널'}${base.scrolls ? '(굴림)' : ''} · 작업 영역 ${Math.round(base.ws)} · 3D 보기 ${Math.round(base.view)} · ${cells.join(' · ')}`);
  }
  return { bad, rows };
}

describe('311차 소스 글 — 방향 잠금 0·방향 미디어 조건 0·높이 조건 덩이 표', () => {
  it('매니페스트·HTML·코드에 화면 방향 잠금·방향 사건이 없고, CSS·코드의 미디어 조건에 orientation·aspect-ratio가 없으며, 높이 조건 덩이는 표 둘(숨김은 휴대폰 막대의 글·넓은 전용 단추·문서 없는 막대뿐)', () => {
    const bad: string[] = [];
    const manifest = JSON.parse(read('site/manifest.webmanifest')) as Record<string, unknown>;
    if ('orientation' in manifest) bad.push(`site/manifest.webmanifest: orientation ${String(manifest.orientation)}`);
    if (/orientation/i.test(read('index.html'))) bad.push('index.html: orientation');
    for (const f of files('src', /\.ts$/)) {
      const t = read(f);
      for (const re of [/screen\.orientation/, /orientation\.lock/, /lockOrientation/, /orientationchange/, /\((?:min-|max-)?(?:orientation|aspect-ratio)\s*:/]) if (re.test(t)) bad.push(`${f}: ${re.source}`);
    }
    // 휴대폰 판정은 JS·CSS 모두 「폭 760 미만 또는 손가락 기기의 낮은 창」 — 세로·가로 같은 꼴(돌려도 막대가 바뀌지 않음)
    if (!read('src/app/app.ts').includes('const PHONE_QUERY = `${NARROW_QUERY}, (pointer: coarse) and (max-height: 499.98px)`')) bad.push('app.ts PHONE_QUERY가 바뀜(표 다시 볼 것)');
    /** 높이 조건 덩이와 판정 — 새 덩이는 판정과 함께 더해야 통과 */
    const HEIGHT_MEDIA: Readonly<Record<string, string>> = {
      [PHONE_BAR]: '휴대폰 막대(세로·가로 같은 꼴): 숨김은 막대 글·넓은 전용 단추(「보기 설정」 메뉴가 같은 일)·문서 없는 막대(쓸 수 없는 단추뿐)',
      [LOW311]: '낮은 창(186차 좁은 시트 + 311차 휴대폰 가로 옆 패널): 숨김 0 — 패널째 굴림·몸통 96px·손잡이 안쪽',
      '(min-width: 480px) and (max-height: 499.98px)': '휴대폰 가로 재생 띠(560차): 숨김 0 — 시각·줄·상태 한 줄, 시간 막대를 단추 옆으로(3D 보기를 덜 덮음). 561차: 띠가 뜬 동안 그림 칸은 띠 위까지',
      '(min-width: 760px) and (pointer: coarse) and (max-height: 499.98px)': '휴대폰 가로 옆 패널의 코드 탭 아래 띠(569차): 숨김 0 — 줄어든 띠에서 굴리고, 이동 상태 두 줄을 한 줄로 이음',
      '(min-width: 760px) and (min-height: 660px)': '넓고 낮지 않은 창(575차): 숨김 0 — 견주기 탭의 오가기 줄을 붙임(휴대폰 시트·낮은 창에서는 제자리 — 목록을 다 덮는다)',
      '(max-width: 759.98px), (max-height: 499.98px)': '줄을 고치는 동안(615차): 재생 막대를 접음 — 고치기 단추를 다시 누르면 돌아오고, 도구 막대의 재생 단추와 3D 보기 아래 띠는 그대로',
      '(max-width: 759.98px) and (min-height: 500px)': '휴대폰 세로 기본 시트(560차): 숨김 0 — 작업 영역이 낮으면 300px까지(60% 안)',
    };
    // 569차: 독일어 재생 단추 줄의 첫 단추 「Anfang」의 글(그림은 그대로, 이름은 title 「Zum Anfang」)
    const MAY_HIDE = ['.panel:has(.code-edit:not([hidden])) .play', '.tbtn .lbl', '.toolbar .wide-only', '#app.no-doc .toolbar', '.play-row:lang(de) > .btn.small:first-child > span'];
    const seen = new Set<string>();
    for (const f of files('src', /\.css$/))
      for (const r of rulesOf(f, read(f))) {
        if (/orientation|aspect-ratio/.test(r.media)) bad.push(`${f}: @media ${r.media}`);
        if (!/height/.test(r.media) || /print/.test(r.media)) continue;
        if (!seen.has(r.media) && !(r.media in HEIGHT_MEDIA)) bad.push(`${f}: 표에 없는 높이 조건 덩이 @media ${r.media}`);
        seen.add(r.media);
        if (/display:\s*none|visibility:\s*hidden/.test(`display: ${r.d.display ?? ''}; visibility: ${r.d.visibility ?? ''}`))
          for (const sel of r.sels) if (!MAY_HIDE.includes(sel)) bad.push(`${f}: @media ${r.media} — ${sel} 숨김(다른 길 표에 없음)`);
      }
    for (const k of Object.keys(HEIGHT_MEDIA)) if (!seen.has(k)) bad.push(`표의 높이 조건 덩이가 없음: @media ${k}`);
    expect(bad, `방향 소스 글 어김 ${bad.length}`).toEqual([]);
  });
});

describe('560차 휴대폰 세로 — 한 이동씩 가도 코드 줄이 보인다, 휴대폰 가로 — 재생 띠는 두 줄', () => {
  const rules = rulesOf(STYLES, read(STYLES));
  /** 조건 글이 같은 덩이들에서 그 선택자 칸의 마지막 값 */
  const val = (media: string, sel: string, prop: string): string | undefined => rules.filter((r) => r.media === media && r.sels.includes(sel) && r.d[prop] !== undefined).at(-1)?.d[prop];
  const PHONE = '(max-width: 759.98px)';

  it('고른 줄 띠가 먼저 줄고 찾기 줄·코드 세 줄은 남으며, 모자라면 시트째 굴린다 — 390×844·412×780·390×664에서 코드가 둘 넘게(고치기 전 2~7px)', () => {
    expect([val(PHONE, '.panel', 'overflow-y'), val(PHONE, '.panel-foot', 'flex'), val(PHONE, '.panel-foot', 'min-height')]).toEqual(['auto', '0 1 auto', '42px']);
    expect(val(PHONE_BAR, '.panel-body.code', 'min-height')).toBe('121px');
    // 시트를 굴려도 손잡이는 맨 위에(자리는 높이만큼 당겨 차지하지 않음)
    expect(['position', 'flex', 'margin-bottom'].map((k) => val(PHONE, '.panel-grip', k))).toEqual(['sticky', 'none', '-14px']);
    expect(val(`${PHONE} and (min-height: 500px)`, '.panel', 'height')).toBe('var(--sheet-h, max(46%, min(300px, 60%)))');
    // 실제 브라우저로 잰 칸(손가락): 시트 테두리 1 · 머리 47 · 재생 막대와 두 줄 상태 129 · 찾기 줄 47 · 코드 줄 24. 작업 영역 = 창 − 위 막대 91 − 상태 막대 26
    const lines = (vh: number): number => {
      const area = vh - 91 - 26;
      return Math.min(121 - 47, Math.max(area * 0.46, Math.min(300, area * 0.6)) - 1 - 47 - 129 - 47) / 24;
    };
    for (const vh of [844, 780, 664]) expect(lines(vh), `높이 ${vh}`).toBeGreaterThan(2);
  });

  it('569차: 코드 탭의 이동 상태(이송·주축 줄과 공구·보정 줄)가 굴리지 않고 다 보인다 — 390×664는 두 줄, 844×390은 이은 한 줄(고치기 전 둘 다 첫 줄만)', () => {
    const px = (v: string | undefined): number[] => (v ?? '').split(' ').map((s) => parseFloat(s));
    // 띠 = 테두리 1 + 위아래 여백 + 글 줄(12px × 1.5)
    const rows = (media: string, sel: string): number => {
      const [top = 0, bottom = top] = px(val(media, sel, 'padding-block'));
      return (px(val(media, sel, 'min-height'))[0]! - 1 - top - bottom) / 18;
    };
    expect(rows(PHONE, '.panel-foot')).toBe(2);
    // 390×664: 시트 300 = 테두리 1 + 머리 47 + 재생 칸 89 + 찾기 줄·코드 세 줄 121 + 띠
    expect(1 + 47 + 89 + 121 + px(val(PHONE, '.panel-foot', 'min-height'))[0]!).toBeLessThanOrEqual(300);
    // 844×390 옆 패널 273 = 머리 37 + 재생 칸 89 + 121 + 띠
    const SIDE = '(min-width: 760px) and (pointer: coarse) and (max-height: 499.98px)';
    const foot = '.panel-body.code + .panel-foot';
    expect([val(SIDE, foot, 'flex'), rows(SIDE, foot), val(SIDE, `${foot} .state`, 'display'), val(SIDE, `${foot} .state + .state::before`, 'content')]).toEqual(['0 1 auto', 1, 'inline', "' · '"]);
    expect(37 + 89 + 121 + px(val(SIDE, foot, 'min-height'))[0]!).toBeLessThanOrEqual(273);
    // 재생 단추 일곱이 한 줄이어야 재생 칸이 89(두 줄이면 107 — 고치기 전 독일어·일본어·중국어). 폭 = 안쪽 363, 잰 글 단추 폭에서 옆 여백 16 → 10
    expect([val(PHONE_BAR, '.play-row > .btn.small:not(.icon-only)', 'padding-inline'), val(PHONE_BAR, '.play-row:lang(de) > .btn.small:first-child > span', 'display')]).toEqual(['5px', 'none']);
  });

  it('570차: 이은 한 줄은 낱말 사이를 좁히고 일본어·중국어는 라틴 글꼴을 먼저 쓴다 — 칸 367px에 잰 글 폭 독일어 349·일본어·중국어 339(고치기 전 칸 359에 386·411·400이라 끝의 G17이 잘림)', () => {
    const SIDE = '(min-width: 760px) and (pointer: coarse) and (max-height: 499.98px)';
    const foot = '.panel-body.code + .panel-foot';
    expect([val(SIDE, foot, 'padding-inline'), val(SIDE, `${foot} .state`, 'word-spacing'), val(SIDE, `${foot} .state`, 'letter-spacing')]).toEqual(['6px', '-1.5px', '-0.01em']);
    expect(rules.find((r) => r.media === SIDE && r.sels.join(', ') === `${foot} .state:is(:lang(ja), :lang(zh))`)?.d['font-family']).toBe('Helvetica, Roboto, Arial, var(--font)');
  });

  it('571차: 코드 탭의 아래 띠는 목록보다 먼저 줄고, 이동 상태 다음 줄(고른 줄)은 5px 내려 둔다 — 고치기 전에는 줄어든 띠 끝에 그 줄 글자의 윗부분만 걸쳐 보였다(가로 26, 세로는 짧은 프로그램에서 44~58에 상태 두 줄 40)', () => {
    expect(val(PHONE_BAR, '.panel-body.code + .panel-foot .state + :not(.state)', 'margin-top')).toBe('5px');
    expect(val(PHONE_BAR, '.panel-body.code + .panel-foot', 'flex-shrink')).toBe('100');
  });

  it('낮은 창의 재생 띠(판재 따라가기 띠는 빼고)는 시각·줄·상태 한 줄 + 단추와 시간 막대 한 줄(고치기 전 네 줄 118px — 844×390 3D 보기 274px의 아래 절반 가까이)', () => {
    const SIDE = '(min-width: 480px) and (max-height: 499.98px)';
    const strip = '.play-strip:not(.sim-steps)';
    expect([val(SIDE, strip, 'flex-flow'), val(SIDE, `${strip} .ps-info`, 'flex'), val(SIDE, `${strip} .ps-info`, 'flex-wrap'), val(SIDE, `${strip} input[type='range']`, 'flex')]).toEqual(['row wrap', '1 1 100%', 'nowrap', '1 1 0']);
    // 561차: 전체 보기는 그림 칸(코어 .v3d — inset: 0을 직접 적음)에 맞추므로 띠가 떠 있는 동안 칸을 띠 위까지로(띠 74·102px + 아래 10px) — 전에는 844×390 예제 경로 아래쪽 74px이 띠 밑
    expect([val(SIDE, '.view:has(> .play-strip:not(.sim-steps):not([hidden])) > .v3d', 'bottom'), val(SIDE, '.view:has(> .sim-steps:not([hidden])) > .v3d', 'bottom')]).toEqual(['84px !important', undefined]);
    // 562차: 그 밖의 폭도(재생 띠 118px·따라가기 띠 102px + 아래 10px) — 전에는 세로로 긴 경로(선반)의 아래 100px쯤이 390×844와 1280 폭에서 띠 밑. 낮은 창 규칙은 따라가기 띠를 덮지 않는다
    expect([val('', '.view:has(> .play-strip:not([hidden])) > .v3d', 'bottom'), val('', '.view:has(> .sim-steps:not([hidden])) > .v3d', 'bottom')]).toEqual(['128px !important', '112px !important']);
    // 564차: 측정 띠도(좁은 화면·터치에서만 보임 — 안내 52px + 아래 10px + 틈) — 전에는 844×390에서 전체 보기로 맞춘 선반 경로의 아래 52px이 띠 밑이라 누를 수 없었다. 재생 띠가 함께면 뒤에 적힌 재생 띠 규칙이 이긴다
    const at = (s: string): number => rules.findIndex((r) => r.sels.includes(s) && r.d.bottom !== undefined);
    expect(val('(max-width: 759.98px), (pointer: coarse)', '.view:has(> .measure-bar:not([hidden])) > .v3d', 'bottom')).toBe('70px !important');
    expect(at('.view:has(> .measure-bar:not([hidden])) > .v3d')).toBeLessThan(at('.view:has(> .play-strip:not([hidden])) > .v3d'));
  });
});

describe('561차 넓은 창 도구 막대 — 두 줄이 되던 폭에서는 켜고 끄는 보기 단추 셋(격자·뷰 큐브·좌표축)의 글만 접는다', () => {
  it('독일어 1400 미만·영어와 일본어 1250 미만·그 밖 1110 미만(고치기 전 1280 폭 독일어가 두 줄 — 글 폭 1388px), 휴대폰 막대(760 미만)는 이미 모든 글을 접음', () => {
    const rules = rulesOf(STYLES, read(STYLES)).filter((r) => r.d.display === 'none' && r.sels.some((s) => s.includes('.tgl .lbl')));
    expect(rules.map((r) => [r.media, r.sels.join(', ')])).toEqual([
      ['(max-width: 1399.98px)', '.toolbar:lang(de) > .tgl .lbl'],
      ['(max-width: 1249.98px)', '.toolbar:is(:lang(en), :lang(ja)) > .tgl .lbl'],
      ['(max-width: 1109.98px)', '.toolbar > .tgl .lbl'],
    ]);
  });

  it('563차: 독일어 1090 미만은 휴대폰에서 없어지는 두 단추(원근·PNG 저장)의 글도 접는다(고치기 전 1024 폭 독일어가 두 줄 — 1088px 필요). 접힌 단추의 이름은 aria-label에', () => {
    const rules = rulesOf(STYLES, read(STYLES)).filter((r) => r.d.display === 'none' && r.sels.some((s) => s.startsWith('.toolbar:lang(') && s.includes('.wide-only')));
    expect(rules.map((r) => [r.media, r.sels.join(', ')])).toEqual([
      ['(max-width: 1089.98px)', '.toolbar:lang(de) > .wide-only .lbl'],
      ['(min-width: 760px) and (max-width: 879.98px)', '.toolbar:lang(de) > .tb-sep, .toolbar:lang(zh) > .wide-only .lbl'],
    ]);
  });

  it('564차: 760~999 폭도 한 줄 — 안쪽 여백은 모든 언어, 글·세로줄은 언어마다 모자란 폭부터(고치기 전 영어는 이 폭 모두, 한국어는 940 아래에서 두 줄 75px — 실제 브라우저로 잼, 834 미만 독일어만 남음)', () => {
    const rules = rulesOf(STYLES, read(STYLES)).filter((r) => r.media.startsWith('(min-width: 760px) and (max-width: ') && r.sels.some((s) => s.startsWith('.toolbar')));
    expect(rules.map((r) => [r.media.slice(35), r.sels.join(', '), r.d.display ?? r.d['padding-inline']])).toEqual([
      ['999.98px)', '.toolbar .tbtn', '5px'],
      ['999.98px)', '.toolbar:is(:lang(en), :lang(ja)) > .wide-only .lbl', 'none'],
      ['879.98px)', '.toolbar:lang(de) > .tb-sep, .toolbar:lang(zh) > .wide-only .lbl', 'none'],
      ['819.98px)', '.toolbar > .wide-only .lbl, .toolbar > .tb-sep', 'none'],
      // 565차: 독일어 830 아래도 한 줄(고치기 전 768·820 폭 75px) — 이름은 두고 이름이 보이는 단추의 그림만
      ['833.98px)', '.toolbar:lang(de) > :not(.tgl, .wide-only) svg:has(+ .lbl)', 'none'],
    ]);
  });

  it('562차: 독일어 1190 미만·영어 1070 미만은 글을 더 접지 않고 단추 안쪽 여백만 줄인다(고치기 전 1180 폭 독일어·1024 폭 영어가 두 줄)', () => {
    const rules = rulesOf(STYLES, read(STYLES)).filter((r) => r.d['padding-inline'] && r.sels.some((s) => s.startsWith('.toolbar:lang(')));
    expect(rules.map((r) => [r.media, r.sels.join(', '), r.d['padding-inline']])).toEqual([
      ['(min-width: 1000px) and (max-width: 1189.98px)', '.toolbar:lang(de) .tbtn', '5px'],
      ['(min-width: 1000px) and (max-width: 1069.98px)', '.toolbar:lang(en) .tbtn', '5px'],
    ]);
  });
});

describe('311차 크기 표 — 휴대폰 세로·가로 다섯·태블릿 두 방향에서 코드 목록·탭 내용·3D 보기가 닿는다(CSS 손셈)', () => {
  it('창 여덟 × 코드·정보 탭 × 기본·재생 상태·고른 줄·한 이동 걷기: 굴려 볼 수 있는 몸통 ≥ 48px(시트는 85%까지), 3D 보기 ≥ 96px, 굴리는 옆 패널은 손잡이를 자르지 않음 — 대조: 311차 조건 갈래를 빼면 휴대폰 가로 옆 패널이 걸린다', () => {
    const css = read(STYLES);
    const now = audit(rulesOf(STYLES, css));
    console.info(`311차 크기 표(코드·정보 — 기본/재생 상태/고른 줄/한 이동 걷기 px)\n${now.rows.join('\n')}`);
    expect(now.bad, `방향에 따라 닿지 않는 칸 ${now.bad.length}`).toEqual([]);
    // 대조: 낮은 창 덩이를 186차 조건(좁은 시트만)으로 되돌리면 휴대폰 가로 옆 패널(폭 760 이상)이 걸려야 한다 — 이 셈이 어김을 잡는다
    const old = audit(rulesOf(STYLES, css.split(LOW311).join(LOW186))).bad;
    expect(old.some((b) => b.startsWith('휴대폰 가로 800×360 옆 패널 코드 목록 한 이동 걷기')), old.join('\n')).toBe(true);
    expect(old.some((b) => /^(휴대폰 세로|태블릿|휴대폰 가로 740)/.test(b)), old.join('\n')).toBe(false);
  });
});

// ───────────────────────── 실제 앱(jsdom) — 돌림 ─────────────────────────

const vp = { vw: 390, vh: 844, touch: true };
type Change = (ev: { matches: boolean; media: string }) => void;
interface FakeMql {
  readonly media: string;
  matches: boolean;
  readonly fns: Set<Change>;
  addEventListener(type: string, fn: Change): void;
  removeEventListener(type: string, fn: Change): void;
  addListener(fn: Change): void;
  removeListener(fn: Change): void;
}
const mqls: FakeMql[] = [];
function matchMediaFake(media: string): FakeMql {
  const l: FakeMql = {
    media,
    matches: mq(media, vp),
    fns: new Set<Change>(),
    addEventListener: (type, fn) => void (type === 'change' && l.fns.add(fn)),
    removeEventListener: (type, fn) => void (type === 'change' && l.fns.delete(fn)),
    addListener: (fn) => void l.fns.add(fn),
    removeListener: (fn) => void l.fns.delete(fn),
  };
  mqls.push(l);
  return l;
}
const innerWidth0 = window.innerWidth;
const innerHeight0 = window.innerHeight;
function setViewport(vw: number, vh: number): void {
  vp.vw = vw;
  vp.vh = vh;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: vw });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: vh });
}
/** 기기를 돌림: 창 크기 → resize·orientationchange → 뒤집힌 미디어 목록의 change(브라우저 차례) */
function rotate(vw: number, vh: number): void {
  setViewport(vw, vh);
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('orientationchange'));
  for (const l of mqls) {
    const m = mq(l.media, vp);
    if (m === l.matches) continue;
    l.matches = m;
    for (const fn of [...l.fns]) fn({ matches: m, media: l.media });
  }
}

/** DOM이 잇달아 20 ms 조용할 때까지(마감 3초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, 20);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, 20);
    const cap = setTimeout(fin, 3000);
  });

const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');
/** 돌려도 숨지 않아야 할 핵심 칸(패널을 열고 코드 탭에서 한 이동 걸은 상태) */
const CORE: readonly (readonly [string, string])[] = [
  ['.view', '3D 보기'],
  ['.toolbar', '보기 도구 막대'],
  ['aside.panel', '패널'],
  ['.panel-tab[data-tab="code"][aria-selected="true"]', '고른 코드 탭'],
  ['.panel-body.code .vlist', '코드 목록'],
  ['.code-search input', '코드 찾기 칸'],
  ['aside.panel > .play', '재생 칸'],
  ['.play-state', '재생 상태'],
  ['aside.panel > .panel-foot', '아래 띠(고른 줄)'],
];
/** 보기 도구의 일과 그 일을 하는 막대 단추 글·메뉴 항목 글(어느 하나가 그 꼴에서 보이면 닿음) */
const NEED: readonly (readonly [string, readonly string[]])[] = [
  ['전체 보기', ['전체 보기']],
  ['표준 뷰', ['표준 뷰']],
  ['투영', ['원근', '평행', '원근 투영']],
  ['그리기 모드', ['음영 + 모서리']],
  ['격자', ['격자']],
  ['뷰 큐브', ['뷰 큐브']],
  ['좌표축', ['좌표축']],
  ['소재 깎기', ['소재 깎기']],
  ['단면', ['단면']],
  ['측정', ['측정']],
  ['PNG 저장', ['PNG 저장']],
  ['재생', ['재생', '멈춤']],
  ['패널', ['패널']],
];

const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
});
beforeEach(() => {
  mqls.length = 0;
  setViewport(390, 844);
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  localStorage.clear();
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  }) as unknown as typeof window.addEventListener);
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('311차 실제 앱 — 돌려도 핵심 칸이 숨지 않고 숨긴 막대 단추의 일은 그 꼴의 단추·메뉴에', () => {
  it('휴대폰 세로 → 가로 844×390 → 세로, 태블릿 768×1024 → 1024×768, 휴대폰 가로 800×360: 패널·고른 탭·코드 목록·재생 칸·아래 띠가 그대로, 보기 도구의 일 열셋이 모두 닿음', async () => {
    const rules = rulesOf(STYLES, read(STYLES));
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    await quiet();
    const bad: string[] = [];
    if (!(await app.openBuffer('o311.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer))) bad.push('문서를 열지 못함');
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('code');
    // 한 이동 걷기(→): 재생 상태 두 줄과 고른 줄 아래 띠 — 크기 표의 가장 무거운 상태
    api.stepMove(1);
    await quiet();
    const lines = [root.querySelector('.play-state')?.textContent?.split('\n').length ?? 0, root.querySelector('.panel-foot')?.children.length ?? 0];
    if (lines[0] !== STATE_LINES || lines[1]! < FOOT_LINES) bad.push(`한 이동 걷기 뒤 재생 상태 ${lines[0]}줄·아래 띠 ${lines[1]}줄 — 크기 표는 ${STATE_LINES}·${FOOT_LINES}줄`);
    const sel = app.doc?.selLine;

    const check = (form: string): void => {
      const w = { vw: vp.vw, vh: vp.vh, touch: vp.touch, bars: 1, rows: 2, name: form };
      for (const [q, label] of CORE) {
        const el = root.querySelector<HTMLElement>(q);
        if (!el) bad.push(`${form}: ${label} 없음`);
        else if (el.closest('[hidden]')) bad.push(`${form}: ${label} 숨음`);
      }
      if (app.doc?.selLine !== sel) bad.push(`${form}: 고른 줄 ${String(sel)} → ${String(app.doc?.selLine)}`);
      // 그 꼴 CSS가 숨기는 막대 칸(display none — 덩이 조건 셈)
      const gone = ['.toolbar .wide-only', '.toolbar .narrow-only', '#app.no-doc .toolbar'].filter((s) => style(rules, s, w).display === 'none').join(', ');
      const shown = (el: Element): boolean => !el.closest('[hidden]') && !(gone && el.closest(gone));
      const names = new Set<string>();
      for (const b of root.querySelectorAll<HTMLElement>('.toolbar .tbtn')) if (shown(b)) names.add(b.querySelector('.lbl')?.textContent ?? '');
      // 메뉴 항목: 그 메뉴를 여는 막대 단추가 보이면(메뉴는 닫혀 hidden — 항목 자신의 hidden만 봄)
      for (const menu of root.querySelectorAll<HTMLElement>('.toolbar .menu')) {
        const trigger = menu.parentElement?.querySelector<HTMLElement>(':scope > .tbtn');
        if (!trigger || !shown(trigger)) continue;
        for (const item of menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')) if (!item.hidden) names.add(item.querySelector('span')?.textContent ?? item.textContent ?? '');
      }
      for (const [job, any] of NEED) if (!any.some((n) => names.has(n))) bad.push(`${form}: 보기 도구 「${job}」에 닿는 단추·메뉴 없음(숨김 ${gone || '없음'})`);
    };

    check('휴대폰 세로 390×844');
    rotate(844, 390);
    await quiet();
    check('휴대폰 가로 844×390');
    rotate(390, 844);
    await quiet();
    check('휴대폰 세로로 되돌림');
    rotate(768, 1024);
    await quiet();
    check('태블릿 세로 768×1024');
    rotate(1024, 768);
    await quiet();
    check('태블릿 가로 1024×768');
    rotate(800, 360);
    await quiet();
    check('휴대폰 가로 800×360');
    expect(bad, `돌림에 숨거나 닿지 않는 것 ${bad.length}`).toEqual([]);
  });
});
