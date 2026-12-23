/**
 * 580차: 한 폴더의 파일을 프로그램마다 가른다 — 아무도 부르지 않는 파일이 주 프로그램이고, 그것이 부르는(부른 것이 또 부르는) 파일까지가 그 묶음이다(폴더째 견주기 — app/compare-set.ts).
 *
 * - 부르기는 해석기가 찾는 꼴만 읽는다: M98·M198·G65·G66 P, Okuma CALL·MODIN O이름, LinuxCNC o<이름> call, Siemens 이름·L번호·CALL·사이클의 윤곽 이름, Heidenhain CALL PGM·SEL PGM·
 *   사이클 12, DIN/ISO %이름. 주석 안의 것은 보지 않는다. L번호와 줄 첫머리의 이름은 Siemens에서만 부르기다(Fanuc의 `M98 P1 L5`·`G10 L2`가 5.nc·2.nc를 부르는 것이 아니다)
 * - 같은 이름을 자기가 정했으면 자기 안의 것이고, 여러 파일이 정했으면 그것이 첫 프로그램인 파일, 다음은 앞 파일이다. 여럿이 부르는 파일은 부르는 묶음마다 든다
 * - 583차: 폴더째 고른 파일은 부르는 파일과 같은 폴더(그 아래까지)의 것이 먼저, 없으면 한 폴더씩 올라가며 찾는다 — 부품마다 폴더를 나눠 같은 번호의 부프로그램을 둔 작업
 * - 파일 안에 딸린 부프로그램만 불린 파일은 그 파일의 첫 프로그램이 불린 것이 아니라 여전히 주 프로그램이다
 * - 서로 부르는 고리뿐이라 부르지 않는 파일이 없으면, M30·M2로 끝나는 파일(없으면 앞 파일)이 주 프로그램이다
 */
import { MPR_EXTENSIONS, PGI_EXTENSIONS, XML_EXTENSIONS } from './extensions';
import { detectGcodeDialect } from './gcode';
import { detectionHead } from './text';

interface ProgramLinks {
  /** other = 판재 가공 파일(부르기가 없다) */
  kind: 'gcode' | 'siemens' | 'heidenhain' | 'other';
  /** 이 파일이 정하는 이름과, 그 가운데 파일의 첫 프로그램(파일 이름 또는 처음 나온 이름) */
  defs: Set<string>;
  first: Set<string>;
  /** 부르는 이름(「|」로 이은 것은 앞의 것부터 찾는다) */
  calls: Set<string>;
  /** 프로그램 끝(M30·M2)과 부르는 곳으로 돌아가기(M99·M17·RET·RTS)가 있는가 */
  ends: boolean;
  returns: boolean;
}

const stem = (name: string): string => name.replace(/^.*[\\/:]/, '').replace(/\.[^.]*$/, '').toUpperCase();
const oName = (n: string): string => `O${/^\d+$/.test(n) ? +n : n.toUpperCase()}`;
/** 한 번에 보는 바이트(줄 끝에서 자른다) */
const CHUNK = 1 << 18;

/** 파일 하나의 이름과 부르기. 조각마다 쉰다(화면이 멈추지 않게 — 파일 크기로 자르지 않는다) */
export function* readLinks(name: string, bytes: Uint8Array): Generator<void, ProgramLinks> {
  const latin = new TextDecoder('latin1');
  const head = latin.decode(bytes.subarray(0, 65536));
  const ext = /\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  const heid = /^\s*(?:\d+\s+)?BEGIN\s+PGM\b/im.test(head) || /^\s*%\S+\s+G7[01]\b/im.test(head);
  // 표지 없는 짧은 .SPF도 Siemens다(ISO 부르기가 있으면 아니다)
  const sinu = detectGcodeDialect(detectionHead(head), name) === 'siemens' || (/^(?:mpf|spf|arc)$/.test(ext) && !/M0*98|G65/i.test(head));
  const kind = [...MPR_EXTENSIONS, ...PGI_EXTENSIONS, ...XML_EXTENSIONS].includes(ext) ? 'other' : heid ? 'heidenhain' : sinu ? 'siemens' : 'gcode';
  const own = stem(name);
  const out: ProgramLinks = { kind, defs: new Set(), first: new Set(), calls: new Set(), ends: false, returns: false };
  if (kind === 'other') return out;
  const { defs, calls } = out;
  let top = Infinity;
  let lead = '';
  const def = (m: RegExpMatchArray, d: string, at: number): void => {
    defs.add(d);
    if (at + m.index! < top) [top, lead] = [at + m.index!, d];
  };
  for (let at = 0; at < bytes.length; ) {
    let to = Math.min(bytes.length, at + CHUNK);
    if (to < bytes.length) {
      const nl = bytes.subarray(at, to).lastIndexOf(10);
      if (nl >= 0) to = at + nl + 1;
    }
    const text = latin.decode(bytes.subarray(at, to)).replace(kind === 'gcode' ? /\([^()\r\n]*\)|;.*/g : /;.*/g, ' ');
    const each = (re: RegExp, f: (m: RegExpMatchArray) => void): void => {
      for (const m of text.matchAll(re)) f(m);
    };
    out.ends ||= /(?:^|[^A-Z])M0*(?:30|2)(?![\d.])/im.test(text);
    out.returns ||= /(?:^|[^A-Z])M(?:99|17)(?![\d.])|\b(?:RET|RTS)\b/im.test(text);
    const from = at;
    if (kind === 'heidenhain') {
      each(/^\s*(?:\d+\s+)?BEGIN\s+PGM\s+"?([^\s"]+)/gim, (m) => def(m, stem(m[1]!), from));
      each(/^\s*%([^\s*]+)\s+G7[01]\b/gim, (m) => def(m, stem(m[1]!), from));
      each(/\b(?:CALL\s+PGM|SEL\s+PGM|CYCL\s+DEF\s+12\.1\s+PGM)\s+(?:"([^"\r\n]+)"|([^\s"]+))/gi, (m) => calls.add(stem(m[1] ?? m[2]!)));
      each(/^\s*(?:N\d+\s+)?%([^\s*]+)[ \t]*(?:\*|\r?$)/gim, (m) => calls.add(stem(m[1]!)));
    } else if (kind === 'siemens') {
      each(/^\s*%_N_([A-Z0-9_]+?)_(?:MPF|SPF)\b/gim, (m) => def(m, m[1]!.toUpperCase(), from));
      each(/^\s*(?:N\d+\s+)?PROC\s+([A-Z_][A-Z0-9_]*)/gim, (m) => def(m, m[1]!.toUpperCase(), from));
      each(/(?:^|[^A-Z_0-9"])L(\d+)\b/gim, (m) => calls.add(`L${m[1]!}|${m[1]!}`));
      each(/\b(?:MCALL|P?CALL|EXTCALL)\s*\(?\s*(?:"([^"\r\n]+)"|([A-Z_][A-Z0-9_]*))/gi, (m) => calls.add(stem(m[1] ?? m[2]!)));
      each(/^\s*(?:N\d+\s+)?([A-Z_][A-Z0-9_]+)[ \t]*(?:\(|P=?\d+[ \t]*\r?$|\r?$)/gim, (m) => calls.add(m[1]!.toUpperCase()));
      // 윤곽을 다른 파일에서 읽는 사이클: CYCLE62("윤곽")·CYCLE95("윤곽",…)
      each(/\bCYCLE\d+\s*\(([^\r\n]*)/gi, (m) => {
        for (const q of m[1]!.matchAll(/"([A-Z_][A-Z0-9_]*)"/gi)) calls.add(q[1]!.toUpperCase());
      });
    } else {
      // `o100 call`·`o100 if`는 정의가 아니다(LinuxCNC)
      each(/^\s*(?:N\d+\s*)?[O:](\d+)\b(?!\s*(?:call|if|elseif|else|endif|while|endwhile|do|repeat|endrepeat|return|endsub|break|continue)\b)/gim, (m) => def(m, oName(m[1]!), from));
      each(/^\s*O([A-Z][A-Z0-9]*)[ \t]*\r?$/gim, (m) => def(m, oName(m[1]!), from));
      each(/^\s*o<([^>\r\n]+)>\s*sub\b/gim, (m) => def(m, `<${m[1]!.toUpperCase()}>`, from));
      // 띄지 않고 이은 블록(M98P1G65P2)이라 앞 글자는 따로 본다
      each(/(M0*98|M198|G65|G66(?:\.1)?)(?![\d.])[^\r\n]*?P\s*(\d+)/gi, (m) => {
        if (/[A-Z]/i.test(text[m.index! - 1] ?? '')) return;
        const n = m[2]!;
        // M98 P30010 = 3번 O0010(그런 번호의 프로그램이 없을 때)
        calls.add(/98$/.test(m[1]!) && !/198$/.test(m[1]!) && n.length > 4 ? `${oName(n)}|${oName(n.slice(-4))}` : oName(n));
      });
      each(/\b(?:CALL|MODIN)\s+O([A-Z0-9]+)/gi, (m) => calls.add(oName(m[1]!)));
      each(/^\s*o(?:<([^>\r\n]+)>|(\d+))\s*call\b/gim, (m) => calls.add(m[1] ? `<${m[1].toUpperCase()}>` : oName(m[2]!)));
    }
    at = to;
    yield;
  }
  // G-code 파일 이름은 O 줄이 없을 때의 번호·이름이다(O1001.nc)
  const file = kind !== 'gcode' ? own : [...defs].some((d) => d.startsWith('O')) ? '' : /^O?\d+$/.test(own) ? oName(own.replace(/^O/, '')) : own.startsWith('O') ? own : oName(own);
  for (const d of [file, lead]) if (d) out.first.add(d), defs.add(d);
  return out;
}

/** 폴더 하나의 갈래: mains = 주 프로그램들(차례 번호), programs = 그 가운데 아무도 부르지 않는 부프로그램과 판재 파일을 뺀 수, files(i) = i번 파일을 처음부터 돌릴 때 드는 파일(자기가 먼저) */
export interface ProgramSplit {
  mains: number[];
  programs: number;
  files(i: number): number[];
}

/** 파일이 든 폴더부터 맨 위('')까지 */
function dirsOf(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return Array.from({ length: parts.length + 1 }, (_, k) => parts.slice(0, parts.length - k).join('/'));
}

/** paths = 폴더째 고른 파일의 상대 경로(links와 같은 차례 — 없으면 모두 한 폴더) */
export function splitPrograms(links: readonly ProgramLinks[], paths?: readonly string[]): ProgramSplit {
  const dirs = links.map((_, i) => dirsOf(paths?.[i] ?? ''));
  // 이름마다: 그 폴더 바로 안의 파일(own)과 그 아래 어디든의 파일(any)
  const own = new Map<string, number>();
  const any = new Map<string, number>();
  for (const set of ['first', 'defs'] as const)
    links.forEach((l, i) => {
      for (const d of l[set])
        dirs[i]!.forEach((dir, k) => {
          const key = `${l.kind}\n${d}\n${dir}`;
          if (!k && !own.has(key)) own.set(key, i);
          if (!any.has(key)) any.set(key, i);
        });
    });
  const find = (kind: string, name: string, from: readonly string[]): number | undefined => {
    for (const dir of from) {
      const key = `${kind}\n${name}\n${dir}`;
      const j = own.get(key) ?? any.get(key);
      if (j !== undefined) return j;
    }
    return undefined;
  };
  const called = new Set<number>();
  const next = links.map((l, i) => {
    const to = new Set<number>();
    for (const c of l.calls)
      for (const name of c.split('|')) {
        if (l.defs.has(name)) break;
        const j = find(l.kind, name, dirs[i]!);
        if (j === undefined) continue;
        to.add(j);
        if (j !== i && links[j]!.first.has(name)) called.add(j);
        break;
      }
    to.delete(i);
    return [...to].sort((x, y) => x - y);
  });
  const files = (i: number): number[] => {
    const seen = new Set([i]);
    for (const f of seen) for (const j of next[f]!) seen.add(j);
    return [i, ...[...seen].slice(1).sort((x, y) => x - y)];
  };
  const mains = links.flatMap((_, i) => (called.has(i) ? [] : [i]));
  const left = new Set(links.keys());
  // 묶음에 든 파일은 다시 따라가지 않는다(여럿이 함께 부르는 파일이 많아도 한 번씩)
  const take = (i: number): void => {
    const todo = [i];
    left.delete(i);
    while (todo.length)
      for (const j of next[todo.pop()!]!)
        if (left.delete(j)) todo.push(j);
  };
  mains.forEach(take);
  // 남은 것은 서로 부르는 고리와 그것이 부르는 파일이다: 늦게 끝난 것부터 보면 남은 것이 부르지 않는 고리가 먼저다(Kosaraju)
  const order: number[] = [];
  const seen = new Set<number>();
  const visit = (i: number): void => {
    seen.add(i);
    for (const j of next[i]!) if (left.has(j) && !seen.has(j)) visit(j);
    order.push(i);
  };
  for (const i of left) if (!seen.has(i)) visit(i);
  const back = links.map((): number[] => []);
  for (const i of left) for (const j of next[i]!) back[j]!.push(i);
  for (const i of order.reverse()) {
    if (!left.has(i)) continue;
    const ring = new Set([i]);
    for (const k of ring) for (const j of back[k]!) if (left.has(j)) ring.add(j);
    const list = [...ring].sort((x, y) => x - y);
    const main = list.find((k) => links[k]!.ends) ?? list[0]!;
    mains.push(main);
    take(main);
  }
  const programs = mains.filter((i) => links[i]!.kind !== 'other' && (links[i]!.ends || !links[i]!.returns || links[i]!.kind === 'heidenhain')).length;
  return { mains: mains.sort((x, y) => x - y), programs, files };
}
