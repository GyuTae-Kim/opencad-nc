/**
 * 624차: 프로그램을 옮기고 · 돌리고 · 뒤집고 · 여러 벌 놓은 새 파일 — 코드 탭의 단추를 누를 때 받는 조각(짓는 셈은 src/place.ts).
 *
 * - 값을 넣고 「짓고 견주기」를 누르면 새 파일을 지어 다시 읽고, 이동 하나하나가 처음 길을 옮긴 것과 같을 때만 저장할 수 있다. 같지 않으면 어느 줄이 왜 안 되는지만 말한다.
 * - 저장하기 전에 처음과 새 범위, 위에서 본 그림, 기계의 이동 범위에 드는지, 바뀐 줄의 앞뒤를 보인다. 거울이면 하향 절삭이 상향 절삭으로 바뀌는 것을 알고 있다고 표시해야 한다.
 * - 칸을 고치면 지은 것을 버린다: 옛 값으로 지은 파일이 저장되지 않게.
 */
import './edit.css';
import { checkPlaced, codesOf, makePlaced, toolCalls, type PlaceAsk, type Placed } from '../place';
import type { Why } from '../restart';
import { G, PROOFS, at as cellAt, portFrom } from '../port';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, openNumber, openUnfold, withExport } from './doc-late';
import { h, loadDone, loadFailed, mixSpan } from './dom';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { COORD_RANGE, NUM_ANY, readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { reachOnce } from './reach-ui';
import { settingsOpenOptions, type NcSettings } from './settings';
import { openModal } from './url-dialog';

const TITLE = '프로그램 옮기고 돌리기';
const JOIN = '여러 프로그램을 한 파일로 합치기…';
const FIRST = 60;
const COUNT = [1, 100, '1~100 사이의 정수를 넣으십시오.'] as const;
const ANGLE = [-360, 360, '-360~360 사이의 수를 넣으십시오.'] as const;

/** 넣은 값은 이 창에서만 기억한다 */
let kept: Omit<PlaceAsk, 'only'> = { move: [0, 0, 0], turn: 0, center: [0, 0], mirror: null, mirrorAt: 0, count: [1, 1], pitch: [0, 0], order: 'tool', way: 'write' };

export function startPlace(p: InfoPanel, d: NcDoc): void {
  const app = p.host as unknown as { readonly doc: NcDoc | null; readonly settings: NcSettings };
  const nc = d.nc!;
  const u = unitLabel(d.scene.units);
  const can = codesOf(nc.dialect);
  const sie = nc.dialect === 'siemens';
  /** 상자가 열려 있나 */
  let open = true;
  /** 지금 짓는 것. 값을 고치거나 상자를 닫으면 버린다 */
  let job: AbortController | null = null;
  const at = (line: number): HTMLElement => mixSpan(lineAtLabel(d, line));

  // ── 칸 ──
  type Range = readonly [number, number, string];
  const inputs: HTMLInputElement[] = [];
  const num = (label: string, shown: string, value: number, range: Range = COORD_RANGE as Range, whole = false): [HTMLElement, () => number | undefined] => {
    const el = h('input', { type: 'number', step: whole ? 1 : 'any', inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label });
    el.value = String(value);
    inputs.push(el);
    const read = (): number | undefined => {
      const n = readNum(el, whole ? range[2] : NUM_ANY, (x) => !whole || Number.isInteger(x), range as never);
      return n === null ? (whole ? 1 : 0) : n;
    };
    el.addEventListener('change', () => {
      read();
      stale();
    });
    return [h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el), read];
  };
  const row = (label: string, ...c: (Node | null)[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  const pick = <T extends string>(label: string, value: T, list: readonly (readonly [T, string])[]): HTMLSelectElement => {
    const el = h('select', { class: 'select', 'aria-label': label }, ...list.map(([v, t]) => h('option', { value: v }, t)));
    el.value = value;
    el.addEventListener('change', () => stale());
    return el;
  };
  const [mx, readMx] = num('옮기기 X', 'X', kept.move[0]);
  const [my, readMy] = num('옮기기 Y', 'Y', kept.move[1]);
  const [mz, readMz] = num('옮기기 Z', 'Z', kept.move[2]);
  const [deg, readDeg] = num('도는 각(°)', '각(°)', kept.turn, ANGLE);
  const [cx, readCx] = num('도는 가운데 X', '가운데 X', kept.center[0]);
  const [cy, readCy] = num('도는 가운데 Y', '가운데 Y', kept.center[1]);
  const mirror = pick('거울로 뒤집기', kept.mirror ?? '', [['', '뒤집지 않음'], ['X', '좌우(X의 부호)'], ['Y', '앞뒤(Y의 부호)']]);
  const [ma, readMa] = num('뒤집는 자리', '뒤집는 자리', kept.mirrorAt);
  const [nx, readNx] = num('벌 수 X', 'X', kept.count[0], COUNT, true);
  const [ny, readNy] = num('벌 수 Y', 'Y', kept.count[1], COUNT, true);
  const [px, readPx] = num('간격 X', 'X', kept.pitch[0]);
  const [py, readPy] = num('간격 Y', 'Y', kept.pitch[1]);
  const order = pick('깎는 차례', kept.order, [['tool', '공구마다 모두'], ['part', '부품마다 끝까지']]);
  const way = pick('방법', sie ? 'code' : can.shift ? kept.way : 'write', [...(sie ? [] : [['write', '좌표를 고쳐 적기'] as const]), ...(can.shift ? [['code', '컨트롤러의 기능 넣기'] as const] : [])]);
  const tools = h('div', { class: 'pl-tools' });
  let boxes: HTMLInputElement[] = [];
  void sliced(toolCalls(nc), () => open).then((calls) => {
    if (!calls || calls.length < 2) return;
    boxes = calls.map(() => h('input', { type: 'checkbox', checked: true }));
    for (const b of boxes) b.addEventListener('change', () => stale());
    tools.replaceChildren(row('옮길 공구', ...calls.map((c, k) => h('label', { class: 're-check' }, boxes[k]!, h('span', { translate: 'no' }, `T${c.tool}`), ' ', h('span', { class: 'ce-at' }, at(c.line))))));
  });

  // ── 답 ──
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button' }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  let ready: Uint8Array<ArrayBuffer> | null = null;
  function stale(): void {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  }
  const about = h('p', {}, '새 파일을 지어 다시 읽고, 모든 이동이 처음 길을 옮긴 자리와 같을 때만 저장합니다. 처음 파일은 그대로입니다. 거울로 뒤집기, 돌리기, 옮기기, 여러 벌의 차례로 셈합니다.');
  /** 625차: 서로 다른 프로그램을 합치는 상자로 */
  const other = h('button', { class: 'btn small jn-open', type: 'button' }, JOIN);
  const toJoin = (): void => {
    void import('./join-ui').then(
      (m) => {
        loadDone(JOIN);
        if (app.doc !== d) return;
        if (open) leave();
        m.startJoin(p, d);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(JOIN, toJoin);
      },
    );
  };
  other.addEventListener('click', toJoin);
  const number = h('button', { class: 'btn small pl-number', type: 'button' }, '줄 번호 다시 매기기…');
  number.addEventListener('click', () => {
    leave();
    openNumber(p);
  });
  const unfold = h('button', { class: 'btn small pl-number', type: 'button' }, '펼치기와 나누기…');
  unfold.addEventListener('click', () => {
    leave();
    openUnfold(p);
  });
  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [
      about,
      h('div', { class: 'share-actions' }, ...(sie ? [] : [...(nc.dialect === 'grbl' ? [] : [other]), number]), unfold),
      h(
        'div',
        { class: 'pl-form' },
        row(`옮기기(${u})`, mx, my, mz),
        row('돌리기(반시계)', deg, cx, cy),
        row('거울로 뒤집기', mirror, ma),
        ...(sie ? [] : [row('여러 벌', nx, ny), row(`벌 사이의 간격(${u})`, px, py), row('깎는 차례', order)]),
        tools,
        row('방법', way),
      ),
      h('div', { class: 'share-actions' }, go),
      out,
    ],
    buttons: [save, no],
    describe: about,
    first: inputs[0]!,
    onCancel: () => leave(false),
  });
  function leave(shut = true): void {
    open = false;
    job?.abort();
    if (shut) close();
  }
  no.addEventListener('click', () => leave());
  save.addEventListener('click', () => {
    if (!ready) return;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    const bytes = ready;
    withExport('새 파일로 저장', (m) => m.saveText(d.name, `-placed${ext}`, bytes, '옮긴 프로그램을 새 파일로 저장했습니다. 프로그램 번호와 이름은 처음 파일과 같습니다.'));
    leave();
  });

  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 ? [at(w.line), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, w.line).trim().slice(0, 120)), ' '] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Why[]): void => {
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...whys.map(why)));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };

  go.addEventListener('click', () => {
    const v = [readMx, readMy, readMz, readDeg, readCx, readCy, readMa, readNx, readNy, readPx, readPy].map((f) => f());
    if (v.some((x) => x === undefined)) return inputs.find((el) => el.getAttribute('aria-invalid') === 'true')?.focus({ preventScroll: true });
    const [x, y, z, t, a, b, m, i, j, q, r] = v as number[];
    kept = { move: [x!, y!, z!], turn: t!, center: [a!, b!], mirror: (mirror.value || null) as PlaceAsk['mirror'], mirrorAt: m!, count: [i!, j!], pitch: [q!, r!], order: order.value as PlaceAsk['order'], way: way.value as PlaceAsk['way'] };
    const only = boxes.some((el) => !el.checked) ? new Set(boxes.flatMap((el, k) => (el.checked ? [k] : []))) : null;
    const ask: PlaceAsk = { ...kept, only };
    job?.abort();
    const mine = (job = new AbortController());
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    void (async () => {
      const { signal } = mine;
      const bytes = await bytesOf(d);
      const made = await sliced(makePlaced(nc, bytes, ask, d.ncOptions.integerUnits === true), () => !signal.aborted);
      if (!made || signal.aborted) return;
      if (!made.ok) return refuse(made.whys);
      // 처음 파일을 읽은 대로 읽는다: 넣은 코드로 방언을 다시 가리지 않게
      const client = new ParseWorkerClient();
      signal.addEventListener('abort', () => client.dispose());
      const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), dialect: nc.dialect, lathe: false, from: undefined };
      const now = (await client.open(d.name, made.made.bytes.slice().buffer, opts).finally(() => client.dispose())).nc;
      if (signal.aborted || app.doc !== d) return;
      if (!now) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
      const said = await sliced(checkPlaced(nc, now, made.made), () => !signal.aborted);
      if (!said || signal.aborted) return;
      if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
      const reach = await reachOnce(d, made.made.bytes, app.settings);
      if (signal.aborted) return;
      show(made.made, now, said, reach);
    })().catch((e: unknown) => {
      if (mine.signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  });

  function show(made: Placed, now: NcPayload, said: { moves: number; off: number }, reach: [string, string] | null): void {
    const three = (v: number): string => fmtNum(v, made.digits);
    const [was, new_] = [nc.cutBounds, now.cutBounds];
    const span = (b: NcPayload['cutBounds'], k: number): string => (b ? `${three(b.min[k]!)} ~ ${three(b.max[k]!)}` : '—');
    const know = h('input', { type: 'checkbox' });
    know.addEventListener('change', () => (save.disabled = !know.checked));
    const list = made.rows;
    const change = (k: number): HTMLElement => {
      const x = list[k]!;
      return h(
        'li',
        {},
        h(
          'div',
          { class: 'ce-change pl-change' },
          h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(x.at + 1)}번 줄`), ...(x.copy ? [' · ', h('span', {}, `${fmtInt(x.copy + 1)}벌째`)] : [])),
          ...(x.from >= 0 ? [h('del', { translate: 'no' }, sourceLine(nc.source, x.from))] : []),
          h('ins', { translate: 'no' }, x.text),
        ),
      );
    };
    out.replaceChildren(
      h('p', {}, h('b', {}, `이동 ${fmtInt(said.moves)}개가 모두 처음 길을 옮긴 자리와 같습니다.`), ...(said.off > 1e-6 ? [' ', h('span', {}, `반올림으로 가장 크게 벗어난 거리 ${fmtNum(said.off, made.digits + 2)} ${u}`)] : [])),
      h('p', {}, `예상 시간 ${formatDuration(totalTime(now.timeline))}(처음 파일은 ${formatDuration(totalTime(nc.timeline))})`),
      ...(made.climbs
        ? [h('label', { class: 're-check pl-know' }, know, h('span', {}, h('b', {}, '하향 절삭과 상향 절삭이 서로 바뀝니다.'), ' ', h('span', {}, '뒤집으면 공구가 부품의 반대쪽을 지나갑니다. 표면과 치수가 달라질 수 있습니다. 표시해야 저장할 수 있습니다.')))]
        : []),
      ...(made.notes.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...made.notes.map(why))] : []),
      h('h3', { class: 'ce-head' }, '깎는 범위'),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'grid ce-table', 'aria-label': '깎는 범위' },
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, `처음(${u})`), h('th', { class: 'num' }, `새 파일(${u})`))),
          h('tbody', {}, ...['X', 'Y', 'Z'].map((c, k) => h('tr', {}, h('th', { scope: 'row', translate: 'no' }, c), h('td', { class: 'num', translate: 'no' }, span(was, k)), h('td', { class: 'num', translate: 'no' }, span(new_, k))))),
        ),
      ),
      h('p', {}, h('span', {}, '기계의 이동 범위'), ': ', ...(reach ? [h('span', { translate: 'no' }, reach[0]), ' · ', h('b', {}, reach[1])] : [h('span', {}, '정보 탭의 「기계의 이동 범위」에 넣은 값이 없어 보지 않았습니다.')])),
      picture(nc, now),
      ...(made.codes.length ? [h('h3', { class: 'ce-head' }, '넣은 코드와 근거'), codeTable(made.codes)] : []),
      h('h3', { class: 'ce-head' }, `바뀐 줄 ${fmtInt(list.length)}개`),
      ...(moreList(d, 'place', h('ul', { class: 'ce-list' }), list.length, FIRST, change).filter(Boolean) as HTMLElement[]),
      h('p', { class: 'ce-note' }, '바이스와 클램프, 소재가 새 자리에도 맞는지는 앱이 모릅니다. 저장한 파일을 열어 깎기 탭에서 보고, 처음에는 이송을 낮춰 한 블록씩 돌리십시오. 글자를 새기는 길은 뒤집으면 거꾸로 된 글자가 됩니다.'),
    );
    delete d.shown?.place;
    ready = made.bytes;
    save.disabled = made.climbs;
    (made.climbs ? know : save).focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }

  /** 넣은 코드마다 뜻과 근거(옮기기 전 점검의 표) */
  function codeTable(codes: readonly string[]): HTMLElement {
    const ctl = portFrom(nc.dialect)!;
    const say = (code: string): [string, string] => {
      const word = /^[A-Z]{2,}|M98/.exec(code)?.[0];
      if (word) return [word === 'M98' ? '부프로그램을 부름' : word === 'TRANS' ? '고른 좌표계를 옮김' : word === 'AROT' ? '좌표 회전' : '축 거울', word === 'M98' ? '' : PROOFS.S!];
      const g = /G(\d+(?:\.\d+)?)/.exec(code.replace(/^G17 |^G90 /, ''))![1]!;
      const c = cellAt(G[g] ?? [], ctl);
      return c && c[1] !== '-' ? [c.slice(1), PROOFS[c[0]!] ?? ''] : ['', ''];
    };
    return h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'grid rs-rows', 'aria-label': '넣은 코드와 근거' }, h('thead', {}, h('tr', {}, h('th', {}, '코드'), h('th', {}, '뜻'), h('th', {}, '근거'))), h('tbody', {}, ...codes.map((c) => {
        const [mean, proof] = say(c);
        return h('tr', {}, h('td', { class: 'mono', translate: 'no' }, c), h('td', {}, mean), h('td', {}, proof));
      }))),
    );
  }
}

/** 위에서 본 처음 길과 새 길. 화면의 반 칸보다 짧은 이동은 이어 그린다(이동이 아무리 많아도 점은 그림의 칸 수를 넘지 않는다) */
function picture(was: NcPayload, now: NcPayload): HTMLElement {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const each = (nc: NcPayload, see: (x: number, y: number, move: number, cut: boolean) => void): void => {
    const { moves: m, arcs } = nc;
    for (let i = 0; i < m.count; i++) {
      const k = i * 3;
      const cut = m.kind[i] !== 0;
      const g = m.arc[i]!;
      if (g >= 0 && arcs.plane[g] === 0) {
        const [x, y] = [m.points[k]! - arcs.center[g * 3]!, m.points[k + 1]! - arcs.center[g * 3 + 1]!];
        const n = Math.max(2, Math.ceil(Math.abs(arcs.sweep[g]!) / 0.2));
        for (let q = 1; q < n; q++) {
          const t = (arcs.sweep[g]! * q) / n;
          see(arcs.center[g * 3]! + x * Math.cos(t) - y * Math.sin(t), arcs.center[g * 3 + 1]! + x * Math.sin(t) + y * Math.cos(t), i, cut);
        }
      }
      see(m.points[k + 3]!, m.points[k + 4]!, i, cut);
    }
  };
  for (const nc of [was, now]) each(nc, (x, y) => {
    box[0] = Math.min(box[0]!, x);
    box[1] = Math.min(box[1]!, y);
    box[2] = Math.max(box[2]!, x);
    box[3] = Math.max(box[3]!, y);
  });
  for (const k of [0, 1]) [box[k], box[k + 2]] = [Math.min(box[k]!, 0), Math.max(box[k + 2]!, 0)];
  const size = Math.max(box[2]! - box[0]!, box[3]! - box[1]!, 1e-6) * 1.1;
  const [ox, oy] = [(box[0]! + box[2]!) / 2 - size / 2, (box[1]! + box[3]!) / 2 + size / 2];
  const n = (v: number): number => Math.round((v / size) * 4000) / 10;
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const path = (nc: NcPayload, cls: string): SVGElement => {
    const parts: string[] = [];
    let [lx, ly, pen] = [NaN, NaN, false];
    each(nc, (x, y, i, cut) => {
      const [a, b] = [n(x - ox), n(oy - y)];
      if (!cut) {
        pen = false;
        [lx, ly] = [a, b];
        return;
      }
      if (!pen) {
        parts.push(`M${n(nc.moves.points[i * 3]! - ox)} ${n(oy - nc.moves.points[i * 3 + 1]!)}`);
        pen = true;
      } else if (Math.abs(a - lx) < 0.5 && Math.abs(b - ly) < 0.5) return;
      parts.push(`L${a} ${b}`);
      [lx, ly] = [a, b];
    });
    return el('path', { class: cls, d: parts.join('') });
  };
  const svg = el('svg', { viewBox: '0 0 400 400', role: 'img', 'aria-label': uiText('위에서 본 처음 길과 새 길') });
  const [x0, y0] = [n(-ox), n(oy)];
  svg.append(el('path', { class: 'axis', d: `M${x0 - 12} ${y0}H${x0 + 12}M${x0} ${y0 - 12}V${y0 + 12}` }), path(was, 'was'), path(now, 'now'));
  const f = h('figure', { class: 'rs-fig pl-fig' });
  f.append(svg, h('figcaption', {}, '위에서 본 깎는 길입니다. 굵은 선이 새 길, 옅은 선이 처음 길, 작은 십자가 작업 원점입니다.'));
  return f;
}
