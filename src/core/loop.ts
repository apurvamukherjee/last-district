export const STEP = 1 / 60;
const MAX_STEPS_PER_FRAME = 4;

/**
 * Fixed-step simulation with interpolated rendering: slow frames never change game results.
 * Returns the interpolation factor between the last two steps.
 */
export class FixedStepLoop {
  private acc = 0;

  advance(frameDt: number, step: (dt: number) => void): number {
    this.acc += Math.min(frameDt, STEP * MAX_STEPS_PER_FRAME);
    let n = 0;
    while (this.acc >= STEP && n < MAX_STEPS_PER_FRAME) {
      step(STEP);
      this.acc -= STEP;
      n++;
    }
    if (n === MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, STEP);
    return this.acc / STEP;
  }

  reset(): void {
    this.acc = 0;
  }
}
