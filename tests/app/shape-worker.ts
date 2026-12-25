/**
 * 목표 모양과 견주는 화면 시험이 쓰는 워커의 대역(셈은 shape-answers.ts). all의 하나가 셈 한 번(파일을 묻는 것부터)이다 — 604차부터 워커 하나가 여러 번 셈한다.
 * 606차: 성긴 칸의 어림은 ahead일 때만 먼저 보낸다(시험마다 한 번씩 더 셈하지 않게). hold가 'fine'이면 어림까지만 보내고 고운 답을 붙들어 둔다.
 * hold면 그 물음을 붙들어 두고 finish()에서 답한다. 붙들린 채 그만두게 하면 진짜 워커처럼 stopped로 끝낸다
 */
import { gridFor, type GridSpec } from '../../src/sim/grid';
import type { ShapeInput } from '../../src/sim/shape';
import type { ShapeReply, StlAsk } from '../../src/sim/shape-protocol';
import { shapeAnswers } from './shape-answers';

export class ShapeRun {
  /** 그만두었거나 새 셈으로 바뀌었거나 워커가 끝났다 */
  dead = false;
  /** 마지막으로 맡은 견주기와 처음 맡은 것(601차: 나누지 않은 답이 파먹었으면 그 뒤에 나눠 깎아 볼 것이 더 온다) */
  input: ShapeInput | null = null;
  first: ShapeInput | null = null;
  finish: (() => void) | null = null;
  /** 파일을 물었다 */
  asked = false;
  constructor(readonly worker: ShapeWorker) {}
  get onmessage(): ShapeWorker['onmessage'] {
    return this.worker.onmessage;
  }
  get onerror(): ShapeWorker['onerror'] {
    return this.worker.onerror;
  }
}

export class ShapeWorker {
  static all: ShapeRun[] = [];
  /** 만든 워커의 수 */
  static made = 0;
  static hold: 'stl' | 'cut' | 'fine' | null = null;
  static ahead = false;
  /** 긴 변의 칸 수 */
  static cells = 20;
  /** 맡긴 견주기의 수 */
  static cuts = 0;
  /** 파일을 처음부터 읽은 수 */
  static reads = 0;
  static reset(cells = 20): void {
    Object.assign(ShapeWorker, { all: [], made: 0, hold: null, ahead: false, cells, cuts: 0, reads: 0 });
  }
  onmessage: ((ev: { data: ShapeReply }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  /** 끝났다. 깎기 탭의 워커는 처음부터 답하지 않는다 */
  gone = false;
  private run: ShapeRun | null = null;
  /** 붙들어 둔 답 */
  private late: ShapeReply[] | null = null;
  private readonly job = shapeAnswers((data) => {
    if (this.late) return void this.late.push(data);
    if (!this.gone) this.onmessage?.({ data });
    if (data.type === 'rough' && ShapeWorker.hold === 'fine') this.late = [];
  });
  constructor(_url: URL, o: { name: string }) {
    if (o.name !== 'opencad-nc-shape') this.gone = true;
    else {
      ShapeWorker.made++;
      this.next();
    }
  }
  private next(): void {
    if (this.run) this.run.dead = true;
    this.run = new ShapeRun(this);
    ShapeWorker.all.push(this.run);
  }
  postMessage(ask: ShapeInput | StlAsk | null): void {
    if (this.gone) return;
    if (!ask) {
      this.run!.dead = true;
      this.late = null;
      if (this.run!.finish) this.onmessage?.({ data: { type: 'stopped' } });
      else void this.job(null);
      return;
    }
    if ('stl' in ask) {
      if (this.run!.asked) this.next();
      this.run!.asked = true;
      if (ask.stl) ShapeWorker.reads++;
    }
    const run = this.run!;
    const go = (): void => {
      run.finish = null;
      if (run.dead) return;
      if ('stl' in ask) return void this.job(ask);
      const fewer = (s: GridSpec): GridSpec => gridFor({ min: [s.x0, s.y0, s.bottom], max: [s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy, s.top] }, ShapeWorker.cells);
      const [u, v] = ask.across ?? [];
      const { ahead, ...rest } = ask;
      void this.job(ask.goal!.own ? ask : { ...rest, ...(ahead && ShapeWorker.ahead ? { ahead } : {}), spec: fewer(ask.spec), ...(ask.across ? { across: [u ? fewer(u) : null, v ? fewer(v) : null] } : {}) });
      if (!this.late) return;
      run.finish = () => {
        const { late } = this;
        [run.finish, this.late] = [null, null];
        for (const data of late!) this.onmessage?.({ data });
      };
    };
    if (!('stl' in ask)) {
      run.input = ask;
      run.first ??= ask;
      ShapeWorker.cuts++;
    }
    run.finish = go;
    if (ShapeWorker.hold !== ('stl' in ask ? 'stl' : 'cut')) go();
  }
  terminate(): void {
    this.gone = true;
    if (this.run) this.run.dead = true;
  }
}
/** 마지막 셈 */
export const newest = (): ShapeRun => ShapeWorker.all[ShapeWorker.all.length - 1]!;
