/**
 * 327차 (B) CI — 로그 잡음·`npm ci` 곁일(.runtime/r327/ci-noise.md 잰 표와 같은 셈).
 * 세 워크플로의 `npm ci` 여덟 자리(ci 1 · deploy 3 · mobile-validation 4 — 기준 빌드 단계 안 조건부 둘 포함)가 깃발 없이 돌아, 작업마다 등록소에 감사 요청을 한 번 보내고
 * 로그 끝에 후원 두 줄과 감사 다섯 줄(지금 「1 high severity vulnerability」·「npm audit fix」 — 304차의 jsdom 딸림 개발 도구)을 남겼다. 실패 로그를 읽을 때 시험 실패와 무관한 경고로 읽혔다.
 * 앱 번들 꾸러미의 취약점은 304차 browser-check 단계(--omit=dev — 경고·작업 요약)가 따로 보므로 npm ci의 감사는 겹침 → 모든 npm 설치(npm ci·npm install)에 `--no-audit --no-fund`.
 * - 워크플로 env의 NPM_CONFIG_AUDIT는 쓰지 않는다(모든 npm 부름에 걸려 304차 감사 명령과 맞물림이 불분명). Node 낡음 경고(DEP0040·DEP0169)는 actions/setup-node 런타임의 것이라 셈 밖 —
 *   NODE_OPTIONS로 경고를 덮지 않는다(진단을 숨김). 단계 이름은 「Run npm ci --no-audit --no-fund」가 되지만 326차 가르기 jq의 앞머리 식이 그대로 맞는지 본다.
 * 워크플로 글을 줄 단위로 읽는다(YAML 꾸러미 없음 — triage326·workflow-shell322 꼴). 주석 줄은 셈 밖.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const FILES = ['ci.yml', 'deploy.yml', 'mobile-validation.yml'] as const;
const read = (f: string): string => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');
/** 주석 줄을 뺀 줄들 */
const codeLines = (y: string): string[] => y.split('\n').filter((l) => !/^\s*#/.test(l));
/** npm 설치 부름(그 줄의 명령 끝까지 — ;·&&·||·) 앞). 단계 이름 글(326차 가르기 jq의 「Run npm ci」)은 부름이 아니다 */
const INSTALL = /(?<!Run )\bnpm (?:ci|install|i)\b[^;&|)\n]*/g;
/** npm audit을 명령으로 부르는 자리(줄 머리·$( ) 안 — 경고·요약 echo 글은 셈 밖) */
const AUDIT = /(?:^\s*|\$\()npm audit\b/;

describe('327차 (B) 워크플로의 npm 설치는 감사·후원 곁일 없이', () => {
  it('세 워크플로의 npm ci 여덟 자리(ci 1·deploy 3·mobile 4)와 npm install 셋이 모두 --no-audit --no-fund — 감사는 304차 단계 하나, 낡음 경고를 덮는 NODE_OPTIONS·npm 감사 env 0', () => {
    const bad: string[] = [];
    const ci: Record<string, number> = {};
    let installs = 0;
    let audits = 0;
    for (const f of FILES) {
      const lines = codeLines(read(f));
      ci[f] = 0;
      lines.forEach((l, i) => {
        for (const m of l.matchAll(INSTALL)) {
          const cmd = m[0].trim();
          if (/^npm ci\b/.test(cmd)) ci[f]!++;
          else installs++;
          for (const flag of ['--no-audit', '--no-fund']) if (!cmd.includes(flag)) bad.push(`${f} 줄 ${i + 1}: 「${cmd}」에 ${flag} 없음`);
        }
        if (AUDIT.test(l)) audits++;
        if (/NODE_OPTIONS.*--no-(?:deprecation|warnings)/.test(l)) bad.push(`${f} 줄 ${i + 1}: 낡음 경고를 덮는 NODE_OPTIONS(진단을 숨김)`);
        if (/NPM_CONFIG_(?:AUDIT|FUND)/i.test(l)) bad.push(`${f} 줄 ${i + 1}: npm 감사·후원 env(깃발 꼴로 — 304차 감사 명령과 맞물림)`);
      });
    }
    if (JSON.stringify(ci) !== JSON.stringify({ 'ci.yml': 1, 'deploy.yml': 3, 'mobile-validation.yml': 4 })) bad.push(`npm ci 자리 ${JSON.stringify(ci)}(ci 1·deploy 3·mobile 4 — 늘거나 줄면 이 표와 ci-noise 표를 함께)`);
    if (installs !== 3) bad.push(`npm install 자리 ${installs}(휴대폰 검사 lighthouse·playwright-cli, 배포 기준 보고서 lighthouse — 셋)`);
    if (audits !== 1) bad.push(`npm audit 명령 ${audits}(304차 browser-check 단계 하나)`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('326차 가르기(ci.yml triage)의 준비 단계 앞머리 식이 깃발 붙은 단계 이름(「Run npm ci --no-audit --no-fund」)에도 맞는다', () => {
    const y = read('ci.yml');
    const pat = /test\("(\^\([^"]*Run npm ci\))"\)/.exec(y)?.[1];
    const steps = codeLines(y)
      .map((l) => /^\s*- run: (npm ci\b.*)$/.exec(l)?.[1])
      .filter((s): s is string => !!s);
    expect([!!pat, steps, steps.every((s) => new RegExp(pat ?? '$^').test(`Run ${s}`))]).toEqual([true, ['npm ci --no-audit --no-fund'], true]);
  });
});
