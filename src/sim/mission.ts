import type { MissionAction, MissionDef } from '../content/schemas';

/** What the mission runner needs from the game. Missions are data; this is the only code that reads them. */
export interface MissionHost {
  runAction(a: MissionAction): void;
  isInZone(zone: string): boolean;
  groupRemaining(group: string): { alive: number; total: number };
  /** Called at the start of a checkpoint step, before its start actions run. */
  checkpoint(stepIndex: number): void;
  objectiveChanged(text: string, stepIndex: number): void;
  complete(): void;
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
    if (s.complete.type === 'defeatGroup') {
      const { alive, total } = this.host.groupRemaining(s.complete.group);
      return `${s.objective} (${total - alive}/${total})`;
    }
    return s.objective;
  }

  notifyInteract(id: string): boolean {
    if (this.currentTarget() !== id) return false;
    this.finishStep();
    return true;
  }

  update(): void {
    const s = this.step;
    if (this.done || !s) return;
    const c = s.complete;
    if (c.type === 'reach' && this.host.isInZone(c.zone)) this.finishStep();
    else if (c.type === 'defeatGroup') {
      const { alive, total } = this.host.groupRemaining(c.group);
      if (total > 0 && alive === 0) this.finishStep();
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
