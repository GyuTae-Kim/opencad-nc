/**
 * 339차 (B) CI — 워크플로 조건 단계 감사(.runtime/r339/conditions-table.md와 같은 셈).
 * 워크플로 `if:`가 그 워크플로에 없는 이벤트·입력·행렬 값·앞 단계 출력을 보면 늘 거짓(영영 안 도는 단계)이거나 늘 참(조건이 뜻 없음)이 되고,
 * 어느 단계도 읽지 않는 출력·id는 읽는 짐과 고칠 때의 혼동만 남는다. 감사(26 `if:` — ci 5·mobile-validation 12·deploy 9) 결과 늘 거짓 0·읽는 곳 없는 출력 0이라
 * 바꾼 워크플로는 없다 — 다시 생기지 않게 글(줄 단위 — YAML 꾸러미 없음, steps329 꼴)로 본다:
 * ① 조건·식이 보는 이벤트(github.event_name·event.pull_request·base_ref·head_ref·event.head_commit)·입력(inputs.)이 그 워크플로 `on:`에 있음,
 * ② 행렬 값 비교(matrix.k == v)의 v가 그 작업 행렬에 있음·needs.<작업>이 그 작업 needs에 있음,
 * ③ 단계가 쓰는 출력($GITHUB_OUTPUT)·단계 id·작업 출력마다 읽는 곳이 있음, ④ 읽는 단계 출력(steps.<id>.outputs.<k>)은 그 작업에 있는 id가 쓰는(또는 그 액션이 내는) 값,
 * ⑤ 러너 이미지 값이 없을 때만 거짓인 조건(호스트 러너에서는 늘 참 — 270차가 자체 러너 대비로 까닭을 적어 둠)은 표의 자리뿐, ⑥ `if:` 수가 감사 표와 같음(바뀌면 다시 가름).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const FILES = ['ci.yml', 'mobile-validation.yml', 'deploy.yml'] as const;
const read = (f: string): string => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');
const isComment = (l: string): boolean => /^\s*#/.test(l);

/** `on:` 이벤트와 workflow_dispatch 입력 */
function triggers(y: string): { events: Set<string>; inputs: Set<string> } {
  const lines = y.split('\n');
  const at = lines.findIndex((l) => /^on:\s*$/.test(l));
  const events = new Set<string>();
  const inputs = new Set<string>();
  let ev = '';
  let inInputs = false;
  for (const l of lines.slice(at + 1)) {
    if (/^\S/.test(l)) break;
    if (isComment(l) || !l.trim()) continue;
    const e = /^ {2}([\w-]+):/.exec(l);
    if (e) {
      ev = e[1]!;
      events.add(ev);
      inInputs = false;
      continue;
    }
    if (/^ {4}inputs:\s*$/.test(l)) inInputs = ev === 'workflow_dispatch';
    const i = /^ {6}([\w-]+):\s*$/.exec(l);
    if (i && inInputs) inputs.add(i[1]!);
  }
  return { events, inputs };
}

interface Step {
  id: string | null;
  uses: string | null;
  text: string;
}
interface Job {
  name: string;
  text: string;
  steps: Step[];
  needs: string[];
  matrix: Record<string, string[]>;
  outputs: string[];
}
/** 작업마다 글(주석 줄 뺌)·단계(id·uses·글)·needs·행렬·작업 출력 */
function jobsOf(y: string): Job[] {
  const jobs: Job[] = [];
  let job: Job | null = null;
  let step: Step | null = null;
  let pad = -1;
  let block = '';
  for (const raw of y.slice(y.indexOf('\njobs:\n') + 7).split('\n')) {
    if (isComment(raw)) continue;
    const l = raw.replace(/\s+$/, '');
    if (!l) continue;
    const j = /^ {2}([\w-]+):$/.exec(l);
    if (j) {
      jobs.push((job = { name: j[1]!, text: '', steps: [], needs: [], matrix: {}, outputs: [] }));
      step = null;
      block = '';
      continue;
    }
    if (!job) continue;
    job.text += `${l}\n`;
    const s = /^( {4,})- (?:name|uses|run):/.exec(l);
    if (s) {
      pad = s[1]!.length;
      job.steps.push((step = { id: null, uses: null, text: '' }));
    } else if (step && l.search(/\S/) <= pad) step = null;
    if (step) {
      step.text += `${l}\n`;
      const id = /^\s+(?:- )?id: ([\w-]+)$/.exec(l);
      if (id) step.id = id[1]!;
      const u = /^\s+(?:- )?uses: ([^@\s]+)@\S+$/.exec(l);
      if (u) step.uses = u[1]!;
      continue;
    }
    const n = /^ {4}needs: (.+)$/.exec(l);
    if (n) job.needs = n[1]!.replace(/[[\]]/g, '').split(',').map((x) => x.trim());
    const head = /^( {4,6})([\w-]+):$/.exec(l);
    if (head) block = head[2]!;
    const m = /^ {8}([\w-]+): \[(.+)\]$/.exec(l);
    if (m && block === 'matrix') job.matrix[m[1]!] = m[2]!.split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    const o = /^ {6}([\w-]+):/.exec(l);
    if (o && block === 'outputs') job.outputs.push(o[1]!);
  }
  return jobs;
}

/** 액션이 내는 출력(읽어도 되는 이름) — 쓰는 액션만 */
const ACTION_OUT: Record<string, readonly string[]> = {
  'actions/cache/restore': ['cache-hit', 'cache-primary-key', 'cache-matched-key'],
  'actions/cache': ['cache-hit'],
  'actions/setup-node': ['cache-hit', 'node-version'],
};

/** ⑤ 호스트 러너에서는 늘 참인 조건(러너 이미지 값 ImageOS·ImageVersion이 없을 때만 열쇠 'none') — 270차가 자체 러너 대비로 둠(「이미지 값을 모르면(자체 러너) 캐시를 쓰지 않는다」) */
const HOSTED_TRUE: readonly string[] = [
  'mobile-validation.yml validate-mobile',
  'mobile-validation.yml browser-check',
  'deploy.yml deploy',
  'deploy.yml deploy',
  'deploy.yml baseline-reports',
];
/** ⑥ 감사한 `if:` 수(.runtime/r339/conditions-table.md — 늘 거짓 0·호스트에서 늘 참 4(표 ⑤ 다섯 자리는 앞 갈래만 늘 참인 deploy:159 포함)·뜻 있음 22) */
const IFS: Readonly<Record<(typeof FILES)[number], number>> = { 'ci.yml': 5, 'mobile-validation.yml': 12, 'deploy.yml': 9 };

describe('339차 워크플로 조건·출력(정적)', () => {
  it('①② 조건·식이 보는 이벤트·입력·행렬 값·needs가 그 워크플로·작업에 있음(늘 거짓 0)', () => {
    const bad: string[] = [];
    for (const f of FILES) {
      const y = read(f);
      const { events, inputs } = triggers(y);
      if (!events.size) bad.push(`${f}: on: 이벤트를 읽지 못함`);
      const code = y.split('\n').filter((l) => !isComment(l)).join('\n');
      for (const m of code.matchAll(/github\.event_name\s*[!=]=\s*'([\w-]+)'/g)) if (!events.has(m[1]!)) bad.push(`${f}: github.event_name '${m[1]}' — on:에 없는 이벤트(${[...events].join(', ')})`);
      if (/github\.(?:event\.pull_request|base_ref|head_ref)\b/.test(code) && !events.has('pull_request') && !events.has('pull_request_target')) bad.push(`${f}: PR 값(event.pull_request·base_ref·head_ref)을 보는데 on:에 pull_request 없음`);
      if (/github\.event\.head_commit\b/.test(code) && !events.has('push')) bad.push(`${f}: event.head_commit을 보는데 on:에 push 없음`);
      for (const m of code.matchAll(/\b(?:github\.event\.)?inputs\.([\w-]+)/g)) if (!inputs.has(m[1]!)) bad.push(`${f}: 입력 ${m[1]} — workflow_dispatch inputs에 없음`);
      for (const job of jobsOf(y)) {
        for (const m of job.text.matchAll(/matrix\.([\w-]+)\s*==\s*'?([\w-]+)'?/g)) {
          const vals = job.matrix[m[1]!];
          if (!vals?.includes(m[2]!)) bad.push(`${f} ${job.name}: matrix.${m[1]} == ${m[2]} — 행렬 값 ${vals?.join(', ') ?? '없음'}`);
        }
        for (const m of job.text.matchAll(/needs\.([\w-]+)\./g)) if (!job.needs.includes(m[1]!)) bad.push(`${f} ${job.name}: needs.${m[1]} — needs(${job.needs.join(', ') || '없음'})에 없는 작업`);
      }
    }
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('③④ 단계 출력·단계 id·작업 출력마다 읽는 곳이 있고, 읽는 단계 출력은 그 작업의 id가 쓰는(그 액션이 내는) 값(읽는 곳 없는 출력 0)', () => {
    const bad: string[] = [];
    const all = FILES.map((f) => [f, jobsOf(read(f))] as const);
    for (const [f, jobs] of all) {
      for (const job of jobs) {
        const ids = new Map<string, Step>();
        for (const s of job.steps) {
          const writes = s.text
            .split('\n')
            .filter((l) => l.includes('$GITHUB_OUTPUT'))
            .map((l) => /echo "([\w-]+)=/.exec(l)?.[1] ?? null);
          if (writes.includes(null)) bad.push(`${f} ${job.name}: $GITHUB_OUTPUT에 읽지 못하는 꼴로 씀(echo "k=…" 꼴만 셈)`);
          if (!s.id) {
            if (writes.length) bad.push(`${f} ${job.name}: id 없는 단계가 출력 ${writes.join(', ')}을 씀 — 읽을 수 없음`);
            continue;
          }
          ids.set(s.id, s);
          if (!job.text.includes(`steps.${s.id}.`)) bad.push(`${f} ${job.name}: 단계 id ${s.id}를 읽는 곳 없음`);
          for (const k of new Set(writes)) if (!job.text.includes(`steps.${s.id}.outputs.${k}`)) bad.push(`${f} ${job.name}: steps.${s.id}.outputs.${k}를 읽는 곳 없음`);
        }
        for (const m of job.text.matchAll(/steps\.([\w-]+)\.outputs\.([\w-]+)/g)) {
          const s = ids.get(m[1]!);
          if (!s) {
            bad.push(`${f} ${job.name}: steps.${m[1]} — 이 작업에 없는 단계 id`);
            continue;
          }
          const written = s.text.split('\n').flatMap((l) => (l.includes('$GITHUB_OUTPUT') ? [/echo "([\w-]+)=/.exec(l)?.[1]] : []));
          if (!written.includes(m[2]!) && !(s.uses && ACTION_OUT[s.uses]?.includes(m[2]!))) bad.push(`${f} ${job.name}: steps.${m[1]}.outputs.${m[2]} — 그 단계가 쓰지 않는 값(늘 빈 글)`);
        }
        for (const k of job.outputs) if (!all.some(([, js]) => js.some((o) => o.text.includes(`needs.${job.name}.outputs.${k}`)))) bad.push(`${f} ${job.name}: 작업 출력 ${k}를 읽는 곳 없음`);
      }
    }
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('⑤ 호스트 러너에서 늘 참인 조건(러너 이미지 열쇠 none)은 표의 자리뿐이고 그 작업에 none을 쓰는 열쇠 단계가 있음 · ⑥ `if:` 수가 감사 표와 같음', () => {
    const hosted: string[] = [];
    const bad: string[] = [];
    const ifs: Record<string, number> = {};
    for (const f of FILES) {
      const y = read(f);
      ifs[f] = y.split('\n').filter((l) => !isComment(l) && /^\s+(?:- )?if:/.test(l)).length;
      for (const job of jobsOf(y))
        for (const l of job.text.split('\n'))
          if (/^\s+(?:- )?if:.*outputs\.key != 'none'/.test(l)) {
            hosted.push(`${f} ${job.name}`);
            if (!/k=none/.test(job.text)) bad.push(`${f} ${job.name}: 열쇠 none을 쓰는 단계 없음(조건이 정말 늘 참)`);
          }
    }
    expect(bad).toEqual([]);
    expect(hosted, '호스트 러너에서 늘 참인 조건 — 더하면 .runtime/r339/conditions-table.md ⑤와 까닭을 함께').toEqual(HOSTED_TRUE);
    expect(ifs, '`if:` 수 — 바뀌면 조건 표를 다시 가름(늘 거짓·늘 참·뜻 있음)').toEqual(IFS);
  });
});
