/**
 * 615차: 코드 탭에서 줄을 고쳐 바로 다시 본다 — 고치기 단추를 누를 때 받는 조각(글의 셈은 src/edit.ts).
 *
 * - 줄을 누르면 그 줄이 칸이 된다. Enter와 ↑↓는 그 줄을 마치고 옆 줄로, Shift+Enter는 새 줄. 치는 동안 멈추면(WAIT) 고친 글을 따로 둔 워커에서 다시 읽어
 *   경로 · 시간 · 경고 · 깎기를 바꿔 끼운다. 카메라와 치던 칸, 코드 목록의 자리는 그대로다.
 * - 화면은 늘 지금 글(live)을 보이고, 읽은 결과(d.nc)는 조금 늦게 따라온다. 줄을 더하거나 지우면 그 사이 번호가 어긋나므로, 읽은 결과와 견줄 때는 읽은 때의 글(read)에서의 번호로 바꾼다(seen).
 * - 새로 치면 하던 읽기를 끝내고 새 글로 다시 읽는다(client.ts open). 늦게 온 답은 번호(turn)로 버린다.
 * - 저장은 새 파일로만 한다. 저장하기 전에 달라진 줄과, 처음 파일을 같은 설정으로 다시 읽은 것과의 시간 · 닿은 줄 · 범위를 나란히 보인다.
 * - 고친 것은 이 브라우저에 남긴다(edit-store.ts).
 *
 * 판재 가공 파일(MPR · PGI · XML)은 줄끼리 열쇠로 이어져 있어 고치지 않는다. 여러 파일을 이은 작업도 아직 고치지 않는다.
 */
import './edit.css';
import type { CameraState, Viewer3d } from 'opencad-viewer3d';
import { changeCount, changes, deleteLine, editBase, editedBytes, insertLine, lineCount, lineText, markOf, packEdit, placeIn, setLine, splitAt, unpackEdit, untouched, type Change, type EditBase, type Pieces, type SavedEdit } from '../edit';
import { formatDuration, totalTime } from '../view/playback';
import type { VirtualList } from '../view/vlist';
import { ParseWorkerClient } from './client';
import { createDoc, lineAtLabel, lineNumberText, unitLabel, type DocEdit, type NcDoc } from './doc';
import { moreList, replaceResult, timeAside, withExport } from './doc-late';
import { h, mixSpan, toast } from './dom';
import { editStore, hashOf } from './edit-store';
import { mix, type Mixed } from './filetext';
import { fmtInt, fmtNum, fmtX, screenLanguage } from './format';
import { uiText } from './i18n';
import { composing } from './keys';
import type { InfoPanel } from './panel-info';
import { errorParts, sceneHasGeometry, type NcOpenOptions, type ParseResult } from './protocol';
import { openReplace } from './replace-ui';
import { settingsOpenOptions, type NcSettings } from './settings';
import type { SimView } from './sim';
import { openModal } from './url-dialog';

/** 치기를 멈춘 뒤 다시 읽기까지, 다 친 줄이면, 다시 읽는다고 말하기까지, 남겨 두기까지(ms) */
const WAIT = 350;
const SOON = 30;
const SLOW = 400;
const KEEP = 500;
/** 저장하기 전에 처음 보이는 달라진 줄의 수 */
const FIRST = 100;
/** 화면의 자판이 이만큼(px) 가리면 고치는 줄에 자리를 준다 */
const KEYBOARD = 120;

/** 앱(app.ts NcViewerApp)이 주는 것 */
interface EditApp {
  readonly doc: NcDoc | null;
  readonly viewer: Viewer3d | null;
  readonly settings: NcSettings;
  stopPlay(): void;
  applyDoc(d: NcDoc, cam: CameraState | null): void;
  renderToolbar(): void;
  renderStatus(): void;
  renderNotices(): void;
  refreshPlayStrip(): void;
  selectLine(line: number, moves?: number[], reveal?: boolean): void;
  simPick(): SimView | null;
  simLoader(): Promise<SimView>;
}
/** 코드 탭(panel.ts NcPanel) */
interface EditPanel extends InfoPanel {
  readonly el: HTMLElement;
  code: VirtualList | null;
  codeFor: object | null;
  findFor: object | null;
  findHits: Int32Array | null;
  findInput: HTMLInputElement;
  warnLinesFor: object | null;
  lastPlayLine: number;
  warnAt(i: number): string | undefined;
  buildPlay(): void;
  findScan(): unknown;
  renderFoot(): void;
  onPlayback(): void;
}

const NO_PANEL = '판재 가공 파일(MPR · PGI · XML)은 가공과 변수가 서로 이어져 있어 여기서 고치지 않습니다.';
const NO_JOB = '여러 파일을 이어 연 작업은 여기서 고치지 않습니다. 고칠 파일 하나만 열어 고치십시오.';
const ENCODINGS: Record<EditBase['encoding'], string> = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16', 'utf-16be': 'UTF-16', 'euc-kr': 'EUC-KR', shift_jis: 'Shift_JIS', 'windows-1252': 'Windows-1252' };

const svg = (body: string): string => `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICON = {
  add: svg('<path d="M3 5h14M3 9h8M14 11v6M11 14h6"/>'),
  remove: svg('<path d="M3 5h14M3 9h8M11 14h6"/>'),
  undo: svg('<path d="M4 8h8a4 4 0 0 1 0 8H8"/><path d="M7 5L4 8l3 3"/>'),
  replace: svg('<path d="M3 6h11M11 3l3 3-3 3M17 14H6M9 11l-3 3 3 3"/>'),
  redo: svg('<path d="M16 8H8a4 4 0 0 0 0 8h4"/><path d="M13 5l3 3-3 3"/>'),
};

/** 고치기를 켠다(saved = 이 브라우저에 남은 것을 이어서) */
export async function startEdit(p: InfoPanel, d: NcDoc, saved?: SavedEdit): Promise<void> {
  if (!d.nc) return toast(NO_PANEL, 'info', 8000);
  if (d.job) return toast(NO_JOB, 'info', 8000);
  const bytes = d.original ? new Uint8Array(await d.original.arrayBuffer()) : d.nc.source.bytes;
  const panel = p as EditPanel;
  // 읽는 사이 다른 문서를 열었거나 두 번 눌렀다
  if ((panel.host as unknown as EditApp).doc !== d || d.edit) return;
  const base = editBase(bytes);
  const hash = hashOf(bytes);
  const again = saved && unpackEdit(base, hash, saved);
  if (saved && !again) return toast('남아 있던 고친 줄이 이 파일과 맞지 않아 되살리지 못했습니다.', 'error', 8000);
  delete d.kept;
  // 621차: 다른 탭에서 켰으면 코드 목록이 아직 없다
  if (!panel.code) {
    d.panelTab = 'code';
    panel.render();
  }
  const desk = new EditDesk(panel, d, base, hash);
  d.edit = desk;
  d.panelTab = 'code';
  panel.render();
  desk.begin(again ?? null);
  if (!again) return;
  (panel.host as unknown as EditApp).renderNotices();
  toast('이 브라우저에 남아 있던 줄을 되살렸습니다. 되돌리기를 누르면 처음 파일로 돌아갑니다.', 'info', 6000);
}

/** 621차: 그 줄들에서 찾아 바꾸기(고치는 중이 아니면 고치기를 켠다. 이 브라우저에 남은 것이 있으면 이어서). lines = 읽은 결과의 줄 번호 */
export async function startReplace(p: InfoPanel, d: NcDoc, lines: readonly number[], find: string): Promise<void> {
  if (!d.edit) await startEdit(p, d, d.kept);
  const desk = d.edit as EditDesk | null | undefined;
  if (!desk || p.doc !== d) return;
  if (!desk.on) desk.toggle();
  if (d.panelTab !== 'code') {
    d.panelTab = 'code';
    p.render();
  }
  desk.replace(lines, find);
}

/** 견주는 값들(고치기 전이나 뒤의 것) */
interface Facts {
  time: number;
  moves: number;
  min: readonly number[] | null;
  max: readonly number[] | null;
  warnings: number;
}
const factsOf = (d: NcDoc): Facts => {
  const nc = d.nc!;
  const { points, count } = nc.moves;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = count ? 1 : 2; i <= count; i++)
    for (let k = 0; k < 3; k++) {
      const v = points[i * 3 + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  return { time: totalTime(nc.timeline), moves: count, min: count ? min : null, max: count ? max : null, warnings: d.scene.warnings?.length ?? 0 };
};

export class EditDesk implements DocEdit {
  readonly bar: HTMLElement;
  on = true;
  private readonly app: EditApp;
  private readonly client = new ParseWorkerClient();
  /** 다 고친 글, 치고 있는 줄까지 넣은 글, 읽은 결과의 글 */
  private cur: Pieces;
  private live: Pieces;
  private read: Pieces;
  private readonly first: Pieces;
  private readonly undo: Pieces[] = [];
  private readonly redo: Pieces[] = [];
  /** 지금 줄과, 거기에 연 칸 */
  private line = -1;
  private input: HTMLInputElement | null = null;
  /** 옆 줄로 옮기는 동안 남겨 두는 앞의 칸(휴대폰의 자판이 내려갔다 올라오지 않게) */
  private last: { line: number; input: HTMLInputElement } | null = null;
  private turn = 0;
  private sent: Pieces | null = null;
  private busy = false;
  private slow = false;
  private mine = false;
  private error: Mixed | null = null;
  private timers: Record<'read' | 'slow' | 'keep', number> = { read: 0, slow: 0, keep: 0 };
  /** 처음 파일의 예상 시간(고치기 시작할 때) */
  private time: number;
  /** 622차: 그 시간을 잰 보정(고른 것과 기계의 값). 고치는 동안 바뀌면 처음 것과 견주지 않는다 */
  private by = '';
  private readonly buttons: Record<'add' | 'remove' | 'undo' | 'redo' | 'replace' | 'save', HTMLButtonElement>;
  private readonly say: HTMLElement;
  private settled: (() => void)[] = [];

  constructor(
    private readonly p: EditPanel,
    private readonly d: NcDoc,
    private readonly base: EditBase,
    private readonly hash: number,
  ) {
    this.app = p.host as unknown as EditApp;
    this.cur = this.live = this.read = this.first = untouched(base);
    this.time = 0;
    this.retime();
    const mk = (key: keyof typeof ICON, label: string, title: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { class: 'btn small icon-only', type: 'button', title, 'aria-label': label, html: ICON[key] });
      b.addEventListener('click', run);
      return b;
    };
    const save = h('button', { class: 'btn small ce-save', type: 'button' }, '달라진 줄 · 저장');
    save.addEventListener('click', () => this.review());
    this.buttons = {
      add: mk('add', '아래에 줄 더하기', '아래에 줄 더하기 (Shift+Enter)', () => this.insert()),
      remove: mk('remove', '이 줄 지우기', '이 줄 지우기', () => this.remove()),
      undo: mk('undo', '되돌리기', '되돌리기 (Ctrl+Z)', () => this.step(this.undo, this.redo)),
      redo: mk('redo', '다시 하기', '다시 하기 (Ctrl+Shift+Z)', () => this.step(this.redo, this.undo)),
      replace: mk('replace', '찾아 바꾸기', '찾아 바꾸기', () => this.replace()),
      save,
    };
    this.say = h('p', { class: 'ce-say' });
    const { add, remove, undo, redo, replace } = this.buttons;
    this.bar = h('div', { class: 'code-edit', role: 'group', 'aria-label': '줄 고치기' }, h('div', { class: 'ce-row' }, add, remove, undo, redo, replace, save), this.say);
    this.bar.addEventListener('mousedown', this.stay);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', this.fit);
    vv?.addEventListener('scroll', this.fit);
    document.addEventListener('visibilitychange', this.hidden);
    p.code!.el.addEventListener('mousedown', this.stay);
    p.code!.el.addEventListener('keydown', this.listKey);
    p.code!.el.addEventListener('scroll', this.scrolled, { passive: true });
  }

  /** 처음 그린 뒤: 남은 것이 있으면 되살린다 */
  begin(saved: Pieces | null): void {
    if (saved) {
      this.undo.push(this.cur);
      this.cur = this.live = saved;
      this.changed(SOON);
      const at = changes(this.base, saved)[0]?.line ?? 0;
      this.p.code?.reveal(at, true);
    } else {
      this.tell();
      if (this.d.selLine >= 0) this.open(this.d.selLine);
    }
  }

  // ───────────────────────── 패널이 묻는 것 ─────────────────────────

  get at(): number {
    return this.input ? this.line : -1;
  }
  count(): number {
    return lineCount(this.live);
  }
  text(i: number): string {
    return lineText(this.base, this.live, i);
  }
  seen(i: number): number {
    const at = placeIn(this.read, this.live, i);
    return at < 0 ? -2 : at;
  }

  hold(i: number, el: HTMLElement): boolean {
    const input = this.input && i === this.line ? this.input : this.last?.line === i ? this.last.input : null;
    if (!input) return false;
    if (el.contains(input)) return true;
    // 다른 줄로 쓰일 때는 패널이 새로 그린다(panel.ts ensureCode의 key)
    delete (el as HTMLElement & { key?: string }).key;
    el.className = 'vlist-row ce-line';
    el.setAttribute('aria-current', 'true');
    el.replaceChildren(h('span', { class: 'ln', style: `width:${String(this.count()).length + 1}ch` }, lineNumberText(this.d, i)), input);
    return true;
  }

  mark(i: number, el: HTMLElement): void {
    const m = this.live === this.first ? null : markOf(this.base, this.live, i);
    // 코드 목록은 번역층이 건너뛰므로 지금 언어로 적어 넣는다(언어를 바꾸면 다시)
    const code = !m || (m.kind === 'same' && !m.cut && !m.after) ? '' : `${screenLanguage()} ${m.kind}${m.cut ? ' cut' : ''}${m.after ? ' after' : ''}`;
    const had = el.querySelector<HTMLElement>('.em');
    if ((had?.dataset.k ?? '') !== code) {
      had?.remove();
      const says = !m ? [] : [m.cut ? '이 줄 앞에서 지움' : '', m.kind === 'changed' ? '고친 줄' : m.kind === 'added' ? '더한 줄' : '', m.after ? '이 줄 뒤에서 지움' : ''].filter(Boolean);
      if (says.length) {
        const names = says.map((t) => h('span', { role: 'img', 'aria-label': uiText(t), title: uiText(t) }, t === '고친 줄' ? '±' : t === '더한 줄' ? '+' : '−'));
        el.querySelector('.ln')?.after(h('span', { class: 'em', 'data-k': code, translate: 'no' }, ...names));
      }
    }
    if (m) for (const [k, on] of [['chg', m.kind === 'changed'], ['add', m.kind === 'added'], ['cut', m.cut], ['cut-after', m.after]] as const) el.classList.toggle(k, on);
  }

  click(i: number, ev: MouseEvent): boolean {
    if (!this.on) return false;
    if (this.input && i === this.line) return true;
    this.commit();
    this.open(i, caretAt(ev, this.text(i)));
    return true;
  }

  bytes(): ReturnType<DocEdit['bytes']> {
    return this.live === this.first ? null : { bytes: editedBytes(this.base, this.live).bytes, count: changeCount(this.base, this.live) };
  }

  /** 켜고 끈다. 꺼도 고친 글과 표시는 그대로다 */
  toggle(): void {
    this.on = !this.on;
    if (!this.on) this.leave(true);
    this.bar.hidden = !this.on;
    this.tell();
  }

  reread(): void {
    if (this.mine || this.live === this.first) return;
    // 앞서 보낸 것은 옛 설정으로 읽는 중이고, 새 결과는 앞서 읽은 글의 것이다
    this.sent = null;
    this.plan(SOON);
  }

  drop(): void {
    this.save();
    this.turn++;
    this.client.dispose();
    for (const t of Object.values(this.timers)) clearTimeout(t);
    this.input = null;
    this.fit();
    window.visualViewport?.removeEventListener('resize', this.fit);
    window.visualViewport?.removeEventListener('scroll', this.fit);
    document.removeEventListener('visibilitychange', this.hidden);
    this.p.code?.el.removeEventListener('mousedown', this.stay);
    this.p.code?.el.removeEventListener('keydown', this.listKey);
    this.p.code?.el.removeEventListener('scroll', this.scrolled);
  }

  // ───────────────────────── 줄 칸 ─────────────────────────

  private open(i: number, caret?: number): void {
    const list = this.p.code;
    if (!list || i < 0 || i >= this.count()) return;
    const was = this.input;
    if (was) this.last = { line: this.line, input: was };
    const text = this.text(i);
    const input = h('input', { class: 'ce-input', type: 'text', value: text, 'aria-label': uiText(`${fmtInt(i + 1)}번 줄 고치기`), spellcheck: 'false', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', enterkeyhint: 'next', translate: 'no' });
    input.addEventListener('input', () => this.typed(input));
    input.addEventListener('keydown', (e) => this.key(e, input));
    input.addEventListener('paste', (e) => this.paste(e, input));
    input.addEventListener('blur', () => {
      // 창이 뒤로 간 것이면 칸은 그대로 둔다
      if (this.input !== input) return;
      if (document.activeElement === input) this.save();
      else this.leave(false);
    });
    this.input = input;
    this.line = i;
    const { d } = this;
    const at = this.seen(i);
    if (at !== d.selLine || at < 0) this.app.selectLine(at < 0 ? -1 : at);
    list.reveal(i);
    list.refresh();
    input.focus({ preventScroll: true });
    if (caret !== undefined) input.setSelectionRange(caret, caret);
    if (this.last) {
      this.last = null;
      list.refresh();
    }
    this.fit();
    this.tell();
  }

  /** 치던 줄을 마친다 */
  private commit(): void {
    if (this.live === this.cur) return;
    this.undo.push(this.cur);
    this.redo.length = 0;
    this.cur = this.live;
    this.changed(SOON);
  }

  /** 칸을 닫는다. back = 초점을 코드 목록으로 */
  private leave(back: boolean): void {
    this.commit();
    if (!this.input) return;
    this.input = null;
    this.p.code?.refresh();
    this.fit();
    this.tell();
    if (back) this.p.code?.el.focus({ preventScroll: true });
  }

  private typed(input: HTMLInputElement): void {
    this.live = setLine(this.base, this.cur, this.line, input.value);
    this.plan(WAIT);
    this.keep();
    this.buttonsNow();
  }

  private key(e: KeyboardEvent, input: HTMLInputElement): void {
    if (composing(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const go = (run: () => void): void => {
      e.preventDefault();
      e.stopPropagation();
      run();
    };
    const i = this.line;
    if (e.key === 'Enter' && !mod && !e.altKey) return go(() => (e.shiftKey || i === this.count() - 1 ? this.insert() : this.move(i + 1)));
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mod && !e.altKey && !e.shiftKey) return go(() => this.move(i + (e.key === 'ArrowDown' ? 1 : -1), input.selectionStart ?? undefined));
    if (e.key === 'Escape')
      return go(() => {
        // 치던 것은 버린다
        if (this.live !== this.cur) {
          this.live = this.cur;
          this.plan(SOON);
          this.keep();
        }
        this.leave(true);
      });
    // 치던 글자는 브라우저가, 다 친 줄은 여기서 되돌린다
    const letter = e.key.toLowerCase();
    if (mod && !e.altKey && this.live === this.cur && (letter === 'z' || letter === 'y')) {
      const forward = letter === 'y' || e.shiftKey;
      go(() => (forward ? this.step(this.redo, this.undo) : this.step(this.undo, this.redo)));
    }
  }

  private move(i: number, caret?: number): void {
    if (i < 0 || i >= this.count()) return;
    this.commit();
    this.open(i, caret === undefined ? undefined : Math.min(caret, this.text(i).length));
  }

  /** 여러 줄을 붙이면 줄마다 나눠 넣는다 */
  private paste(e: ClipboardEvent, input: HTMLInputElement): void {
    const rows = (e.clipboardData?.getData('text/plain') ?? '').split(/\r\n|\r|\n/);
    if (rows.length < 2) return;
    e.preventDefault();
    const [a, z] = [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length];
    rows[0] = input.value.slice(0, a) + rows[0]!;
    const caret = rows[rows.length - 1]!.length;
    rows[rows.length - 1] += input.value.slice(z);
    // 줄 끝까지 고른 글은 빈 줄 하나를 달고 온다
    if (rows[rows.length - 1] === '') rows.pop();
    let p = setLine(this.base, this.cur, this.line, rows[0]!);
    rows.slice(1).forEach((t, k) => (p = insertLine(p, this.line + 1 + k, t)));
    this.push(p);
    const end = this.line + rows.length - 1;
    this.open(end, Math.min(caret, this.text(end).length));
  }

  // ───────────────────────── 줄 더하기 · 지우기 · 되돌리기 ─────────────────────────

  private push(next: Pieces): void {
    if (next === this.cur) return;
    this.undo.push(this.cur);
    this.redo.length = 0;
    this.cur = this.live = next;
    this.changed(SOON);
  }

  private insert(): void {
    this.commit();
    const at = this.line < 0 || this.line >= this.count() ? this.count() : this.line + 1;
    this.shut();
    this.push(insertLine(this.cur, at, ''));
    this.open(at);
  }

  private remove(): void {
    if (this.line < 0 || this.line >= this.count()) return;
    const typing = !!this.input;
    this.live = this.cur;
    this.shut();
    // 마지막 한 줄은 비우기만 한다(빈 파일은 열 수 없다)
    this.push(this.count() > 1 ? deleteLine(this.cur, this.line) : setLine(this.base, this.cur, 0, ''));
    this.line = Math.min(this.line, this.count() - 1);
    if (typing) this.open(this.line);
    else this.p.code?.refresh();
  }

  private step(from: Pieces[], to: Pieces[]): void {
    const typing = !!this.input;
    this.commit();
    const s = from.pop();
    if (!s) return;
    to.push(this.cur);
    this.shut();
    // 바뀐 데로 간다
    const at = splitAt(this.cur, s);
    this.cur = this.live = s;
    this.line = Math.min(at, this.count() - 1);
    this.changed(SOON);
    if (typing && this.line >= 0) this.open(this.line);
    else if (this.line >= 0) this.p.code?.reveal(this.line);
  }

  /** 621차: 찾아 바꾸기 상자. 처음 찾을 글은 칸에서 고른 글이나 찾기 칸의 글(그 줄로 가는 「:120」은 빼고). lines = 읽은 결과의 줄 번호 */
  replace(lines?: readonly number[], find?: string): void {
    const { input } = this;
    const picked = input ? input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0) : '';
    const typed = this.p.findInput.value.trim();
    this.leave(false);
    const only = lines?.map((l) => placeIn(this.live, this.read, l, true)).filter((l) => l >= 0);
    const { live } = this;
    openReplace({
      d: this.d,
      base: this.base,
      now: live,
      find: find ?? (picked || (typed.startsWith(':') ? '' : typed)),
      only: only?.length ? only : null,
      apply: (next, first, count) => {
        // 상자가 열린 동안에는 글을 고칠 수 없다. 그래도 바뀌었으면 옛 글을 얹지 않는다
        if (this.live !== live || this.app.doc !== this.d) return;
        this.line = first;
        this.push(next);
        this.p.code?.reveal(first, true);
        this.p.code?.el.focus({ preventScroll: true });
        toast(`줄 ${fmtInt(count)}개를 바꿨습니다. 되돌리기를 한 번 누르면 모두 돌아갑니다.`, 'info', 6000);
      },
      spare: () => [this.buttons.replace, this.p.code?.el],
    });
  }

  /** 줄의 번호가 바뀌기 전에 칸을 뗀다(곧 다시 연다) */
  private shut(): void {
    this.input = null;
  }

  /** 글이 바뀌었다: 목록을 맞추고 다시 읽는다 */
  private changed(ms: number): void {
    const { code } = this.p;
    if (code && this.d.panelTab === 'code') {
      if (code.rowCount !== this.count()) code.setCount(this.count());
      else code.refresh();
    }
    this.plan(ms);
    this.keep();
    this.tell();
  }

  // ───────────────────────── 다시 읽기 ─────────────────────────

  private plan(ms: number): void {
    clearTimeout(this.timers.read);
    this.busy = this.live !== this.sent;
    this.timers.read = window.setTimeout(() => this.parse(), ms);
  }

  private parse(): void {
    const { d, app, live } = this;
    if (live === this.sent) return this.rest();
    const turn = ++this.turn;
    this.sent = live;
    this.busy = true;
    clearTimeout(this.timers.slow);
    this.timers.slow = window.setTimeout(() => {
      this.slow = this.busy;
      this.tell();
    }, SLOW);
    const opts = d.ncOptions;
    const done = (run: () => void): void => {
      if (turn !== this.turn || app.doc !== d) return;
      clearTimeout(this.timers.slow);
      this.slow = false;
      // 읽는 사이 해석 설정을 바꿨다
      if (d.ncOptions !== opts) {
        this.sent = null;
        return this.plan(SOON);
      }
      this.busy = this.live !== live;
      run();
      if (!this.busy) this.rest();
      this.tell();
    };
    void this.client.open(d.name, editedBytes(this.base, live).bytes.buffer, options(app, opts)).then(
      (res) =>
        done(() => {
          if (!res.nc || !sceneHasGeometry(res.scene)) return void (this.error = ['그릴 공구 경로가 없습니다. 앞서 읽은 것을 보이고 있습니다.']);
          this.error = null;
          this.take(res, live);
        }),
      (e: unknown) => done(() => void (this.error = mix`고친 글을 읽지 못했습니다: ${errorParts(e)}`)),
    );
  }

  /** 읽은 결과를 끼운다. 카메라와 목록의 자리, 치던 칸은 그대로 */
  private take(res: ParseResult, read: Pieces): void {
    const { app, d, p } = this;
    const cam = app.viewer?.getCamera() ?? null;
    app.stopPlay();
    this.mine = true;
    try {
      replaceResult(d, res, d.ncOptions);
    } finally {
      this.mine = false;
    }
    this.read = read;
    d.size = editedBytes(this.base, read).bytes.length;
    app.simPick()?.docChanged(d, true);
    app.applyDoc(d, cam);
    if (d.panelTab === 'code' && p.code) {
      p.codeFor = p.findFor = d.nc;
      p.findHits = p.warnLinesFor = null;
      p.lastPlayLine = -2;
      p.buildPlay();
      p.onPlayback();
      if (p.findInput.value) p.findScan();
    } else p.render();
    app.renderToolbar();
    app.renderNotices();
    app.refreshPlayStrip();
    const at = this.line >= 0 && this.on ? this.seen(this.line) : -1;
    app.selectLine(at < 0 ? -1 : at);
  }

  private rest(): void {
    this.busy = false;
    for (const f of this.settled.splice(0)) f();
  }
  /** 지금 글까지 다 읽을 때 */
  private ready(): Promise<void> {
    if (!this.busy) return Promise.resolve();
    return new Promise((ok) => this.settled.push(ok));
  }

  // ───────────────────────── 말하기 ─────────────────────────

  private buttonsNow(): void {
    const { add, remove, undo, redo, save } = this.buttons;
    const set = (b: HTMLButtonElement, off: boolean): void => {
      // 막히는 단추에 초점이 있었으면 코드 목록으로
      if (off && document.activeElement === b) this.p.code?.el.focus({ preventScroll: true });
      b.disabled = off;
    };
    set(add, false);
    set(remove, this.line < 0);
    set(undo, !this.undo.length && this.live === this.cur);
    set(redo, !this.redo.length);
    set(save, this.live === this.first);
  }

  /** 622차: 반경 보정의 시간을 다시 쟀다. 처음 글 그대로면 그것이 처음 시간이다 */
  retime(): void {
    const { nc } = this.d;
    if (nc && this.read === this.first) [this.time, this.by] = [totalTime(nc.timeline), nc.compTime?.by ?? ''];
    if (this.say) this.tell();
  }

  private tell(): void {
    this.buttonsNow();
    const { say, d } = this;
    const warn = this.input && !this.busy ? this.p.warnAt(this.seen(this.line)) : undefined;
    const now = d.nc ? totalTime(d.nc.timeline) : 0;
    const text = (): Node[] => {
      if (this.slow) return [h('span', {}, '다시 읽는 중')];
      if (this.error) return [mixSpan(this.error)];
      if (warn) return [h('span', { class: 'warn-text' }, warn.split('\n')[0]!)];
      if (this.live === this.first) return [h('span', {}, '고칠 줄을 누르십시오. Enter는 다음 줄로, Shift+Enter는 새 줄로 갑니다.')];
      const same = formatDuration(now) === formatDuration(this.time);
      const count = h('span', {}, `달라진 줄 ${fmtInt(changeCount(this.base, this.live))}개`);
      // 622차: 고치는 사이 반경 보정의 값을 바꿨으면 처음 시간은 다른 길의 것이다
      if (this.by && d.nc?.compTime && d.nc.compTime.by !== this.by) return [count];
      return [count, document.createTextNode(' · '), h('span', {}, same ? `예상 시간 ${formatDuration(now)}(그대로)` : `예상 시간 ${formatDuration(now)}(처음 ${formatDuration(this.time)})`)];
    };
    say.classList.toggle('error', !!this.error && !this.slow);
    if (this.error) say.setAttribute('role', 'alert');
    else say.removeAttribute('role');
    say.replaceChildren(...text());
  }

  // ───────────────────────── 남겨 두기 ─────────────────────────

  private keep(): void {
    clearTimeout(this.timers.keep);
    this.timers.keep = window.setTimeout(() => this.save(), KEEP);
  }
  private kept: Pieces | null = null;
  private save(): void {
    clearTimeout(this.timers.keep);
    if (this.kept === this.live || (!this.kept && this.live === this.first)) return;
    this.kept = this.live;
    void editStore.write(this.d.name, this.base.bytes.length, this.live === this.first ? null : packEdit(this.base, this.hash, this.live));
  }
  private readonly hidden = (): void => {
    if (document.visibilityState === 'hidden') this.save();
  };

  // ───────────────────────── 목록의 키와 화면의 자판 ─────────────────────────

  /**
   * 줄이나 단추를 눌러도 치던 칸의 초점을 누르는 때에 잃지 않는다(마치는 것은 click이 한다). 휴대폰에서는 초점을 잃으면 자판이 내려가며 화면이 다시 놓여,
   * 손을 뗀 자리에 다른 것이 와 있어 눌리지 않는다
   */
  private readonly stay = (e: Event): void => {
    if (this.input && e.target !== this.input) e.preventDefault();
  };

  private readonly listKey = (e: KeyboardEvent): void => {
    if (!this.on || e.target !== this.p.code?.el || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    const letter = e.key.toLowerCase();
    const at = this.line >= 0 && this.d.selLine < 0 ? this.line : placeIn(this.live, this.read, this.d.selLine);
    if ((e.key === 'Enter' || e.key === 'F2') && !mod) this.open(Math.max(0, at));
    else if (mod && (letter === 'z' || letter === 'y')) letter === 'y' || e.shiftKey ? this.step(this.redo, this.undo) : this.step(this.undo, this.redo);
    else return;
    e.preventDefault();
  };

  /** 고치던 줄이 화면 밖으로 굴러 나가면 그 줄을 마친다(목록이 그 마디를 뗀다) */
  private readonly scrolled = (): void => {
    if (this.input)
      requestAnimationFrame(() => {
        if (this.input && !this.input.isConnected) this.leave(false);
      });
  };

  /** 휴대폰의 자판이 아래를 가리면 앱을 그만큼 줄이고, 고치는 데 쓰지 않는 막대를 접는다(edit.css .typing) */
  private readonly fit = (): void => {
    const root = document.getElementById('app');
    const vv = window.visualViewport;
    if (!root) return;
    const tall = vv ? vv.height * vv.scale : 0;
    const on = !!this.input && !!vv && window.innerHeight - tall > KEYBOARD;
    if (!on && !root.classList.contains('typing')) return;
    root.classList.toggle('typing', on);
    root.style.height = on ? `${Math.round(tall)}px` : '';
    if (!on) return;
    window.scrollTo(0, 0);
    requestAnimationFrame(() => this.input && this.p.code?.reveal(this.line));
  };

  // ───────────────────────── 견주고 저장하기 ─────────────────────────

  private review(): void {
    this.leave(false);
    if (this.live === this.first) return;
    const { d, base, live, app } = this;
    const stop = new AbortController();
    const list = changes(base, live);
    const { bytes, lost } = editedBytes(base, live);
    const n = (kind: (c: Change) => boolean): number => list.filter(kind).length;
    const [edited, added, gone] = [n((c) => c.was !== null && c.now !== null), n((c) => c.was === null), n((c) => c.now === null)];
    const about = h('p', {}, `고친 줄 ${fmtInt(edited)}개, 더한 줄 ${fmtInt(added)}개, 지운 줄 ${fmtInt(gone)}개입니다. 고치지 않은 줄은 처음 파일의 바이트 그대로 저장합니다.`);
    const bad = lost.length
      ? h('p', { class: 'ud-error' }, h('span', {}, `이 파일의 글자 부호화(${ENCODINGS[base.encoding]})로 적을 수 없는 글자가 있어 저장할 수 없습니다. 그 글자를 고치십시오.`), ' ', ...lost.slice(0, 20).flatMap((l, k) => [k ? ', ' : '', mixSpan(lineAtLabel(d, l.line)), ' ', h('span', { translate: 'no' }, l.chars.join(' '))]))
      : null;
    // 처음에 영문만 있던 파일에 다른 글자를 더하면 제어기가 무엇으로 읽을지 알 데가 없다
    const plain = base.ascii && bytes.some((v) => v > 127) ? h('p', {}, '처음 파일에는 영문만 있어 부호화를 알 수 없습니다. 더한 글자는 UTF-8로 적습니다. 제어기에서 깨지면 영문으로 바꾸십시오.') : null;
    const table = h('div', { class: 'table-wrap' });
    const notes = h('div', { class: 'ce-notes' });
    const go = (line: number) => (): void => {
      close();
      stop.abort();
      this.on = true;
      this.bar.hidden = false;
      this.open(Math.min(line, this.count() - 1));
    };
    const row = (c: Change): HTMLElement => {
      const b = h('button', { class: 'ce-change', type: 'button', title: '누르면 그 줄로' }, h('span', { class: 'ce-at' }, mixSpan(c.now === null ? [`지운 줄(처음 ${fmtInt(c.from + 1)}번)`] : lineAtLabel(d, c.line))), ...(c.was === null ? [] : [h('del', { translate: 'no' }, c.was || ' ')]), ...(c.now === null ? [] : [h('ins', { translate: 'no' }, c.now || ' ')]));
      b.addEventListener('click', go(c.line));
      return h('li', {}, b);
    };
    const save = h('button', { class: 'tbtn primary', type: 'button', disabled: !!lost.length }, '새 파일로 저장');
    const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
    delete d.shown?.edit;
    const close = openModal({
      parent: document.getElementById('app')!,
      title: '달라진 줄과 저장',
      body: [about, ...(bad ? [bad] : []), ...(plain ? [plain] : []), table, notes, h('h3', { class: 'ce-head' }, '달라진 줄'), ...(moreList(d, 'edit', h('ul', { class: 'ce-list' }), list.length, FIRST, (k) => row(list[k]!)).filter(Boolean) as HTMLElement[])],
      buttons: [save, no],
      describe: bad ?? about,
      first: lost.length ? no : save,
      onCancel: () => stop.abort(),
      spare: () => [this.buttons.save, this.p.code?.el],
    });
    no.addEventListener('click', () => {
      close();
      stop.abort();
    });
    save.addEventListener('click', () => {
      const name = d.name;
      const ext = /\.[^.]+$/.exec(name)?.[0] ?? '';
      withExport('새 파일로 저장', (m) => m.saveText(name, `-edited${ext}`, bytes));
      close();
      stop.abort();
    });
    void this.compare(table, notes, stop.signal).catch((e: unknown) => {
      if (stop.signal.aborted || app.doc !== d) return;
      notes.append(h('p', { class: 'ce-note' }, mixSpan(mix`처음 파일과 견주지 못했습니다: ${errorParts(e)}`)));
    });
  }

  /** 처음 파일을 같은 설정으로 다시 읽어 나란히 적는다. 닿은 줄은 두 글을 같은 소재로 깎아 센다(오래 걸리면 그 칸만 늦게 찬다) */
  private async compare(table: HTMLElement, notes: HTMLElement, signal: AbortSignal): Promise<void> {
    const { d, app, base } = this;
    let was: Facts | null = null;
    let now: Facts | null = null;
    let touch: [string | null, string | null] = [null, null];
    const draw = (): void => {
      const u = unitLabel(d.scene.units);
      const lathe = d.nc?.lathe;
      const wait = '…';
      const pair = (name: string, of: (f: Facts) => string): [string, string, string] => [name, was ? of(was) : wait, now ? of(now) : wait];
      const range = (k: number) => (f: Facts): string => (f.min && f.max ? [f.min, f.max].map((v) => (k ? fmtNum(v[k]!) : fmtX(v[0]!, lathe))).join(' ~ ') : '—');
      const rows = [pair('예상 시간', (f) => formatDuration(f.time)), ['닿은 줄', touch[0] ?? wait, touch[1] ?? wait] as const, ...['X', 'Y', 'Z'].map((a, k) => pair(`${a} 최소 ~ 최대(${u})`, range(k))), pair('이동', (f) => fmtInt(f.moves)), pair('해석 경고', (f) => fmtInt(f.warnings))];
      table.replaceChildren(
        h('table', { class: 'grid ce-table', 'aria-label': '고치기 전과 뒤' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, '고치기 전'), h('th', { class: 'num' }, '고친 뒤'))), h('tbody', {}, ...rows.map(([name, a, b]) => h('tr', { class: a !== b && a !== wait && b !== wait ? 'ce-diff' : null }, h('th', { scope: 'row' }, name), h('td', { class: 'num' }, a), h('td', { class: 'num' }, b))))),
      );
    };
    const note = (t: Mixed): void => notes.append(h('p', { class: 'ce-note' }, mixSpan(t)));
    note(['저장한 파일은 기계에 넣기 전에 그래픽 확인이나 공운전으로 다시 확인하십시오. 줄 번호(N)와 프로그램 번호는 고치지 않습니다.']);
    draw();
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const first = client.open(d.name, base.bytes.slice().buffer as ArrayBuffer, options(app, d.ncOptions)).finally(() => client.dispose());
    first.catch(() => undefined);
    await this.ready();
    if (signal.aborted || app.doc !== d) return;
    if (this.error) note(this.error);
    else now = factsOf(d);
    draw();
    const res = await first;
    if (signal.aborted || app.doc !== d) return;
    const old = createDoc(d.name, d.size, res, d.ncOptions);
    if (d.compAs) old.compAs = d.compAs;
    await timeAside(old);
    if (signal.aborted || app.doc !== d) return;
    was = factsOf(old);
    draw();
    const sim = await app.simLoader();
    if (signal.aborted || app.doc !== d) return;
    const say = (r: Awaited<ReturnType<SimView['touched']>>): string => (typeof r === 'number' ? fmtInt(r) : '—');
    const b = this.error ? '' : await sim.touched(d, signal);
    if (signal.aborted) return;
    touch = [null, say(b)];
    draw();
    const a = typeof b === 'number' ? await sim.aside(old).touched(old, signal) : b;
    if (signal.aborted) return;
    touch = [say(a), say(b)];
    draw();
    if (typeof a === 'string' && a) note([a]);
    else if (!this.error) note(['닿은 줄은 급속 · 자루 · 홀더 · 고정구가 닿는 줄의 수이고, 두 글을 깎기 탭의 같은 소재와 공구로 깎아 셌습니다.']);
  }
}

const options = (app: EditApp, o: NcOpenOptions): NcOpenOptions => ({ ...o, ...settingsOpenOptions(app.settings) });

/** 누른 자리의 글자 차례(모르면 줄 끝) */
function caretAt(ev: MouseEvent, text: string): number | undefined {
  const doc = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null; caretRangeFromPoint?(x: number, y: number): Range | null };
  const p = doc.caretPositionFromPoint?.(ev.clientX, ev.clientY);
  const r = p ? null : doc.caretRangeFromPoint?.(ev.clientX, ev.clientY);
  const [node, off] = p ? [p.offsetNode, p.offset] : r ? [r.startContainer, r.startOffset] : [null, 0];
  if (!node || !node.parentElement?.closest('.tx')) return undefined;
  // 목록은 탭을 빈칸 넷으로 그린다
  let wide = 0;
  for (let i = 0; i < text.length; i++) {
    if (wide >= off) return i;
    wide += text[i] === '\t' ? 4 : 1;
  }
  return text.length;
}
