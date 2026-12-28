/**
 * 620차: 「다른 컨트롤러로 옮기기 전 점검」 — 정보 탭의 버튼을 누를 때 받는 조각. 견주기 탭의 틀(compare-ui.ts CompareView)을 그대로 쓴다: 같은 글을 받는 컨트롤러로 한 번 더 읽어 공구가 지나는 길을 견준다.
 *
 * - 위: 받는 컨트롤러와 그 기계의 설정(이 브라우저에 기억), 코드마다 두 컨트롤러의 뜻 · 근거 · 줄(src/port.ts의 표). 해석기는 받는 컨트롤러에 없는 코드도 되도록 그려 주므로 길만 봐서는 모른다.
 * - 아래: 이동이 달라지는 자리와 거리, 그 자리에 있는 까닭. 두 길은 3D에 겹쳐 보인다.
 * - 바꾼 파일은 만들지 않는다. 줄을 고치면(615차) 문서를 다시 읽을 때 이 점검도 다시 한다(doc-late.ts replaceResult).
 */
import './edit.css';
import { splitNcJob } from '../job';
import { JOB_CHAIN_MARK, JOB_FILE_MARK, JOB_NEXT_MARK, NC_DIALECT_NAMES } from '../model';
import { PORT_CTLS, portCheck, portFrom, readCell, type Cell, type PortAsk, type PortCtl, type PortResult, type PortRow, type PortSet } from '../port';
import { LATHE_CTLS, latheCheck, type LatheCtl, type LatheFrom } from '../port-lathe';
import { replaceSpots } from '../replace';
import { sourceLine } from '../text';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { begin } from './compare-frame';
import { CompareView, sliced } from './compare-ui';
import type { SetFile } from './compare-set';
import { docLate } from './core';
import { lineAtLabel, lineLabel, unitLabel, type NcDoc } from './doc';
import { fileSpan, h, mixSpan, putLive } from './dom';
import { joinMixed, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import type { LoadCell } from './load-ui';
import { group, row, type InfoPanel } from './panel-info';
import type { NcOpenOptions } from './protocol';
import { plain, saveValue, settingsOpenOptions, storedObject } from './settings';

const KEY = 'opencad-nc.port';
const SAVE = '달라지는 줄 CSV로 저장';
/** 코드마다 처음에 보이는 줄 */
const FEW = 3;
/** 작업 시트에 코드마다 적는 줄 번호의 수 */
const PAPER = 40;
const MARKS = [JOB_FILE_MARK, JOB_NEXT_MARK, JOB_CHAIN_MARK];

// ───────────────────────── 기억하는 것 ─────────────────────────

/** 받는 기계의 이름. 선반의 설정은 밀링과 다른 기계의 것이라 따로 기억한다(622차) */
type Target = PortCtl | LatheCtl;
type SetKey = PortCtl | `lathe-${LatheCtl}`;
const SET_KEYS: readonly SetKey[] = [...PORT_CTLS, ...LATHE_CTLS.map((k): SetKey => `lathe-${k}`)];
interface Kept {
  to: PortCtl;
  /** 선반의 받는 컨트롤러 */
  turn?: LatheCtl;
  sets: Partial<Record<SetKey, PortSet>>;
}
const SYSTEMS = ['A', 'B', 'C'] as const;
const answer = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
function read(): Kept {
  let v: Record<string, unknown> | null = null;
  try {
    v = storedObject(localStorage.getItem(KEY));
  } catch {
    /* 저장소를 못 쓰면 이번 창에서만 */
  }
  const sets: Kept['sets'] = {};
  for (const k of SET_KEYS) {
    const s = plain(v?.sets) ? v.sets[k] : null;
    if (plain(s)) sets[k] = { coarse: answer(s.coarse), feed: answer(s.feed), milli: answer(s.milli), ...(k.startsWith('lathe') ? { sys: SYSTEMS.find((x) => x === s.sys) ?? null, radius: answer(s.radius), pair: answer(s.pair) } : {}) };
  }
  const turn = LATHE_CTLS.find((k) => k === v?.turn);
  return { to: PORT_CTLS.find((k) => k === v?.to) ?? 'haas', ...(turn ? { turn } : {}), sets };
}
let kept: Kept | null = null;
const now = (): Kept => (kept ??= read());
function put(next: Kept): void {
  const was = now();
  kept = next;
  saveValue(KEY, next, was, read);
}
const setOf = (key: SetKey): PortSet => now().sets[key] ?? { coarse: null, feed: null, milli: null };

// ───────────────────────── 말 ─────────────────────────

const AS_WRITTEN = '적힌 그대로';
const SMALL = '최소 입력 단위(0.001 mm · 0.0001 inch)';
/** 묻는 말과 [거짓, 참]의 답 */
const ASK: Record<Exclude<PortAsk, 'sys'>, [string, string, string]> = {
  radius: ['X에 적는 값', '지름(흔한 설정)', '반지름'],
  pair: ['복합 사이클(G71 ~ G76)', '한 줄로 적음(10 · 11 · 15)', '두 줄로 적음(0i · 16 · 18 · 21 · 30i)'],
  coarse: ['소수점 없는 좌표(X100)', AS_WRITTEN, SMALL],
  feed: ['소수점 없는 이송(F100)', AS_WRITTEN, SMALL],
  milli: ['G4 P의 단위', '초', '1/1000초'],
};
const KIND: Record<PortRow['kind'], string> = { other: '받지만 다르게 읽음', none: '받지 않음', maybe: '모름' };
const nameOf = (k: Target): string => (k === 'sieiso' ? 'Siemens Sinumerik (ISO)' : NC_DIALECT_NAMES[k]);
/** 선반의 칸 이름: 체계가 뜻을 정하므로 함께 적는다 */
const systemOf = (k: Target, sys: string | null | undefined): string => ((k === 'fanuc' || k === 'sieiso') && sys ? `${nameOf(k)} ${sys}` : nameOf(k));

/** 기계의 설정에 달린 코드 */
const BY: Partial<Record<string, PortAsk>> = { X100: 'coarse', F100: 'feed', 'G4 P1000': 'milli', 'G4 P1.': 'milli' };
/** 칸 하나: 「Haas: 되풀이 횟수」, 근거. open = 물었는데 아직 고르지 않은 설정에 달림 */
function cellOf(k: string, c: Cell, open = false): HTMLElement {
  const r = readCell(c);
  const says = !r ? [h('span', {}, open ? '위에서 받는 기계의 설정을 고르면 정해짐' : '앱이 뜻을 모름')] : r.mean ? [h('span', {}, r.mean)] : [h('span', {}, '없는 코드'), ...(r.instead ? [' · ', h('span', {}, '대신'), ' ', h('span', { translate: 'no' }, r.instead)] : [])];
  return h('p', { class: 'port-cell' }, h('b', {}, k), ': ', ...says, ...(r ? [' ', h('span', { class: 'ce-note' }, r.proof)] : []));
}
const codeOf = (r: PortRow): HTMLElement => (r.code === '?' ? h('span', {}, '앱이 읽지 못한 글') : h('span', { translate: 'no' }, r.code));
const countOf = (r: PortResult, ...kinds: PortRow['kind'][]): number => new Set(r.rows.filter((x) => kinds.includes(x.kind)).flatMap((x) => x.lines)).size;

/** 길이 달라지는 자리 하나 */
interface Shift {
  /** 같은 줄의 끝점이 가장 멀리 벌어진 거리(문서의 단위. 짝이 없으면 0) */
  far: number;
  /** 그 자리의 줄에 있는, 뜻이 달라지는 코드들 */
  codes: string[];
}

class PortView extends CompareView {
  protected override extra: NcOpenOptions = { turns: true };
  /** 622차: 묻는 칸들. 고르면 다시 훑는 동안에도 두어 초점을 잃지 않는다 */
  private asked: { key: SetKey; list: readonly PortAsk[] } | null = null;
  /** 622차: 작업 시트에 싣기 */
  private onPaper = false;
  protected override readonly solid = false;
  protected override readonly heading = '두 컨트롤러로 읽은 길';
  protected override readonly groups = ['지금 컨트롤러의 길', '받는 컨트롤러의 길'] as const;
  private port: PortResult | null = null;
  private turn = 0;
  /** 줄마다 뜻이 달라지는 코드들과, 그 줄들(오름차순) */
  private marks: Map<number, string[]> = new Map();
  private marked: Int32Array = new Int32Array(0);

  constructor(p: InfoPanel, d: NcDoc) {
    super(p, d, [{ name: d.name, arrayBuffer: async () => new ArrayBuffer(0) } satisfies SetFile]);
  }

  private get from(): PortCtl {
    return portFrom(this.d.nc!.dialect)!;
  }
  /** 선반이면 컨트롤러와 G 코드 체계 */
  private get lathe(): LatheFrom | null {
    const nc = this.d.nc!;
    return nc.lathe ? { ctl: this.from as LatheCtl, sys: nc.latheSystem ?? 'A' } : null;
  }
  /** 고를 수 있는 받는 컨트롤러. 선반의 Fanuc은 같은 Fanuc이라도 체계와 꼴이 다를 수 있다 */
  private get others(): readonly Target[] {
    return this.lathe ? LATHE_CTLS.filter((k) => k !== this.from || k === 'fanuc') : PORT_CTLS.filter((k) => k !== this.from);
  }
  private get to(): Target {
    const { to, turn } = now();
    const want = this.lathe ? (turn ?? 'haas') : to;
    return this.others.includes(want) ? want : this.others[0]!;
  }
  private get key(): SetKey {
    return this.lathe ? `lathe-${this.to as LatheCtl}` : (this.to as PortCtl);
  }
  /** 이 문서를 볼 표가 있는가 */
  private get able(): boolean {
    const nc = this.d.nc;
    return !!nc && nc.kind === 'gcode' && !!portFrom(nc.dialect) && !(nc.lathe && nc.dialect === 'grbl');
  }

  /** 지금 글(줄을 고쳤으면 고친 글)을 받는 컨트롤러로 */
  protected override pack(): ReturnType<CompareView['pack']> {
    const { d } = this;
    const { bytes } = d.nc!.source;
    const files = (splitNcJob(d.name, bytes) ?? [{ name: d.name, bytes }]).map((f) => ({ name: f.name, bytes: f.bytes.slice().buffer as ArrayBuffer }));
    return files.length > 1 && !d.job?.chain ? { files, jobMain: d.name } : { files };
  }
  protected override ownOptions(o: NcOpenOptions): NcOpenOptions {
    const { dialect, lathe, latheSystem } = this.d.nc!;
    return { ...o, dialect, integerUnits: !!this.d.ncOptions.integerUnits, machMilli: this.d.ncOptions.machMilli, lathe: !!lathe, latheSystem, latheDiameter: undefined };
  }

  override async start(): Promise<void> {
    const turn = ++this.turn;
    const { d, p } = this;
    this.drop();
    this.port = null;
    const nc = d.nc;
    const show = (): void => void (d.panelTab === 'cmp' && p.render());
    // 다시 읽은 문서가 대화식이면 볼 표가 없다
    if (!nc || !this.able) return show();
    const { to, lathe } = this;
    const calls = p.host.settings.haasCalls;
    const set = { ...setOf(this.key), front: calls === 'front' };
    const fanuc = to === 'fanuc' || to === 'sieiso';
    this.extra = {
      turns: true,
      dialect: to === 'sieiso' ? 'fanuc' : to,
      lathe: !!lathe,
      integerUnits: (fanuc || to === 'haas') && set.coarse === true,
      // 644차: 받는 Mach의 휴지는 위에서 고른 단위로
      ...(to === 'mach3' && set.milli !== null ? { machMilli: set.milli } : {}),
      // Haas의 P는 표에 적은 대로(고른 뜻이 있으면 그대로)
      ...(to === 'haas' ? { machine: { haasCalls: calls || 'whole', ...settingsOpenOptions(p.host.settings).machine } } : {}),
      // 체계를 정하지 않았으면 연 문서의 것으로 그려 본다(뜻이 갈리는 코드는 위에 모름으로 적힌다)
      ...(lathe ? { latheSystem: fanuc ? (set.sys ?? lathe.sys) : undefined, latheDiameter: to === 'linuxcnc' ? false : to === 'haas' ? true : set.radius !== true } : {}),
    };
    const text = (i: number): string => {
      const s = sourceLine(nc.source, i);
      // 함께 연 파일을 이은 표지 줄은 프로그램의 글이 아니다
      return MARKS.some((m) => s.includes(m)) ? '' : s;
    };
    const coarse = !!d.ncOptions.integerUnits;
    const got = await sliced(lathe ? latheCheck(nc.source.lineCount, text, lathe, to as LatheCtl, set, coarse) : portCheck(nc.source.lineCount, text, this.from, to as PortCtl, set, coarse), () => this.turn === turn && d.compare === this && p.doc === d);
    if (!got) return;
    this.port = got;
    this.asked = { key: this.key, list: got.asks };
    this.marks = new Map();
    for (const r of got.rows) for (const l of r.lines) this.marks.set(l, [...(this.marks.get(l) ?? []), r.code]);
    this.marked = Int32Array.from(this.marks.keys()).sort();
    show();
    await super.start();
  }

  protected override pairRows(): HTMLElement[] {
    return [];
  }
  protected override another(): null {
    return null;
  }
  /** 점검을 끄는 버튼은 맨 위에 하나 */
  protected override closer(): null {
    return null;
  }
  protected override gaps(): HTMLElement[] {
    return [];
  }
  protected override more(): void {}
  protected override counts(): (HTMLElement | null)[] {
    // 해석기는 받는 컨트롤러에 없는 코드도 그려 준다
    return [...super.counts(), this.port?.rows.some((r) => r.kind === 'none') ? h('p', { class: 'hint' }, '받지 않는 코드가 있으면 기계는 그 줄에서 멈춥니다. 여기의 길은 앱이 그런 코드까지 읽어 그린 것입니다.') : null];
  }
  protected override summary(): Mixed {
    return [this.count ? `이동이 달라지는 곳 ${fmtInt(this.count)}곳` : '공구가 지나는 길이 같습니다.'];
  }

  private shiftOf(k: number): Shift {
    const c = this.result!;
    const nc = [this.d.nc!, this.other!] as const;
    /** 줄마다 그 자리에서 마지막 이동의 끝점(mm) */
    const ends = ([0, 1] as const).map((side) => {
      const out = new Map<number, number[]>();
      const s = side ? c.b : c.a;
      const { points, line } = nc[side].moves;
      const f = nc[side].units === 'inch' ? 25.4 : 1;
      for (const i of this.steps(k, side)) for (let m = s.first[i]!; m <= s.last[i]!; m++) out.set(line[m]!, [3, 4, 5].map((v) => points[m * 3 + v]! * f));
      return out;
    });
    let far = 0;
    const codes = new Set<string>();
    for (const side of ends) for (const l of side.keys()) for (const x of this.marks.get(l) ?? []) codes.add(x);
    for (const [l, a] of ends[0]!) {
      const b = ends[1]!.get(l);
      if (b) far = Math.max(far, Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!));
    }
    return { far: far / (nc[0].units === 'inch' ? 25.4 : 1), codes: [...codes] };
  }
  /** 자리에 뜻이 달라지는 코드가 없으면, 그 앞에서 가장 가까운 그런 줄과 코드 */
  private beforeOf(k: number): Mixed[] {
    const first = this.sourceRows(k, 0)[0] ?? this.sourceRows(k, 1)[0] ?? 0;
    let [lo, hi] = [0, this.marked.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.marked[mid]! < first) lo = mid + 1;
      else hi = mid;
    }
    const near = this.marked[lo - 1];
    return near === undefined ? [] : [['앞 줄에서 이어진 것일 수 있음'], lineLabel(this.d, near), [this.marks.get(near)!.join(' · ')]];
  }
  private farText({ far }: Shift): string[] {
    const inch = this.d.nc!.units === 'inch';
    return far > 1e-4 ? [`끝점이 ${fmtNum(far, inch ? 4 : 3)} ${unitLabel(this.d.scene.units)} 벌어짐`] : [];
  }
  override placeText(k: number): Mixed {
    const s = this.shiftOf(k);
    return joinMixed([super.placeText(k), ...this.farText(s).map((t): Mixed => [t]), ...(s.codes.length ? [[s.codes.join(' · ')]] : this.beforeOf(k))]);
  }

  override render(body: HTMLElement): void {
    const { d, p, port } = this;
    if (!d.nc || !this.able) {
      const off = h('button', { class: 'btn small', type: 'button' }, '점검 끄기');
      off.addEventListener('click', () => this.stop());
      body.append(group('다른 컨트롤러로 옮기기 전 점검', h('p', { class: 'hint' }, '이 점검은 G-code만 봅니다. 대화식은 보지 않습니다.'), h('div', { class: 'share-actions' }, off)));
      return;
    }
    const { from, to, lathe } = this;
    const pick = h('select', { class: 'select' }, ...this.others.map((k) => h('option', { value: k, translate: 'no' }, nameOf(k))));
    pick.value = to;
    const again = (): void => {
      void this.start();
      p.render();
    };
    pick.addEventListener('change', () => {
      put({ ...now(), ...(lathe ? { turn: pick.value as LatheCtl } : { to: pick.value as PortCtl }) });
      again();
    });
    const { key } = this;
    const ask = (k: PortAsk): HTMLElement => {
      const [label, no, yes] = k === 'sys' ? ['G 코드 체계', '', ''] : ASK[k];
      const list = k === 'sys' ? SYSTEMS.map((x): [string, string] => [x, x]) : [['0', no], ['1', yes]];
      // X는 정하지 않으면 지름으로 본다: 모름으로 두면 X가 든 줄이 모두 모름이 된다
      const s = h('select', { class: 'select' }, k === 'radius' ? null : h('option', { value: '' }, '모름'), ...list.map(([value, text]) => h('option', { value: value!, translate: k === 'sys' ? 'no' : null }, text!)));
      const v = setOf(key)[k];
      s.value = typeof v === 'string' ? v : v === null || v === undefined ? (k === 'radius' ? '0' : '') : v ? '1' : '0';
      s.addEventListener('change', () => {
        put({ ...now(), ...(lathe ? { turn: to as LatheCtl } : { to: to as PortCtl }), sets: { ...now().sets, [key]: { ...setOf(key), [k]: k === 'sys' ? (SYSTEMS.find((x) => x === s.value) ?? null) : s.value ? s.value === '1' : null } } });
        again();
      });
      return h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), s);
    };
    const asks = port?.asks ?? (this.asked?.key === key ? this.asked.list : []);
    const off = h('button', { class: 'btn small', type: 'button' }, '점검 끄기');
    off.addEventListener('click', () => this.stop());
    const save = h('button', { class: 'btn small', type: 'button' }, SAVE);
    save.addEventListener('click', () => docLate().withExport(SAVE, (m) => m.savePort(d, this.tables())));
    const state = h('p', { class: 'reach-state', role: 'status' });
    putLive(state, ...(port ? this.verdict(port) : ['줄을 훑는 중입니다.']));
    const paper = h('input', { type: 'checkbox' });
    paper.checked = this.onPaper;
    paper.addEventListener('change', () => (this.onPaper = paper.checked));
    const mine = (from === 'fanuc' || from === 'haas') && (port?.asks.includes('coarse') || port?.rows.some((r) => r.code === 'X100'));
    body.append(
      group(
        '다른 컨트롤러로 옮기기 전 점검',
        row('지금 컨트롤러', d.nc.dialect === 'iso' ? '일반 ISO(Fanuc으로 봄)' : nameOf(from)),
        lathe && from === 'fanuc' ? row('G 코드 체계', lathe.sys) : null,
        h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '받는 컨트롤러'), pick),
        ...(asks.length ? [h('h4', {}, '받는 기계의 설정'), ...asks.map(ask), h('p', { class: 'hint' }, '기계마다 다른 설정입니다. 고른 것은 이 브라우저에 기억합니다.')] : []),
        ...(mine ? [h('p', { class: 'hint' }, d.ncOptions.integerUnits ? '연 문서는 소수점 없는 좌표를 최소 입력 단위로 읽었습니다.' : '연 문서는 소수점 없는 좌표를 적힌 그대로 읽었습니다.')] : []),
        state,
        h('div', { class: 'share-actions' }, port?.rows.length ? save : null, off),
        h('label', { class: 'group-item opt' }, paper, h('span', { class: 'name' }, '이 점검을 작업 시트에도 싣기')),
      ),
    );
    if (!port) return;
    if (port.rows.length) body.append(group('뜻이 달라지는 코드', ...port.rows.flatMap((r, i) => this.rowOf(r, i))));
    if (this.count >= 0 || this.busy !== null || this.error !== null) super.render(body);
    body.append(group('견주지 않은 것', ...this.unseen(port).map((t) => h('p', { class: 'hint' }, t))));
  }

  private verdict(r: PortResult): Node[] {
    const [sure, soft] = [countOf(r, 'other', 'none'), countOf(r, 'maybe')];
    const path = this.count > 0;
    if (!sure && !soft) return [h('b', {}, path ? '뜻이 달라지는 코드는 찾지 못했지만 이동이 달라집니다.' : this.count < 0 ? '뜻이 달라지는 코드를 찾지 못했습니다.' : '달라지는 줄을 찾지 못했습니다.')];
    return [h('b', {}, `달라지는 줄 ${fmtInt(sure)}개`), ...(soft ? [document.createTextNode(' · '), h('span', {}, `모르는 줄 ${fmtInt(soft)}개`)] : [])];
  }

  /** 두 컨트롤러의 뜻 */
  private cells(r: PortRow): HTMLElement[] {
    const { from, to, lathe, key } = this;
    const set = setOf(key);
    return [
      cellOf(lathe ? systemOf(from, lathe.sys) : nameOf(from), r.from),
      cellOf(lathe ? systemOf(to, set.sys) : nameOf(to), r.to, r.ask !== undefined || !!this.port?.asks.some((k) => BY[r.code] === k && set[k] === null)),
    ];
  }

  /** 622차: 작업 시트에 싣는 것 — 받는 컨트롤러와 그 설정, 코드마다 두 뜻과 줄, 견주지 않은 것. 고르지 않았으면 없음 */
  paper(): HTMLElement[] {
    const { d, port, to, key } = this;
    if (!port || !this.onPaper || !this.able) return [];
    const set = setOf(key);
    const sets = port.asks.flatMap((k): Node[] => {
      const v = set[k];
      const [label, no, yes] = k === 'sys' ? ['G 코드 체계', '', ''] : ASK[k];
      const says = k === 'sys' ? (typeof v === 'string' ? h('span', { translate: 'no' }, v) : h('span', {}, '모름')) : h('span', {}, typeof v === 'boolean' ? (v ? yes : no) : k === 'radius' ? no : '모름');
      return [document.createTextNode(' · '), h('span', {}, label), document.createTextNode(': '), says];
    });
    const linesOf = (r: PortRow): HTMLElement => {
      const some = r.lines.slice(0, PAPER);
      return h('p', { class: 'sheet-note' }, h('span', {}, '줄:'), ' ', ...some.flatMap((l, k) => [k ? ', ' : '', d.job ? mixSpan(lineLabel(d, l)) : fmtInt(l + 1)]), ...(r.lines.length > PAPER ? [' ', h('span', {}, `외 ${fmtInt(r.lines.length - PAPER)}줄`)] : []));
    };
    return [
      h('h2', {}, '다른 컨트롤러로 옮기기 전 점검'),
      h('p', {}, h('span', {}, '받는 컨트롤러'), ': ', h('span', { translate: 'no' }, nameOf(to)), ...sets),
      h('p', {}, ...this.verdict(port), ...(this.count > 0 ? [document.createTextNode(' · '), mixSpan(this.summary())] : [])),
      ...port.rows.flatMap((r) => [h('h3', {}, codeOf(r), ' ', h('span', {}, KIND[r.kind])), ...this.cells(r), linesOf(r)]),
      h('h3', {}, '견주지 않은 것'),
      ...this.unseen(port).map((t) => h('p', { class: 'sheet-note' }, t)),
    ];
  }

  private rowOf(r: PortRow, i: number): (Node | null)[] {
    const { d, p } = this;
    // 621차: 고칠 수 없는 문서(여러 파일을 이은 작업)에는 두지 않는다. 표의 이름은 보기일 수 있으므로(X100 = 소수점 없는 좌표) 앞의 줄들에 모두 적힌 글일 때만 찾을 글로 넣는다
    const swap = d.job ? null : h('button', { class: 'btn small', type: 'button', 'aria-label': `이 줄들에서 찾아 바꾸기 — ${r.code === '?' ? '앱이 읽지 못한 글' : r.code}` }, '이 줄들에서 찾아 바꾸기');
    swap?.addEventListener('click', () => {
      const ask = { find: r.code, to: '', word: true, notes: true, dialect: d.nc!.dialect };
      const all = r.lines.slice(0, 200).every((l) => replaceSpots(sourceLine(d.nc!.source, l), ask).at.length);
      docLate().replaceIn(p, d, r.lines, all ? r.code : '');
    });
    const item = (k: number): HTMLElement => {
      const l = r.lines[k]!;
      const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, l), 'ln'), fileSpan(sourceLine(d.nc!.source, l).trim(), 'msg'));
      b.addEventListener('click', () => p.gotoWarning({ text: `port ${i}`, line: l, lines: [l] }));
      return h('li', {}, b);
    };
    return [
      h('h4', { class: 'port-head' }, codeOf(r), ' ', h('span', { class: `port-kind ${r.kind}` }, KIND[r.kind]), ' ', h('span', { class: 'ce-note' }, `${fmtInt(r.lines.length)}줄`)),
      ...this.cells(r),
      ...docLate().moreList(d, `port-${i}`, h('ul', { class: 'warn-list' }), r.lines.length, FEW, item),
      swap && h('div', { class: 'share-actions' }, swap),
    ];
  }

  private unseen(r: PortResult): string[] {
    return [
      ...(r.unitless ? ['단위 코드(G20 · G21 등)가 없습니다. 받는 기계는 켤 때 정해진 단위로 읽습니다.'] : []),
      ...(r.peck ? ['쪼기(G73 · G83)에서 물러나는 거리는 기계의 설정입니다.'] : []),
      ...(r.rotary ? ['회전축이 도는 쪽과 360도를 넘는 각을 읽는 법은 기계마다 다릅니다.'] : []),
      ...(this.lathe
        ? [
            '공구의 보정 값과 노즈 반지름, 작업 원점의 값, 기계 제작사의 M 코드(척 · 심압대 · 도는 공구 · C축 고정), 급속이 꺾이는 길은 견주지 않았습니다.',
            '복합 사이클이 물러나는 거리와 깎아 들어가는 차례는 뜻이 같은 기계 사이에서도 설정에 따라 다릅니다.',
            '날이 향한 쪽의 번호(1 ~ 9)는 컨트롤러마다 다릅니다. 공구 보정 화면에서 다시 확인하십시오.',
          ]
        : ['공구 길이와 반경의 보정 값, 작업 원점의 값, 기계 제작사의 매크로와 M 코드, 급속이 꺾이는 길, 전원을 켰을 때의 상태(G17 · G90 · G94)는 견주지 않았습니다.']),
      '근거가 「글로 확인하지 않음」인 뜻은 기계의 설명서에서 다시 확인하십시오. 옮긴 뒤 처음 돌릴 때는 공운전으로 확인하십시오.',
      'Heidenhain은 고를 수 없습니다. 대화식은 G-code를 읽지 않고, DIN/ISO는 이 앱이 읽지 않아 모릅니다.',
      '바꾼 파일은 만들지 않습니다. 코드 탭에서 줄을 고치면 고친 글로 다시 견줍니다.',
    ];
  }

  /** CSV의 두 표: 줄과 코드마다, 이동이 달라지는 자리마다 */
  private tables(): LoadCell[][][] {
    const { d, from, to, lathe } = this;
    const says = (c: Cell): LoadCell[] => {
      const r = readCell(c);
      return !r ? ['앱이 뜻을 모름', '', ''] : [r.mean || '없는 코드', r.instead ? { file: r.instead } : '', r.proof];
    };
    const cells = this.port!.rows.flatMap((r) => r.lines.map((l): [number, LoadCell[]] => [l, [{ line: l }, r.code === '?' ? '앱이 읽지 못한 글' : { file: r.code }, KIND[r.kind], ...says(r.from), ...says(r.to), { file: sourceLine(d.nc!.source, l).trim() }]]));
    cells.sort((a, b) => a[0] - b[0]);
    const u = unitLabel(d.scene.units);
    const inch = d.nc!.units === 'inch';
    const moved = Array.from({ length: Math.max(0, this.count) }, (_, k): LoadCell[] => {
      const s = this.shiftOf(k);
      const l = [...this.sourceRows(k, 0), ...this.sourceRows(k, 1)][0];
      return [l === undefined ? '' : { line: l }, s.far > 1e-4 ? [s.far, inch ? 4 : 3] : '', { file: s.codes.join(' ') }];
    });
    const [a, b] = [{ file: lathe ? systemOf(from, lathe.sys) : nameOf(from) }, { file: lathe ? systemOf(to, setOf(this.key).sys) : nameOf(to) }];
    return [
      [['줄', '코드', '갈래', '지금 컨트롤러', '대신', '근거', '받는 컨트롤러', '대신', '근거', '글'], ['', '', '', a, '', '', b, '', '', ''], ...cells.map(([, c]) => c)],
      ...(moved.length ? [[['이동이 달라지는 줄', `끝점의 거리(${u})`, '코드'], ...moved] as LoadCell[][]] : []),
      [['견주지 않은 것'], ...this.unseen(this.port!).map((t): LoadCell[] => [t])],
    ];
  }
}

export const startPort = (p: InfoPanel, d: NcDoc): void => begin(p, d, () => new PortView(p, d));

/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts). 받는 컨트롤러를 고른 적이 있어야 본다: 고르지 않았으면 처음 보이는 이름으로 견주지 않는다 */
export async function portLine(d: NcDoc, calls: string, alive: () => boolean): Promise<CheckLine | null> {
  const nc = d.nc!;
  const from = nc.kind === 'gcode' ? portFrom(nc.dialect) : null;
  const blind = (t: string): CheckLine => checkLine('port', { looked: false, count: 0, seen: [], gaps: [[t]] });
  if (!from || (nc.lathe && nc.dialect === 'grbl')) return blind('이 형식의 프로그램은 다른 컨트롤러와 견주지 않습니다.');
  let told: Record<string, unknown> | null = null;
  try {
    told = storedObject(localStorage.getItem(KEY));
  } catch {
    /* 저장소를 못 쓰면 고른 적이 없는 것과 같다 */
  }
  const lathe: LatheFrom | null = nc.lathe ? { ctl: from as LatheCtl, sys: nc.latheSystem ?? 'A' } : null;
  const to: Target | undefined = lathe ? LATHE_CTLS.find((k) => k === told?.turn) : PORT_CTLS.find((k) => k === told?.to);
  if (!to) return blind('받는 컨트롤러를 고르지 않았습니다. 돌릴 기계가 이 프로그램의 컨트롤러와 다르면 정보 탭의 「다른 컨트롤러로 옮기기 전 점검」에서 고르십시오.');
  const seen: Mixed[] = [[`${nameOf(from)}의 프로그램으로 읽고 ${nameOf(to)}에서 어떻게 읽는지 견줬습니다.`]];
  if (to === from && !lathe) return checkLine('port', { looked: true, count: 0, seen: [[`받는 컨트롤러가 이 프로그램의 컨트롤러와 같습니다(${nameOf(to)}).`]], gaps: [] });
  const set = { ...setOf(lathe ? `lathe-${to as LatheCtl}` : (to as PortCtl)), front: calls === 'front' };
  const text = (i: number): string => ((s) => (MARKS.some((m) => s.includes(m)) ? '' : s))(sourceLine(nc.source, i));
  const coarse = !!d.ncOptions.integerUnits;
  const r = await sliced(lathe ? latheCheck(nc.source.lineCount, text, lathe, to as LatheCtl, set, coarse) : portCheck(nc.source.lineCount, text, from, to as PortCtl, set, coarse), alive);
  if (!r) return null;
  const first = r.rows.find((x) => x.kind !== 'maybe');
  const maybe = countOf(r, 'maybe');
  return checkLine('port', {
    looked: true,
    count: countOf(r, 'other', 'none'),
    seen,
    worst: first ? { line: first.lines[0]!, text: joinMixed([[{ file: first.code }], [KIND[first.kind]]]) } : null,
    gaps: maybe ? [[`어떻게 읽는지 모르는 줄 ${fmtInt(maybe)}개`]] : [],
  });
}
