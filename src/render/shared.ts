import type * as THREE from 'three/webgpu';

const cache = new Map<string, THREE.Material | THREE.Texture>();
const members = new Set<unknown>();

/**
 * One instance per key for materials and textures that every street uses. Streets come and go
 * as the player moves; sharing keeps memory flat and stops the renderer compiling the same
 * material again for each street. Shared things are never disposed.
 */
export function shared<T extends THREE.Material | THREE.Texture>(key: string, make: () => T): T {
  let v = cache.get(key) as T | undefined;
  if (!v) {
    v = make();
    cache.set(key, v);
    members.add(v);
  }
  return v;
}

export function isShared(v: unknown): boolean {
  return members.has(v);
}

/** A shared thing if something has made it already. */
export function peekShared<T extends THREE.Material | THREE.Texture>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}
