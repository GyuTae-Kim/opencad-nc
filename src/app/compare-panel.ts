/**
 * 577차: 판재 가공 파일(MPR·PGI·KDT XML)끼리 견주는 「견주기」 탭 — 정보 탭의 버튼을 누를 때 받는 조각(panel-info.ts compareGroup). 틀(읽기·덧그림·오가기·탭)은 compare-ui.ts의
 * CompareBase, 짝짓기와 규칙은 src/panel-compare.ts.
 * 578차: 파일을 여럿 고르면 바꾸기 전 묶음과 바뀐 뒤 묶음에서 이름이 같은 짝끼리 견줘 다른 판만 추리고(compare-set.ts), 다른 판을 누르면 그 판을 열어 하나씩 본다.
 * 보통 열기의 화면은 가공의 요약만 받으므로(protocol.ts MprPayload), 견줄 파일과 함께 연 문서도 가공의 모양까지(NcOpenOptions.part) 한 번 더 읽는다.
 */
import type { Scene3d } from 'opencad-viewer3d';
import type { MprPart } from '../mpr';
import { ADDED, CHANGED, GONE, comparePanels, dimsOf, featureLines, samePanelFamily, type PanelChange, type PanelCompare, type PanelFeature, type PanelPlace, type SizeName } from '../panel-compare';
import { openSet, type SetFile, type SetKind, type SetSide } from './compare-set';
import { begin } from './compare-frame';
import { CompareBase, MISMATCH, change, faded, sliced, type CompareRead, type Part } from './compare-ui';
import { MPR_KIND, lineLabel, unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { group, row, type InfoPanel } from './panel-info';

const FACE: Record<PanelFeature['face'], string> = { top: '윗면', bottom: '아랫면', left: '왼쪽면', right: '오른쪽면', front: '앞면', back: '뒷면' };
/** 면 안 두 축과 안쪽으로 가는 축(+면 좌표가 느는 쪽) */
const AXES: Record<PanelFeature['face'], [string, string, string, 1 | -1]> = { top: ['X', 'Y', 'Z', -1], bottom: ['X', 'Y', 'Z', 1], left: ['Y', 'Z', 'X', 1], right: ['Y', 'Z', 'X', -1], front: ['X', 'Z', 'Y', 1], back: ['X', 'Z', 'Y', -1] };
const RK = { left: 'WRKL', right: 'WRKR', none: 'NOWRK' } as const;
/** 모양이 바뀐 차이(두 모양을 함께 그린다) */
const SHAPED = new Set<PanelChange['name']>(['diameter', 'length', 'width', 'radius', 'angle', 'thickness', 'depth', 'shape']);

const drawn = (p: PanelPlace): boolean => p.type !== CHANGED || !!p.move || p.changes.some((c) => SHAPED.has(c.name));

/** 자리마다 선분: 빠진 것·바뀌기 전, 더해진 것·바뀐 뒤(급속 칸은 비움) */
function* overlayParts(c: PanelCompare, parts: readonly [MprPart, MprPart], k: number): Generator<void, Part[]> {
  const out: Part[] = [];
  const dims = parts.map(dimsOf);
  const all = c.places.reduce((m, p) => m + p.a.length + p.b.length, 0);
  // 아주 많으면 원을 거칠게(선분 수만 줄인다 — 빠지는 가공은 없다)
  const seg = all > 4000 ? 8 : 24;
  let n = 0;
  for (const side of [0, 1] as const) {
    const chunks: Float32Array[] = [];
    const at: [number, number][] = [];
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    let buf: number[] = [];
    let len = 0;
    const flush = (): void => {
      buf.forEach((v, q) => {
        const a = q % 3;
        if (v < box[a]!) box[a] = v;
        if (v > box[a + 3]!) box[a + 3] = v;
      });
      chunks.push(Float32Array.from(buf));
      len += buf.length;
      buf = [];
    };
    for (let i = 0; i < c.places.length; i++) {
      const p = c.places[i]!;
      if (!drawn(p)) continue;
      for (const f of side ? p.b : p.a) {
        featureLines((side ? c.b : c.a)[f]!, dims[side]!, k, buf, seg);
        if (!(++n % 512)) {
          flush();
          yield;
        }
      }
      at.push([(len + buf.length) / 6, i]);
    }
    flush();
    const pos = new Float32Array(len);
    const place = new Int32Array(len / 6);
    let o = 0;
    for (const q of chunks) {
      pos.set(q, o);
      o += q.length;
    }
    let from = 0;
    for (const [to, i] of at) {
      place.fill(i, from, to);
      from = to;
    }
    out.push({ pos, place, box }, { pos: new Float32Array(0), place: new Int32Array(0), box: [] });
    yield;
  }
  return out;
}

const OTHER_FAMILY = 'MPR과 PGI·XML은 견주지 않습니다. 같은 판도 앞뒤를 뒤집어 적은 파일이 있어, 다른 가공인지 뒤집어 적은 것인지 가릴 수 없습니다.';

/** 584차: 읽을 가공도 판 크기도 없는가(확장자만 판재인 글 · 알맹이가 빠진 파일). 주석은 가공이 아니다 */
const blank = (p: MprPart): boolean => !p.workpiece && !p.contours.length && !p.operations.some((o) => o.kind !== 'comment');

/** 두 판의 판정 글(모두 같으면 null) */
function verdict(c: PanelCompare): string | null {
  if (c.places.length) return `차이 ${fmtInt(c.places.length)}곳`;
  if (c.rows.length) return '가공은 같고 판 값이 다릅니다.';
  if ([...c.lines, ...c.notes, ...c.keys].some((x) => x.length)) return '읽은 가공은 같습니다. 견주지 못한 부분이 있습니다.';
  return c.order.length ? '가공은 같고 차례가 다릅니다.' : null;
}

class PanelView extends CompareBase {
  protected readonly extra = { part: true };
  protected readonly groups = ['빠진 가공·바뀌기 전', '더해진 가공·바뀐 뒤'] as const;
  private parts: readonly [MprPart, MprPart] | null = null;
  result: PanelCompare | null = null;

  protected get count(): number {
    return this.result && this.d.mpr ? this.result.places.length : -1;
  }

  protected reset(): void {
    this.result = this.parts = null;
  }

  protected async work({ res, options, open, close, alive }: CompareRead): Promise<[Part[], readonly number[]] | null> {
    const { d } = this;
    const other = res.mpr?.part;
    if (!other || !d.mpr) throw new Error(MISMATCH);
    if (d.kind !== other.format && !samePanelFamily(d.kind as MprPart['format'], other.format))
      throw new Error(OTHER_FAMILY);
    // 다시 읽기(app.ts reparse)와 같은 글로 — 연 원본 파일은 그 사이 디스크에서 바뀌었을 수 있다
    const own = (await open(d.name, new TextEncoder().encode(`${d.mpr.lines.join('\n')}\n`).buffer as ArrayBuffer, options))?.mpr?.part;
    close();
    if (!own) return null;
    this.stage('가공을 견주는 중');
    const c = await sliced(comparePanels(own, other), alive);
    if (!c) return null;
    const parts = await sliced(overlayParts(c, [own, other], own.units === 'inch' ? 1 / 25.4 : 1), alive);
    if (!parts) return null;
    this.parts = [own, other];
    this.result = c;
    return [parts, [0, 0, 0]];
  }

  /** mm → 연 문서의 단위 */
  private num(v: number): string {
    return fmtNum(this.parts![0].units === 'inch' ? v / 25.4 : v);
  }

  protected summary(): Mixed {
    return [verdict(this.result!) ?? '판과 가공이 같습니다.'];
  }

  protected counts(): (HTMLElement | null)[] {
    const c = this.result!;
    const plain = (label: string, n: number): HTMLElement | null => (n ? row(label, fmtInt(n)) : null);
    const turned = this.legend(1, c.changed, '바뀐 가공');
    if (turned) turned.firstElementChild!.prepend(this.legend(0, 1)!.querySelector('.cmp-key')!);
    return [this.legend(0, c.removed, '빠진 가공'), this.legend(1, c.added, '더해진 가공'), turned, plain('같은 가공', c.same), plain('차례가 다른 가공', c.order.length)];
  }

  protected gaps(): HTMLElement[] {
    const { lines, notes, keys } = this.result!;
    const out: HTMLElement[] = [];
    const say = (k: number, what: Mixed): HTMLElement => h('p', { class: 'hint' }, h('span', {}, k ? '견준 파일' : '연 문서'), ' · ', mixSpan(what));
    for (const k of [0, 1] as const) {
      for (const t of notes[k]) out.push(say(k, [t]));
      if (keys[k].length) out.push(say(k, mix`이쪽에만 적은 값: ${fileList(keys[k])}`));
    }
    if (lines[0].length || lines[1].length) out.push(h('p', { class: 'hint' }, '모르는 가공이거나 어림해 읽은 줄 가운데 한쪽에만 있는 줄:'), ...[this.lineList(0, lines[0]), this.lineList(1, lines[1])].filter((x) => x !== null));
    return out;
  }

  protected more(body: HTMLElement, after: boolean): void {
    const c = this.result!;
    if (after) {
      body.append(
        h(
          'p',
          { class: 'hint' },
          '구멍은 하나씩 자리·지름·깊이로, 홈·포켓·윤곽은 모양으로 짝짓습니다. 50 mm 안에서 옮겨졌거나 여럿이 같은 만큼 옮겨졌으면 옮김, 그 밖은 빠짐과 더해짐입니다. 셋째 자리 반올림만큼의 차이는 같다고 봅니다. 이름과 주석은 견주지 않습니다.',
        ),
      );
      return;
    }
    const u = unitLabel(this.d.scene.units);
    const rows = c.rows.map((r): HTMLElement => {
      const text = (v: number | string | undefined): string | Mixed => (typeof v === 'number' ? this.num(v) : v ? [fileText(v)] : '—');
      if (r.name === 'outline') {
        const corners = (v: unknown): string => (v ? `꼭짓점 ${fmtInt(v as number)}개` : '직사각형');
        return r.from === r.to ? row('외곽선', '모양이 다름') : change('외곽선', corners(r.from), corners(r.to));
      }
      const label = { length: '길이', width: '폭', thickness: '두께', banding: '엣지 밴딩', material: '재료', file: '' }[r.name];
      return change(label || [fileText(r.key!)], text(r.from), typeof r.to === 'number' ? `${this.num(r.to)} ${u}` : text(r.to));
    });
    if (rows.length) body.append(group('판', ...rows));
  }

  protected select(k: number): void {
    const { host } = this.p;
    const i = this.result!.places[k]!.a[0];
    host.selectMprOp(i === undefined ? -1 : this.result!.a[i]!.op);
    // 구멍 줄 그물 모두가 아니라 다른 구멍만 강조한다(CompareBase.go)
    host.setHighlight([]);
  }

  protected clear(): void {
    this.p.host.selectMprOp(-1);
  }

  protected segments(k: number): number[] {
    const c = this.result!;
    const p = c.places[k]!;
    const out: number[] = [];
    const scale = this.parts![0].units === 'inch' ? 1 / 25.4 : 1;
    for (const side of [0, 1] as const) if (!side || p.type === ADDED || drawn(p)) for (const i of side ? p.b : p.a) featureLines((side ? c.b : c.a)[i]!, dimsOf(this.parts![side]), scale, out);
    return out;
  }

  protected fade(s: Scene3d): Scene3d {
    const dim = <T extends { id: string; color?: Scene3d['meshes'][0]['color'] }>(q: T): T => (q.id.startsWith('mpr-op-') && q.color ? { ...q, color: faded(q.color) } : q);
    return { ...s, meshes: s.meshes.map(dim), lines: s.lines.map(dim) };
  }

  /** 가공의 글: MPR·XML은 여러 줄이라 한 줄로 잇는다(긴 경로는 앞부분) */
  protected source(side: 0 | 1, line: number): string {
    const part = this.parts![side];
    const op = part.operations.find((o) => o.line === line);
    const to = Math.min(op?.endLine ?? line, line + 11);
    const text = part.lines.slice(line, to + 1).map((l) => l.trim()).filter(Boolean).join(' ');
    return op && op.endLine > to ? `${text} …` : text;
  }

  protected placeLine(k: number): Mixed {
    const c = this.result!;
    const p = c.places[k]!;
    return p.a.length ? lineLabel(this.d, c.a[p.a[0]!]!.line) : [`+ 줄 ${fmtInt(c.b[p.b[0]!]!.line + 1)}`];
  }

  /** 면 안 자리·옮긴 만큼의 글: X 50 Y 60 */
  private spot(f: PanelFeature['face'], v: readonly [number, number, number], move = false): string {
    const [a, b, n, way] = AXES[f];
    const out: string[] = [];
    [[a, v[0]], [b, v[1]], [n, v[2] * way]].forEach(([name, x], i) => {
      const t = this.num(x as number);
      if (move ? t !== '0' : i < 2) out.push(`${name as string} ${move && !t.startsWith('-') ? '+' : ''}${t}`);
    });
    return out.join(' ');
  }

  /** 구멍·원은 중심, 나머지는 둘레 상자의 가운데 */
  private middle(f: PanelFeature): [number, number, number] {
    return f.path && f.ring === undefined ? [(f.at[0] + f.max![0]) / 2, (f.at[1] + f.max![1]) / 2, 0] : f.at;
  }

  placeText(k: number): Mixed {
    const c = this.result!;
    const p = c.places[k]!;
    const f = (p.a.length ? c.a[p.a[0]!] : c.b[p.b[0]!])!;
    const moved = new Set(p.changes.map((x) => x.name));
    const num = (v: number | undefined): string => (v === undefined || v === 0 ? '—' : this.num(v));
    const size = (name: SizeName, make: (v: string) => string): Mixed[] => (f.size[name] && !moved.has(name) ? [[fileText(make(this.num(f.size[name]!)))]] : []);
    const parts: Mixed[] = [[MPR_KIND[f.kind] ?? '기타'], [FACE[f.face]]];
    if (f.kind !== 'pocket' || f.size.diameter) for (const s of size('diameter', (v) => `Ø${v}`)) parts.push(s);
    if (f.kind === 'pocket' && f.size.length && !moved.has('length') && !moved.has('width')) parts.push([fileText(`${this.num(f.size.length)} × ${this.num(f.size.width!)}`)]);
    if (f.kind === 'groove') for (const n of ['length', 'width'] as const) if (!moved.has(n)) parts.push([`${n === 'width' ? '폭' : '길이'} ${this.num(f.size[n]!)}`]);
    if (f.kind === 'edge' && f.size.thickness && !moved.has('thickness')) parts.push([`두께 ${this.num(f.size.thickness)}`]);
    if (f.size.depth !== undefined && !moved.has('depth')) parts.push([`깊이 ${this.num(f.size.depth)}`]);
    if (!f.on) parts.push(['꺼짐']);
    const n = Math.max(p.a.length, p.b.length);
    if (n === 1 && f.kind !== 'contour') parts.push([fileText(this.spot(f.face, this.middle(f)))]);
    parts.push([`${p.type === GONE ? '빠진' : p.type === ADDED ? '더해진' : '바뀐'} 가공 ${fmtInt(n)}`]);
    if (p.move) parts.push(mix`옮김 ${fileText(this.spot(f.face, p.move, true))}`);
    for (const x of p.changes) for (const s of this.changeText(x, num)) parts.push(s);
    return joinMixed(parts);
  }

  private changeText(x: PanelChange, num: (v: number | undefined) => string): Mixed[] {
    const pair = (a: string, b: string): Mixed => [fileText(`${a} → ${b}`)];
    const text = (v: unknown): string => (v as string) || '—';
    const [v, w] = [x.from as number | undefined, x.to as number | undefined];
    switch (x.name) {
      case 'diameter':
        return [mix`지름 ${pair(num(v), num(w))}`];
      case 'length':
        return [mix`길이 ${pair(num(v), num(w))}`];
      case 'width':
        return [mix`폭 ${pair(num(v), num(w))}`];
      case 'thickness':
        return [mix`두께 ${pair(num(v), num(w))}`];
      case 'radius':
        return [mix`모서리 반지름 ${pair(num(v), num(w))}`];
      case 'angle':
        return [mix`각도 ${pair(fmtNum(v), fmtNum(w))}`];
      case 'depth': {
        const [a, b] = [this.num(v!), this.num(w!)];
        return [a === b ? [`깊이 ${a}`] : mix`깊이 ${pair(a, b)}`, ...(x.fromThrough === x.toThrough ? [] : [[x.toThrough ? '이제 판을 뚫음' : '이제 판을 뚫지 않음'] as Mixed])];
      }
      case 'tool':
        return [mix`쓰는 공구 ${pair(text(x.from), text(x.to))}`];
      case 'comp': {
        const mpr = this.parts![0].format === 'mpr';
        const side = (c: unknown): string => (mpr ? RK[c as keyof typeof RK] : (c as string));
        return [[fileText(`${mpr ? 'RK' : 'toolOffset'} ${side(x.from)} → ${side(x.to)}`)]];
      }
      case 'on':
        return [[x.to ? '꺼짐 → 켜짐' : '켜짐 → 꺼짐']];
      case 'dir':
        return [['가는 쪽이 반대']];
      case 'start':
        return [['시작점이 다름']];
      case 'shape':
        return [['모양이 다름']];
      default:
        return [[fileText(`${x.key!} ${text(x.from)} → ${text(x.to)}`)]];
    }
  }

  protected here(k: number): (HTMLElement | null)[] {
    const c = this.result!;
    const p = c.places[k]!;
    const lines = (side: 0 | 1): number[] => [...new Set((side ? p.b : p.a).map((i) => (side ? c.b : c.a)[i]!.line))].sort((x, y) => x - y);
    const [from, at] = p.a.length ? [c.a, p.a] : [c.b, p.b];
    const spots = at.length > 1 ? at.slice(0, 6).map((i) => this.spot(from[i]!.face, this.middle(from[i]!))) : [];
    return [
      spots.length ? h('p', { class: 'hint cmp-why' }, mixSpan(mix`자리 ${fileList(spots)}${at.length > 6 ? ' …' : ''}`)) : null,
      this.lineList(0, lines(0)),
      this.lineList(1, lines(1)),
    ];
  }
}

/** 578차: 판재 여러 장(파일 하나가 판 하나) */
export const PANELS: SetKind = {
  title: '여러 장 견주기',
  hint: '이름이 같은 파일끼리 견주고, 남은 파일은 내용이 뚜렷이 비슷한 것끼리 짝짓습니다. 바꾸기 전 파일과 바뀐 뒤 파일을 저마다 한꺼번에 고르십시오.',
  heading: '다른 판',
  tip: '누르면 이 판을 열어 견줍니다',
  back: '판 목록으로',
  next: '다음 다른 판',
  differ: (n) => `다른 판 ${fmtInt(n)}장`,
  same: (n) => `같은 판 ${fmtInt(n)}장`,
  extra: { part: true },
  programs: false,
  has: (r) => !!r.mpr?.part,
  async compare(x, y, alive) {
    const [own, other] = [x.mpr!.part!, y.mpr!.part!];
    if (!samePanelFamily(own.format, other.format)) throw new Error(OTHER_FAMILY);
    // 584차: 둘 다 비면 견줄 것이 없다 — 전에는 글이 달라도 「같은 판」으로 셌다(하나씩 견줄 때는 빈 판을 열 수 없어 생기지 않는다)
    if (blank(own) && blank(other)) throw new Error('두 파일 모두 읽을 가공도 판 크기도 없어 견주지 못했습니다.');
    const c = await sliced(comparePanels(own, other), alive);
    const says = c && verdict(c);
    return c ? [says ? [says] : null, c.places.length] : undefined;
  },
  view: (p, d, files, set) => new PanelView(p, d, files, set),
};

export const startCompare = (p: InfoPanel, d: NcDoc, after: SetSide): void =>
  begin(p, d, () => {
    if (after.files.length < 2 && after.folder === undefined) return new PanelView(p, d, after.files);
    // 다시 읽기(app.ts reparse)와 같은 글로
    const own: SetFile = { name: d.name, arrayBuffer: async () => new TextEncoder().encode(`${d.mpr!.lines.join('\n')}\n`).buffer as ArrayBuffer };
    return openSet(p, d, PANELS, (after.folder !== undefined && d.folder?.side) || { files: [own] }, after);
  });

/** 583차: 함께 끌어 놓은 두 폴더(folder.ts) */
export const openFolders = (p: InfoPanel, d: NcDoc, before: SetSide, after: SetSide): void => begin(p, d, () => openSet(p, d, PANELS, before, after, true));
