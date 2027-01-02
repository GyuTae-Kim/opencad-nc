/**
 * 660차: 짓기 상자의 일감 — 상자에 넣은 것 모두와 도면, 치수표를 이름을 붙여 파일로 저장하고 다시 연다. 밀링과 선반이 함께 쓴다. 파일의 꼴과 모르는 칸 찾기는 src/craft-job.ts.
 *
 * - 이 앱이 모르는 칸이 하나라도 있으면 열지 않고 모두 보인다. 사람이 「빼고 열기」를 눌러야 열고, 연 뒤에도 무엇을 뺐는지 적어 둔다.
 * - 도면을 먼저 읽어 보고, 읽지 못하면 상자의 값을 바꾸지 않는다.
 * - 열면 지금 상자의 값이 바뀐다. 되돌리는 단추를 그 자리에 둔다.
 */
import { jobIn, jobText, type CraftJobFile, type JobFault, type Strange } from '../craft-job';
import { heldSheet, holdSheet } from './craft-draw-ui';
import { heldModel, holdModel } from './craft-solid-held';
import { withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { fileText, mix } from './filetext';
import { formOf } from './form-rows';
import { errorParts } from './protocol';

/** 연 일감: 빼고 연 칸들과, 열기 전으로 되돌리는 일 */
export interface Opened {
  name: string;
  lost: Strange[];
  undo(): Promise<unknown>;
}
/** 일감의 값을 이 앱이 읽은 것: 그대로 들지 않은 칸들과, 상자의 값으로 간직하는 일(되돌리는 일을 준다) */
export type TakeJob = (j: CraftJobFile) => { odd: Strange[]; keep(): () => void };
export interface JobHost {
  name(): string;
  rename(name: string): void;
  /** 지금 상자의 것(도면 빼고) */
  file(): Omit<CraftJobFile, 'name' | 'drawing' | 'model'>;
  /** 도면에서 고른 가공이 있는가 */
  drawn(): boolean;
  /** 661차: 3D 모형에서 깎는 가공이 있는가(밀링의 상자에만) */
  solid?(): boolean;
  /** 잘못 적은 칸이 있는가 */
  wrong(): boolean;
  take: TakeJob;
  /** 상자를 닫고 바뀐 값으로 다시 연다 */
  again(opened: Opened | undefined): void;
}
const FAULT: Record<JobFault, string> = {
  json: '일감 파일이 아니거나 깨져 있어 열지 않았습니다.',
  format: '이 앱이 저장한 일감 파일이 아닙니다.',
  version: '더 새 앱이 저장한 일감이라 열지 않았습니다. 앱을 새로 고치십시오.',
  broken: '일감 파일이 깨져 있어 열지 않았습니다.',
};
/** 파일 하나를 고르게 한다(손가락 기기의 고르기 창은 모르는 형식을 막으므로 거르지 않는다) */
export function chooseFile(accept: string, use: (f: File) => void): void {
  const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : accept });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.remove();
    if (f) use(f);
  });
  // iOS는 문서에 붙지 않은 칸의 고르기 결과를 놓칠 수 있다
  document.body.append(input);
  input.click();
}
/** 모르는 칸들의 목록(하나도 빼지 않는다) */
const strange = (l: readonly Strange[]): HTMLElement =>
  h('ul', { class: 'rs-why' }, ...l.map((s) => h('li', { translate: 'no' }, `${s.at}: ${s.was}${s.now === null ? '' : ` → ${s.now}`}`)));

export class JobCard {
  readonly el = h('div', { class: 'pl-form cr-form cr-job' });
  private readonly told = h('div', { class: 'cr-job-told', 'aria-live': 'polite' });
  /** 읽는 차례의 번호: 다른 일감을 고르거나 상자를 닫으면 앞의 것을 그친다 */
  private turn = 0;
  constructor(private readonly host: JobHost, opened?: Opened) {
    const f = formOf(() => {});
    const button = (text: string, act: () => void): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button' }, text);
      b.addEventListener('click', act);
      return b;
    };
    this.el.append(f.row('일감', h('span', {}, '일감'), f.text('일감의 이름', '이름', host.name(), (v) => host.rename(v), '비워도 됨'), button('일감 저장', () => this.save()), button('일감 열기', () => chooseFile('.json', (f) => void this.read(f)))), this.told);
    if (!opened) return;
    const { name, lost, undo } = opened;
    this.told.append(
      h('p', { class: 'ce-note' }, h('span', {}, '연 일감'), ': ', h('b', { translate: 'no' }, name), ' ', button('열기 전의 값으로 되돌리기', () => {
        void undo().then(() => host.again(undefined));
      })),
      ...(lost.length ? [h('p', { class: 'ud-error' }, h('b', {}, '이 앱이 모르는 칸을 빼고 열었습니다. 지은 글이 일감을 만든 사람의 뜻과 다를 수 있습니다.')), strange(lost)] : []),
    );
  }
  stop(): void {
    this.turn++;
  }
  private save(): void {
    const { host } = this;
    if (host.wrong()) {
      this.told.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '상자에 잘못 적은 칸이 있어 저장하지 않았습니다. 그 칸을 고치거나 비우십시오.')));
      return;
    }
    const drawing = heldSheet();
    const model = host.solid?.() ? heldModel() : null;
    const name = host.name() || 'craft';
    const bytes = new TextEncoder().encode(jobText({ ...host.file(), name: host.name(), drawing, model }));
    withExport('일감 저장', (x) => x.saveText(`${name}.json`, '.ncjob.json', bytes, '일감을 파일로 저장했습니다.'));
    const red = (t: string): HTMLElement => h('p', { class: 'ud-error' }, h('b', {}, t));
    this.told.replaceChildren(...(host.drawn() && !drawing ? [red('도면을 열지 않은 채 저장해 이 일감에는 도면이 들어 있지 않습니다. 도면을 연 뒤에 다시 저장하십시오.')] : []), ...(host.solid?.() && !model ? [red('3D 모형을 열지 않은 채 저장해 이 일감에는 모형이 들어 있지 않습니다. 모형을 연 뒤에 다시 저장하십시오.')] : []));
  }
  async read(file: File): Promise<void> {
    const turn = ++this.turn;
    const alive = (): boolean => turn === this.turn;
    const no = (...c: (Node | string)[]): void => this.told.replaceChildren(h('p', { class: 'ud-error' }, ...c));
    try {
      const got = jobIn(new TextDecoder().decode(await file.arrayBuffer()));
      if (!alive()) return;
      if (!got.ok) return no(h('b', {}, FAULT[got.fault]));
      const { job } = got;
      const { odd, keep } = this.host.take(job);
      const all = [...got.odd.map((at): Strange => ({ at, was: '', now: null })), ...odd];
      const open = async (): Promise<void> => {
        const [was, wasModel] = [heldSheet(), heldModel()];
        const held = await holdSheet(job.drawing, alive);
        if (!alive()) return;
        if (!held) return no(h('b', {}, '일감에 든 도면을 읽지 못해 열지 않았습니다.'));
        holdModel(job.model ?? null);
        const back = keep();
        this.host.again({ name: job.name || file.name, lost: all, undo: () => {
          back();
          holdModel(wasModel);
          return holdSheet(was);
        } });
      };
      if (!all.length) return await open();
      const go = h('button', { class: 'btn small', type: 'button' }, '모르는 칸을 빼고 열기');
      go.addEventListener('click', () => void open());
      this.told.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '이 일감에는 이 앱이 모르는 칸이 있어 열지 않았습니다. 빼고 지으면 일감을 만든 사람의 뜻과 다른 글이 나올 수 있습니다.')), strange(all), h('div', { class: 'share-actions' }, go));
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      no(mixSpan(mix`${fileText(file.name)}: 파일을 읽지 못했습니다(${errorParts(e, false)}).`));
    }
  }
}
