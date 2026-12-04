/**
 * 343차 (B) CI — 병합 직후 main 배포의 시험 조각 판정(301차 deploy.yml test 「Check whether a pull request already passed …」)이
 * 「no merged pull request found」로 시험을 다 돌던 것(.runtime/r343/deploy-proven-table.md): 최근 main 배포 40번(조각 200) 가운데 다 돈 조각 다섯이 모두 이 까닭 —
 * 스쿼시 병합 직후 commits/<sha>/pulls(커밋 ↔ PR 연결)가 1~2초 늦게 채워져 먼저 물은 조각만 빈 목록을 받았다(실행 셋 — deploy가 16~48초 더 기다림).
 * STEP 347차 꼴 대체 길: 판정 단계 env HEAD_MESSAGE(github.event.head_commit.message — run 글에 식으로 넣지 않음, 셸 주입 막기)의 첫 줄 끝 「(#N)」에서
 * PR 번호(숫자만)를 받아 pulls/N(병합됨·기준 main·병합 커밋이 이 커밋)으로 머리를 찾고, 그 뒤 판정(같은 트리·머리의 시험 조각 모두 통과)은 그대로.
 * - 정적: 판정 단계 env에 HEAD_MESSAGE 한 줄, 셸은 그 글을 printf 자료로만(식·eval·셸 다시 부르기 0), 커밋 글 식은 run 글 어디에도 없음,
 *   판정이 참이 아니면 checkout~시험 단계가 그대로 돎(판정 실패 = 지금처럼 다 돎).
 * - 셸(bash -e, 가짜 gh — 끝점마다 시험이 준 값): 연결이 비면 (#N) 길로 proven=true, 판정할 수 없으면(첫 줄 끝에 (#N) 없음·둘째 줄에만·되돌림 글·
 *   pulls/N 실패·병합 안 됨·다른 기준·다른 병합 커밋·트리 다름·조각 실패) 모두 proven=false — 늘 0으로 끝나고 요약 한 줄·API 다섯 번 이하·주입 글은 돌지 않음.
 *   가짜 gh·출력 파일은 이 파일이 만든 임시 폴더 안(파일 끝에 지움 — ci-guard 26번).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const DEPLOY = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');

/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — a11yprefs301 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run|if|id):)/).slice(1);
/** 그 단계의 `run: |` 셸 글(들여쓰기 뺌) */
function runScript(step: string): string {
  const lines = step.split('\n');
  const i = lines.findIndex((l) => /^\s+run: \|\s*$/.test(l));
  if (i < 0) return '';
  const key = /^(\s*)/.exec(lines[i]!)![1]!.length;
  const body: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() && /^(\s*)/.exec(l)![1]!.length <= key) break;
    body.push(l);
  }
  const ind = Math.min(...body.filter((l) => l.trim()).map((l) => /^(\s*)/.exec(l)![1]!.length));
  return `${body.map((l) => l.slice(ind)).join('\n').trimEnd()}\n`;
}
const testSteps = stepsOf(jobsOf(DEPLOY).test ?? '');
const proof = testSteps.find((s) => /- name: Check whether a pull request already passed these test shards on this tree/.test(s)) ?? '';
const SKIP_IF = "if: steps.proven.outputs.proven != 'true'";

// 가짜 gh(끝점마다 시험이 준 값 — jq를 거친 꼴)와 실행마다 GITHUB_OUTPUT·GITHUB_STEP_SUMMARY 파일: 이 파일이 만든 임시 폴더 안(파일 끝에 지움)
const TMP = mkdtempSync(join(tmpdir(), 'provenmerge343-'));
const BIN = join(TMP, 'bin');
mkdirSync(BIN);
writeFileSync(
  join(BIN, 'gh'),
  [
    '#!/bin/sh',
    'echo "$2" >> "$F_LOG"',
    'case "$2" in',
    '  */check-runs*) [ "${F_CHECKS_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_CHECKS:-}" ;;',
    '  */commits/*/pulls) [ "${F_PULLS_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_HEAD:-}" ;;',
    '  */pulls/*) [ "${F_PR_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_PR:-}" ;;',
    '  */git/commits/"$F_MAIN") printf \'%s\\n\' "${F_TREE_MAIN:-}" ;;',
    '  */git/commits/*) printf \'%s\\n\' "${F_TREE_HEAD:-}" ;;',
    '  *) exit 3 ;;',
    'esac',
    '',
  ].join('\n'),
);
chmodSync(join(BIN, 'gh'), 0o755);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let runs = 0;
/** GitHub 기본 셸(bash -e)로 판정 단계를 돌린다(지금 폴더 = 실행마다 새 폴더 — 주입 글이 만들 파일을 본다) */
function decide(script: string, env: Readonly<Record<string, string>>): { code: number | null; output: string; summary: string; calls: string[]; err: string; dir: string } {
  const dir = join(TMP, `run-${++runs}`);
  mkdirSync(dir);
  const files = { output: join(dir, 'output'), summary: join(dir, 'summary'), log: join(dir, 'calls') };
  for (const f of Object.values(files)) writeFileSync(f, '');
  const r = spawnSync('bash', ['-e', '-c', script], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_SHA: 'main1',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      GH_TOKEN: 'x',
      SHARDS: '5',
      F_LOG: files.log,
      F_MAIN: 'main1',
      ...env,
    },
  });
  const rd = (p: string): string => readFileSync(p, 'utf8');
  return { code: r.status, output: rd(files.output), summary: rd(files.summary), calls: rd(files.log).split('\n').filter(Boolean), err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}`, dir };
}

describe('343차 (B) 병합 직후 배포 판정 — 커밋 글 (#N) 대체 길', () => {
  it('정적: 판정 단계 env HEAD_MESSAGE 한 줄·셸은 그 글을 printf 자료로만·commits/…/pulls가 비면 pulls/N 길·커밋 글 식은 run 글에 0·판정이 참이 아니면 시험 단계가 그대로 돎', () => {
    const bad: string[] = [];
    if (!proof) bad.push('deploy.yml test에 판정 단계 없음');
    const env = (proof.match(/^\s+HEAD_MESSAGE: .*$/gm) ?? []).map((l) => l.trim());
    if (JSON.stringify(env) !== JSON.stringify(['HEAD_MESSAGE: ${{ github.event.head_commit.message }}'])) bad.push(`판정 단계 env HEAD_MESSAGE 줄 ${JSON.stringify(env)}(커밋 글은 env 한 줄로만)`);
    const sh = runScript(proof);
    if (/\$\{\{/.test(sh)) bad.push('판정 셸에 ${{ }} 식(커밋 글·값은 env로만 — 셸 주입 막기)');
    if (/\beval\b|\b(?:ba)?sh -c\b|\bsource\b|(?:^|\s)\.\s/.test(sh)) bad.push('판정 셸이 글을 셸 명령으로 다시 돌림(eval·sh -c·source)');
    const uses = (sh.match(/\$\{?HEAD_MESSAGE\b/g) ?? []).length;
    if (uses !== 1 || !sh.includes('printf \'%s\\n\' "$HEAD_MESSAGE"')) bad.push(`판정 셸이 HEAD_MESSAGE를 ${uses}번·printf 자료 꼴 밖에서 씀`);
    for (const need of ['/commits/$GITHUB_SHA/pulls', "sed -n '1s/.*(#\\([0-9][0-9]*\\))$/\\1/p'", '/pulls/$n', '"true main $GITHUB_SHA "*', '/git/commits/$head', '/commits/$head/check-runs', 'echo "proven=$proven" >> "$GITHUB_OUTPUT"'])
      if (!sh.includes(need)) bad.push(`판정 셸에 「${need}」 없음`);
    // 커밋 글·PR 글 식은 run 글 어디에도(이 워크플로의 run 블록 — 주석 뺌) 들지 않는다(gh-pages 올리기 액션의 with 입력은 셸이 아님)
    const runText = DEPLOY.split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .join('\n');
    for (const m of runText.matchAll(/\$\{\{\s*github\.event\.(?:head_commit|commits|pull_request)[^}]*\}\}/g)) {
      const line = runText.slice(runText.lastIndexOf('\n', m.index) + 1, runText.indexOf('\n', m.index)).trim();
      if (!/^(?:HEAD_MESSAGE|commit_message): /.test(line)) bad.push(`커밋·PR 글 식이 env·액션 입력 밖에 — ${line}`);
    }
    const at = testSteps.indexOf(proof);
    const after = testSteps.slice(at + 1);
    if (at !== 1 || after.length !== 4 || after.some((s) => !s.includes(SKIP_IF))) bad.push('판정 뒤 받기·시험 단계 넷이 모두 「판정이 참이 아니면」 조건이어야(판정 실패 = 다 돎)');
    if (!/continue-on-error: true/.test(proof) || !/^\s+timeout-minutes: [12]\s*$/m.test(proof)) bad.push('판정 단계가 실패해도 다 돌고 1~2분에 끊겨야(continue-on-error·timeout-minutes)');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셸(bash -e, 가짜 gh): 연결이 비면 첫 줄 끝 (#N)의 병합 PR로 같은 판정, 판정할 수 없으면 모두 다 돎 — 늘 0으로 끝나고 요약 한 줄·API 다섯 번 이하·주입 글은 돌지 않음', () => {
    const sh = runScript(proof);
    expect(sh, '판정 단계 셸이 없음').not.toBe('');
    const MSG = '[🐛 fix] 초점을 연 자리로(343차) (#401)\n\n본문 — 앞 PR (#399) 꼴 글';
    const OK = { F_HEAD: '', HEAD_MESSAGE: MSG, F_PR: 'true main main1 head1', F_TREE_MAIN: 'tree1', F_TREE_HEAD: 'tree1', F_CHECKS: '5 5' };
    /** pr: 대체 길의 pulls/N 부름(없으면 부르지 않아야) */
    const PR = 'repos/o/r/pulls/401';
    const CASES: readonly { name: string; env: Record<string, string>; want: 'true' | 'false'; calls: number; pr?: string }[] = [
      { name: '연결이 늦어 빈 목록 — 첫 줄 끝 (#401) PR이 이 커밋으로 main에 병합', env: OK, want: 'true', calls: 5, pr: PR },
      { name: '연결이 있으면 대체 길을 쓰지 않음', env: { ...OK, F_HEAD: 'head1' }, want: 'true', calls: 4 },
      { name: '연결 API 실패 — 대체 길', env: { ...OK, F_PULLS_FAIL: '1' }, want: 'true', calls: 5, pr: PR },
      { name: '첫 줄 끝에 (#N) 없음(손 push 글)', env: { ...OK, HEAD_MESSAGE: 'Fix typo directly on main' }, want: 'false', calls: 1 },
      { name: '(#N)이 둘째 줄에만', env: { ...OK, HEAD_MESSAGE: 'Fix typo\n\nsee (#401)' }, want: 'false', calls: 1 },
      { name: '되돌림 글(첫 줄이 따옴표로 끝남)', env: { ...OK, HEAD_MESSAGE: 'Revert "[🐛 fix] 무엇 (#401)"' }, want: 'false', calls: 1 },
      { name: '커밋 글 없음(env 빔)', env: { ...OK, HEAD_MESSAGE: '' }, want: 'false', calls: 1 },
      { name: 'pulls/N API 실패', env: { ...OK, F_PR_FAIL: '1' }, want: 'false', calls: 2, pr: PR },
      { name: 'PR이 병합되지 않음', env: { ...OK, F_PR: 'false main main1 head1' }, want: 'false', calls: 2, pr: PR },
      { name: 'PR 기준이 main이 아님', env: { ...OK, F_PR: 'true develop main1 head1' }, want: 'false', calls: 2, pr: PR },
      { name: 'PR 병합 커밋이 이 커밋이 아님', env: { ...OK, F_PR: 'true main other1 head1' }, want: 'false', calls: 2, pr: PR },
      { name: '대체 길 — 트리 다름(사이에 다른 병합)', env: { ...OK, F_TREE_HEAD: 'tree2' }, want: 'false', calls: 5, pr: PR },
      { name: '대체 길 — 조각 하나 실패·건너뜀', env: { ...OK, F_CHECKS: '5 4' }, want: 'false', calls: 5, pr: PR },
      { name: '주입을 노린 첫 줄(끝은 (#401)) — 번호만 쓰고 글은 돌지 않음', env: { ...OK, HEAD_MESSAGE: '$(touch PWNED1) `touch PWNED2` ; touch PWNED3 (#401)' }, want: 'true', calls: 5, pr: PR },
      { name: '주입을 노린 번호 자리', env: { ...OK, HEAD_MESSAGE: 'x (#1; touch PWNED4)' }, want: 'false', calls: 1 },
    ];
    const bad: string[] = [];
    for (const c of CASES) {
      const r = decide(sh, c.env);
      const lines = r.summary.split('\n').filter(Boolean);
      if (r.code !== 0) bad.push(`${c.name}: 끝 코드 ${r.code} ${r.err.trim()}`);
      if (r.output !== `proven=${c.want}\n`) bad.push(`${c.name}: 출력 「${r.output.trim()}」(proven=${c.want}이어야)`);
      if (lines.length !== 1 || !lines[0]!.startsWith(c.want === 'true' ? 'Test shard skipped: ' : 'Test shard runs: ')) bad.push(`${c.name}: 요약 「${r.summary.trim()}」`);
      if (r.calls.length !== c.calls) bad.push(`${c.name}: API ${r.calls.length}번(${c.calls}번이어야) ${r.calls.join(' ')}`);
      const pr = r.calls.filter((x) => /\/pulls\/\d/.test(x));
      if (JSON.stringify(pr) !== JSON.stringify(c.pr ? [c.pr] : [])) bad.push(`${c.name}: pulls/N 부름 ${JSON.stringify(pr)}(${c.pr ?? '없어야'})`);
      // 실행 폴더(지금 폴더)에는 시험이 만든 세 파일뿐 — 주입 글(touch PWNED…)이 돌면 파일이 는다(skips333: existsSync 대신 목록으로)
      const made = readdirSync(r.dir).sort();
      if (JSON.stringify(made) !== JSON.stringify(['calls', 'output', 'summary'])) bad.push(`${c.name}: 커밋 글이 셸 명령으로 돎 — 실행 폴더 ${made.join(', ')}`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
