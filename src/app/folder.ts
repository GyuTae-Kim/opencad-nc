/**
 * 583차: 폴더 하나를 통째로 — 고른 폴더(webkitdirectory)와 끌어 놓은 폴더(webkitGetAsEntry)의 NC 파일을 하위 폴더까지 모은다. 누를 때·놓을 때 받는 조각(첫 화면 JS 밖).
 *
 * - NC 파일인지는 이름으로만 본다: 뷰어가 여는 확장자와, 확장자 없는 번호 이름(O1001 — Fanuc에서 꺼낸 그대로). 나머지는 열지 않고 센다. 숨은 파일(.DS_Store · ._* · Thumbs.db …)은 세지도 않는다
 * - 경로는 맨 위 폴더 이름을 뺀 것이다(두 판의 폴더 이름은 다르다)
 * - 파일 내용은 여기서 읽지 않는다. 읽지 못한 폴더·파일은 이름을 남긴다
 * - 폴더 하나를 놓으면 연다(함께 고른 파일처럼 한 작업으로). 폴더 둘을 함께 놓으면 둘을 견준다 — 가장 늦게 고친 파일이 있는 쪽이 바뀐 뒤다(견주기 탭의 「앞뒤 바꾸기」)
 */
import type { SetFile, SetSide } from './compare-set';
import type { NcDoc } from './doc';
import { mixSpan, toast } from './dom';
import { fileList, fileText, mix } from './filetext';
import { fmtInt, isNcFileName, screenLanguage } from './format';
import type { InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { nameOrder } from './recent';
import { nameKey } from '../pairing';

/** 폴더째 연 문서: 폴더의 모든 NC 파일과, 그 가운데 문서로 연 파일들 */
export interface DocFolder {
  side: SetSide;
  opened: readonly SetFile[];
}

/** 묶음 안에서의 이름(폴더째면 상대 경로) */
export const pathOf = (f: SetFile): string => f.path ?? f.name;
/** 이름이 그대로인 짝인가. 폴더를 모르는 쪽이 있으면 파일 이름끼리 */
export const samePath = (x: SetFile, y: SetFile): boolean => (x.path === undefined || y.path === undefined ? nameKey(x.name) === nameKey(y.name) : nameKey(x.path) === nameKey(y.path));

/** 같은 이름의 파일이 있는가 — 부프로그램을 이름으로 찾는 한 작업으로는 이을 수 없다 */
export const clashes = (files: readonly SetFile[]): boolean => new Set(files.map((f) => nameKey(f.name))).size < files.length;

/** 확장자 없는 번호 이름도 NC 파일이다 */
const isProgram = (name: string): boolean => isNcFileName(name) || /^O?\d+$/i.test(name);
/** 운영 체제와 편집기가 남기는 파일과, 숨은 폴더 */
const isHidden = (name: string): boolean => /^(?:\.|~\$|__MACOSX$|Thumbs\.db$|desktop\.ini$)/i.test(name);

/** 이보다 큰 폴더는 읽는 동안 알림을 띄운다 */
const SAY_BYTES = 2e7;

const fileAt = (file: File, path: string): SetFile => ({ name: file.name, path, file, arrayBuffer: () => file.arrayBuffer() });

/** 화면 언어의 이름 차례로(브라우저가 주는 차례는 정해져 있지 않다) */
function sorted(side: SetSide): SetSide {
  const by = nameOrder(screenLanguage());
  return { ...side, files: [...side.files].sort((x, y) => by(x.path!, y.path!)) };
}

/** 고른 폴더. 폴더를 고르지 못하는 브라우저가 파일을 주면(경로가 비었다) 그냥 파일들이다 */
export function pickedFolder(list: readonly File[]): SetSide {
  if (list.every((f) => !f.webkitRelativePath)) return { files: list };
  const files: SetFile[] = [];
  let other = 0;
  for (const f of list) {
    const parts = f.webkitRelativePath.split('/').slice(1);
    if (parts.some(isHidden)) continue;
    if (isProgram(f.name)) files.push(fileAt(f, parts.join('/')));
    else other++;
  }
  return sorted({ files, folder: list[0]!.webkitRelativePath.split('/').slice(0, 1), other });
}

/** 끌어 놓은 폴더들(과 파일들). 폴더 하나면 그 이름을 경로에서 빼고, 여럿이면 남긴다 */
export async function droppedFolder(entries: readonly FileSystemEntry[]): Promise<SetSide> {
  const files: SetFile[] = [];
  const unread: string[] = [];
  let other = 0;
  const one = entries.length === 1;
  const todo: [FileSystemEntry, string][] = entries.map((e) => [e, one ? '' : e.name]);
  // 뒤에 붙이며 돈다(하위 폴더)
  for (const [e, path] of todo) {
    if (path && isHidden(e.name)) continue;
    try {
      if (e.isDirectory) {
        const reader = (e as FileSystemDirectoryEntry).createReader();
        // 크롬은 한 번에 100개까지만 준다 — 빈 배열이 올 때까지 거듭 읽는다
        for (;;) {
          const got = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
          if (!got.length) break;
          for (const x of got) todo.push([x, path ? `${path}/${x.name}` : x.name]);
        }
      } else if (isProgram(e.name)) files.push(fileAt(await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)), path || e.name));
      else other++;
    } catch {
      unread.push(path || e.name);
    }
  }
  return sorted({ files, folder: entries.map((e) => e.name), other, unread });
}

const sayLocked = (side: SetSide): void => {
  if (side.unread?.length) toast([mixSpan(mix`폴더에서 읽지 못한 것: ${fileList(side.unread)}`)], 'error', 8000);
};

/** NC 파일이 없으면 그렇다고 하고 참 */
export function noPrograms(side: SetSide): boolean {
  if (side.files.length) return false;
  toast(side.other ? `고른 폴더에 NC 파일이 없습니다. 다른 파일 ${fmtInt(side.other)}개는 읽지 않았습니다.` : '고른 폴더에 NC 파일이 없습니다.', 'error', 8000);
  sayLocked(side);
  return true;
}

/** 폴더째 연 뒤 읽지 않은 것을 말한다 */
export function sayUnread(side: SetSide): void {
  if (side.other) toast(`NC 파일이 아닌 파일 ${fmtInt(side.other)}개는 읽지 않았습니다.`, 'info', 6000);
  sayLocked(side);
}

/** 앱의 열기 차례 [시작한 열기, 읽기] — 그 사이 다른 열기나 멈춤(Esc)이 있었는지 */
type Turn = readonly [number, number];

/** 끌어 놓은 것에 폴더가 있을 때. from = 놓은 때의 차례. 거절하지 않는다(메모리 부족 같은 실패는 알린다) */
export async function dropFolders(entries: readonly FileSystemEntry[], p: InfoPanel, turn: () => Turn, from: Turn): Promise<void> {
  try {
    await openDropped(entries, p, turn, from);
  } catch (e) {
    console.error(e);
    toast([mixSpan(errorParts(e, true, true))], 'error', 8000);
  }
}

async function openDropped(entries: readonly FileSystemEntry[], p: InfoPanel, turn: () => Turn, from: Turn): Promise<void> {
  const alive = (): boolean => String(turn()) === String(from);
  const two = entries.length === 2 && entries.every((e) => e.isDirectory);
  const sides = await Promise.all((two ? entries.map((e) => [e]) : [entries]).map(droppedFolder));
  if (!alive()) return;
  const [side, other] = sides as [SetSide, SetSide?];
  if (!other) {
    if (!noPrograms(side) && (await openFolder(p, side, turn, alive))) sayUnread(side);
    return;
  }
  if (sides.some(noPrograms)) return;
  const latest = (s: SetSide): number => s.files.reduce((t, f) => Math.max(t, f.file!.lastModified), 0);
  const [before, after] = latest(side) <= latest(other) ? [side, other] : [other, side];
  const d = await openFolder(p, before, turn, alive, true);
  if (!d) return;
  p.host.togglePanel(true);
  const { openFolders } = await (d.nc ? import('./compare-ui') : import('./compare-panel'));
  openFolders(p, d, before, after);
}

/**
 * 폴더를 문서로 연다. 이름이 모두 다르면 함께 고른 파일처럼 한 작업으로 잇는다(주 프로그램은 정보 탭에서 바꾼다). 같은 이름이 여러 폴더에 있으면 이을 수 없어(부프로그램을 이름으로 찾는다)
 * 첫 프로그램과 그것이 부르는 파일만 연다. first = 견주려고 여는 것이라 늘 첫 프로그램만
 */
async function openFolder(p: InfoPanel, side: SetSide, turn: () => Turn, alive: () => boolean, first = false): Promise<NcDoc | null> {
  const { files } = side;
  let units: (readonly SetFile[])[] = [files];
  const clash = clashes(files);
  if (first || clash) {
    // 파일을 모두 한 번 읽어야 첫 프로그램을 안다. 큰 폴더면 그동안 무엇을 하는지 말한다
    if (files.reduce((n, f) => n + f.file!.size, 0) > SAY_BYTES) toast('폴더의 파일을 프로그램마다 가르는 중입니다.', 'info', 4000);
    const { readSide } = await import('./compare-set');
    if (!(await readSide(side, true, false, alive)) || !alive()) return null;
    const { split } = side;
    units = split!.mains.map((i) => split!.files(i).map((k) => files[k]!));
  }
  for (const opened of units) {
    const [n, seq] = turn();
    if (!(await p.host.openFiles?.(opened.map((f) => f.file!)))) {
      const now = turn();
      // 다른 열기에 밀려났거나 멈췄으면 그만둔다. 읽지 못한 파일이면(까닭은 앱이 알린다) 다음 프로그램으로
      if (now[0] !== n + 1 || now[1] > seq + 1) return null;
      continue;
    }
    const d = p.doc!;
    d.folder = { side, opened };
    if (clash && !first) toast([mixSpan(mix`같은 이름의 파일이 여러 폴더에 있어 ${fileText(opened[0]!.path!)}만 열었습니다.`)], 'info', 8000);
    return d;
  }
  return null;
}
