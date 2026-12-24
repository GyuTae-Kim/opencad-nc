// @vitest-environment jsdom
/**
 * 266차(CI — main 배포 #310 「Unhandled Errors」 둘: sim.test 알림 상자 떼기·key-repeat256 코드 찾기 미룸 시계가 jsdom 환경을 닫은 뒤 울려 `document is not defined`):
 * 모든 시험 파일 앞에서 읽히는 tests/file-end-timers.ts(vite.config.ts test.setupFiles)가 jsdom 파일이 건 시계를 적어 두고 파일 끝에 비우며,
 * 끝난 뒤에 울리는 것은 부르지 않는지 본다. 설정에서 빠지거나 감싸기가 풀리면 실패한다(공용 규칙 18번의 재발 막기).
 * 556차: node 환경 파일이 직접 심은 JSDOM(tests/i18n.test.ts)도 — 걸 때의 문서가 전역에서 사라진 시계는 부르지 않는다. 실제 알림 상자 시계로는 i18n.test.ts가 본다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fileTimers } from '../file-end-timers';

const ROOT = join(__dirname, '..', '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

describe('jsdom 시험 파일 끝 시계 비우기(266차 — main 배포 #310)', () => {
  it('설정이 모든 시험 파일 앞에서 읽고, 파일 끝 고리로 비운다', () => {
    expect(read('vite.config.ts')).toMatch(/^\s*setupFiles: \['\.\/tests\/compile-cache\.ts', '\.\/tests\/file-end-timers\.ts', '\.\/tests\/idle-wait\.ts', '\.\/tests\/app\/fast-closest\.ts', '\.\/tests\/fast-dom\.ts'\],$/m);
    const src = read('tests/file-end-timers.ts');
    // 556차: 환경을 가리지 않고(머리 단에서) 비운다 — jsdom 환경일 때만 걸면 직접 심은 JSDOM의 시계가 다시 샌다
    expect(src).toMatch(/^const s = install\(\);$/m);
    expect(src).toMatch(/^afterAll\(\(\) => \{$/m);
    expect(src.match(/^ {2}g\.(?:setTimeout|setInterval|clearTimeout|clearInterval) = /gm)?.length).toBe(4);
  });

  it('이 파일이 건 setTimeout·setInterval은 울리거나 비울 때까지 적혀 있고, 파일이 끝난 뒤에 울리는 것은 부르지 않는다', async () => {
    const s = fileTimers()!;
    expect(s.open).toBe(true);
    const long = setTimeout(() => {}, 60_000);
    const tick = setInterval(() => {}, 60_000);
    expect([s.pending.has(long), s.pending.has(tick)]).toEqual([true, true]);
    clearTimeout(long);
    clearInterval(tick);
    expect([s.pending.has(long), s.pending.has(tick)]).toEqual([false, false]);
    // 파일 끝(afterAll이 하는 것)을 흉내: 끝나기 전에 건 것·끝난 뒤에 건 것 모두 울려도 부르지 않는다
    let called = 0;
    const before = setTimeout(() => called++, 0);
    s.open = false;
    const after = setTimeout(() => called++, 0);
    try {
      await vi.waitFor(() => expect([s.pending.has(before), s.pending.has(after)]).toEqual([false, false]), { timeout: 2000, interval: 10 });
    } finally {
      s.open = true;
    }
    expect(called).toBe(0);
    // 다시 연 뒤에 건 것은 그대로 부른다
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });

  it('건 때의 문서를 거두거나 다른 문서를 심은 뒤에 울리는 시계는 부르지 않고, 그 문서면 부른다(556차)', async () => {
    const s = fileTimers()!;
    const mine = document;
    const calls: string[] = [];
    vi.stubGlobal('document', {});
    const gone = setTimeout(() => calls.push('거둔 문서'), 0);
    vi.unstubAllGlobals();
    expect(document).toBe(mine);
    setTimeout(() => calls.push('이 문서'), 0);
    await vi.waitFor(() => expect(calls).toContain('이 문서'), { timeout: 2000, interval: 10 });
    expect([calls, s.pending.has(gone)]).toEqual([['이 문서'], false]);
  });
});
