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
};

/** Draws masonry on an area of a canvas. Scale is pixels per metre. */
function drawMasonry(ctx: CanvasRenderingContext2D, style: string, x: number, y: number, w: number, h: number, ppm: number, rand: () => number): void {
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
  const t = toTexture(c);
  cache.set(key, t);
  return t;
}

/** Asphalt tile covering 8 x 8 metres, with cracks and patches. */
export function asphaltTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const [c, ctx] = canvas(1024, 1024);
  const [rc, rctx] = canvas(512, 512);
  const rand = mulberry32(42);
  ctx.fillStyle = '#26272a';
  ctx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '18,18,20' : '44,44,46'},${0.25 + rand() * 0.3})`;
    const w = 60 + rand() * 220;
    ctx.fillRect(rand() * 1024, rand() * 1024, w, w * (0.4 + rand()));
  }
  ctx.strokeStyle = 'rgba(8,8,9,0.8)';
  for (let i = 0; i < 26; i++) {
    ctx.lineWidth = 1 + rand() * 2;
    ctx.beginPath();
    let x = rand() * 1024;
    let y = rand() * 1024;
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rand() - 0.5) * 70;
      y += (rand() - 0.5) * 70;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  noise(ctx, 1024, 1024, 26, rand);
  // Roughness: puddles are smooth (dark), dry asphalt rough (light).
  rctx.fillStyle = '#b8b8b8';
  rctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 22; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 20 + rand() * 60;
    const g = rctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(20,20,20,1)');
    g.addColorStop(1, 'rgba(20,20,20,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.ellipse(x, y, r, r * (0.5 + rand() * 0.5), rand() * 3, 0, Math.PI * 2);
    rctx.fill();
  }
  noise(rctx, 512, 512, 30, rand);
  return { map: toTexture(c), rough: toTexture(rc, true, false) };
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
  return toTexture(c);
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
}

/** A street facade: masonry, rows of windows, and an emissive map of the few lit windows. */
export function facadeTextures(o: FacadeOptions): { map: THREE.Texture; emissive: THREE.Texture; ppm: number } {
  const ppm = Math.min(24, 1024 / o.width, 512 / o.height);
  const W = Math.ceil(o.width * ppm);
  const H = Math.ceil(o.height * ppm);
  const [c, ctx] = canvas(W, H);
  const [ec, ectx] = canvas(W, H);
  const rand = mulberry32(o.seed);
  drawMasonry(ctx, o.style, 0, 0, W, H, ppm, rand);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);

  const floorH = 3.2;
  const winW = 1.1;
  const winH = 1.7;
  const bays = Math.max(1, Math.floor(o.width / 3));
  const bayW = o.width / bays;
  // Cornice.
  ctx.fillStyle = 'rgba(20,18,16,0.85)';
  ctx.fillRect(0, 0, W, 0.35 * ppm);
  for (let f = 0; ; f++) {
    const y0 = o.shopfront + 0.9 + f * floorH;
    if (y0 + winH > o.height - 0.6) break;
    for (let b = 0; b < bays; b++) {
      const x = (b + 0.5) * bayW - winW / 2;
      const px = x * ppm;
      const py = (o.height - y0 - winH) * ppm;
      // Sill and lintel.
      ctx.fillStyle = 'rgba(160,150,135,0.5)';
      ctx.fillRect(px - 2, py - 3, winW * ppm + 4, 3);
      ctx.fillRect(px - 2, py + winH * ppm, winW * ppm + 4, 4);
      const lit = rand() < o.lit;
      const blind = rand();
      ctx.fillStyle = lit ? '#3a3020' : '#0c0e12';
      ctx.fillRect(px, py, winW * ppm, winH * ppm);
      if (!lit) {
        // Faint reflection on dark glass.
        const g = ctx.createLinearGradient(px, py, px + winW * ppm, py + winH * ppm);
        g.addColorStop(0, 'rgba(90,110,140,0.25)');
        g.addColorStop(0.5, 'rgba(20,24,30,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px, py, winW * ppm, winH * ppm);
      }
      if (lit) {
        const tv = rand() < 0.3;
        ectx.fillStyle = tv ? '#4a6a9a' : blind < 0.5 ? '#c8913c' : '#e0b060';
        ectx.fillRect(px, py, winW * ppm, winH * ppm);
        if (blind < 0.6) {
          ectx.fillStyle = 'rgba(0,0,0,0.55)';
          ectx.fillRect(px, py, winW * ppm, winH * ppm * (0.2 + blind * 0.6));
        }
      }
      // Frame cross.
      ctx.fillStyle = '#1b1a18';
      ctx.fillRect(px + (winW * ppm) / 2 - 1, py, 2, winH * ppm);
      ctx.fillRect(px, py + (winH * ppm) / 2 - 1, winW * ppm, 2);
      ectx.fillStyle = '#000';
      ectx.fillRect(px + (winW * ppm) / 2 - 1, py, 2, winH * ppm);
      ectx.fillRect(px, py + (winH * ppm) / 2 - 1, winW * ppm, 2);
    }
  }
  if (o.shopfront > 0) {
    const sy = (o.height - o.shopfront) * ppm;
    ctx.fillStyle = '#16140f';
    ctx.fillRect(0, sy, W, o.shopfront * ppm);
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(ppm * 0.4, sy + ppm * 0.6, W - ppm * 0.8, (o.shopfront - 1.1) * ppm);
    // Roller shutters on most shops: the block is closed.
    ctx.fillStyle = '#3d3f42';
    for (let x = ppm * 0.4; x < W - ppm * 0.8; x += ppm * 4.2) {
      ctx.fillRect(x, sy + ppm * 0.6, ppm * 3.8, (o.shopfront - 1.1) * ppm * (0.55 + rand() * 0.45));
      ctx.fillStyle = '#34363a';
      for (let y = sy + ppm * 0.6; y < sy + (o.shopfront - 0.6) * ppm; y += 4) ctx.fillRect(x, y, ppm * 3.8, 1);
      ctx.fillStyle = '#3d3f42';
    }
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, sy, W, ppm * 0.5);
  }
  noise(ctx, W, H, 12, rand);
  // Grime streaks.
  for (let i = 0; i < 18; i++) {
    const x = rand() * W;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rand() * 6, H * rand());
  }
  const map = toTexture(c, false);
  const emissive = toTexture(ec, false);
  return { map, emissive, ppm };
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
