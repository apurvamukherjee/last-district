import type { Vec3 } from './math';

/** Everything the simulation tells the presentation layer (view, audio, UI) about. */
export type GameEvent =
  | { type: 'shot'; shooter: string; from: Vec3; to: Vec3; hit: boolean; weapon: string; pellet?: boolean }
  | { type: 'impact'; at: Vec3; normal: Vec3; surface: 'world' | 'flesh' }
  | { type: 'swing'; who: string }
  | { type: 'damage'; target: string; amount: number; from: Vec3; headshot: boolean }
  | { type: 'death'; target: string }
  | { type: 'dryFire' }
  | { type: 'reload'; who: string; weapon: string }
  | { type: 'pickup'; item: string; amount: number }
  | { type: 'heal'; amount: number }
  | { type: 'found'; where: string; items: { id: string; n: number }[]; cash: number; leftBehind: number }
  | { type: 'used'; item: string }
  | { type: 'bleeding'; on: boolean }
  | { type: 'shop'; shop: string }
  | { type: 'notice'; text: string }
  | { type: 'dialogue'; speaker: string; lines: string[] }
  | { type: 'objective'; text: string; stepIndex: number }
  | { type: 'checkpoint' }
  | { type: 'lights'; restored: boolean }
  | { type: 'missionComplete' }
  /** One main mission of the chapter done; `next` is the one that starts now. */
  | { type: 'missionPassed'; title: string; next: string }
  | { type: 'jobStarted'; title: string }
  | { type: 'jobDone'; title: string }
  | { type: 'slept'; until: string }
  | { type: 'playerDied' }
  | { type: 'alert'; who: string }
  | { type: 'footstep'; who: string; at: Vec3; loud: boolean }
  | { type: 'jump' }
  | { type: 'dodge' }
  | { type: 'blocked'; who: string; broke: boolean }
  | { type: 'windup'; who: string; at: Vec3 }
  | { type: 'vehicle'; id: string; entered: boolean; kind: 'drive' | 'steal' | 'carjack' | 'locked' }
  | { type: 'horn'; at: Vec3 }
  | { type: 'crash'; at: Vec3; speed: number }
  | { type: 'spikes'; at: Vec3 }
  /** Someone saw a crime and is going to call it in. */
  | { type: 'witness'; at: Vec3; kind: string }
  | { type: 'wanted'; level: number; crime: string }
  /** Down or up the metro stairs: the view cuts. */
  | { type: 'travel'; to: string };

export type Listener = (e: GameEvent) => void;

/** Events are queued during a simulation step and handed out once per step. */
export class EventQueue {
  private queue: GameEvent[] = [];
  private listeners = new Set<Listener>();

  emit(e: GameEvent): void {
    this.queue.push(e);
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  flush(): void {
    const q = this.queue;
    this.queue = [];
    for (const e of q) for (const fn of this.listeners) fn(e);
  }
}
