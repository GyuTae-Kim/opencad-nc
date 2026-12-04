/**
 * 326차 (B) CI — 러너 잃음·배정 없음 가르기(.runtime/r326/runs-table.md 지난 실행 표와 같은 갈래).
 * 12-04 #370 test (1/5)는 러너가 보고를 멈춰(장애 중 API는 단계 0, 뒤에 보니 시험 단계 success·Post 단계 결론 없음) 10분 뒤 cancelled였고,
 * 321차 `if: cancelled()` 요약 단계는 그 작업 안 단계라 돌지 못해(skipped) 실행 요약이 비었다 — 리드가 작업 목록을 손으로 보고 「코드 무관 → 실패한 조각만 다시」를 정했다.
 * - ci.yml에 `needs: test` 작은 작업 하나(체크아웃·npm ci 없이 gh api 한 번 — 502면 한 번 더): 조각이 실패하거나 홀로 취소된 실행에서만 돌고(모두 통과·새 push로 실행 전체 취소면 건너뜀),
 *   실패·취소 조각마다 [조각·결론·단계 수·러너·멈춘 단계·갈래]를 요약 표 한 줄로, 러너 없음·러너 잃음·준비 실패에는 ::warning(코드 무관일 수 있음 — 실패한 조각만 다시). 늘 성공으로 끝남.
 * - 시험: 워크플로 글(줄 단위 — YAML 꾸러미 없음)로 작업 열쇠·needs·if·권한·시간 한도·단계를 단언하고, 단계 셸을 GitHub 기본 셸(bash -eo pipefail)과 가짜 gh(받은 --jq 식을
 *   진짜 jq로 — expiry321 꼴)로 돌려 가짜 작업 목록마다 갈래·경고·끝 코드를 본다. GITHUB_STEP_SUMMARY는 이 파일이 만든 임시 폴더 안 파일(ci-guard 26번, 파일 끝에 지움).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288·expiry321 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run):)/).slice(1);
/** 그 단계의 `run: |` 셸 글(들여쓰기 뺌 — expiry321 꼴) */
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

const JOB = 'triage';
/** (i) 모두 통과 → 거짓(건너뜀) · (ii) 새 push·사람이 실행 전체를 취소 → cancelled() 참이라 거짓 · (iii) 조각 하나라도 failure·홀로 cancelled(시간 제한·러너 잃음) → 참 */
const IF = "if: ${{ !cancelled() && (contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')) }}";
const ci = (): Record<string, string> => jobsOf(read('.github/workflows/ci.yml'));
const triageStep = (): string => stepsOf(ci()[JOB] ?? '')[0] ?? '';

// 가짜 gh: 부른 갈래를 적고, 앞 F_FAIL번은 실패(502 꼴), 그 뒤는 시험이 준 작업 목록 JSON을 받은 --jq 식 그대로 진짜 jq로 거른다. 이 파일이 만든 임시 폴더 안(파일 끝에 지움)
const TMP = mkdtempSync(join(tmpdir(), 'triage326-'));
const BIN = join(TMP, 'bin');
mkdirSync(BIN);
writeFileSync(
  join(BIN, 'gh'),
  [
    '#!/bin/sh',
    'echo "$1 $2" >> "$F_LOG"',
    'n=$(grep -c . "$F_LOG")',
    'q=""',
    'prev=""',
    'for a in "$@"; do',
    '  if [ "$prev" = "--jq" ]; then q="$a"; fi',
    '  prev="$a"',
    'done',
    'case "$1" in',
    // 부를 때마다 다른 응답(F_JOBS_<n> — n째 부름, 없으면 F_JOBS): 작업 목록 API가 끝난 작업의 단계를 늦게 채우는 꼴(#371)
    '  api) if [ "$n" -le "${F_FAIL:-0}" ]; then echo "HTTP 502" >&2; exit 1; fi; eval "j=\\${F_JOBS_$n:-}"; [ -n "$j" ] || j="${F_JOBS:-}"; printf \'%s\' "$j" | jq -r "$q" ;;',
    '  *) exit 3 ;;',
    'esac',
    '',
  ].join('\n'),
);
chmodSync(join(BIN, 'gh'), 0o755);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let runs = 0;
/** GitHub 기본 셸(셸을 적지 않은 run — bash --noprofile --norc -eo pipefail)로 단계를 돌린다 */
function sort(script: string, env: Readonly<Record<string, string>>): { code: number | null; out: string; summary: string; calls: string[]; err: string } {
  const dir = join(TMP, `run-${++runs}`);
  mkdirSync(dir);
  const files = { summary: join(dir, 'summary'), log: join(dir, 'calls') };
  for (const f of [files.summary, files.log]) writeFileSync(f, '');
  const r = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], {
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_RUN_ID: '77',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_STEP_SUMMARY: files.summary,
      GH_TOKEN: 'x',
      RETRY_PAUSE: '0',
      F_LOG: files.log,
      ...env,
    },
  });
  const rd = (p: string): string => readFileSync(p, 'utf8');
  return { code: r.status, out: r.stdout ?? '', summary: rd(files.summary), calls: rd(files.log).split('\n').filter(Boolean), err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

describe('326차 (B) 러너 잃음·배정 없음 가르기 — ci.yml 작업 하나', () => {
  it('ci.yml: test 뒤 작업 triage — needs test · 조건 (i)(ii)(iii) · 권한 actions: read만 · 5분 · 체크아웃·npm·액션 없이 단계 하나(알리기만, gh api 한 번 — 502면 한 번 더) — test 작업은 그대로', () => {
    const y = read('.github/workflows/ci.yml');
    const jobs = ci();
    const job = jobs[JOB] ?? '';
    const bad: string[] = [];
    if (JSON.stringify(Object.keys(jobs)) !== JSON.stringify(['test', JOB])) bad.push(`ci.yml 작업 [${Object.keys(jobs).join(', ')}] — test 다음 ${JOB}여야`);
    if (!/^ {4}needs: test\s*$/m.test(job)) bad.push(`${JOB}: needs: test가 아님`);
    if (!job.includes(`\n    ${IF}\n`)) bad.push(`${JOB}: 조건이 「${IF}」가 아님`);
    // (ii) 실행 전체 취소면 돌지 않는다 — always()·cancelled() 홀로는 안 됨, (i) 기본 success() 대신 needs 결과를 본다 — success()·failure() 없음
    const cond = /^ {4}if: (.*)$/m.exec(job)?.[1] ?? '';
    if (!/^\$\{\{ !cancelled\(\) && /.test(cond) || /always\(\)|success\(\)|failure\(\)/.test(cond)) bad.push(`${JOB}: 조건 「${cond}」 — !cancelled()로 시작하고 always()·success()·failure() 없이`);
    if (!/^ {4}runs-on: ubuntu-latest\s*$/m.test(job)) bad.push(`${JOB}: runs-on: ubuntu-latest가 아님`);
    if (!/^ {4}timeout-minutes: 5\s*$/m.test(job)) bad.push(`${JOB}: timeout-minutes: 5가 아님(gh api 한 번 — 짧게)`);
    if (!/^ {4}permissions:\n {6}actions: read\n(?! {6})/m.test(job)) bad.push(`${JOB}: 권한이 actions: read 하나가 아님(체크아웃 없음 — contents 불필요)`);
    if (/^\s*-?\s*uses:/m.test(job) || stepsOf(job).some((x) => /^\s*-?\s*run: (?!\|)/m.test(x))) bad.push(`${JOB}: 액션(uses — 체크아웃·setup-node)이나 한 줄 run(npm 등)이 있음(gh api 셸 하나만)`);
    const steps = stepsOf(job);
    if (steps.length !== 1) bad.push(`${JOB}: 단계 ${steps.length}개(하나여야)`);
    const s = triageStep();
    for (const need of ['continue-on-error: true', 'GH_TOKEN: ${{ github.token }}', 'RETRY_PAUSE: 15', '/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100', 'tee -a "$GITHUB_STEP_SUMMARY"', '::warning', 'startswith("test (")', 'steps not listed yet'])
      if (!s.includes(need)) bad.push(`${JOB} 단계에 「${need}」 없음`);
    const sh = runScript(s);
    if ((sh.match(/\bgh api\b/g) ?? []).length !== 1) bad.push(`gh api 글 ${(sh.match(/\bgh api\b/g) ?? []).length}번(함수 하나 — 부르기는 한 번, 실패면 한 번 더)`);
    if (/\bexit [1-9]|\bset \+e\b/.test(sh)) bad.push('단계 셸이 실패로 끝날 길(exit 1 등)');
    // 가르는 조각 이름 머리가 test 작업 이름과 같다(행렬 이름을 바꾸면 여기도)
    if (!/^ {4}name: test \(\$\{\{ matrix\.shard \}\}\/5\)\s*$/m.test(jobs.test ?? '')) bad.push('test 작업 이름이 「test (${{ matrix.shard }}/5)」가 아님 — jq startswith("test (")와 맞춘다');
    // test 작업은 그대로: 끝 단계 321차 요약, if: cancelled() 하나
    if (!/- name: Note where a cancelled shard stopped/.test(stepsOf(jobs.test ?? '').at(-1) ?? '')) bad.push('test 작업 끝 단계가 321차 요약이 아님');
    if ((y.match(/^\s+if: cancelled\(\)\s*$/gm) ?? []).length !== 1) bad.push('ci.yml의 if: cancelled() 단계 수가 1이 아님');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('단계 셸(bash -eo pipefail, 가짜 gh — 진짜 jq): 러너 이름 null·빔·단계 늦게 채워짐·끝내 단계 0·시험 단계 실패·npm ci 실패·러너 잃음(#370 꼴)·시간 제한·섞임·502 한 번·두 번·빈 목록 — 갈래·경고·부른 수·늘 0으로 끝남', () => {
    const sh = runScript(triageStep());
    expect(sh, '단계 셸이 없음').not.toBe('');
    const step = (name: string, conclusion: string | null, status = 'completed'): object => ({ name, status, conclusion });
    const SETUP = [step('Set up job', 'success'), step('Note the runner', 'success'), step('Run actions/checkout@v5', 'success'), step('Run actions/setup-node@v5', 'success')];
    const vt = (k: number): string => `Run npx vitest run --shard=${k}/5`;
    const job = (name: string, conclusion: string | null, steps: object[], runner: string | null = 'GitHub Actions 1000000001'): object => ({ name, status: 'completed', conclusion, runner_name: runner, steps });
    const ok = (k: number): object => job(`test (${k}/5)`, 'success', [...SETUP, step('Run npm ci', 'success'), step(vt(k), 'success')]);
    const self = job('sort failed shards', null, [step('Set up job', 'success')], 'GitHub Actions 1000000009');
    const jobs = (...js: object[]): string => JSON.stringify({ total_count: js.length, jobs: [...js, self] });
    const NOTE = step('Note where a cancelled shard stopped', 'skipped');
    const lost = job('test (1/5)', 'cancelled', [...SETUP, step('Run npm ci', 'success'), step(vt(1), 'success'), NOTE, step('Post Run actions/setup-node@v5', null, 'queued')]);
    const failed = job('test (2/5)', 'failure', [...SETUP, step('Run npm ci', 'success'), step(vt(2), 'failure'), NOTE]);
    const npmci = job('test (4/5)', 'failure', [...SETUP, step('Run npm ci', 'failure'), step(vt(4), 'skipped')]);
    const CASES: readonly { name: string; env: Record<string, string>; rows: string[]; warns: number; calls: number; line?: RegExp }[] = [
      { name: '러너 없음 — 러너 이름 null·단계 0', env: { F_JOBS: jobs(job('test (3/5)', 'cancelled', [], null), ok(1)) }, rows: ['test (3/5) cancelled 0 - - no runner'], warns: 1, calls: 1 },
      {
        name: '러너 이름 빔',
        env: { F_JOBS: jobs(job('test (3/5)', 'failure', [...SETUP, step('Run npm ci', 'success'), step(vt(3), null, 'in_progress')], ''), ok(2)) },
        rows: ['test (3/5) failure 6 - - no runner'],
        warns: 1,
        calls: 1,
      },
      // 12-04 리드 바로잡음(#371 첫 실행 — 시험이 실패한 조각을 실패 30초 뒤 단계 0·러너 이름 있음으로 받아 「no runner — not the code; re-run」으로 잘못 가름):
      // 작업 목록 API는 끝난 작업의 단계를 늦게 채운다 — 단계 0·러너 이름 있음이면 RETRY_PAUSE 뒤 목록을 최대 두 번 더 받는다
      {
        name: '단계가 늦게 채워짐(첫 응답 단계 0·러너 이름 있음 → 둘째 응답 시험 단계 failure)',
        env: { F_JOBS_1: jobs(job('test (1/5)', 'failure', [], 'GitHub Actions 1000016028'), ok(2)), F_JOBS: jobs(job('test (1/5)', 'failure', [...SETUP, step('Run npm ci', 'success'), step(vt(1), 'failure'), NOTE], 'GitHub Actions 1000016028'), ok(2)) },
        rows: [`test (1/5) failure 7 GitHub Actions 1000016028 ${vt(1)} test`],
        warns: 0,
        calls: 2,
      },
      {
        name: '끝내 단계 0·러너 이름 있음(세 번 받음) → steps not listed yet(코드 무관·다시 돌림이라 말하지 않음, 경고 0)',
        env: { F_JOBS: jobs(job('test (1/5)', 'failure', [], 'GitHub Actions 1000016028'), ok(2)) },
        rows: ['test (1/5) failure 0 GitHub Actions 1000016028 - steps not listed yet'],
        warns: 0,
        calls: 3,
      },
      { name: '시험 단계 실패', env: { F_JOBS: jobs(ok(1), failed) }, rows: [`test (2/5) failure 7 GitHub Actions 1000000001 ${vt(2)} test`], warns: 0, calls: 1 },
      { name: 'npm ci 실패', env: { F_JOBS: jobs(npmci) }, rows: ['test (4/5) failure 6 GitHub Actions 1000000001 Run npm ci setup'], warns: 1, calls: 1 },
      // 리드 326차 덧고침: 단계 결론도 늦게 채워질 수 있어(시험 단계 결론 null인 채 받으면 실패 단계 없음 → runner lost로 「코드 무관」 단정) runner lost도 두 번까지 더 받는다
      { name: '러너 잃음(#370 꼴 — 실패 단계 없음·뒤 단계 결론 없음; 세 번 받아도 그대로)', env: { F_JOBS: jobs(lost, ok(2)) }, rows: ['test (1/5) cancelled 8 GitHub Actions 1000000001 - runner lost'], warns: 1, calls: 3 },
      {
        name: '단계 결론이 늦게 채워짐(첫 응답 시험 단계 결론 null → runner lost꼴, 둘째 응답 시험 단계 failure)',
        env: { F_JOBS_1: jobs(job('test (2/5)', 'failure', [...SETUP, step('Run npm ci', 'success'), step(vt(2), null), NOTE]), ok(1)), F_JOBS: jobs(failed, ok(1)) },
        rows: [`test (2/5) failure 7 GitHub Actions 1000000001 ${vt(2)} test`],
        warns: 0,
        calls: 2,
      },
      {
        name: '시간 제한(시험 단계 cancelled)',
        env: { F_JOBS: jobs(job('test (5/5)', 'cancelled', [...SETUP, step('Run npm ci', 'success'), step(vt(5), 'cancelled'), step('Note where a cancelled shard stopped', 'success')])) },
        rows: [`test (5/5) cancelled 7 GitHub Actions 1000000001 ${vt(5)} cancelled`],
        warns: 0,
        calls: 1,
      },
      {
        name: '섞임(통과 조각·제 작업은 뺌)',
        env: { F_JOBS: jobs(lost, failed, ok(3), npmci, ok(5)) },
        rows: ['test (1/5) cancelled 8 GitHub Actions 1000000001 - runner lost', `test (2/5) failure 7 GitHub Actions 1000000001 ${vt(2)} test`, 'test (4/5) failure 6 GitHub Actions 1000000001 Run npm ci setup'],
        warns: 2,
        calls: 3,
      },
      { name: 'gh api 502 한 번 → 한 번 더', env: { F_JOBS: jobs(failed), F_FAIL: '1' }, rows: [`test (2/5) failure 7 GitHub Actions 1000000001 ${vt(2)} test`], warns: 0, calls: 2 },
      { name: 'gh api 두 번 실패 → 가르지 못함', env: { F_JOBS: jobs(failed), F_FAIL: '2' }, rows: [], warns: 1, calls: 2, line: /^The job list could not be read \(tried twice\) - the shards were not sorted; see the steps of each failed shard\.$/m },
      { name: '빈 목록(늦은 자료)', env: { F_JOBS: jobs(ok(1), ok(2)) }, rows: [], warns: 0, calls: 1, line: /^No failed or cancelled test shard in the job list yet \(it can lag\) - see the run\.$/m },
    ];
    const bad: string[] = [];
    const cells = (l: string): string[] =>
      l
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
    for (const c of CASES) {
      const r = sort(sh, c.env);
      const rows = r.summary.split('\n').filter((l) => /^\| test \(/.test(l));
      // 끝 칸 「갈래 - 까닭」에서 갈래만
      const got = rows.map((l) => {
        const k = cells(l);
        return [...k.slice(0, 5), k[5]!.split(' - ')[0]].join(' ');
      });
      const warns = r.out.split('\n').filter((l) => l.startsWith('::warning')).length;
      if (r.code !== 0) bad.push(`${c.name}: 끝 코드 ${r.code} ${r.err.trim()}`);
      if (!r.summary.startsWith('### Test shards that failed or were cancelled\n')) bad.push(`${c.name}: 요약 머리 없음 「${r.summary.split('\n')[0]}」`);
      if (JSON.stringify(got) !== JSON.stringify(c.rows)) bad.push(`${c.name}: 줄 ${JSON.stringify(got)} — 기대 ${JSON.stringify(c.rows)}`);
      if (c.rows.length && !/^\| Shard \| Result \| Steps \| Runner \| Stopped at \| Sorted as \|$/m.test(r.summary)) bad.push(`${c.name}: 표 머리 없음`);
      if (c.line && !c.line.test(r.summary)) bad.push(`${c.name}: 요약 「${r.summary.trim()}」`);
      if (warns !== c.warns) bad.push(`${c.name}: ::warning ${warns}줄(기대 ${c.warns})`);
      // 잘못된 안내는 안내 없음보다 나쁘다: 단계를 모르는 조각에는 「not the code」·「re-run」이라 말하지 않는다
      for (const l of rows) if (/\| steps not listed yet - /.test(l) && /not the code|re-run/.test(l)) bad.push(`${c.name}: 단계를 모르는 조각에 코드 무관·다시 돌림 안내 「${l}」`);
      if (r.calls.length !== c.calls || r.calls.some((x) => x !== 'api repos/o/r/actions/runs/77/attempts/1/jobs?per_page=100')) bad.push(`${c.name}: gh ${r.calls.join(' · ') || '0번'}(이 실행 시도의 작업 목록 ${c.calls}번)`);
      if (!r.out.includes('### Test shards that failed or were cancelled')) bad.push(`${c.name}: 단계 기록에 요약 없음`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
