import type { MissionAction, MissionCondition, MissionDef } from '../content/schemas';
import { item } from '../content/items';

/** What the mission runner needs from the game. Missions are data; this is the only code that reads them. */
export interface MissionHost {
  runAction(a: MissionAction): void;
  isInZone(zone: string): boolean;
  groupRemaining(group: string): { alive: number; total: number };
  hasFlag(flag: string): boolean;
  itemCount(id: string): number;
  /** Minute of the day, 0..1440. */
  minuteOfDay(): number;
  /** A short line on screen, for an interaction that can't count yet. */
  notice(text: string): void;
  /** Called at the start of a checkpoint step, before its start actions run. */
  checkpoint(stepIndex: number): void;
  objectiveChanged(text: string, stepIndex: number): void;
  complete(): void;
}

/** Whether a game minute lies in a window of the day; a window whose start is after its end wraps past midnight. */
export function inWindow(minute: number, from: number, to: number): boolean {
  return from <= to ? minute >= from && minute < to : minute >= from || minute < to;
}

/** Stores only the mission id, step index and flags, so any checkpoint can be saved and restored. */
export class MissionRunner {
  stepIndex = -1;
  done = false;

  constructor(
    readonly def: MissionDef,
    private host: MissionHost,
  ) {}

  get step() {
    return this.def.steps[this.stepIndex];
  }

  start(): void {
    this.enter(0, true);
  }

  /** Jumps to a step, used when loading a save. */
  resume(stepIndex: number, runOnStart: boolean): void {
    this.done = false;
    this.stepIndex = stepIndex;
    if (runOnStart) for (const a of this.step!.onStart) this.host.runAction(a);
    this.host.objectiveChanged(this.objectiveText(), stepIndex);
  }

  /** The interactable the current step is waiting on, if any. */
  currentTarget(): string | null {
    const s = this.step;
    return !this.done && s?.complete.type === 'interact' ? s.complete.target : null;
  }

  objectiveText(): string {
    const s = this.step;
    if (!s) return '';
    const c = s.complete;
    if (c.type === 'defeatGroup') {
      const { alive, total } = this.host.groupRemaining(c.group);
      return `${s.objective} (${total - alive}/${total})`;
    }
    if (c.type === 'haveItem' && c.n > 1) return `${s.objective} (${Math.min(c.n, this.host.itemCount(c.item))}/${c.n})`;
    return s.objective;
  }

  /** The player used an interactable. True when it finished the current step. */
  notifyInteract(id: string): boolean {
    if (this.currentTarget() !== id) return false;
    const c = this.step!.complete as Extract<MissionCondition, { type: 'interact' }>;
    if (c.needs && this.host.itemCount(c.needs.item) < c.needs.n) {
      const name = item(c.needs.item).name;
      this.host.notice(c.needs.n > 1 ? `You need ${c.needs.n} × ${name}.` : `You need ${name}.`);
      return false;
    }
    this.finishStep();
    return true;
  }

  update(): void {
    const s = this.step;
    if (this.done || !s) return;
    if (this.met(s.complete)) this.finishStep();
  }

  private met(c: MissionCondition): boolean {
    switch (c.type) {
      case 'interact':
        return false;
      case 'reach':
        return this.host.isInZone(c.zone);
      case 'defeatGroup': {
        const { alive, total } = this.host.groupRemaining(c.group);
        return total > 0 && alive === 0;
      }
      case 'flag':
        return this.host.hasFlag(c.flag);
      case 'haveItem':
        return this.host.itemCount(c.item) >= c.n;
      case 'time':
        return inWindow(this.host.minuteOfDay(), c.from, c.to);
    }
  }

  private finishStep(): void {
    const s = this.step!;
    for (const a of s.onComplete) this.host.runAction(a);
    if (this.stepIndex + 1 >= this.def.steps.length) {
      this.done = true;
      this.host.complete();
      return;
    }
    this.enter(this.stepIndex + 1, false);
  }

  private enter(i: number, first: boolean): void {
    this.stepIndex = i;
    const s = this.step!;
    if (s.checkpoint || first) this.host.checkpoint(i);
    for (const a of s.onStart) this.host.runAction(a);
    this.host.objectiveChanged(this.objectiveText(), i);
  }
}
