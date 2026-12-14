import * as THREE from 'three/webgpu';
import { mulberry32 } from '../core/math';

/** All textures are drawn procedurally on canvases: no third-party image assets. */
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, repeat = true, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, rand: () => number): void {
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n));
  }
  ctx.putImageData(img, 0, 0);
}

export const BRICK_PALETTES: Record<string, { base: string; mortar: string; vary: number }> = {
  brick: { base: '#5a3a2e', mortar: '#2c2724', vary: 18 },
  redbrick: { base: '#6e3127', mortar: '#2f2824', vary: 22 },
  stone: { base: '#5b5853', mortar: '#3a3835', vary: 12 },
  concrete: { base: '#4f5054', mortar: '#3e3f42', vary: 8 },
  clapboard: { base: '#4a5a57', mortar: '#2c3533', vary: 8 },
  tile: { base: '#c4bea6', mortar: '#5c5a52', vary: 12 },
};

/** Draws masonry on an area of a canvas. Scale is pixels per metre. */
export function drawMasonry(ctx: CanvasRenderingContext2D, style: string, x: number, y: number, w: number, h: number, ppm: number, rand: () => number): void {
  const pal = BRICK_PALETTES[style] ?? BRICK_PALETTES.brick!;
  ctx.fillStyle = pal.mortar;
  ctx.fillRect(x, y, w, h);
  const base = new THREE.Color(pal.base);
  const shade = (v: number) => {
    const c = base.clone().offsetHSL(0, 0, ((rand() - 0.5) * v) / 255);
    return `#${c.getHexString()}`;
  };
  if (style === 'clapboard') {
    const board = 0.2 * ppm;
    for (let by = y; by < y + h; by += board) {
      ctx.fillStyle = shade(pal.vary);
      ctx.fillRect(x, by, w, board - Math.max(1, ppm * 0.02));
    }
    return;
  }
  if (style === 'tile') {
    // Station tiles, 15 cm square, with a band of the line's green.
    const t = 0.15 * ppm;
    const greenBand = new THREE.Color('#2e5a46');
    for (let by = y; by < y + h; by += t) {
      const v = 1 - (by - y) / h;
      const band = v > 0.3 && v < 0.38;
      for (let bx = x; bx < x + w; bx += t) {
        ctx.fillStyle = band ? `#${greenBand.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.04).getHexString()}` : shade(pal.vary);
        ctx.fillRect(bx + 1, by + 1, t - 2, t - 2);
      }
    }
    return;
  }
  if (style === 'concrete' || style === 'stone') {
    const bw = (style === 'stone' ? 0.6 : 1.5) * ppm;
    const bh = (style === 'stone' ? 0.3 : 0.75) * ppm;
    for (let row = 0, by = y; by < y + h; by += bh, row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let bx = x - off; bx < x + w; bx += bw) {
        ctx.fillStyle = shade(pal.vary);
        ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      }
    }
    return;
  }
  const bw = 0.23 * ppm;
  const bh = 0.075 * ppm;
  for (let row = 0, by = y; by < y + h; by += bh, row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = x - off; bx < x + w; bx += bw) {
      ctx.fillStyle = shade(pal.vary);
      ctx.fillRect(bx + 0.5, by + 0.5, bw - 1.2, bh - 1.2);
    }
  }
}

const cache = new Map<string, THREE.Texture>();

/** Tiling wall texture covering 4 x 4 metres. */
export function wallTexture(style: string): THREE.Texture {
  const key = `wall:${style}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(512, 512);
  const rand = mulberry32(style.length * 97);
  drawMasonry(ctx, style, 0, 0, 512, 512, 128, rand);
  // Grime toward the bottom.
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(10,8,6,0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  noise(ctx, 512, 512, 14, rand);
  wallCanvases.set(style, c);
  const t = toTexture(c);
  cache.set(key, t);
  return t;
}

/**
 * Wet asphalt tile covering 8 x 8 metres: aggregate, patches, cracks, tar seams and oil.
 * The roughness map is mostly a damp sheen with near-mirror puddles in the dips.
 */
export function asphaltTextures(): { map: THREE.Texture; rough: THREE.Texture; normal: THREE.Texture } {
  const [c, ctx] = canvas(1024, 1024);
  const [hc, hctx] = canvas(512, 512);
  const [rc, rctx] = canvas(512, 512);
  const rand = mulberry32(42);
  ctx.fillStyle = '#1e1f22';
  ctx.fillRect(0, 0, 1024, 1024);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);
  // Patched repairs in slightly different mixes.
  for (let i = 0; i < 26; i++) {
    const w = 80 + rand() * 260;
    const h = w * (0.4 + rand() * 0.8);
    const x = rand() * 1024;
    const y = rand() * 1024;
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '14,14,16' : '40,40,42'},${0.35 + rand() * 0.35})`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(6,6,7,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    hctx.fillStyle = rand() < 0.5 ? '#767676' : '#8a8a8a';
    hctx.fillRect(x / 2, y / 2, w / 2, h / 2);
  }
  // Aggregate: thousands of small stones, raised in the height map.
  for (let i = 0; i < 26000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 0.6 + rand() * 1.8;
    const v = 30 + rand() * 50;
    ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
    ctx.fillRect(x, y, r, r);
    hctx.fillStyle = `rgba(255,255,255,${0.3 + rand() * 0.4})`;
    hctx.fillRect(x / 2, y / 2, r / 2 + 0.5, r / 2 + 0.5);
  }
  // Cracks and tar seams, sunk in the height map.
  for (let i = 0; i < 34; i++) {
    const tar = rand() < 0.35;
    ctx.strokeStyle = tar ? 'rgba(4,4,5,0.95)' : 'rgba(6,6,7,0.85)';
    ctx.lineWidth = tar ? 6 + rand() * 4 : 1 + rand() * 2.5;
    hctx.strokeStyle = tar ? '#a0a0a0' : '#303030';
    hctx.lineWidth = ctx.lineWidth / 2;
    let x = rand() * 1024;
    let y = rand() * 1024;
    ctx.beginPath();
    hctx.beginPath();
    ctx.moveTo(x, y);
    hctx.moveTo(x / 2, y / 2);
    for (let k = 0; k < 10; k++) {
      x += (rand() - 0.5) * 90;
      y += (rand() - 0.5) * 90;
      ctx.lineTo(x, y);
      hctx.lineTo(x / 2, y / 2);
    }
    ctx.stroke();
    hctx.stroke();
  }
  // Oil stains with a faint rainbow sheen at the rim.
  for (let i = 0; i < 9; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 30 + rand() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(4,4,6,0.7)');
    g.addColorStop(0.8, 'rgba(30,20,40,0.35)');
    g.addColorStop(0.9, 'rgba(20,50,40,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.6, rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  noise(ctx, 1024, 1024, 18, rand);
  // Roughness: a damp sheen everywhere, puddles near-mirror in the low spots.
  rctx.fillStyle = '#6a6a6a';
  rctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 30; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 18 + rand() * 55;
    const g = rctx.createRadialGradient(x, y, r * 0.3, x, y, r);
    g.addColorStop(0, 'rgba(6,6,6,1)');
    g.addColorStop(1, 'rgba(6,6,6,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.ellipse(x, y, r, r * (0.5 + rand() * 0.5), rand() * 3, 0, Math.PI * 2);
    rctx.fill();
    // Water fills the dip, so the height map is flat there.
    hctx.fillStyle = 'rgba(128,128,128,0.85)';
    hctx.beginPath();
    hctx.ellipse(x, y, r * 0.7, r * 0.5, 0, 0, Math.PI * 2);
    hctx.fill();
  }
  noise(rctx, 512, 512, 24, rand);
  return { map: toTexture(c), rough: toTexture(rc, true, false), normal: normalMapFrom(hc, 3) };
}

/** Concrete sidewalk slabs, 4 x 4 metres. */
export function sidewalkTexture(): THREE.Texture {
  const [c, ctx] = canvas(512, 512);
  const rand = mulberry32(7);
  ctx.fillStyle = '#4a4946';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 128) {
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '30,30,30' : '90,88,84'},${0.08 + rand() * 0.12})`;
      ctx.fillRect(x + 2, y + 2, 124, 124);
    }
  }
  ctx.strokeStyle = '#2a2a28';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  noise(ctx, 512, 512, 22, rand);
  sidewalkCanvas = c;
  return toTexture(c);
}
let sidewalkCanvas: HTMLCanvasElement | null = null;

/** Normal map for the sidewalk slabs (call after sidewalkTexture). */
export function sidewalkNormal(): THREE.Texture {
  return normalMapFrom(sidewalkCanvas ?? canvas(4, 4)[0], 2);
}

export function tileTexture(a: string, b: string): THREE.Texture {
  const key = `tile:${a}:${b}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    ctx.fillStyle = (x + y) % 2 ? a : b;
    ctx.fillRect(x * 32, y * 32, 32, 32);
  }
  noise(ctx, 256, 256, 16, mulberry32(3));
  const t = toTexture(c);
  cache.set(key, t);
  return t;
}

export interface FacadeOptions {
  style: string;
  width: number;
  height: number;
  /** Height of a shopfront band at the bottom, or 0. */
  shopfront: number;
  seed: number;
  /** Fraction of windows lit (most of the block is blacked out). */
  lit: number;
  /** Texture detail cap in pixels per metre; lower for streets seen less closely. */
  maxPpm?: number;
}

export interface WindowRect {
  /** Left edge, metres from the facade's left edge. */
  x: number;
  /** Bottom edge, metres from the facade's bottom edge. */
  y: number;
  w: number;
  h: number;
  lit: boolean;
  /** Seed for the room behind it. */
  room: number;
}

/**
 * A street facade: masonry, sills and lintels, a shopfront band, grime. Window openings are
 * left transparent in the alpha map so real glass and rooms can sit behind them.
 */
export function facadeTextures(o: FacadeOptions): { map: THREE.Texture; alpha: THREE.Texture; normal: THREE.Texture; windows: WindowRect[]; ppm: number } {
  const ppm = Math.min(o.maxPpm ?? 40, 2048 / o.width, 1024 / o.height);
  const W = Math.ceil(o.width * ppm);
  const H = Math.ceil(o.height * ppm);
  const [c, ctx] = canvas(W, H);
  const [ac, actx] = canvas(W, H);
  const [hc, hctx] = canvas(W, H);
  const rand = mulberry32(o.seed);
  drawMasonry(ctx, o.style, 0, 0, W, H, ppm, rand);
  // Height starts from the masonry's own light and dark (mortar sits lower than brick).
  hctx.drawImage(c, 0, 0);
  actx.fillStyle = '#fff';
  actx.fillRect(0, 0, W, H);

  const floorH = 3.2;
  const winW = 1.15;
  const winH = 1.75;
  const bays = Math.max(1, Math.floor(o.width / 3));
  const bayW = o.width / bays;
  const windows: WindowRect[] = [];
  // Cornice and a string course between floors.
  const band = (y: number, h: number, light: string) => {
    ctx.fillStyle = light;
    ctx.fillRect(0, y, W, h);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, y + h, W, Math.max(2, h * 0.35));
    hctx.fillStyle = '#fff';
    hctx.fillRect(0, y, W, h);
  };
  band(0, 0.4 * ppm, '#4a453f');
  for (let f = 0; ; f++) {
    const y0 = o.shopfront + 0.9 + f * floorH;
    if (y0 + winH > o.height - 0.6) break;
    if (f > 0) band((o.height - y0 + 0.45) * ppm, 0.12 * ppm, 'rgba(120,112,100,0.55)');
    for (let b = 0; b < bays; b++) {
      const x = (b + 0.5) * bayW - winW / 2;
      const px = x * ppm;
      const py = (o.height - y0 - winH) * ppm;
      const ww = winW * ppm;
      const wh = winH * ppm;
      // Stone sill and lintel, with soot under the sill.
      ctx.fillStyle = '#7d756a';
      ctx.fillRect(px - 0.08 * ppm, py - 0.16 * ppm, ww + 0.16 * ppm, 0.16 * ppm);
      ctx.fillRect(px - 0.06 * ppm, py + wh, ww + 0.12 * ppm, 0.09 * ppm);
      hctx.fillStyle = '#fff';
      hctx.fillRect(px - 0.08 * ppm, py - 0.16 * ppm, ww + 0.16 * ppm, 0.16 * ppm);
      hctx.fillRect(px - 0.06 * ppm, py + wh, ww + 0.12 * ppm, 0.09 * ppm);
      const g = ctx.createLinearGradient(0, py + wh, 0, py + wh + 0.9 * ppm);
      g.addColorStop(0, 'rgba(8,8,8,0.55)');
      g.addColorStop(1, 'rgba(8,8,8,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px, py + wh + 0.09 * ppm, ww, 0.9 * ppm);
      actx.fillStyle = '#000';
      actx.fillRect(px, py, ww, wh);
      windows.push({ x, y: y0, w: winW, h: winH, lit: rand() < o.lit, room: Math.floor(rand() * 1e6) });
    }
  }
  if (o.shopfront > 0) {
    const sy = (o.height - o.shopfront) * ppm;
    ctx.fillStyle = '#1c1a16';
    ctx.fillRect(0, sy, W, o.shopfront * ppm);
    // Pilasters between shop bays.
    for (let x = 0; x <= W; x += ppm * 4.2) {
      ctx.fillStyle = '#2c2925';
      ctx.fillRect(x - 0.15 * ppm, sy, 0.3 * ppm, o.shopfront * ppm);
      hctx.fillStyle = '#ddd';
      hctx.fillRect(x - 0.15 * ppm, sy, 0.3 * ppm, o.shopfront * ppm);
    }
    // Roller shutters: the block is closed. Slats are drawn into the height map for relief.
    for (let x = ppm * 0.4; x < W - ppm * 0.8; x += ppm * 4.2) {
      const sh = (o.shopfront - 1.1) * ppm * (0.6 + rand() * 0.4);
      const y = sy + ppm * 0.6;
      ctx.fillStyle = '#0b0d10';
      ctx.fillRect(x, y, ppm * 3.8, (o.shopfront - 1.1) * ppm);
      for (let yy = y; yy < y + sh; yy += 0.08 * ppm) {
        ctx.fillStyle = '#4a4c50';
        ctx.fillRect(x, yy, ppm * 3.8, 0.05 * ppm);
        ctx.fillStyle = '#2a2b2e';
        ctx.fillRect(x, yy + 0.05 * ppm, ppm * 3.8, 0.03 * ppm);
        hctx.fillStyle = '#bbb';
        hctx.fillRect(x, yy, ppm * 3.8, 0.05 * ppm);
        hctx.fillStyle = '#555';
        hctx.fillRect(x, yy + 0.05 * ppm, ppm * 3.8, 0.03 * ppm);
      }
      // Rust and a padlock bar at the bottom.
      ctx.fillStyle = 'rgba(110,60,30,0.35)';
      ctx.fillRect(x, y + sh - 0.25 * ppm, ppm * 3.8, 0.25 * ppm);
      ctx.fillStyle = '#222';
      ctx.fillRect(x + 1.7 * ppm, y + sh - 0.1 * ppm, 0.4 * ppm, 0.1 * ppm);
      // Tags on some shutters.
      if (rand() < 0.6) drawTag(ctx, x + rand() * 2 * ppm, y + sh * (0.3 + rand() * 0.4), ppm * (0.8 + rand()), rand);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, sy, W, ppm * 0.5);
  }
  noise(ctx, W, H, 12, rand);
  // Rain grime: streaks run down from sills, cornices and the roofline.
  for (let i = 0; i < 70; i++) {
    const x = rand() * W;
    const y = rand() < 0.4 ? 0 : rand() * H;
    const len = H * (0.1 + rand() * 0.5);
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(10,10,8,${0.15 + rand() * 0.3})`);
    g.addColorStop(1, 'rgba(10,10,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 1 + rand() * 0.12 * ppm, len);
  }
  // Damp at street level.
  const damp = ctx.createLinearGradient(0, H - 1.2 * ppm, 0, H);
  damp.addColorStop(0, 'rgba(0,0,0,0)');
  damp.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = damp;
  ctx.fillRect(0, H - 1.2 * ppm, W, 1.2 * ppm);
  const map = toTexture(c, false);
  const alpha = toTexture(ac, false, false);
  const normal = normalMapFrom(hc, 2.2, false);
  return { map, alpha, normal, windows, ppm };
}

/** A quick spray-paint tag: a few looping strokes with an outline. Invented letterforms only. */
function drawTag(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rand: () => number): void {
  const colors = ['#c8d23a', '#e04a8a', '#e8e8e0', '#4ac0e0', '#e07a2a'];
  const col = colors[Math.floor(rand() * colors.length)]!;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const pts: [number, number][] = [];
  let cx = x;
  for (let i = 0; i < 6 + rand() * 5; i++) {
    cx += size * (0.12 + rand() * 0.16);
    pts.push([cx, y + (rand() - 0.5) * size * 0.5]);
  }
  for (const [w, c] of [[size * 0.14, '#111'], [size * 0.08, col]] as const) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (const [px, py] of pts) ctx.quadraticCurveTo(px - size * 0.2, py - size * 0.35, px, py);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Turns a canvas into a tangent-space normal map, reading its brightness as height.
 * Strength scales the slopes.
 */
export function normalMapFrom(src: HTMLCanvasElement, strength = 2, repeat = true): THREE.Texture {
  const w = src.width;
  const h = src.height;
  const sctx = src.getContext('2d')!;
  const data = sctx.getImageData(0, 0, w, h).data;
  const [c, ctx] = canvas(w, h);
  const out = ctx.createImageData(w, h);
  const H = (x: number, y: number) => {
    const xi = repeat ? (x + w) % w : Math.max(0, Math.min(w - 1, x));
    const yi = repeat ? (y + h) % h : Math.max(0, Math.min(h - 1, y));
    const i = (yi * w + xi) * 4;
    return (data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11) / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return toTexture(c, repeat, false);
}

/** Normal map for a tiling wall style, cached. */
export function wallNormal(style: string): THREE.Texture {
  const key = `wallN:${style}`;
  if (cache.has(key)) return cache.get(key)!;
  wallTexture(style);
  const t = normalMapFrom(wallCanvases.get(style)!, 2.5);
  cache.set(key, t);
  return t;
}
const wallCanvases = new Map<string, HTMLCanvasElement>();

/**
 * Rooms seen through windows: an atlas of 4 x 2 rooms, each a back wall with furniture
 * silhouettes, a lamp or a TV glow, curtains or blinds. Lit rooms use it as emissive.
 */
export function roomAtlas(): THREE.Texture {
  const key = 'rooms';
  if (cache.has(key)) return cache.get(key)!;
  const CW = 256;
  const CH = 384;
  const [c, ctx] = canvas(CW * 4, CH * 2);
  const rand = mulberry32(1994);
  const walls = ['#c89a5c', '#b78850', '#8fa0b8', '#d0b07a', '#a87048', '#c4a070', '#6f86a8', '#d8b884'];
  for (let i = 0; i < 8; i++) {
    const ox = (i % 4) * CW;
    const oy = Math.floor(i / 4) * CH;
    const tv = i === 2 || i === 6;
    // Back wall lit by a lamp: bright pool, darker corners.
    const g = ctx.createRadialGradient(ox + CW * (0.3 + rand() * 0.4), oy + CH * 0.45, 10, ox + CW / 2, oy + CH / 2, CH * 0.75);
    g.addColorStop(0, walls[i]!);
    g.addColorStop(1, '#1a1410');
    ctx.fillStyle = g;
    ctx.fillRect(ox, oy, CW, CH);
    // Wallpaper stripes on some.
    if (rand() < 0.5) {
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      for (let x = 0; x < CW; x += 18) ctx.fillRect(ox + x, oy, 8, CH);
    }
    // A picture frame.
    ctx.fillStyle = 'rgba(30,20,12,0.8)';
    const fx = ox + 40 + rand() * 120;
    ctx.fillRect(fx, oy + 90, 60, 44);
    ctx.fillStyle = `hsl(${rand() * 360},30%,40%)`;
    ctx.fillRect(fx + 6, oy + 96, 48, 32);
    // Furniture silhouettes along the bottom.
    ctx.fillStyle = 'rgba(12,9,7,0.92)';
    if (rand() < 0.5) {
      // Sofa.
      ctx.fillRect(ox + 20, oy + CH - 120, 170, 70);
      ctx.fillRect(ox + 10, oy + CH - 150, 30, 100);
      ctx.fillRect(ox + 170, oy + CH - 150, 30, 100);
    } else {
      // Shelf with books.
      ctx.fillRect(ox + 150, oy + 120, 90, CH - 120);
      for (let y = oy + 130; y < oy + CH - 20; y += 40) {
        for (let x = ox + 155; x < ox + 235; x += 8 + rand() * 6) {
          ctx.fillStyle = `hsl(${rand() * 360},35%,${18 + rand() * 20}%)`;
          ctx.fillRect(x, y + rand() * 8, 6, 30);
        }
        ctx.fillStyle = 'rgba(12,9,7,0.92)';
      }
    }
    // A floor lamp with its shade glowing.
    if (!tv) {
      const lx = ox + 40 + rand() * 160;
      ctx.fillStyle = 'rgba(12,9,7,0.9)';
      ctx.fillRect(lx, oy + 170, 5, CH - 170);
      ctx.fillStyle = '#ffd890';
      ctx.beginPath();
      ctx.moveTo(lx - 22, oy + 200);
      ctx.lineTo(lx + 27, oy + 200);
      ctx.lineTo(lx + 16, oy + 160);
      ctx.lineTo(lx - 11, oy + 160);
      ctx.fill();
    } else {
      // TV flicker: cold blue cast over the room.
      ctx.fillStyle = 'rgba(70,110,200,0.45)';
      ctx.fillRect(ox, oy, CW, CH);
      ctx.fillStyle = '#9cc4ff';
      ctx.fillRect(ox + 90, oy + CH - 170, 80, 60);
    }
    // A person's silhouette in two rooms.
    if (i === 1 || i === 5) {
      ctx.fillStyle = 'rgba(8,6,5,0.95)';
      const px = ox + 60 + rand() * 120;
      ctx.beginPath();
      ctx.arc(px, oy + 175, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(px - 32, oy + 195, 64, 200);
    }
    // Curtains or blinds frame the view.
    if (rand() < 0.6) {
      const cg = ctx.createLinearGradient(ox, 0, ox + 60, 0);
      const hue = rand() * 360;
      cg.addColorStop(0, `hsla(${hue},40%,22%,0.95)`);
      cg.addColorStop(1, `hsla(${hue},40%,30%,0.75)`);
      ctx.fillStyle = cg;
      for (let k = 0; k < 6; k++) ctx.fillRect(ox + k * 9, oy, 7, CH);
      for (let k = 0; k < 6; k++) ctx.fillRect(ox + CW - 54 + k * 9, oy, 7, CH);
    } else {
      ctx.fillStyle = 'rgba(30,24,16,0.85)';
      const drop = CH * (0.15 + rand() * 0.35);
      for (let y = 0; y < drop; y += 9) ctx.fillRect(ox, oy + y, CW, 6);
    }
  }
  noise(ctx, CW * 4, CH * 2, 10, rand);
  const t = toTexture(c, false);
  cache.set(key, t);
  return t;
}

/** Soft vertical streak for rain: bright head fading up into a tail. Grey, for alpha use. */
export function streakTexture(): THREE.Texture {
  const [c, ctx] = canvas(16, 128);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 128);
  const img = ctx.getImageData(0, 0, 16, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 16; x++) {
    const i = (y * 16 + x) * 4;
    const fall = Math.max(0, 1 - Math.abs(x - 7.5) / 7.5);
    img.data[i + 3] = img.data[i + 3]! * fall * fall;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, false, false);
}

/** A thin bright ring for splashes and puddle ripples. */
export function ringTexture(): THREE.Texture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 40, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTexture(c, false, false);
}

/** A soft round spot, used for the splash crown droplets and light reflections. */
export function softDotTexture(): THREE.Texture {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(c, false, false);
}

/** Reflection streak of a light on wet asphalt: tall, soft, brightest at the near end. */
export function reflectionTexture(): THREE.Texture {
  const [c, ctx] = canvas(64, 256);
  const img = ctx.createImageData(64, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
    const u = (x - 31.5) / 31.5;
    const v = y / 255;
    const across = Math.exp(-u * u * 6);
    const along = Math.pow(1 - v, 1.6) * (0.85 + 0.15 * Math.sin(v * 60 + x * 0.3));
    const a = across * along * 255;
    const i = (y * 64 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, false, false);
}

/** Irregular puddle shapes: an alpha mask, white where water stands. */
export function puddleTexture(seed: number): THREE.Texture {
  const [c, ctx] = canvas(256, 256);
  const rand = mulberry32(seed);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14; i++) {
    const x = 128 + (rand() - 0.5) * 120;
    const y = 128 + (rand() - 0.5) * 120;
    const r = 25 + rand() * 45;
    const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.5), rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c, false, false);
}

/** Newspaper and flyer sheets for litter: an atlas of 4 sheets. */
export function litterAtlas(): THREE.Texture {
  const [c, ctx] = canvas(512, 128);
  const rand = mulberry32(77);
  for (let i = 0; i < 4; i++) {
    const ox = i * 128;
    ctx.fillStyle = i === 3 ? '#c9b46a' : '#b8b2a2';
    ctx.fillRect(ox + 4, 4, 120, 120);
    ctx.fillStyle = '#2a2824';
    ctx.fillRect(ox + 10, 10, 108, 14);
    for (let y = 30; y < 118; y += 6) {
      for (let x = ox + 10; x < ox + 116; x += 36) ctx.fillRect(x, y, 30 * (0.6 + rand() * 0.4), 2);
    }
    if (i === 1) {
      ctx.fillStyle = '#504a40';
      ctx.fillRect(ox + 12, 34, 50, 40);
    }
    // Wet patches darken the paper.
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = 'rgba(40,36,30,0.35)';
      ctx.beginPath();
      ctx.arc(ox + rand() * 128, rand() * 128, 10 + rand() * 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  noise(ctx, 512, 128, 18, rand);
  return toTexture(c, false);
}

/** Paste-up posters for walls: an atlas of 4, all invented bands and notices. */
export function posterAtlas(): THREE.Texture {
  const [c, ctx] = canvas(1024, 384);
  const rand = mulberry32(512);
  const posters = [
    { bg: '#c8462a', fg: '#f2e6c8', a: 'THE NIGHTJARS', b: 'LIVE · PIER 9 · FRI' },
    { bg: '#1e2a3a', fg: '#e8c14a', a: 'VOTE KESSLER', b: 'WARD 4 · NOV 8' },
    { bg: '#e4dccb', fg: '#1a1a1a', a: 'MISSING', b: 'GREY TABBY · "MOTOR"' },
    { bg: '#2f5a3a', fg: '#f0f0e0', a: 'CALDER POWER', b: 'WE KEEP THE LIGHTS ON' },
  ];
  posters.forEach((p, i) => {
    const ox = i * 256;
    ctx.fillStyle = p.bg;
    ctx.fillRect(ox + 6, 6, 244, 372);
    ctx.fillStyle = p.fg;
    ctx.font = 'bold 34px Impact, "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.a, ox + 128, 70, 230);
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(p.b, ox + 128, 340, 230);
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(ox + 128, 200, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Torn, peeling corners and rain stains.
    ctx.fillStyle = 'rgba(0,0,0,0.0)';
    ctx.clearRect(ox + 6 + rand() * 200, 6, 40, 20 + rand() * 30);
    for (let k = 0; k < 6; k++) {
      const x = ox + 10 + rand() * 236;
      const g = ctx.createLinearGradient(0, 6, 0, 378);
      g.addColorStop(0, 'rgba(20,16,12,0.35)');
      g.addColorStop(1, 'rgba(20,16,12,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 6, 3 + rand() * 6, 372);
    }
  });
  noise(ctx, 1024, 384, 16, rand);
  return toTexture(c, false);
}

/** Cast-iron manhole cover. */
export function manholeTexture(): THREE.Texture {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#1c1b1a';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#3a3836';
  ctx.lineWidth = 6;
  for (let r = 30; r < 120; r += 18) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#4a4744';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PORT CALDER', 128, 120);
  ctx.fillText('SEWER', 128, 148);
  noise(ctx, 256, 256, 30, mulberry32(4));
  return toTexture(c, false);
}

/**
 * Night sky as an equirectangular panorama: overcast cloud lit orange from below by the city,
 * a darker zenith, and a band of distant lit skyline. Used for the background and reflections.
 */
export function skyTexture(): THREE.Texture {
  const [c, ctx] = canvas(2048, 1024);
  const rand = mulberry32(31);
  const g = ctx.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, '#0a0e18');
  g.addColorStop(0.35, '#1a2030');
  g.addColorStop(0.47, '#4a3a38');
  g.addColorStop(0.5, '#5a4232');
  g.addColorStop(0.52, '#1a1512');
  g.addColorStop(1, '#0c0b0a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 1024);
  // Cloud masses, lit underneath.
  for (let i = 0; i < 260; i++) {
    const x = rand() * 2048;
    const y = 120 + rand() * 360;
    const r = 40 + rand() * 160;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = y / 500;
    cg.addColorStop(0, `rgba(${60 + warm * 60},${55 + warm * 30},${70 - warm * 20},0.16)`);
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.8, r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant skyline with scattered lit windows.
  let x = 0;
  while (x < 2048) {
    const w = 20 + rand() * 60;
    const h = 20 + rand() * 70;
    ctx.fillStyle = '#0e0d0e';
    ctx.fillRect(x, 512 - h, w, h + 6);
    for (let k = 0; k < (w * h) / 90; k++) {
      ctx.fillStyle = rand() < 0.8 ? 'rgba(255,190,110,0.8)' : 'rgba(170,200,255,0.8)';
      ctx.fillRect(x + rand() * w, 512 - rand() * h, 2, 2);
    }
    x += w + rand() * 6;
  }
  // Ground below the horizon reflects a little sodium light.
  const t = toTexture(c, false);
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/**
 * Overcast winter day: low grey cloud, brighter toward the horizon, with the far city in haze.
 * Same layout as the night sky so the two can be blended.
 */
export function daySkyTexture(): THREE.Texture {
  const [c, ctx] = canvas(2048, 1024);
  const rand = mulberry32(57);
  const g = ctx.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, '#5d6670');
  g.addColorStop(0.3, '#8a929a');
  g.addColorStop(0.48, '#b4b8b8');
  g.addColorStop(0.5, '#a6a8a4');
  g.addColorStop(0.53, '#4a4c4c');
  g.addColorStop(1, '#2c2d2c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 1024);
  for (let i = 0; i < 320; i++) {
    const x = rand() * 2048;
    const y = 60 + rand() * 420;
    const r = 40 + rand() * 180;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.5;
    cg.addColorStop(0, dark ? 'rgba(60,66,74,0.16)' : 'rgba(210,214,216,0.14)');
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 2, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  let x = 0;
  while (x < 2048) {
    const w = 20 + rand() * 60;
    const h = 20 + rand() * 70;
    ctx.fillStyle = `rgba(92,98,104,${0.55 + rand() * 0.3})`;
    ctx.fillRect(x, 512 - h, w, h + 6);
    x += w + rand() * 6;
  }
  const t = toTexture(c, false);
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** Neon or painted sign text on a transparent canvas. */
export function signTexture(text: string, color: string): { tex: THREE.Texture; aspect: number } {
  const [c, ctx] = canvas(1024, 192);
  ctx.font = 'bold 120px "Arial Narrow", Impact, sans-serif';
  const w = Math.min(1000, ctx.measureText(text).width + 60);
  c.width = Math.ceil(w);
  ctx.font = 'bold 120px "Arial Narrow", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.fillText(text, c.width / 2, 100, c.width - 40);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(text, c.width / 2, 100, c.width - 40);
  const tex = toTexture(c, false);
  return { tex, aspect: c.width / c.height };
}

/** Stencilled text, e.g. on the van. */
export function stencilTexture(text: string, fg: string, bg: string): THREE.Texture {
  const [c, ctx] = canvas(512, 128);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = fg;
  ctx.font = 'bold 64px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66, 480);
  noise(ctx, 512, 128, 10, mulberry32(9));
  return toTexture(c, false);
}

export type FabricKind = 'denim' | 'canvas' | 'knit' | 'leather' | 'wool';

/**
 * Cloth detail for character clothing: a light grey map that the material's colour multiplies
 * (weave, wear, seams and soft folds) and a matching normal map. Cached per kind.
 */
export function fabricTextures(kind: FabricKind): { map: THREE.Texture; normal: THREE.Texture } {
  const key = `fabric:${kind}`;
  if (cache.has(key)) return { map: cache.get(key)!, normal: cache.get(key + ':n')! };
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const [hc, hctx] = canvas(S, S);
  const rand = mulberry32(kind.length * 97 + 5);
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  const himg = hctx.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0;
      let h = 0;
      switch (kind) {
        case 'denim': {
          // Diagonal twill.
          const t = ((x + y) % 4) < 2 ? 1 : -1;
          v = t * 10 + (rand() - 0.5) * 18;
          h = t * 30;
          break;
        }
        case 'canvas': {
          const t = (x % 3 === 0 ? -1 : 0) + (y % 3 === 0 ? -1 : 0);
          v = t * 7 + (rand() - 0.5) * 14;
          h = t * 26;
          break;
        }
        case 'knit': {
          // Rows of V-shaped stitches.
          const sx = x % 6;
          const row = Math.floor(y / 5);
          const t = Math.abs(sx - 3) - ((y % 5) * 0.6 + (row % 2));
          v = -Math.abs(t) * 5 + (rand() - 0.5) * 12;
          h = -Math.abs(t) * 18;
          break;
        }
        case 'leather': {
          v = (rand() - 0.5) * 10;
          h = (rand() - 0.5) * 30;
          break;
        }
        case 'wool': {
          v = (rand() - 0.5) * 26;
          h = (rand() - 0.5) * 40;
          break;
        }
      }
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, 216 + v));
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = Math.max(0, Math.min(255, 128 + h));
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  if (kind === 'leather') {
    // Leather grain: blotchy crinkles.
    for (let i = 0; i < 900; i++) {
      const x = rand() * S;
      const y = rand() * S;
      hctx.strokeStyle = `rgba(0,0,0,${0.15 + rand() * 0.2})`;
      hctx.lineWidth = 1;
      hctx.beginPath();
      hctx.moveTo(x, y);
      hctx.lineTo(x + (rand() - 0.5) * 8, y + (rand() - 0.5) * 8);
      hctx.stroke();
    }
  }
  // Soft folds and creases: long shallow grooves with a lighter ridge beside each.
  for (let i = 0; i < 14; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const a = (rand() - 0.5) * 1.2 + (i % 2 ? Math.PI / 2 : 0);
    const len = 40 + rand() * 90;
    const w = 3 + rand() * 6;
    for (let r = 0; r < 3; r++) {
      for (const [cx, col] of [
        [hctx, r === 0 ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.12)'],
        [ctx, r === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.04)'],
      ] as const) {
        cx.strokeStyle = col;
        cx.lineWidth = w * (1 + r);
        cx.lineCap = 'round';
        cx.beginPath();
        cx.moveTo(x, y);
        cx.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (rand() - 0.5) * 20, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
        cx.stroke();
      }
    }
    hctx.strokeStyle = 'rgba(255,255,255,0.18)';
    hctx.lineWidth = w;
    hctx.beginPath();
    hctx.moveTo(x + w, y);
    hctx.lineTo(x + w + Math.cos(a) * len, y + Math.sin(a) * len);
    hctx.stroke();
  }
  // Wear on raised spots.
  for (let i = 0; i < 40; i++) {
    const g = ctx.createRadialGradient(rand() * S, rand() * S, 0, rand() * S, rand() * S, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  const map = toTexture(c, true, true);
  const normal = normalMapFrom(hc, kind === 'knit' ? 2.5 : 1.6);
  map.repeat.set(3, 3);
  normal.repeat.set(3, 3);
  cache.set(key, map);
  cache.set(key + ':n', normal);
  return { map, normal };
}

/**
 * Face and skin colour for a head mapped with sphere UVs (front of the face at u = 0.25):
 * pores, warmer cheeks, nose and ears, shadowed eye sockets, lip colour and optional stubble.
 */
export function skinTexture(skin: string, stubble: boolean): THREE.Texture {
  const key = `skin:${skin}:${stubble}`;
  if (cache.has(key)) return cache.get(key)!;
  const W = 512;
  const H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = mulberry32(skin.length * 13 + (stubble ? 7 : 3));
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, W, H);
  const blob = (u: number, v: number, rx: number, ry: number, color: string) => {
    for (const du of [-1, 0, 1]) {
      const g = ctx.createRadialGradient((u + du) * W, v * H, 0, (u + du) * W, v * H, rx * W);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate((u + du) * W, v * H);
      ctx.scale(1, (ry * H) / (rx * W));
      ctx.translate(-(u + du) * W, -v * H);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  };
  // Cheeks and nose a touch warmer; eye sockets and under the jaw darker.
  blob(0.18, 0.53, 0.05, 0.08, 'rgba(170,60,50,0.16)');
  blob(0.32, 0.53, 0.05, 0.08, 'rgba(170,60,50,0.16)');
  blob(0.25, 0.52, 0.03, 0.06, 'rgba(160,60,50,0.14)');
  blob(0.21, 0.46, 0.03, 0.04, 'rgba(30,15,15,0.14)');
  blob(0.29, 0.46, 0.03, 0.04, 'rgba(30,15,15,0.14)');
  blob(0.25, 0.63, 0.035, 0.025, 'rgba(120,40,40,0.35)');
  blob(0.25, 0.92, 0.3, 0.1, 'rgba(0,0,0,0.25)');
  // Ears.
  blob(0.0, 0.52, 0.04, 0.08, 'rgba(160,60,50,0.18)');
  blob(0.5, 0.52, 0.04, 0.08, 'rgba(160,60,50,0.18)');
  if (stubble) {
    for (let i = 0; i < 5000; i++) {
      const u = 0.25 + (rand() - 0.5) * 0.36;
      const v = 0.62 + rand() * 0.28;
      // Only along the jaw, chin and upper lip, not the cheeks.
      const cheek = v < 0.7 && Math.abs(u - 0.25) > 0.06 && Math.abs(u - 0.25) < 0.14;
      if (cheek && rand() < 0.8) continue;
      ctx.fillStyle = `rgba(20,14,10,${0.12 + rand() * 0.2})`;
      ctx.fillRect(u * W, v * H, 1, 1);
    }
  }
  // Pores and blotches.
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 10;
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n));
  }
  ctx.putImageData(img, 0, 0);
  const t = toTexture(c, false, true);
  t.wrapS = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

/** Hair: fine strands running from the crown (sphere UV v), lighter and darker locks. */
export function hairTextures(): { map: THREE.Texture; normal: THREE.Texture } {
  const key = 'hair';
  if (cache.has(key)) return { map: cache.get(key)!, normal: cache.get(key + ':n')! };
  const W = 512;
  const H = 256;
  const [c, ctx] = canvas(W, H);
  const [hc, hctx] = canvas(W, H);
  const rand = mulberry32(404);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 3500; i++) {
    const x = rand() * W;
    const y = rand() * H * 0.9;
    const len = 20 + rand() * 60;
    const bend = (rand() - 0.5) * 14;
    const shade = rand();
    ctx.strokeStyle = shade < 0.5 ? `rgba(0,0,0,${0.15 + rand() * 0.25})` : `rgba(255,255,255,${0.08 + rand() * 0.15})`;
    hctx.strokeStyle = shade < 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';
    for (const cx of [ctx, hctx]) {
      cx.lineWidth = 1;
      cx.beginPath();
      cx.moveTo(x, y);
      cx.quadraticCurveTo(x + bend, y + len / 2, x + bend * 0.5, y + len);
      cx.stroke();
    }
  }
  const map = toTexture(c, true, true);
  const normal = normalMapFrom(hc, 2);
  cache.set(key, map);
  cache.set(key + ':n', normal);
  return { map, normal };
}
