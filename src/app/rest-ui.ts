/**
 * 641차: 남은 살 깎기 — 공구 탭의 단추를 누를 때 받는 조각. 길은 src/rest.ts(워커), 글은 src/rest-write.ts, 깎인 데와 반경 보정은 깎기 탭의 값 그대로(sim.ts swapParts).
 *
 * - 공구와 깎는 값은 비어 있고 앱이 짐작하지 않는다. 보정을 켠 길이 도면의 윤곽인지, 가운데 길이 만든 벽을 늘여 만나는 귀로 볼지는 묻는다. 답하지 않으면 그 귀는 짓지 않는다.
 * - 지은 글은 다시 읽어, 적으려던 길 그대로이고(sameRest) 벽과 살에 대한 약속을 지킬 때만(checkRest) 저장할 수 있다. 본 프로그램은 고치지 않는다.
 * - 3D의 새 길은 상자를 닫아도 남고, 상자를 다시 열어 지운다.
 * - 650차: 도면에서 지어 연 문서(d.drawnBy)면 그 도면의 윤곽을 그대로 쓰고 귀의 모양을 묻지 않는다. 높이는 지을 때 넣은 것이다.
 * - 642차: 저장할 파일로 「본 프로그램 뒤에 이은 한 파일」을 고르면 확인을 마친 새 프로그램을 본 프로그램에 잇고(src/rest-join.ts), 다시 읽어 두 프로그램의 이동이 그대로일 때만 저장한다.
 */
import './edit.css';
import type { LineSet3d } from 'opencad-viewer3d';
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../model';
import type { RestAsk, RestFault, RestMade, RestPlace, RestWhy } from '../rest';
import { byWords, chainRest, checkChain } from '../rest-join';
import { sameRest, writeRest, type RestText, type RestTool } from '../rest-write';
import type { Why } from '../restart';
import { eachChord, type SimMoves } from '../sim/engine';
import { widenMoves, type CompAs } from '../sim/via';
import type { RestJob, RestReply } from '../worker/rest.worker';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, pathOrigin, unitLabel, type NcDoc } from './doc';
import { bytesOf, withExport } from './doc-late';
import { h, loadDone, loadFailed, mixSpan } from './dom';
import { readJson, toolName } from './faces';
import { mix } from './filetext';
import { ANY, COUNT, MONEY, SIZE, formOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { REST } from './kit-ui';
import type { LoadCell } from './load-ui';
import type { InfoPanel } from './panel-info';
import { errorParts, workerFault, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions } from './settings';
import { bluntOf } from './shape-setup';
import type { SimView } from './sim';
import { openModal } from './url-dialog';

const KEY = 'opencad-nc.rest';
const FILES = 200;
/** 이보다 얇게 남은 살은 세지 않는다(mm) */
const LEAST = 0.05;
const NUMBERS = ['dia', 'teeth', 'flute', 'reach', 'h', 'spin', 'feed', 'plunge', 'down', 'side', 'leave', 'corner', 'safe', 'near', 'top', 'least'] as const;
type Key = (typeof NUMBERS)[number];
/** 넣은 값(길이는 문서의 단위). 비우면 null */
type Values = Record<Key, number | null> & { call: string; walls: boolean; /** 642차: 본 프로그램 뒤에 이은 한 파일로 저장 */ one: boolean };
const valuesIn = (v: Record<string, unknown>): Values => ({
  ...(Object.fromEntries(NUMBERS.map((k) => [k, typeof v[k] === 'number' && Math.abs(v[k]) < 1e6 ? v[k] : null])) as Record<Key, number | null>),
  call: typeof v.call === 'string' ? v.call.slice(0, 32) : '',
  walls: v.walls === true,
  one: v.one === true,
});
type Store = Record<string, Values>;
const read = (): Store => ((v) => Object.fromEntries(Object.entries(plain(v) ? v : {}).flatMap(([k, x]) => (plain(x) ? [[k, valuesIn(x)]] : []))))(readJson<unknown>(KEY, {}));

/** 꼭 넣어야 하는 것과 그 이름 */
const NEEDED: readonly (readonly [Key, string])[] = [['dia', '지름'], ['flute', '날 길이'], ['reach', '홀더 밖 길이'], ['spin', '회전수'], ['feed', '깎는 이송'], ['plunge', '내려가는 이송'], ['down', '한 번에 내려가는 깊이'], ['side', '옆으로 먹는 폭'], ['leave', '벽에 남길 여유'], ['safe', '안전 높이'], ['near', '이송으로 내려가기 시작하는 높이']];
const WHY: Record<RestWhy, string> = {
  part: '공구가 들어가는 데까지만 깎습니다. 더 좁은 데에는 더 가는 공구가 필요합니다.',
  narrow: '이 공구로는 더 깎이지 않습니다.',
  slot: '이 자리나 바로 곁에서 공구의 온 폭을 먹어야 합니다. 홈을 파듯 깎아도 되면 옆으로 먹는 폭에 공구 지름을 넣으십시오.',
  entry: '이미 깎인 자리에서 내려가 벽에 비스듬히 다가갈 틈이 없습니다. 더 가는 공구로 지으십시오.',
  flute: '날 길이가 모자랍니다.',
  reach: '홀더 밖 길이가 모자라 홀더가 소재에 닿습니다.',
  stock: '벽 전체에 여유가 남아 있습니다. 정삭을 마친 프로그램에서 짓거나, 벽에 남길 여유에 그 두께보다 큰 값을 넣으십시오.',
  round: '벽을 낸 공구의 날 끝이 평평하지 않습니다. 평 엔드밀로 마저 깎으면 이 귀에서만 바닥 귀의 둥근 데가 없어집니다.',
  foreign: '윤곽을 모르는 살이 곁에 있어 짓지 않았습니다.',
};
const FAULT: Record<RestFault, string> = {
  plunge: '깎이지 않은 데로 곧장 내려갑니다.',
  rapid: '소재 높이에서 급속으로 움직입니다.',
  wall: '윤곽보다 벽에 가까이 지나갑니다.',
  deep: '바닥보다 깊이 내려갑니다.',
  left: '깎은 뒤 남은 살이 셈한 것보다 두껍습니다.',
};
const SHOWN = 8;
const PRINTED = 60;

/** 워커 하나로 물음 하나. 그만두면 null */
function ask<T extends 'made' | 'checked'>(job: RestJob, want: T, say: (done: number) => void, signal: AbortSignal): Promise<Extract<RestReply, { type: T }> | null> {
  return new Promise((done, fail) => {
    const w = new Worker(new URL('../worker/rest.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-rest' });
    const end = (run: () => void): void => {
      w.terminate();
      signal.removeEventListener('abort', stop);
      run();
    };
    const stop = (): void => end(() => done(null));
    signal.addEventListener('abort', stop);
    w.onmessage = ({ data: m }: MessageEvent<RestReply>) => (m.type === 'progress' ? say(m.done) : m.type === want && end(() => done(m as Extract<RestReply, { type: T }>)));
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      end(() => fail(new Error(workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'))));
    };
    w.postMessage(job);
  });
}

interface Done {
  made: RestMade;
  ask: RestAsk;
  text: RestText | null;
  now: NcPayload | null;
  /** 짓지 못한 까닭 */
  whys: Why[];
  /** 642차: 본 프로그램에 이은 한 파일(잇지 않았으면 null). 바이트가 없으면 whys가 까닭이다 */
  one: { bytes: Uint8Array<ArrayBuffer> | null; whys: Why[] } | null;
  tool: RestTool;
}

export function startRest(p: Pick<InfoPanel, 'host' | 'doc'>, d: NcDoc): void {
  const nc = d.nc!;
  const { moves: m } = nc;
  const inch = nc.units === 'inch';
  const mm = inch ? 25.4 : 1;
  const u = unitLabel(d.scene.units);
  const digits = inch ? 4 : 3;
  const len = (v: number): string => fmtNum(v, digits);
  let store = read();
  const sheet = d.drawnBy?.nc === nc ? d.drawnBy : null;
  // 지어 연 문서는 이름이 모두 같다: 높이와 귀는 앞의 것이 아니라 지금 도면의 것이다
  let v = { ...(store[d.name] ?? valuesIn({})), ...(sheet ? { safe: sheet.safe, near: sheet.near, top: sheet.top, corner: null, walls: false } : {}) };
  let job: AbortController | null = null;
  let done: Done | null = null;
  let live = true;
  /** 가운데 길의 벽이 만든 귀가 있으면 물음을 보인다 */
  let asks = v.walls;
  const cuts = (i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
  let first = 0;
  while (first < m.count && !cuts(first)) first++;

  const put = (patch: Partial<Values>): void => {
    const was = store;
    v = { ...v, ...patch };
    const { [d.name]: _, ...rest } = store;
    const old = Object.entries(rest);
    store = { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [d.name]: v };
    saveValue(KEY, store, was, read);
  };

  // ── 상자 ──
  const about = h('p', {}, '큰 공구가 들어가지 못해 안쪽 귀에 남긴 살을 작은 평 엔드밀로 마저 깎는 프로그램을 짓습니다. 큰 공구가 이미 지나간 자리에서 내려가 벽을 따라 돌고 나옵니다. 본 프로그램은 고치지 않고 새 파일로 저장합니다. 앱이 짐작하는 값은 없습니다.');
  const { num, text, pick, row } = formOf(() => stale());
  const form = h('div', { class: 'pl-form' });
  const speeds = h('p', { class: 'ce-note' });
  const told = h('p', { class: 'hint', role: 'status' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const button = (label: string, look: string, off = false): HTMLButtonElement => h('button', { class: look, type: 'button', disabled: off }, label);
  const go = button('남은 살을 찾아 길 짓기', 'btn small');
  const stop = button('그만두기', 'btn small');
  const wipe = button('3D의 새 길 지우기', 'btn small');
  const save = button('새 파일로 저장', 'tbtn primary', true);
  const show = button('3D에서 새 길 보기', 'tbtn outline', true);
  const print = button('인쇄', 'tbtn outline', true);
  const csv = button('CSV로 저장', 'tbtn outline', true);
  const no = button('닫기', 'tbtn outline');
  stop.hidden = true;
  wipe.hidden = !d.drawn;
  const head = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  type Line = (line: number) => Node;
  const at: Line = (line) => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    b.addEventListener('click', () => {
      leave();
      p.host.selectLine(line, undefined, true);
    });
    return b;
  };
  const lineOnly: Line = (line) => mixSpan(lineAtLabel(d, line));

  function draw(): void {
    const n = (key: Key, label: string, shown: string, range: Parameters<typeof num>[3], holder = ''): HTMLElement => num(label, shown, v[key], range, (x) => put({ [key]: x }), holder);
    const l = (t: string): string => `${t}(${u})`;
    form.replaceChildren(
      row('마저 깎을 공구', h('span', {}, '마저 깎을 공구(평 엔드밀)'), text('공구 번호나 이름', '공구 번호나 이름', v.call, (call) => put({ call })), n('dia', '작은 공구의 지름', l('지름'), SIZE), n('teeth', '작은 공구의 날 수', '날 수', COUNT), n('flute', '작은 공구의 날 길이', l('날 길이'), SIZE), n('reach', '작은 공구의 홀더 밖 길이', l('홀더 밖 길이'), SIZE), ...(nc.kind === 'gcode' && nc.dialect !== 'siemens' && nc.dialect !== 'grbl' ? [n('h', '길이 보정 번호(H)', '길이 보정 번호(H)', COUNT, '공구 번호')] : [])),
      row('회전수와 이송', h('span', {}, '회전수와 이송'), n('spin', '회전수', '회전수', COUNT), n('feed', '깎는 이송', `깎는 이송(${u}/min)`, SIZE), n('plunge', '내려가는 이송', `내려가는 이송(${u}/min)`, SIZE)),
      row('먹는 양', h('span', {}, '먹는 양'), n('down', '한 번에 내려가는 깊이', l('한 번에 내려가는 깊이'), SIZE), n('side', '옆으로 먹는 폭', l('옆으로 먹는 폭'), SIZE), n('leave', '벽에 남길 여유', l('벽에 남길 여유'), MONEY), n('corner', '도면의 귀 반지름', l('도면의 귀 반지름'), SIZE, '없음')),
      row('높이', h('span', {}, `높이(Z, ${u})`), n('safe', '안전 높이', '안전 높이', ANY), n('near', '이송으로 내려가기 시작하는 높이', '이송으로 내려가기 시작하는 높이', ANY), n('top', '소재 윗면의 높이', '소재 윗면', ANY, known === null ? '' : len(known).replaceAll(',', ''))),
      row(
        '저장할 파일',
        h('span', {}, '저장할 파일'),
        pick('저장할 파일', v.one ? 'one' : '', [['', '남은 살만 깎는 새 파일'], ['one', '본 프로그램 뒤에 이은 한 파일']], (x) => {
          put({ one: x === 'one' });
          if (done?.text) void link(done);
        }),
      ),
      row('세지 않을 살', h('span', {}, '세지 않을 살'), n('least', '이보다 얇게 남은 살은 두기', l('이보다 얇으면 두기'), SIZE, fmtNum(LEAST / mm, digits))),
      ...(nc.compRuns?.length
        ? [
            row(
              '보정을 켠 줄에 적힌 길',
              h('span', {}, '보정을 켠 줄에 적힌 길'),
              pick('보정을 켠 줄에 적힌 길', d.compAs ?? '', [['', '모름(앱이 정함)'], ['outline', '도면의 윤곽(공구 반지름만큼 옮겨 깎음)'], ['center', '공구 중심의 길(그대로 깎음)']], (as) => {
                stale();
                if (as) d.compAs = as as CompAs;
                else delete d.compAs;
                void p.host.simLoader!().then((view) => (view as unknown as SimView).compChanged(), (e: unknown) => console.error(e));
              }),
            ),
          ]
        : []),
      ...(asks
        ? [
            row(
              '공구의 가운데 길이 만든 벽',
              h('span', {}, '공구의 가운데 길이 만든 벽'),
              pick('공구의 가운데 길이 만든 벽', v.walls ? 'walls' : '', [['', '귀의 본래 모양을 모름(그 귀는 짓지 않음)'], ['walls', '두 벽을 늘여 만나는 데까지 깎을 귀']], (x) => {
                put({ walls: x === 'walls' });
                stale();
              }),
            ),
          ]
        : []),
      h('p', { class: 'ce-note' }, sheet ? '이 프로그램을 지은 도면의 선을 윤곽으로 씁니다. 귀가 둥글면 도면의 반지름까지만 깎습니다.' : '도면의 귀 반지름을 비우면 귀에 이 공구의 반지름이 남습니다. 도면에 반지름이 있으면 꼭 넣으십시오. 이송으로 내려가기 시작하는 높이는 소재 윗면보다 높아야 합니다.'),
      h('div', { class: 'share-actions' }, go, stop, wipe),
    );
    rate();
  }
  /** 아는 소재 윗면(어림했으면 null) */
  let known: number | null = null;
  /** 넣은 값의 절삭 속도와 날 하나의 이송: 잘못 넣은 자리를 눈으로 알 수 있게 */
  function rate(): void {
    const { dia, spin, feed, teeth } = v;
    speeds.replaceChildren(
      ...(dia && spin
        ? [h('span', {}, inch ? `절삭 속도 ${fmtNum((Math.PI * dia * spin) / 12, 0)} ft/min` : `절삭 속도 ${fmtNum((Math.PI * dia * spin) / 1000, 0)} m/min`), ...(feed && teeth ? [' · ', h('span', {}, `날 하나의 이송 ${fmtNum(feed / spin / teeth, digits + 1)} ${u}`)] : [])]
        : []),
    );
  }
  /** 값을 고쳤다: 앞의 답은 묵은 것이다 */
  function stale(): void {
    job?.abort();
    job = null;
    stop.hidden = true;
    done = null;
    for (const b of [save, show, print, csv]) b.disabled = true;
    out.replaceChildren();
    told.textContent = '';
    rate();
  }
  function finish(t: string | Node = ''): void {
    const had = document.activeElement === stop;
    job = null;
    stop.hidden = true;
    told.replaceChildren(t);
    if (had) go.focus({ preventScroll: true });
  }
  const leave = (): void => {
    live = false;
    job?.abort();
    close();
  };

  // ───────────────────────── 셈 ─────────────────────────

  /** 넣은 값에서 틀린 것(없으면 '') */
  function wrong(top: number | null): string | Node {
    const lacks = [...(v.call.trim() || nc.dialect === 'grbl' ? [] : ['공구 번호나 이름']), ...NEEDED.flatMap(([k, name]) => (v[k] === null ? [name] : [])), ...(top === null ? ['소재 윗면'] : [])];
    if (lacks.length) return h('span', {}, h('span', {}, '넣지 않은 값'), ': ', ...lacks.flatMap((t, k) => [...(k ? [', '] : []), h('span', {}, t)]));
    if (v.corner !== null && v.corner < v.dia! / 2 - 1e-9) return '도면의 귀 반지름보다 공구의 반지름이 큽니다. 더 가는 공구를 쓰십시오.';
    if (v.down! > v.flute! + 1e-9) return '한 번에 내려가는 깊이가 날 길이보다 깊습니다.';
    if (v.near! <= top!) return '이송으로 내려가기 시작하는 높이가 소재 윗면보다 높지 않습니다.';
    if (v.safe! < v.near!) return '안전 높이가 이송으로 내려가기 시작하는 높이보다 낮습니다.';
    return '';
  }
  const again = async (bytes: Uint8Array, signal: AbortSignal, more: { steps?: boolean; again?: boolean } = {}): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...settingsOpenOptions(p.host.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect } : {}), from: undefined, ...more };
    return (await client.open(d.name, bytes.slice().buffer, opts).finally(() => client.dispose())).nc ?? null;
  };
  const movesOf = (x: NcPayload): SimMoves => ({ count: x.moves.count, kind: x.moves.kind, points: x.moves.points, tool: x.moves.tool, flags: x.moves.flags, arc: x.moves.arc, arcCenter: x.arcs.center, arcPlane: x.arcs.plane, arcSweep: x.arcs.sweep });

  async function run(): Promise<void> {
    stale();
    const { signal } = (job = new AbortController());
    const percent = h('span', { 'aria-hidden': 'true' });
    const alive = (): boolean => !signal.aborted && live && p.doc === d;
    const say = (x: number): void => void (percent.textContent = ` ${Math.min(99, Math.floor(x * 100))}%`);
    told.replaceChildren(h('span', {}, '남은 살을 찾는 중입니다.'), percent);
    stop.hidden = false;
    stop.focus({ preventScroll: true });
    try {
      const view = (await p.host.simLoader!()) as unknown as SimView;
      if (!alive()) return;
      if (d.job) return finish('여러 파일을 함께 연 작업에서는 짓지 않습니다. 한 파일로 펼쳐 저장한 뒤 그 파일을 여십시오.');
      const parts = first >= m.count ? [] : view.swapParts(d, m.tool[first]!, {});
      if (typeof parts === 'string') return finish(parts);
      const part = parts[0];
      if (!part) return finish('깎는 이동을 깎아 볼 수 없습니다.');
      const { req, comp, rows } = part;
      const used = new Set<number>();
      let tilted = parts.length > 1 || !!req.moves.back;
      for (let i = 0; i < m.count; i++) {
        if (!cuts(i)) continue;
        used.add(m.tool[i]!);
        tilted ||= !!(req.moves.flags[i]! & FLAG_MACHINE_EST);
      }
      if (tilted) return finish('기울인 면이 있거나 여러 면에서 깎는 프로그램은 아직 하지 않습니다.');
      known = part.guessed ? null : req.grid.top;
      const top = v.top ?? known;
      const own = rows.find((r) => used.has(r.number) && (/^\d+$/.test(v.call.trim()) ? r.number === Number(v.call) : nc.tools.find((t) => t.number === r.number)?.name === v.call.trim()));
      const bad = wrong(top) || (own && own.diameterFrom !== 'default' && Math.abs(own.tool.diameter - v.dia!) > 1e-3 / mm ? mixSpan(mix`본 프로그램이 그 번호로 부르는 공구의 지름이 다릅니다. 새 공구에는 다른 번호를 넣으십시오: ${{ file: toolName(d, own.number)[0] }} ø${len(own.tool.diameter)}`) : '');
      if (bad) {
        draw();
        return finish(bad);
      }
      const blind = rows.filter((r) => used.has(r.number) && r.diameterFrom === 'default');
      if (blind.length) return finish(mixSpan(mix`지름을 모르는 공구가 있어 어디까지 깎였는지 알 수 없습니다. 깎기 탭의 공구 표에 넣으십시오: ${{ file: blind.map((r) => toolName(d, r.number)[0]).join(', ') }}`));
      const dull = bluntOf(nc, rows.filter((r) => used.has(r.number)));
      if (dull.size) return finish(mixSpan(mix`날 끝의 꼴을 모르는 공구가 있어 벽과 바닥 사이가 둥근지 알 수 없습니다. 깎기 탭의 공구 표에서 고르십시오: ${{ file: [...dull].map((x) => toolName(d, x)[0]).join(', ') }}`));
      if (comp?.plan.steps.some((s) => s.why === 'ask')) return finish('반경 보정을 켠 길이 도면의 윤곽인지 알 수 없습니다. 「보정을 켠 줄에 적힌 길」을 고르십시오.');
      const via = comp?.via ?? null;
      const asked: RestAsk = {
        written: { ...req.moves, line: m.line },
        path: via ? widenMoves(req.moves, via) : req.moves,
        of: via ? via.of : Int32Array.from({ length: m.count }, (_, i) => i),
        plan: comp ? { steps: comp.plan.steps } : null,
        tools: rows.map((r) => ({ number: r.number, tool: r.tool, sure: r.diameterFrom !== 'default' })),
        top: top!,
        dia: v.dia!,
        flute: v.flute!,
        reach: v.reach!,
        down: v.down!,
        side: v.side!,
        leave: v.leave!,
        corner: v.corner,
        walls: v.walls,
        ...(sheet ? { rims: sheet.rims } : {}),
        least: v.least ?? LEAST / mm,
        mm,
      };
      const got = await ask({ type: 'make', ask: asked }, 'made', (x) => say(x * 0.7), signal);
      if (!got || !alive()) return;
      const { made } = got;
      const tool: RestTool = { call: v.call.trim() || '0', h: v.h, dia: v.dia!, spin: v.spin!, feed: v.feed!, plunge: v.plunge!, safe: v.safe!, near: v.near! };
      done = { made, ask: asked, text: null, now: null, whys: [], one: null, tool };
      if (made.unknown && !asks) {
        asks = true;
        draw();
      }
      if (made.cuts.length) {
        told.replaceChildren(h('span', {}, '지은 글을 다시 읽어 확인하는 중입니다.'), percent);
        await prove(done, signal, alive, say);
        if (!alive()) return;
        if (v.one && done.text) await chain(done, signal, alive);
        if (!alive()) return;
      }
      paint(done);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      finish(mixSpan(mix`남은 살을 찾지 못했습니다: ${errorParts(e)}`));
    }
  }
  /** 글을 짓고, 다시 읽어 길과 상태와 벽을 본다 */
  async function prove(x: Done, signal: AbortSignal, alive: () => boolean, say: (v: number) => void): Promise<void> {
    const line = x.made.places.find((q) => q.cut >= 0)!.line;
    const move = Math.max(0, m.line.indexOf(line));
    const w = await sliced(writeRest(nc, move, x.made.cuts, x.tool, d.name), alive);
    if (!w) return;
    if (!w.ok) return void (x.whys = w.whys);
    say(0.75);
    const now = await again(new TextEncoder().encode(w.made.text), signal);
    if (!now || !alive()) return void (x.whys = [{ text: '지은 글을 읽지 못했습니다.', line: -1 }]);
    const bad = sameRest(nc, now, w.made, x.tool, move);
    if (bad) return void (x.whys = [{ text: bad.text, line: -1 }]);
    const seen = await ask({ type: 'check', ask: x.ask, made: { places: x.made.places, guards: x.made.guards }, path: movesOf(now), near: x.tool.near }, 'checked', (q) => say(0.8 + q * 0.2), signal);
    if (!seen) return;
    if (seen.fault) return void (x.whys = [{ text: FAULT[seen.fault.fault], line: -1 }]);
    [x.text, x.now] = [w.made, now];
  }

  /** 642차: 확인을 마친 새 프로그램을 본 프로그램에 잇고, 다시 읽어 두 프로그램의 이동이 그대로인지 본다 */
  async function chain(x: Done, signal: AbortSignal, alive: () => boolean): Promise<void> {
    const no = (whys: Why[]): void => void (x.one = { bytes: null, whys });
    const steps = byWords(nc);
    const lost: Why[] = [{ text: '지은 글을 읽지 못했습니다.', line: -1 }];
    const [first, last] = [await bytesOf(d), new TextEncoder().encode(x.text!.text)];
    // 이 두 컨트롤러는 돈 차례가 있어야 잇는다
    const [main, rest] = steps ? [await again(first, signal, { steps }), await again(last, signal, { steps })] : [nc, x.now];
    if (!alive()) return;
    if (!main || !rest) return no(lost);
    const got = await sliced(chainRest({ doc: main, bytes: first, box: null }, { doc: rest, bytes: last, box: null }, x.tool.call), alive);
    if (!got) return;
    /** 본 프로그램의 줄만 화면에서 갈 수 있다 */
    const mine = (l: readonly (Why & { part?: number })[]): Why[] => l.map((w) => ({ text: w.text, line: w.part === 0 ? w.line : -1 }));
    if (!got.ok) return no(mine(got.whys));
    const now = await again(got.made.bytes, signal, { again: true, ...(steps ? { steps } : {}) });
    if (!alive()) return;
    if (!now) return no(lost);
    const bad = await sliced(checkChain(main, now, got.made), alive);
    if (!alive()) return;
    if (bad) return no(mine([bad]));
    x.one = { bytes: got.made.bytes, whys: mine(got.made.notes) };
  }
  /** 저장할 파일을 바꿨다: 찾은 살과 지은 길은 그대로 두고 잇기만 한다 */
  async function link(x: Done): Promise<void> {
    x.one = null;
    job?.abort();
    if (!v.one) return paint(x);
    const { signal } = (job = new AbortController());
    const alive = (): boolean => !signal.aborted && live && p.doc === d;
    save.disabled = true;
    told.replaceChildren('본 프로그램에 잇는 중입니다.');
    try {
      await chain(x, signal, alive);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      x.one = { bytes: null, whys: [{ text: '지은 글을 읽지 못했습니다.', line: -1 }] };
    }
    if (alive()) paint(x);
  }

  // ───────────────────────── 답 ─────────────────────────

  const cutPlaces = (x: Done): RestPlace[] => x.made.places.filter((q) => q.cut >= 0);
  function paint(x: Done): void {
    out.replaceChildren(...answer(x, at, true));
    show.disabled = !x.text;
    save.disabled = v.one ? !x.one?.bytes : !x.text;
    for (const b of [print, csv]) b.disabled = !x.made.places.length;
    const all = x.made.places.length;
    finish(all ? (x.text ? `살이 남은 자리 ${fmtInt(all)}곳 가운데 ${fmtInt(cutPlaces(x).length)}곳을 마저 깎습니다.` : `살이 남은 자리 ${fmtInt(all)}곳. 지은 길이 없습니다.`) : '세어야 할 만큼 살이 남은 귀가 없습니다.');
  }
  const whyText = (q: RestPlace): string => (q.why === null ? '' : WHY[q.why]);
  const did = (x: Done, q: RestPlace): string => (q.cut < 0 ? '짓지 않음' : !x.text ? '길을 지었으나 쓰지 않음' : q.why ? '일부만 깎음' : '마저 깎음');
  const needText = (q: RestPlace): string => (q.why === 'flute' || q.why === 'reach' ? `있어야 하는 길이 ${len(q.need)} ${u}` : q.why === 'stock' ? `남은 여유 ${len(q.need)} ${u}` : '');
  function answer(x: Done, line: Line, screen: boolean): HTMLElement[] {
    const { made } = x;
    const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, ...c);
    const title = (t: string): HTMLElement => (screen ? head(t) : h('h2', {}, t));
    const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
    const one = (q: RestPlace, k: number): HTMLElement =>
      h(
        'tr',
        {},
        cell(fmtInt(k + 1)),
        cell(`X${len(q.at[0])} Y${len(q.at[1])} Z${len(q.at[2])}`),
        cell(len(q.before)),
        cell(len(q.after)),
        h('td', {}, line(q.line)),
        h('td', { class: q.why === null ? null : 'wrap rm-why' }, ...(q.why === null ? [h('span', {}, did(x, q))] : [h('b', {}, did(x, q)), ' ', h('span', {}, whyText(q)), ...(needText(q) ? [' ', h('span', {}, needText(q))] : [])])),
      );
    const table = (rows: HTMLElement[]): HTMLElement => h('div', { class: screen ? 'table-wrap' : null }, h('table', { class: screen ? 'grid ce-table' : null, 'aria-label': '살이 남은 자리' }, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '번호'), h('th', { class: 'num' }, '자리'), h('th', { class: 'num' }, `남은 살(${u})`), h('th', { class: 'num' }, `깎은 뒤(${u})`), h('th', {}, '벽을 낸 줄'), h('th', {}, '한 일'))), h('tbody', {}, ...rows)));
    const n = made.places.length;
    const shown = screen ? Math.min(n, d.shown?.rest ?? SHOWN) : Math.min(n, PRINTED);
    const list = (l: readonly HTMLElement[]): HTMLElement => h('ul', { class: screen ? 'rs-why' : null }, ...l);
    const more = button('더 보기', 'btn small');
    more.addEventListener('click', () => {
      (d.shown ??= {}).rest = Math.min(n, shown + 200);
      out.replaceChildren(...answer(x, line, true));
      out.focus({ preventScroll: true });
    });
    const levels = made.cuts.reduce((k, c) => Math.max(k, c.levels), 0);
    const time = x.now ? x.now.stats.time - x.now.stats.toolChangeTime : 0;
    return [
      ...(x.whys.length ? [h('p', { class: 'ud-error' }, h('b', {}, '새 프로그램을 내지 않습니다.')), list(x.whys.map((w) => h('li', {}, h('span', {}, w.text), ...(w.line < 0 ? [] : [' ', line(w.line)]))))] : []),
      ...(n ? [title('살이 남은 자리'), table(made.places.slice(0, shown).map(one))] : []),
      ...(shown < n ? [screen ? h('div', { class: 'share-actions' }, more) : note(`… ${fmtInt(n - shown)}개 더`)] : []),
      ...(made.unknown ? [h('p', { class: screen ? 'ud-error' : null }, h('b', {}, `공구의 가운데 길만 적은 벽이 만든 귀가 ${fmtInt(made.unknown)}곳 더 있습니다.`), ' ', h('span', {}, '큰 공구가 낸 둥근 귀가 도면의 모양인지, 더 뾰족해야 하는지 프로그램만 봐서는 알 수 없습니다. 「공구의 가운데 길이 만든 벽」을 고르면 그 귀도 짓습니다.'))] : []),
      ...(made.bare ? [note('이 프로그램에는 반경 보정을 켠 윤곽도, 벽이 만나는 귀도 없습니다.')] : []),
      ...(made.cuts.length ? [plan(x)] : []),
      ...(x.text
        ? [
            title('새 프로그램'),
            list([
              h('li', {}, h('b', {}, '처음에는 Z를 소재 위로 올리고 허공에서 한 번 돌려 보십시오.')),
              h('li', {}, h('span', {}, `귀마다 많으면 ${fmtInt(levels)}층으로 나눠 깎습니다. 옆으로 먹는 두께는 귀의 끝에서도 넣은 폭을 넘지 않습니다.`)),
              ...(time > 0 ? [h('li', {}, h('span', {}, `예상 시간 ${fmtNum(time / 60, 1)}분(공구를 바꾸는 시간은 빼고)`))] : []),
              ...(x.text.h !== null ? [h('li', {}, h('span', {}, `공구 길이 보정 H${x.text.h}에 새 공구의 길이를 재서 넣으십시오.`))] : []),
              ...(x.one ? [] : [h('li', {}, h('span', {}, '프로그램 번호(O)는 넣지 않았습니다. 기계에 넣을 때 본 프로그램과 다른 번호를 붙이십시오.'))]),
              ...x.text.notes.map((w) => h('li', {}, h('b', {}, w.text), ...(w.line < 0 ? [] : [' ', line(w.line)]))),
            ]),
          ]
        : []),
      ...(x.one
        ? [
            title('본 프로그램 뒤에 이은 한 파일'),
            ...(x.one.bytes
              ? [
                  list([
                    h('li', {}, h('span', {}, '본 프로그램을 끝까지 돈 뒤 공구를 올리고 새 공구로 바꿔 남은 살을 깎습니다. 다시 읽어 두 프로그램의 이동이 그대로인지 확인했습니다.')),
                    h('li', {}, h('b', {}, '프로그램 번호와 이름은 본 프로그램과 같습니다. 기계에 넣으면 본 프로그램을 덮습니다.')),
                    ...x.one.whys.map((w) => h('li', {}, h('span', {}, w.text), ...(w.line < 0 ? [] : [' ', line(w.line)]))),
                  ]),
                ]
              : [h('p', { class: screen ? 'ud-error' : null }, h('b', {}, '한 파일로 잇지 못했습니다.'), ' ', h('span', {}, '「저장할 파일」에서 남은 살만 깎는 새 파일을 고르면 따로 저장할 수 있습니다.')), list(x.one.whys.map((w) => h('li', {}, h('span', {}, w.text), ...(w.line < 0 ? [] : [' ', line(w.line)]))))]),
          ]
        : []),
      ...(n
        ? [
            title('알아 둘 것'),
            note('남은 살은 윤곽에서 공구가 지나간 데까지의 가장 먼 거리입니다. 지은 글을 다시 읽어, 내려가는 자리와 급속이 지나는 자리에 살이 없고, 벽을 넣은 여유보다 가까이 지나지 않고, 남은 살이 표와 같은지 확인했을 때만 저장할 수 있습니다.'),
            note('공구가 휘거나 떠는 것, 바이스와 클램프에 닿는 것은 보지 않습니다. 벽에 붙지 않고 바닥 가운데에 남은 살과 기운 면은 깎지 않습니다.'),
          ]
        : []),
    ];
  }
  /** 위에서 본 그림: 벽과 새 길과 자리의 번호 */
  function plan(x: Done): HTMLElement {
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
      el.append(...c);
      return el;
    };
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const seen = (a: number, b: number): string => {
      [box[0], box[1], box[2], box[3]] = [Math.min(box[0]!, a), Math.min(box[1]!, -b), Math.max(box[2]!, a), Math.max(box[3]!, -b)];
      return `${a.toFixed(3)} ${(-b).toFixed(3)}`;
    };
    /** 원호는 여덟 토막으로 */
    const bow = (cx: number, cy: number, r: number, a0: number, sweep: number): string => Array.from({ length: 8 }, (_, k) => `L${seen(cx + r * Math.cos(a0 + (sweep * (k + 1)) / 8), cy + r * Math.sin(a0 + (sweep * (k + 1)) / 8))}`).join('');
    const walls = x.made.guards.flatMap((g) => g.walls.map((e) => `M${seen(e.ax, e.ay)}${e.r ? bow(e.cx, e.cy, e.r, e.a0, e.sweep) : `L${seen(e.bx, e.by)}`}`)).join('');
    let road = '';
    for (const c of x.made.cuts) {
      let [px, py] = [0, 0];
      for (const s of c.steps) {
        if (s.how === 0) road += `M${seen(s.x, s.y)}`;
        else if (s.arc) road += bow(s.arc.cx, s.arc.cy, Math.hypot(px - s.arc.cx, py - s.arc.cy), Math.atan2(py - s.arc.cy, px - s.arc.cx), s.arc.sweep);
        else road += `L${seen(s.x, s.y)}`;
        [px, py] = [s.x, s.y];
      }
    }
    const size = Math.max(box[2]! - box[0]!, box[3]! - box[1]!, 1e-6);
    const gap = size * 0.06;
    // 세로로 긴 부품도 그림이 화면보다 길어지지 않게 폭은 높이 이상으로
    const [wide, high] = [size + 2 * gap, box[3]! - box[1]! + 2 * gap];
    // 수는 벽을 가리지 않게 그림의 바깥쪽으로 조금 비킨다
    const away = (v: number): number => Math.sign(v) * size * 0.025;
    const marks = x.made.places.slice(0, PRINTED).map((q, k) => svg('text', { x: q.at[0] + away(q.at[0] - (box[0]! + box[2]!) / 2), y: -q.at[1] + away(-q.at[1] - (box[1]! + box[3]!) / 2) + size * 0.012, 'font-size': size * 0.035, 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(k + 1)));
    return h(
      'figure',
      { class: 'rm-plan', 'aria-label': '위에서 본 벽과 새 길' },
      svg('svg', { viewBox: [(box[0]! + box[2]! - wide) / 2, box[1]! - gap, wide, high].map((q) => q.toFixed(3)).join(' '), 'aria-hidden': 'true' }, svg('path', { d: walls, class: 'rm-wall' }), svg('path', { d: road, class: 'rm-road' }), svg('g', { translate: 'no' }, ...marks)) as unknown as HTMLElement,
      h('figcaption', { class: 'ce-note' }, '위에서 본 그림입니다. 가는 선이 벽, 굵은 선이 새 길이고, 수는 표의 번호입니다.'),
    );
  }

  // ───────────────────────── 3D · 종이 · 파일 ─────────────────────────

  function overlay(x: Done): void {
    const now = x.now!;
    const origin = pathOrigin(d.scene) ?? [0, 0, 0];
    const [cut, fast]: [number[], number[]] = [[], []];
    const path = movesOf(now);
    for (let i = 0; i < path.count; i++) {
      if (path.flags[i]! & FLAG_MACHINE_EST) continue;
      eachChord(path, i, 1, 0.01 / mm, (ax, ay, az, bx, by, bz) => {
        const to = path.kind[i] === MOVE_RAPID ? fast : cut;
        [ax, ay, az, bx, by, bz].forEach((q, k) => to.push(q - origin[k % 3]!));
      });
    }
    const name = '새 길';
    const set = (id: string, l: number[], width: number, dashed: boolean): LineSet3d => ({ id, name, group: name, positions: Float32Array.from(l), color: [0.95, 0.25, 0.75, 1], width, dashed, fit: false, origin: [...origin] as [number, number, number] });
    d.drawn = [set('rest-cut', cut, 4, false), set('rest-rapid', fast, 1.5, true)];
    redraw();
  }
  function redraw(): void {
    const view = p.host.viewer;
    if (view) p.host.applyDoc?.(d, view.getCamera());
  }
  function paper(): void {
    const now = done;
    if (!now) return;
    void import('./sheet').then(
      (x) => {
        loadDone(REST);
        const t = now.tool;
        const f = (name: string, q: string): (Node | string)[] => [' · ', h('span', {}, name), ' ', h('span', { translate: 'no' }, q)];
        void x.printNow(
          h('section', { class: 'sheet' }, h('h1', {}, '남은 살 깎기'), h('p', {}, h('span', { translate: 'no' }, d.name)), h('p', {}, h('span', {}, '공구'), ' ', h('span', { translate: 'no' }, `${/^\d+$/.test(t.call) ? `T${t.call}` : t.call} ø${len(t.dia)}`), ...f('회전수', `S${t.spin}`), ...f('깎는 이송', `F${t.feed}`), ...f('내려가는 이송', `F${t.plunge}`), ...f('한 번에 내려가는 깊이', len(now.ask.down)), ...f('옆으로 먹는 폭', len(now.ask.side)), ...f('벽에 남길 여유', len(now.ask.leave)), ...(now.ask.corner === null ? [] : f('도면의 귀 반지름', len(now.ask.corner))), ...f('안전 높이', `Z${len(t.safe)}`), ...f('소재 윗면', `Z${len(now.ask.top)}`)), ...answer(now, lineOnly, false)),
          () => live && done === now,
        );
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(REST, paper);
      },
    );
  }
  const tables = (x: Done): LoadCell[][][] => {
    const n = (q: number): LoadCell => [q, digits];
    return [[['번호', 'X', 'Y', 'Z', `남은 살(${u})`, `깎은 뒤(${u})`, '벽을 낸 줄', '한 일', '까닭', '비고'], ...x.made.places.map((q, k): LoadCell[] => [[k + 1, 0], n(q.at[0]), n(q.at[1]), n(q.at[2]), n(q.before), n(q.after), { line: q.line }, did(x, q), whyText(q), needText(q)])]];
  };

  draw();
  const close = openModal({
    parent: document.getElementById('app')!,
    title: '남은 살 깎기',
    body: [about, form, speeds, told, out],
    buttons: [save, show, print, csv, no],
    describe: about,
    first: form.querySelector<HTMLElement>('input')!,
    onCancel: () => {
      live = false;
      job?.abort();
    },
    spare: () => [document.querySelector<HTMLElement>('.kit-rest')],
  });
  no.addEventListener('click', leave);
  go.addEventListener('click', () => void run());
  stop.addEventListener('click', () => {
    job?.abort();
    finish('셈을 그만뒀습니다.');
  });
  wipe.addEventListener('click', () => {
    delete d.drawn;
    wipe.hidden = true;
    redraw();
    go.focus({ preventScroll: true });
  });
  show.addEventListener('click', () => {
    if (!done?.now) return;
    overlay(done);
    leave();
  });
  save.addEventListener('click', () => {
    const { text: t, one } = done ?? {};
    if (!t || (v.one && !one?.bytes)) return;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    if (v.one) {
      withExport('새 파일로 저장', (x) => x.saveText(d.name, `-with-rest${ext}`, one!.bytes!, '본 프로그램에 남은 살 깎기를 이은 한 파일을 저장했습니다. 프로그램 번호는 본 프로그램과 같습니다.'));
      return leave();
    }
    withExport('새 파일로 저장', (x) => x.saveText(d.name, `-rest${ext}`, new TextEncoder().encode(t.text), '남은 살을 깎는 프로그램을 새 파일로 저장했습니다. 본 프로그램은 그대로입니다.'));
    leave();
  });
  print.addEventListener('click', paper);
  csv.addEventListener('click', () => done && withExport('CSV로 저장', (x) => x.saveRest(d, tables(done!))));
}
