import type { Snapshot } from '../sim/types';

/** A save from the one-mission build (First Night), before the chapter had several missions. */
type SnapshotV1 = Omit<Snapshot, 'version' | 'campaignId' | 'mainIndex' | 'sides' | 'sidesDone'> & { version: 1 };
/** A save from before cars: the same shape, with no garage. */
type SnapshotV2 = Omit<Snapshot, 'version' | 'vehicles'> & { version: 2 };

/**
 * Where each First Night step carries on in Chapter 1: the mission, its step, and the flags the
 * missions in between would have set. Steps whose start was already played keep their state.
 */
const FIRST_NIGHT_TO_CHAPTER_1: { mainIndex: number; missionId: string; stepIndex: number; keepPending: boolean; flags: string[] }[] = [
  { mainIndex: 0, missionId: 'last-bus', stepIndex: 0, keepPending: false, flags: [] },
  { mainIndex: 1, missionId: 'hals-spare', stepIndex: 0, keepPending: false, flags: [] },
  { mainIndex: 2, missionId: 'suds-o-mat', stepIndex: 1, keepPending: true, flags: ['halInYard', 'halTrusts', 'halHome', 'hasFuse'] },
  { mainIndex: 2, missionId: 'suds-o-mat', stepIndex: 2, keepPending: true, flags: ['halInYard', 'halTrusts', 'halHome', 'hasFuse'] },
  { mainIndex: 6, missionId: 'badge-number', stepIndex: 0, keepPending: false, flags: ['halInYard', 'halTrusts', 'halHome', 'hasFuse', 'safehouse'] },
];

/** Reads a stored save of any version into the current shape, or null if it can't be carried over. */
export function migrateSnapshot(raw: unknown): Snapshot | null {
  const s = raw as Snapshot | SnapshotV2 | SnapshotV1 | null | undefined;
  if (!s || typeof s !== 'object') return null;
  if (s.version === 3) return s;
  // The garage starts with Ostrowski's car in it, as a new game does.
  if (s.version === 2) return { ...s, version: 3 };
  if (s.version !== 1 || s.missionId !== 'first-night') return null;
  const to = FIRST_NIGHT_TO_CHAPTER_1[s.stepIndex];
  if (!to) return null;
  const pending = to.keepPending ? s.pendingOnStart : true;
  return {
    ...s,
    version: 3,
    campaignId: 'chapter-1',
    mainIndex: to.mainIndex,
    missionId: to.missionId,
    stepIndex: to.stepIndex,
    pendingOnStart: pending,
    flags: [...new Set([...s.flags, ...to.flags])],
    sides: {},
    sidesDone: [],
    // A step that starts over brings its own enemies; only a fight in progress keeps the old ones.
    enemies: pending ? [] : s.enemies,
  };
}
