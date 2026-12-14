import { Game } from '../sim/game';
import { NO_ACTIONS, type Actions } from '../sim/types';

export interface InputSettings {
  sensitivity: number;
  invertY: boolean;
}

/**
 * Keyboard, mouse (with pointer lock) and gamepad, turned into the simulation's Actions.
 * Look input is applied once per rendered frame; button presses are latched until a
 * simulation step consumes them, so a tap shorter than one step is never lost.
 */
export class Input {
  private keys = new Set<string>();
  private mouse = new Set<number>();
  private latched = new Set<keyof Actions>();
  private lookX = 0;
  private lookY = 0;
  private prevPad = new Set<number>();
  settings: InputSettings = { sensitivity: 1, invertY: false };
  /** Called for Escape / Start so the app can pause. */
  onPause: () => void = () => {};
  onDebug: () => void = () => {};
  /** Tab or the gamepad's view button: open the bag. */
  onBag: () => void = () => {};
  /** M or the gamepad's touchpad: open the full map. */
  onMap: () => void = () => {};
  enabled = false;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.clear();
    });
    target.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== target) {
        this.lock();
        return;
      }
      this.mouse.add(e.button);
      if (e.button === 0) this.latched.add('firePressed');
    });
    window.addEventListener('mouseup', (e) => this.mouse.delete(e.button));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== target || !this.enabled) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== target && this.enabled) this.onPause();
    });
  }

  lock(): void {
    const r = this.target.requestPointerLock?.() as unknown as Promise<void> | undefined;
    r?.catch?.(() => {});
  }

  unlock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (e.code === 'F3' && down) {
      e.preventDefault();
      this.onDebug();
      return;
    }
    if (!this.enabled) return;
    if (e.code === 'Escape' && down) {
      this.onPause();
      return;
    }
    if (['Space', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault();
    if (e.code === 'Tab' && down && !e.repeat) {
      this.onBag();
      return;
    }
    if (e.code === 'KeyM' && down && !e.repeat) {
      this.onMap();
      return;
    }
    if (down && !e.repeat) {
      const map: Record<string, keyof Actions> = {
        Space: 'jumpPressed',
        KeyC: 'crouchPressed',
        ControlLeft: 'crouchPressed',
        KeyR: 'reloadPressed',
        KeyE: 'interactPressed',
        Digit1: 'slot1Pressed',
        Digit2: 'slot2Pressed',
        Digit3: 'slot3Pressed',
        KeyV: 'dodgePressed',
        AltLeft: 'dodgePressed',
        KeyQ: 'swapPressed',
        KeyH: 'healPressed',
        KeyG: 'usePressed',
        KeyF: 'vehiclePressed',
      };
      const a = map[e.code];
      if (a) this.latched.add(a);
    }
    if (down) this.keys.add(e.code);
    else this.keys.delete(e.code);
  }

  /** Reads input for this frame and writes the camera angles straight into the player. */
  updateLook(game: Game, dt: number): void {
    const p = game.player;
    const sens = 0.0022 * this.settings.sensitivity * (p.aiming ? 0.65 : 1);
    let dx = this.lookX * sens;
    let dy = this.lookY * sens;
    this.lookX = this.lookY = 0;
    const pad = this.pad();
    if (pad) {
      const rx = dead(pad.axes[2] ?? 0);
      const ry = dead(pad.axes[3] ?? 0);
      const rate = 2.6 * this.settings.sensitivity * (p.aiming ? 0.55 : 1);
      dx += rx * Math.abs(rx) * rate * dt;
      dy += ry * Math.abs(ry) * rate * dt;
    }
    if (this.settings.invertY) dy = -dy;
    p.aimYaw -= dx;
    p.aimPitch = Game.clampPitch(p.aimPitch - dy);
    // Weapon kick from the last steps.
    p.aimPitch = Game.clampPitch(p.aimPitch + (p.recoilPitch * Math.PI) / 180);
    p.aimYaw -= (p.recoilYaw * Math.PI) / 180;
    p.recoilPitch = 0;
    p.recoilYaw = 0;
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const g of pads) if (g && g.connected) return g;
    return null;
  }

  /** Actions for one simulation step. Latched presses are cleared once read. */
  /** Throttle from the last actions() call, for the engine sound. */
  lastThrottle = 0;

  actions(): Actions {
    if (!this.enabled) return NO_ACTIONS;
    const k = (c: string) => this.keys.has(c);
    const a: Actions = { ...NO_ACTIONS };
    a.moveX = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    a.moveZ = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
    a.sprint = k('ShiftLeft') || k('ShiftRight');
    a.fire = this.mouse.has(0);
    a.aim = this.mouse.has(2);
    a.interact = k('KeyE');
    a.throttle = a.moveZ;
    a.handbrake = k('Space');
    a.horn = k('KeyH');

    const pad = this.pad();
    if (pad) {
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      const pressed = (i: number) => b(i) && !this.prevPad.has(i);
      const lx = dead(pad.axes[0] ?? 0);
      const ly = dead(pad.axes[1] ?? 0);
      if (Math.abs(lx) > Math.abs(a.moveX)) a.moveX = lx;
      if (Math.abs(ly) > Math.abs(a.moveZ)) a.moveZ = -ly;
      a.sprint ||= b(10);
      a.fire ||= (pad.buttons[7]?.value ?? 0) > 0.4;
      a.aim ||= (pad.buttons[6]?.value ?? 0) > 0.4;
      a.interact ||= b(2);
      // Driving: right trigger accelerates, left brakes and reverses, A is the handbrake.
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (Math.abs(rt - lt) > Math.abs(a.throttle)) a.throttle = rt - lt;
      a.handbrake ||= b(0);
      a.horn ||= b(10);
      if (pressed(7)) this.latched.add('firePressed');
      if (pressed(0)) this.latched.add('jumpPressed');
      if (pressed(1)) this.latched.add('crouchPressed');
      if (pressed(2)) this.latched.add('interactPressed');
      if (pressed(3)) this.latched.add('swapPressed');
      if (pressed(5)) this.latched.add('reloadPressed');
      if (pressed(4)) this.latched.add('healPressed');
      if (pressed(13)) this.latched.add('usePressed');
      if (pressed(11)) this.latched.add('dodgePressed');
      if (pressed(12)) this.latched.add('vehiclePressed');
      if (pressed(8)) this.onBag();
      if (pressed(17)) this.onMap();
      if (pressed(9)) this.onPause();
      this.prevPad = new Set(pad.buttons.flatMap((x, i) => (x.pressed ? [i] : [])));
    }
    this.lastThrottle = a.throttle;
    const len = Math.hypot(a.moveX, a.moveZ);
    if (len > 1) {
      a.moveX /= len;
      a.moveZ /= len;
    }
    for (const l of this.latched) (a as unknown as Record<string, boolean>)[l] = true;
    this.latched.clear();
    return a;
  }

  /** Pause screens open with no held buttons left over. */
  clear(): void {
    this.keys.clear();
    this.mouse.clear();
    this.latched.clear();
    this.lookX = this.lookY = 0;
  }

  /** Whether the pause button on a gamepad was pressed, polled while paused. */
  pollPadResume(): boolean {
    const pad = this.pad();
    if (!pad) return false;
    const now = !!pad.buttons[9]?.pressed;
    const was = this.prevPad.has(9);
    this.prevPad = new Set(pad.buttons.flatMap((x, i) => (x.pressed ? [i] : [])));
    return now && !was;
  }
}

function dead(v: number): number {
  const d = 0.15;
  return Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d);
}
