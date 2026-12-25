/**
 * 615차: 줄 고치기의 글(src/edit.ts). 답은 모두 손으로 적은 바이트다. 네 컨트롤러 · 여섯 부호화 · 다섯 줄 끝을 흔든 무작위 견줌은 README 615차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { changes, deleteLine, editBase, editedBytes, insertLine, lineCount, lineText, markOf, packEdit, placeIn, setLine, unpackEdit, untouched, type Pieces } from '../src/edit';

const bytes = (...parts: (string | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : x)));
const out = (b: ReturnType<typeof editBase>, p: Pieces): string => [...editedBytes(b, p).bytes].map((v) => (v > 31 && v < 127 ? String.fromCharCode(v) : `<${v.toString(16)}>`)).join('');
/** 「황삭」 · 「정삭」의 EUC-KR 바이트(KS X 1001) */
const [ROUGH, FINISH] = [[0xc8, 0xb2, 0xbb, 0xe8], [0xc1, 0xa4, 0xbb, 0xe8]];

describe('고친 줄만 바뀌고 나머지는 바이트 그대로', () => {
  it('부호화가 둘 섞인 글, 줄 끝이 섞인 글, 빈칸과 탭, 끝의 %와 0x1A를 그대로 둔다', () => {
    // 두 번째 줄에는 EUC-KR로 풀리지 않는 바이트(0xFF)가 있다
    const raw = bytes('%\r\n(', ROUGH, ')\n', '(\xff)  \t\r\n', 'G1 X10.  \r\r\n', 'M30\n%\r\n\x1a');
    const b = editBase(raw);
    expect([b.lines, out(b, untouched(b)) === out(editBase(raw), untouched(b)), editedBytes(b, untouched(b)).bytes]).toEqual([7, true, raw]);
    const p = setLine(b, untouched(b), 3, 'G1 X12.5  ');
    expect(editedBytes(b, p).bytes).toEqual(bytes('%\r\n(', ROUGH, ')\n', '(\xff)  \t\r\n', 'G1 X12.5  \r\r\n', 'M30\n%\r\n\x1a'));
    // 처음 글로 돌려놓으면 고친 줄이 아니다
    expect(setLine(b, p, 3, 'G1 X10.  ')).toEqual(untouched(b));
  });

  it('고친 줄은 그 파일의 부호화로 적고, 바뀌지 않은 글자는 처음 바이트다. 적을 수 없는 글자는 알린다', () => {
    const kr = editBase(bytes('(', ROUGH, ')\nG1 X1. (', ROUGH, ' D10)\nM30\n'));
    expect(kr.encoding).toBe('euc-kr');
    const p = setLine(kr, untouched(kr), 1, 'G1 X2. (정삭 D10)');
    expect(editedBytes(kr, p)).toEqual({ bytes: bytes('(', ROUGH, ')\nG1 X2. (', FINISH, ' D10)\nM30\n'), lost: [] });
    expect(editedBytes(kr, setLine(kr, p, 2, 'M30 (é漢)')).lost).toEqual([{ line: 2, chars: ['é'] }]);
    const w = editBase(bytes('(Gr', [0xf6, 0xdf], 'e)\nG0 X0\n'));
    expect([w.encoding, out(w, insertLine(untouched(w), 1, 'G1 (30° ü)'))]).toEqual(['windows-1252', '(Gr<f6><df>e)<a>G1 (30<b0> <fc>)<a>G0 X0<a>']);
    const j = editBase(bytes('(', [0x8d, 0x72, 0x89, 0xc1, 0x8d, 0x48], ')\nM30'));
    expect([j.encoding, out(j, setLine(j, untouched(j), 0, '(荒ソ工)'))]).toEqual(['shift_jis', '(<8d>r<83>\\<8d>H)<a>M30']);
    const u = editBase(bytes([0xef, 0xbb, 0xbf], '(', [0xed, 0x99, 0xa9], ')\r\nG1\r\n'));
    expect(out(u, setLine(u, untouched(u), 0, '(정)'))).toBe('<ef><bb><bf>(<ec><a0><95>)<d><a>G1<d><a>');
    expect([editBase(bytes('G1\n')).ascii, u.ascii]).toEqual([true, false]);
  });

  it('UTF-16 파일은 UTF-16으로 저장한다', () => {
    const wide = (t: string): number[] => [...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]);
    const b = editBase(Uint8Array.from([0xff, 0xfe, ...wide('G1 X1.\r\n(황삭)\r\nM30')]));
    expect([b.lines, lineText(b, untouched(b), 1)]).toEqual([3, '(황삭)']);
    const p = insertLine(setLine(b, untouched(b), 1, '(정삭)'), 3, '%');
    expect(editedBytes(b, p).bytes).toEqual(Uint8Array.from([0xff, 0xfe, ...wide('G1 X1.\r\n(정삭)\r\nM30\r\n%')]));
  });

  it('더한 줄은 앞줄의 줄 끝을 따르고, 끝에 줄 끝이 없던 파일은 저장한 것에도 없다. CR만 쓴 글도 같다', () => {
    const b = editBase(bytes('A\r\nB\nC'));
    let p = insertLine(untouched(b), 1, 'a');
    p = insertLine(p, 3, 'b');
    p = insertLine(p, 5, 'c');
    p = insertLine(p, 0, '0');
    expect(out(b, p)).toBe('0<d><a>A<d><a>a<d><a>B<a>b<a>C<a>c');
    expect(out(b, deleteLine(untouched(b), 2))).toBe('A<d><a>B<a>');
    const mac = editBase(bytes('A\rB\r'));
    expect(out(mac, insertLine(untouched(mac), 2, 'C'))).toBe('A<d>B<d>C<d>');
  });

  it('달라진 줄과 표시, 앞서 읽은 글에서의 자리, 남겨 두었다 되살리기', () => {
    const b = editBase(bytes('L0\nL1\nL2\nL3\nL4\nL5\n'));
    const first = untouched(b);
    const a = setLine(b, first, 1, 'x1');
    const p = deleteLine(deleteLine(insertLine(a, 2, 'new'), 3), 5);
    expect([...Array(lineCount(p)).keys()].map((i) => lineText(b, p, i))).toEqual(['L0', 'x1', 'new', 'L3', 'L4']);
    expect(changes(b, p)).toEqual([
      { line: 1, from: 1, was: 'L1', now: 'x1' },
      { line: 2, from: -1, was: null, now: 'new' },
      { line: 3, from: 2, was: 'L2', now: null },
      { line: 5, from: 5, was: 'L5', now: null },
    ]);
    expect([0, 1, 2, 3, 4].map((i) => markOf(b, p, i))).toEqual([
      { kind: 'same', cut: false, after: false },
      { kind: 'changed', cut: false, after: false },
      { kind: 'added', cut: false, after: false },
      { kind: 'same', cut: true, after: false },
      { kind: 'same', cut: false, after: true },
    ]);
    // 앞서 읽은 글(a)에는 더한 줄이 없고, 지운 줄이 있다
    expect([0, 1, 2, 3, 4].map((i) => placeIn(a, p, i))).toEqual([0, 1, -1, 3, 4]);
    const kept = JSON.parse(JSON.stringify(packEdit(b, 7, p))) as unknown;
    expect([unpackEdit(b, 7, kept), unpackEdit(b, 8, kept), unpackEdit(editBase(bytes('L0\n')), 7, kept), unpackEdit(b, 7, { size: 18, hash: 7, pieces: [[3, 2], [0, 1]] })]).toEqual([p, null, null, null]);
  });
});
