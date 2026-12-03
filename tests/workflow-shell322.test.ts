/**
 * 322차 (B) CI — 워크플로 셸 문법 미리 검사(.runtime/r322/shell-table.md 표와 같은 셈).
 * 319·321차가 워크플로 `run:` 블록에 셸(gh·jq·case·while read)을 여러 번 더했고, 시험은 가짜 gh로 몇 갈래만 돌린다(expiry321·readable319·a11yprefs301) —
 * 블록 전체를 문법만 미리 보는 시험이 없어 따옴표·`fi`·`esac` 실수가 PR CI 러너에서 처음 드러날 수 있었다(로컬에 shellcheck·actionlint 없음).
 * - 세 워크플로 글을 줄 단위로 읽어(YAML 꾸러미 없음) `run: |` 덩이와 한 줄 `run:`을 YAML 키 꼴(줄 머리 `run:`·`- run:` — 주석 줄·블록 안 줄은 셈 밖, 321차 흠:
 *   거르개가 요약 글까지 잡음)과 들여쓰기로 뽑는다. 같은 단계의 `shell:` 키가 셸(없으면 GitHub 기본 bash -e).
 * - `${{ … }}`는 같은 길이의 X로 바꾸고(줄 바꿈은 그대로 — 줄 번호 그대로) 그 셸의 `-n`으로 문법만 본다 — 블록마다 한 번, 실행 0.
 *   어긴 블록은 [워크플로 · 작업 · 단계 · 줄 · 셸 오류 · 블록 글] 전체를 메시지로. 뽑개가 읽지 못한 꼴(접은 `run: >`·따옴표 한 줄·defaults:)도 어김으로.
 * - 로컬은 macOS bash 3.2, CI 러너는 bash 5 — 두 판에서 같은 꼴만 단언한다: bash 4+ 전용 문법(`;&`·`;;&`·`|&`·coproc)이 든 블록은
 *   지금 bash가 4 밑일 때만 셈 밖(까닭은 시험 출력에). 지금 세 워크플로에는 그런 블록이 없다.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const FILES = ['ci.yml', 'deploy.yml', 'mobile-validation.yml'] as const;

interface Block {
  file: string;
  job: string;
  step: string;
  /** 셸 글 첫 줄의 워크플로 줄 번호(1부터) */
  line: number;
  shell: string;
  script: string;
  /** `run: |` 덩이인가(아니면 한 줄) */
  block: boolean;
}

const indentOf = (l: string): number => l.length - l.trimStart().length;
/** YAML 키 꼴의 run: 줄(주석 줄·`npm run build` 같은 글은 걸리지 않음) */
const RUN_KEY = /^\s*(?:-\s+)?run:(?:\s|$)/;
const unquote = (v: string): string => v.replace(/^(['"])(.*)\1$/, '$2');

/** 워크플로 글 → run: 블록들과 이 뽑개가 읽지 못한 꼴 */
function runBlocks(file: string, text: string): { blocks: Block[]; odd: string[] } {
  const lines = text.split('\n');
  const blocks: Block[] = [];
  const odd: string[] = [];
  /** 블록 글 줄(그 안의 `run:` 꼴은 키가 아님) */
  const inside = new Set<number>();
  /** 읽지 못해 odd에 적은 run: 키 수(아래 줄 수 맞춤에서 뺀다) */
  let unread = 0;
  let jobs = false;
  let jobInd = -1;
  let job = '';
  let stepsInd = -1;
  let itemInd = -1;
  let keyInd = -1;
  let step: { name: string; shell: string; runs: Block[] } | null = null;
  const close = (): void => {
    if (step)
      for (const b of step.runs) {
        b.step = step.name || b.script.split('\n')[0]!.slice(0, 60);
        b.shell = step.shell || 'bash';
      }
    step = null;
  };
  /** 단계 키 한 줄(content = 들여쓰기·`- ` 뺀 글) — 다 읽은 마지막 줄 번호를 돌려준다 */
  const key = (i: number, content: string): number => {
    const m = /^([\w-]+):(?:\s+(.*?))?\s*$/.exec(content);
    if (!m || !step) return i;
    const k = m[1]!;
    const v = (m[2] ?? '').trim();
    if (k === 'name') step.name = unquote(v);
    else if (k === 'shell') step.shell = unquote(v);
    if (k !== 'run') return i;
    const at = `${file}:${i + 1} (${job})`;
    if (v === '' || /^[>'"]/.test(v)) {
      unread++;
      odd.push(`${at} run: 값 「${v}」 — 접은 글·따옴표·여러 줄 맨 글은 이 뽑개가 읽지 않음(뽑개를 넓히거나 run: | 꼴로)`);
      return i;
    }
    if (!/^\|/.test(v)) {
      const b: Block = { file, job, step: '', line: i + 1, shell: '', script: `${v}\n`, block: false };
      blocks.push(b);
      step.runs.push(b);
      return i;
    }
    if (!/^\|[-+]?\d?\s*$/.test(v)) {
      unread++;
      odd.push(`${at} run: 머리 「${v}」 — 이 뽑개가 읽지 않음`);
      return i;
    }
    let j = i + 1;
    while (j < lines.length && (!lines[j]!.trim() || indentOf(lines[j]!) > keyInd)) j++;
    const body = lines.slice(i + 1, j);
    while (body.length && !body[body.length - 1]!.trim()) body.pop();
    if (!body.length) {
      unread++;
      odd.push(`${at} run: | 덩이가 비었음`);
      return i;
    }
    body.forEach((_, n) => inside.add(i + 1 + n));
    const ind = Math.min(...body.filter((l) => l.trim()).map(indentOf));
    const b: Block = { file, job, step: '', line: i + 2, shell: '', script: `${body.map((l) => l.slice(ind)).join('\n')}\n`, block: true };
    blocks.push(b);
    step.runs.push(b);
    return i + body.length;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const n = indentOf(l);
    if (n === 0) {
      close();
      jobs = /^jobs:\s*$/.test(l);
      jobInd = -1;
      stepsInd = -1;
      if (/^defaults:/.test(l)) odd.push(`${file}:${i + 1} 워크플로 defaults:(셸 기본값) — 이 뽑개가 읽지 않음`);
      continue;
    }
    if (!jobs) continue;
    if (jobInd < 0) jobInd = n;
    if (n <= jobInd) {
      close();
      job = /^\s*([\w-]+):/.exec(l)?.[1] ?? '?';
      stepsInd = -1;
      continue;
    }
    if (stepsInd >= 0 && (n < stepsInd || (n === stepsInd && !/^\s*-\s/.test(l)))) {
      close();
      stepsInd = -1;
    }
    if (stepsInd < 0) {
      if (/^\s*steps:\s*$/.test(l)) {
        stepsInd = n;
        itemInd = -1;
      } else if (/^\s*defaults:\s*$/.test(l)) odd.push(`${file}:${i + 1} 작업 ${job} defaults:(셸 기본값) — 이 뽑개가 읽지 않음`);
      continue;
    }
    const item = /^(\s*)-(\s+)(.*)$/.exec(l);
    if (item && (itemInd < 0 || n === itemInd)) {
      close();
      itemInd = n;
      step = { name: '', shell: '', runs: [] };
      keyInd = n + 1 + item[2]!.length;
      i = key(i, item[3]!);
      continue;
    }
    if (step && n === keyInd) i = key(i, l.trim());
  }
  close();
  // 뽑은 수와 키 꼴 run: 줄 수(블록 글 줄 뺌)가 같아야 한다 — 단계 밖 run: 키(뽑개가 놓친 자리)를 잡는다
  const keys = lines.filter((l, i) => RUN_KEY.test(l) && !inside.has(i)).length;
  if (keys !== blocks.length + unread) odd.push(`${file}: 키 꼴 run: 줄 ${keys}개 가운데 뽑은 블록 ${blocks.length}개(읽지 못함 ${unread}) — 단계 밖 run: 키나 이 뽑개가 읽지 않는 꼴`);
  return { blocks, odd };
}

/** bash 4+ 전용 문법(case 넘어가기 `;&`·`;;&`, `|&`, coproc) — bash 3.2(macOS)의 `-n`은 오류라 두 판에서 갈린다 */
const BASH4 = /;;?&|\|&|\bcoproc\b/;
const bashMajor = Number(/version (\d+)/.exec(spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? 0);

/** `${{ … }}`를 같은 길이의 X로 바꾸고 그 셸의 -n(문법만 — 실행 0)으로 표준 입력을 읽는다 */
function syntax(shell: string, script: string): { code: number | null; err: string } {
  const masked = script.replace(/\$\{\{[\s\S]*?\}\}/g, (s) => s.replace(/[^\n]/g, 'X'));
  const r = spawnSync(shell === 'sh' ? 'sh' : 'bash', ['-n'], { input: masked, encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH ?? '' } });
  return { code: r.status, err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}`.trim() };
}

const all = (): { blocks: Block[]; odd: string[] } => {
  const blocks: Block[] = [];
  const odd: string[] = [];
  for (const f of FILES) {
    const got = runBlocks(f, readFileSync(join(ROOT, '.github/workflows', f), 'utf8'));
    blocks.push(...got.blocks);
    odd.push(...got.odd);
  }
  return { blocks, odd };
};

describe('322차 (B) 워크플로 셸 문법 미리 검사 — run: 블록 전체를 bash -n으로', () => {
  it('뽑개: 세 워크플로의 run: 키를 모두 뽑고(키 꼴 줄 수와 같음) 읽지 못한 꼴 0 — 셸은 bash(적지 않음·shell: bash)·sh만', () => {
    const t0 = Date.now();
    const { blocks, odd } = all();
    expect(odd, `뽑개가 읽지 못한 꼴 ${odd.length}곳:\n${odd.join('\n')}`).toEqual([]);
    const table = FILES.map((f) => {
      const bs = blocks.filter((b) => b.file === f);
      return [f, bs.length, bs.filter((b) => b.block).length, bs.filter((b) => !b.block).length, bs.filter((b) => b.shell === 'bash').length, bs.filter((b) => b.shell === 'sh').length, bs.filter((b) => b.script.includes('${{')).length];
    });
    for (const [f, n] of table) expect(n, `${f} run: 블록`).toBeGreaterThan(0);
    const other = blocks.filter((b) => b.shell !== 'bash' && b.shell !== 'sh');
    expect(other.map((b) => `${b.file} · ${b.job} · ${b.step} · shell: ${b.shell}`)).toEqual([]);
    console.info(`322차 셸 블록 표 [워크플로, run:, 블록, 한 줄, bash, sh, \${{ }} 든 블록]: ${JSON.stringify(table)} · ${Date.now() - t0} ms`);
  });

  it('블록마다 그 셸의 -n(문법만)이 통과한다 — 어긴 블록 전체를 메시지로(bash 4+ 전용 문법 블록은 bash 4 밑에서만 셈 밖)', () => {
    const t0 = Date.now();
    const { blocks } = all();
    const bad: string[] = [];
    const out: string[] = [];
    for (const b of blocks) {
      if (b.shell === 'bash' && bashMajor < 4 && BASH4.test(b.script)) {
        out.push(`${b.file} · ${b.job} · ${b.step}(줄 ${b.line}) — bash 4+ 전용 문법, 지금 bash ${bashMajor}라 셈 밖(CI 러너 bash 5에서만 맞는 꼴)`);
        continue;
      }
      const r = syntax(b.shell, b.script);
      if (r.code !== 0) bad.push(`${b.file} · 작업 ${b.job} · 단계 ${b.step} · 줄 ${b.line} · ${b.shell} -n 종료 ${r.code}: ${r.err}\n${b.script}`);
    }
    expect(bad, `셸 문법 오류 ${bad.length}/${blocks.length}블록:\n${bad.join('\n---\n')}`).toEqual([]);
    console.info(`322차 셸 문법: ${blocks.length}블록 · 지금 bash ${bashMajor} · 셈 밖 ${out.length}${out.length ? `(${out.join(' / ')})` : ''} · ${Date.now() - t0} ms`);
  });

  it('검사기가 빈 통과가 아니다: 끝나지 않은 if·case·따옴표는 잡고, ${{ }}·한 줄·주석 속 run: 꼴과 shell: sh를 맞게 읽는다', () => {
    expect(syntax('bash', 'if true; then\n  echo x\n').code).not.toBe(0);
    expect(syntax('bash', 'case "$a" in\n  x) echo y ;;\n').code).not.toBe(0);
    expect(syntax('bash', 'echo "a\n').code).not.toBe(0);
    expect(syntax('bash', 'npx vitest run --shard=${{ matrix.shard }}/5\n').code).toBe(0);
    expect(syntax('sh', 'if [ -n "$x" ]; then echo y; fi\n').code).toBe(0);
    const y = [
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      # 주석 속 run: echo no',
      '      - name: Many lines',
      '        shell: sh',
      '        run: |',
      '          if true; then',
      '            echo ${{ github.sha }}',
      '',
      '          fi',
      '      - run: npm run build',
      '      - uses: actions/checkout@v5',
      '        with:',
      '          path: x',
      '  b:',
      '    steps:',
      '      - name: Broken',
      '        run: |',
      '          case "$x" in',
      '            y) echo ;;',
      '',
    ].join('\n');
    const { blocks, odd } = runBlocks('t.yml', y);
    expect(odd).toEqual([]);
    expect(blocks.map((b) => [b.job, b.step, b.line, b.shell, b.block, b.script])).toEqual([
      ['a', 'Many lines', 10, 'sh', true, 'if true; then\n  echo ${{ github.sha }}\n\nfi\n'],
      ['a', 'npm run build', 14, 'bash', false, 'npm run build\n'],
      ['b', 'Broken', 22, 'bash', true, 'case "$x" in\n  y) echo ;;\n'],
    ]);
    expect(blocks.map((b) => syntax(b.shell, b.script).code === 0)).toEqual([true, true, false]);
    expect(runBlocks('t.yml', 'jobs:\n  a:\n    steps:\n      - run: >\n          echo x\n').odd).toHaveLength(1);
  });
});
