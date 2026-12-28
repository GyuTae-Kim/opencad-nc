/**
 * 해석 판단 띠(3D 보기 위 — 선반 자동·소수점 없는 좌표·판별한 방언·선반 G 코드 체계·여러 파일 작업·찾지 못한 프로그램)의 글과 줄 그리기.
 *
 * 216차: 문서가 있을 때만 쓰므로 첫 화면 JS(app.ts renderNotices 몸통·doc.ts noticeViews)에서 옮겼다. 코어처럼 꼭 있어야 하는 조각이라
 * core.ts loadViewerCore가 코어와 함께 받는다(받지 못하면 코어를 받지 못한 것과 같은 길 — 문서를 열지 않고 3D 보기 실패 알림).
 * 문서는 그 약속 뒤에만 생겨(app.ts setDoc) 띠를 그릴 때는 늘 받아 있다 — 받는 중 깃발·받은 뒤 다시 그리기가 없고 그리는 차례는 전과 같다(동기).
 * 받지 못해도 문서를 여는 조각(정보 탭 panel-info·3D 보기 띠 viewer-ui)에 넣지 않은 까닭: 그 조각이 늦거나 받지 못하면 띠가 빠진다
 * (tests/app/core-split.test.ts가 이 모듈이 첫 화면 그래프 밖이고 core.ts의 import() 하나로만 받는지, 옮긴 함수가 첫 화면 모듈로 돌아오지 않는지 본다)
 */
import { NC_DIALECT_NAMES } from '../model';
import type { NcDoc, PanelTab } from './doc';
import { followTime, recallEdit, resumeEdit } from './doc-late';
import { h, loadFailed, mixSpan, oneShot, toast } from './dom';
import { fileList, fileText, mix, type Mixed } from './filetext';
import { fmtInt } from './format';
import { mixText } from './i18n';
import { icon } from './icons';
import { loadPanelInfo } from './panel';
import type { InfoPanel } from './panel-info';
import type { NcOpenOptions } from './protocol';

// 258차: 문서를 연 뒤에만 쓰는 순수 함수(doc-late.ts — 이동 상태·재생 공구 표시·고른 것 요약·선분·다시 읽은 결과·패널 아래 띠 줄)도 이 조각에 함께 든다.
// 이 조각을 받은 뒤에만 문서가 생기므로 앱·패널은 core.ts docLate()로 받기 전 걱정 없이 부른다(첫 화면 JS에서 뺐다)
export * from './doc-late';

/** 해석 판단 띠 하나: 글과 행동(다른 설정으로 다시 읽기, 또는 패널 탭 열기) */
export interface NoticeView {
  key: string;
  /** 글(주 프로그램·찾지 못한 프로그램 이름은 파일 글) */
  text: Mixed;
  /** opts = 그 설정으로 다시 읽기, tab = 패널 탭 열기, add = 이 작업에 파일 더하기, goal = 이 목표 모양과 견주기, edit = 남은 줄을 이어서 고치기 */
  action?: { label: string; opts?: NcOpenOptions; tab?: PanelTab; add?: boolean; goal?: File; edit?: boolean };
  /** 623차: 묻는 것이면 고를 것들(글, 기억할 값) — action 대신. 643차: 값이 글이 아니면 그 설정으로 다시 읽기 */
  picks?: [label: string, to: string | NcOpenOptions][];
}

const DIALECT_NOTICE: Record<string, string> = {
  siemens: 'Siemens Sinumerik 프로그램으로 읽었습니다(판별).',
  haas: 'Haas 프로그램으로 읽었습니다(판별) — G73·G83의 K는 최소 절입(반복은 L), G70~G72는 볼트 구멍 패턴, G110~G129는 좌표계로 봅니다.',
  'heidenhain-iso': 'Heidenhain DIN/ISO 프로그램으로 읽었습니다(판별).',
  okuma: 'Okuma OSP 프로그램으로 보입니다 — 작업 원점(VZOF…) 밖의 시스템 변수·NLAP은 읽지 않아 경로가 모자랄 수 있습니다(G15 H 좌표계, CALL O… Q…·MODIN 부르기와 인수, VC·지역 변수, IF·GOTO N…, 작업 원점 VZOFX·VZOFY·VZOFZ는 읽음).',
};

const LATHE_SYSTEM_NOTICE: Record<string, string> = {
  B: 'Fanuc 선반 G 코드 B 체계로 읽었습니다(판별) — G77·G78·G79는 단순 사이클, G90·G91은 절대·증분 지령입니다.',
  C: 'Fanuc 선반 G 코드 C 체계로 읽었습니다(판별) — G20·G21·G24는 단순 사이클, G70·G71은 inch·mm, G72~G78은 복합 사이클입니다.',
};

/** 문서의 해석 판단 → 띠(닫은 것은 뺀다) */
export function noticeViews(d: Pick<NcDoc, 'nc' | 'ncOptions' | 'dismissedNotices'> & Partial<Pick<NcDoc, 'job' | 'goal' | 'kept'>>): NoticeView[] {
  const out: NoticeView[] = [];
  if (d.kept && !d.dismissedNotices.has('edit')) out.push({ key: 'edit', text: ['이 파일에서 고치던 줄이 이 브라우저에 남아 있습니다. 지금 보이는 것은 처음 파일입니다.'], action: { label: '이어서 고치기', edit: true } });
  // 596차: 프로그램과 함께 놓은 목표 모양은 묻고 나서 견준다
  if (d.goal && !d.dismissedNotices.has('goal')) out.push({ key: 'goal', text: mix`함께 놓은 ${fileText(d.goal.name)}을(를) 이 프로그램이 깎은 모양과 견줄까요?`, action: { label: '견주기', goal: d.goal } });
  const job = d.job;
  if (job && (job.files.length > 1 || job.skipped.length) && !d.dismissedNotices.has('job')) {
    // 342차: 파일 수는 셈 수 꼴(fmtInt — 정보 탭 「작업 파일 N개」·최근 문서 「파일 N개 작업」과 같은 글)
    const skipped = job.skipped.length ? ` · 잇지 않은 파일 ${fmtInt(job.skipped.length)}개` : '';
    // 585차: 차례로 이은 프로그램(chain.ts)은 주 프로그램 하나가 부르는 것이 아니다
    out.push({ key: 'job', text: job.chain ? [`프로그램 ${fmtInt(job.chain.length)}개를 돌리는 차례대로 이어 읽었습니다`] : mix`파일 ${fmtInt(job.files.length)}개를 한 작업으로 읽었습니다 — 주 프로그램 ${fileText(job.main)}${skipped}`, action: { label: '작업 파일', tab: 'info' } });
  }
  for (const n of d.nc?.notices ?? []) {
    let v: NoticeView | null = null;
    if (n.kind === 'lathe-auto') v = { key: 'lathe-auto', text: ['선반 프로그램으로 보여 선반 모드(X 지름·선반 사이클·XZ 단면)로 읽었습니다.'], action: { label: '밀링으로 읽기', opts: { ...d.ncOptions, lathe: false } } };
    // 568차: 문턱 바로 밑인 글 — X를 지름으로 봐야 하는데 밀링으로 읽었으면 여기서 바로 바꾼다
    else if (n.kind === 'lathe-maybe') v = { key: 'lathe-maybe', text: ['선반 프로그램일 수도 있습니다(T0101 꼴 공구 등) — 밀링으로 읽었습니다.'], action: { label: '선반으로 읽기', opts: { ...d.ncOptions, lathe: true } } };
    else if (n.kind === 'integer-units')
      v = { key: 'integer-units', text: ['소수점 없는 큰 좌표가 많습니다 — 최소 입력 단위(0.001 mm·0.0001 inch)로 쓴 Fanuc 프로그램일 수 있습니다.'], action: { label: '최소 단위로 읽기', opts: { ...d.ncOptions, integerUnits: true } } };
    else if (n.kind === 'dialect' && n.dialect && DIALECT_NOTICE[n.dialect]) v = { key: `dialect-${n.dialect}`, text: [DIALECT_NOTICE[n.dialect]!], action: { label: 'G-code 형식 바꾸기', tab: 'info' } };
    else if (n.kind === 'lathe-system' && n.system) {
      const text =
        n.system === 'A'
          ? `Fanuc 선반 G 코드 B·C 체계일 수 있습니다(${(n.hints ?? []).join(' · ')}) — A 체계(G90·G92·G94 단순 사이클)로 읽었습니다.`
          : LATHE_SYSTEM_NOTICE[n.system]!;
      v = { key: `lathe-system-${n.system}`, text: [text], action: { label: '체계 바꾸기', tab: 'info' } };
    }
    // 643차: 컨트롤러의 이름을 적지 않은 CAM 파일
    else if (n.kind === 'dialect-maybe')
      v = { key: 'dialect-maybe', text: [`어느 컨트롤러의 프로그램입니까? ${n.hints![0]!}은(는) LinuxCNC와 Mach3에서 쓰는 코드인데, 파일에 컨트롤러의 이름이 없어 Fanuc처럼 읽었습니다. 소수점 없는 휴지(G4 P2)는 LinuxCNC와 Mach3에서 2초, Fanuc에서 0.002초입니다.`], picks: (['linuxcnc', 'mach3'] as const).map((dialect) => [NC_DIALECT_NAMES[dialect], { ...d.ncOptions, dialect }]) };
    // 623차: 기계마다 다르게 읽는 줄이라 묻고, 고른 것은 기계·읽기 설정에 기억한다
    else if (n.kind === 'haas-calls' && !n.asked) {
      const [reps, prog] = [Math.floor(n.call! / 10000), n.call! % 10000];
      v = { key: 'haas-calls', text: [`M98 P${n.call}의 앞자리를 되풀이로 보고 O${prog}을(를) ${fmtInt(reps)}번 불렀습니다. Haas는 P 전체를 프로그램 번호로 읽습니다. 쓰는 기계에 맞게 고르십시오.`], picks: [[`O${n.call} 한 번`, 'whole'], [`O${prog} ${fmtInt(reps)}번`, 'front']] };
    }
    // 644차: Mach3과 Mach4가 다르게 읽는 휴지
    else if (n.kind === 'mach-dwell' && !n.asked)
      v = { key: 'mach-dwell', text: [`소수점 없는 휴지 P${n.call}을(를) Mach3은 초로, Mach4는 1/1000초로 읽습니다. 파일만으로는 어느 쪽인지 알 수 없어 초로 읽었습니다.`], picks: [['Mach3(초)', false], ['Mach4(1/1000초)', true]].map(([label, machMilli]) => [label as string, { ...d.ncOptions, machMilli: machMilli as boolean }]) };
    // 638차: 이동 한도에서 멈췄다. 어디까지 읽었는지 말하고, 앱이 낮춘 한도면 끝까지 읽을 길을 준다
    else if (n.kind === 'cut' && n.cut) {
      const { moves, line, lines } = n.cut;
      v = {
        key: 'cut',
        text: [`이동이 많아 ${fmtInt(moves)}개까지만 읽었습니다. 모두 ${fmtInt(lines)}줄 가운데 ${fmtInt(line + 1)}번째 줄에서 멈췄고, 그 뒤의 길과 시간은 들어 있지 않습니다.`],
        ...(d.ncOptions.full ? {} : { action: { label: '끝까지 읽기', opts: { ...d.ncOptions, full: true } } }),
      };
    }
    else if (n.kind === 'missing-program' && n.programs?.length) {
      // 프로그램 이름(CALL PGM "…"·부프로그램 이름)은 파일 글 — 517차: 이름마다 칸(fileList — 쉼표·「…」는 칸 밖 앱 글)
      const names = n.programs.length > 6 ? [...fileList(n.programs.slice(0, 6)), ', …'] : fileList(n.programs);
      v = { key: 'missing-program', text: mix`다른 파일의 프로그램 ${names}을(를) 찾지 못했습니다 — 그 파일을 더하면 이어서 그립니다.`, action: { label: '파일 더하기', add: true } };
    }
    if (v && !d.dismissedNotices.has(v.key)) out.push(v);
  }
  return out;
}

/** 띠를 그리는 앱(app.ts NcViewerApp) */
export interface NoticeHost {
  /** 판단 띠(3D 보기 위 — 줄을 담는다) */
  readonly noticeBar: HTMLElement;
  /** 미리 붙여 둔 알림 영역(198차 — 새로 나온 줄의 글만 넣는다) */
  readonly said: HTMLElement;
  /** 지난번 그린 줄의 열쇠(같은 줄은 다시 그려도 알리지 않는다) */
  saidKeys: string[];
  readonly viewer: { readonly canvas: HTMLElement } | null;
  readonly panel: InfoPanel & { show(d: NcDoc): void };
  readonly doc: NcDoc | null;
  chooseFile(add?: boolean): void;
  reparse(opts: NcOpenOptions): Promise<void>;
  togglePanel(on?: boolean): void;
  /** 띠를 다시 그린다(✕로 닫은 뒤) */
  renderNotices(keep?: boolean): void;
}

/** 595차: 놓은 목표 모양과 견준다(정보 탭의 단추와 같은 길) */
function dropTarget(host: NoticeHost, f: File): void {
  const d = host.doc;
  if (!d) return;
  void loadPanelInfo().then(
    (m) => {
      // 받는 동안 다른 파일을 열었다
      if (host.doc !== d) return;
      host.togglePanel(true);
      m.startTarget(host.panel, d, f);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed('견주기', () => dropTarget(host, f));
    },
  );
}

/** 596차: 놓은 목표 모양. 프로그램과 함께 놓았으면(asked) 견줄지 띠로 묻고, 목표 모양만 놓았으면 곧바로 견준다 */
export function takeGoals(host: NoticeHost, d: NcDoc, goals: readonly File[], asked: boolean): void {
  if (goals.length > 1) toast([mixSpan(mix`목표 모양은 하나씩 견줍니다. 하나만 놓으십시오: ${fileList(goals.map((f) => f.name))}`)], 'info', 8000);
  else if (!asked) dropTarget(host, goals[0]!);
  else {
    d.goal = goals[0]!;
    host.renderNotices();
  }
}

/** 열린 문서 d의 판단 띠를 그린다(app.ts renderNotices가 문서가 있을 때 부른다 — 216차에 그 몸통을 옮김) */
export function renderNotices(host: NoticeHost, d: NcDoc, keep: boolean): void {
  const bar = host.noticeBar;
  if (!keep) void recallEdit(host, d);
  followTime(host, d);
  // 176차: 줄을 모두 새로 만들어 띠 안 초점(✕·다시 읽은 뒤의 동작 버튼)이 문서로 빠진다 — 그 안이었으면 같은 차례(모자라면 마지막) 줄의 같은 자리 버튼(✕면 ✕, 아니면 첫 버튼),
  // 띠가 숨으면 3D 보기로. 밖이었으면 그대로. keep = false(새 문서 — setDoc이 곧 3D 보기로 둔다)는 되살리지 않는다
  const had = document.activeElement;
  const at = keep && had && bar.contains(had) ? [...bar.children].findIndex((r) => r.contains(had)) : -1;
  bar.replaceChildren();
  // 219차(WCAG 1.3.1): 줄이 div로 이어질 뿐이라 화면 읽기가 몇 줄인지·몇째인지 듣지 못했다 — 띠는 목록, 줄마다 목록 항목(148차 보정 구간 꼴 — div의 WAI-ARIA role이라
  // 감쌀 칸·CSS가 들지 않는다. 148차는 띠가 role=status라 감싸야 했는데 198차부터 알림 영역이 아니다). 띠의 자식은 아래 줄뿐이다
  bar.setAttribute('role', 'list');
  const list = noticeViews(d);
  bar.hidden = !list.length;
  // 198차: 띠가 알림 영역(role=status)이면 숨김을 줄과 함께 풀어(열기·다시 읽기는 덮개가 inert를 거둔 같은 차례) 첫 줄을 읽지 않을 수 있었고, 그릴 때마다
  // 줄을 새로 붙여 언어 바꿈·✕에도 남은 줄을 동작 버튼·「이 안내 닫기」 이름까지 다시 읽었다 — 새로 나온 줄(새 문서면 모든 줄)의 글만 미리 붙여 둔 알림 영역에
  const old = keep ? host.saidKeys : [];
  const fresh: (string | Node)[] = [];
  host.saidKeys = list.map((n) => n.key);
  for (const n of list) {
    if (!old.includes(n.key)) fresh.push(mixSpan(n.text), ' ');
    // 좁은 화면은 글을 한두 줄로 줄여 보이고(3D 보기를 덜 가리게), 글을 누르면 펼친다
    // 글에 파일 글(주 프로그램·찾지 못한 프로그램 이름)이 섞인다 — 지금 언어로 옮겨 담는다(54차)
    const text = mixSpan(n.text, 'nt-text');
    text.title = mixText(n.text);
    // 302차(WCAG 2.4.6): 줄이 여럿이면 ✕가 모두 「이 안내 닫기」라 무엇을 닫는지 몰랐다 — ✕의 설명(aria-describedby)이 그 줄 글(열쇠는 문서 안에서 하나)
    text.id = `nt-${n.key}`;
    const row = h('div', { class: 'notice', role: 'listitem', 'data-notice': n.key }, text);
    text.addEventListener('click', () => row.classList.toggle('open'));
    // 226차: Esc로 접은 줄(app.ts onKey — shut)은 초점이 줄을 떠나면 푼다 — 다시 들면 다시 펼친다(223차 키보드 길)
    row.addEventListener('focusout', (e) => {
      if (!row.contains(e.relatedTarget as Node | null)) row.classList.remove('shut');
    });
    if (n.action) {
      const act = n.action;
      const b = h('button', { class: 'mb-btn', type: 'button' }, act.label);
      b.addEventListener('click', () => {
        if (act.add) host.chooseFile(true);
        else if (act.edit) {
          resumeEdit(host.panel, d);
          host.togglePanel(true);
        }
        else if (act.goal) {
          delete d.goal;
          host.renderNotices();
          dropTarget(host, act.goal);
        }
        else if (act.opts) void host.reparse(act.opts);
        else if (act.tab) {
          d.panelTab = act.tab;
          host.panel.show(d);
          host.togglePanel(true);
        }
      });
      row.append(b);
    }
    for (const [label, to] of n.picks ?? []) {
      const b = h('button', { class: 'mb-btn', type: 'button' }, label);
      const { host: app } = host.panel;
      b.addEventListener('click', () => (typeof to === 'string' ? app.setSettings({ ...app.settings, haasCalls: to }) : void host.reparse(to)));
      row.append(b);
    }
    const x = h('button', { class: 'mb-btn icon', type: 'button', title: '이 안내 닫기', 'aria-label': '이 안내 닫기', 'aria-describedby': text.id, html: icon('close') });
    x.addEventListener('click', () => {
      // 282차: 다시 그리면 다음 줄이 그 자리로 온다(176차 초점도) — 두 번 누름의 둘째 click이 다음 안내까지 닫았다(dom.ts oneShot)
      oneShot();
      d.dismissedNotices.add(n.key);
      host.renderNotices();
    });
    row.append(x);
    bar.append(row);
  }
  if (fresh.length) host.said.replaceChildren(...fresh);
  if (at >= 0) {
    const row = bar.children[Math.min(at, bar.children.length - 1)];
    (row ? row.querySelector<HTMLElement>(had!.matches('.icon') ? '.icon' : 'button') : host.viewer?.canvas)?.focus({ preventScroll: true });
  }
}
