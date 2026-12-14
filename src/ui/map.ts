import { AVENUES, STREETS, type BlockBox } from '../content/district';
import { SHOPS } from '../content/items';
import { METRO, UNDERGROUND_Y } from '../content/metro';
import type { GameWorld } from '../sim/world';

/**
 * The street map: drawn once to an offscreen canvas, north up, then cut and scaled for the
 * minimap and the full map. Screen right is -X because that is how the street reads from above
 * with +Z (north) at the top.
 */
const PX = 2;

export interface MapPoint {
  x: number;
  z: number;
}

export interface MapPin extends MapPoint {
  label: string;
  kind: 'shop' | 'metro' | 'objective' | 'job' | 'offer';
}

export interface MapView {
  player: MapPoint;
  /** Player facing, radians, 0 = +Z. */
  yaw: number;
  objective: MapPoint | null;
  /** Enemies who are hunting the player, shown so a fight can be read on the minimap. */
  threats: MapPoint[];
  /** Where side jobs under way point, and people offering a job. */
  jobs: MapPoint[];
  offers: MapPoint[];
  /** Road route to follow, from the player on. */
  route: MapPoint[] | null;
  waypoint: MapPoint | null;
  /** Where the police are searching, while they have lost sight of the player. */
  search: { x: number; z: number; r: number } | null;
}

export class StreetMap {
  readonly base: HTMLCanvasElement;
  readonly pins: MapPin[];
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;

  constructor(world: GameWorld, cores: BlockBox[]) {
    const b = world.level.bounds;
    this.x0 = b.x0;
    this.x1 = b.x1;
    this.z0 = b.z0;
    this.z1 = b.z1;
    this.pins = [
      ...world.level.stores.map((s) => ({ x: s.pos.x, z: s.pos.z, label: SHOPS[s.shop]?.name ?? s.shop, kind: 'shop' as const })),
      ...world.level.zones
        .filter((z) => z.id === 'metro-plaza' || z.id === 'metro-plaza-h')
        .map((z) => ({
          x: (z.x0 + z.x1) / 2,
          z: (z.z0 + z.z1) / 2,
          label: z.id === 'metro-plaza' ? 'Mercer St station' : 'Halvorsen station',
          kind: 'metro' as const,
        })),
    ];
    this.base = document.createElement('canvas');
    this.base.width = Math.ceil((b.x1 - b.x0) * PX);
    this.base.height = Math.ceil((b.z1 - b.z0) * PX);
    const ctx = this.base.getContext('2d')!;
    // Asphalt.
    ctx.fillStyle = '#1c1e22';
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    const rect = (r: { x0: number; x1: number; z0: number; z1: number }, fill: string) => {
      const a = this.toBase(r.x1, r.z1);
      ctx.fillStyle = fill;
      ctx.fillRect(a.u, a.v, (r.x1 - r.x0) * PX, (r.z1 - r.z0) * PX);
    };
    for (const r of world.ground.rects) rect(r, '#3a3a3c');
    for (const c of cores) rect(c, '#2a2826');
    for (const bd of world.level.buildings) {
      // Taller buildings a little lighter, so blocks read at a glance.
      const t = Math.min(1, bd.h / 30);
      rect(bd, shade('#4a443c', '#6a6156', t));
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1;
    for (const bd of world.level.buildings) {
      const a = this.toBase(bd.x1, bd.z1);
      ctx.strokeRect(a.u + 0.5, a.v + 0.5, (bd.x1 - bd.x0) * PX - 1, (bd.z1 - bd.z0) * PX - 1);
    }
    // The metro runs under the streets: shown as a dashed line between its stations, not its walls.
    for (const w of world.level.walls) if (w.y0 >= UNDERGROUND_Y) rect(w, '#7a3a2a');
    const a = this.toBase(METRO.tracks[0] + 3.5, METRO.trackZ[0]);
    const b2 = this.toBase(METRO.tracks[0] + 3.5, METRO.trackZ[1]);
    ctx.strokeStyle = 'rgba(143,182,216,0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(a.u, a.v);
    ctx.lineTo(b2.u, b2.v);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private full: { ox: number; oy: number; s: number; vx1: number; vz1: number } | null = null;

  /** World point under a pixel of the full map as last drawn, in canvas pixels. */
  fromFull(px: number, py: number): MapPoint | null {
    const f = this.full;
    if (!f) return null;
    const x = f.vx1 - (px - f.ox) / f.s;
    const z = f.vz1 - (py - f.oy) / f.s;
    return x < this.x0 || x > this.x1 || z < this.z0 || z > this.z1 ? null : { x, z };
  }

  /** Pixel on the base canvas for a world point. */
  toBase(x: number, z: number): { u: number; v: number } {
    return { u: (this.x1 - x) * PX, v: (this.z1 - z) * PX };
  }

  /** Round minimap centred on the player, north up, `radius` metres across the half-width. */
  drawMini(ctx: CanvasRenderingContext2D, v: MapView, radius: number): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const r = Math.min(W, H) / 2;
    const s = r / radius;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, W, H);
    const c = this.toBase(v.player.x, v.player.z);
    const k = s / PX;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, W / 2 - c.u * k, H / 2 - c.v * k, this.base.width * k, this.base.height * k);
    const at = (p: MapPoint) => ({ x: W / 2 - (p.x - v.player.x) * s, y: H / 2 - (p.z - v.player.z) * s });
    // Street names that cross the view.
    ctx.font = `600 ${Math.round(9 * (W / 180))}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(233,228,218,0.55)';
    for (const st of STREETS) {
      if (Math.abs(st.z - v.player.z) > radius) continue;
      const p = at({ x: v.player.x, z: st.z });
      ctx.fillText(st.name.toUpperCase(), W / 2, p.y);
    }
    for (const av of AVENUES) {
      if (Math.abs(av.x - v.player.x) > radius) continue;
      const p = at({ x: av.x, z: v.player.z });
      ctx.save();
      ctx.translate(p.x, H / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(av.name.toUpperCase(), 0, 0);
      ctx.restore();
    }
    drawOverlay(ctx, v, at, s, 1);
    for (const pin of this.pins) {
      const p = at(pin);
      if (Math.hypot(p.x - W / 2, p.y - H / 2) > r - 6) continue;
      drawPin(ctx, p.x, p.y, pin.kind, 1);
    }
    for (const [list, kind] of [[v.offers, 'offer'], [v.jobs, 'job']] as const) {
      for (const j of list) {
        const p = at(j);
        if (Math.hypot(p.x - W / 2, p.y - H / 2) > r - 8) continue;
        drawPin(ctx, p.x, p.y, kind, 1);
      }
    }
    for (const t of v.threats) {
      const p = at(t);
      if (Math.hypot(p.x - W / 2, p.y - H / 2) > r - 4) continue;
      ctx.fillStyle = '#d8483a';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (v.objective) {
      let p = at(v.objective);
      const dx = p.x - W / 2;
      const dy = p.y - H / 2;
      const d = Math.hypot(dx, dy);
      // Off the minimap: pin it to the rim in its direction.
      if (d > r - 9) p = { x: W / 2 + (dx / d) * (r - 9), y: H / 2 + (dy / d) * (r - 9) };
      drawPin(ctx, p.x, p.y, 'objective', 1);
    }
    if (v.waypoint) {
      let p = at(v.waypoint);
      const dx = p.x - W / 2;
      const dy = p.y - H / 2;
      const d = Math.hypot(dx, dy);
      if (d > r - 14) p = { x: W / 2 + (dx / d) * (r - 14), y: H / 2 + (dy / d) * (r - 14) + 6 };
      drawWaypoint(ctx, p.x, p.y, 1);
    }
    drawPlayer(ctx, W / 2, H / 2, v.yaw, 1);
    ctx.restore();
    ctx.strokeStyle = 'rgba(242,178,92,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f2b25c';
    ctx.font = `700 ${Math.round(10 * (W / 180))}px ui-monospace, Menlo, monospace`;
    ctx.fillText('N', W / 2, 9 * (W / 180));
  }

  /** The whole district, fitted to the canvas, with every street named and every place pinned. */
  drawFull(ctx: CanvasRenderingContext2D, v: MapView): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const pad = 40 * (W / 1200);
    // Fit the streets you can walk, not the empty margin the level bounds keep around them.
    const margin = 46;
    const vx0 = Math.max(this.x0, Math.min(...AVENUES.map((a) => a.x)) - margin);
    const vx1 = Math.min(this.x1, Math.max(...AVENUES.map((a) => a.x)) + margin);
    const vz0 = Math.max(this.z0, Math.min(...STREETS.map((st) => st.z)) - margin);
    const vz1 = Math.min(this.z1, Math.max(...STREETS.map((st) => st.z)) + margin);
    const s = Math.min((W - pad * 2) / (vx1 - vx0), (H - pad * 2) / (vz1 - vz0));
    const ox = (W - (vx1 - vx0) * s) / 2;
    const oy = (H - (vz1 - vz0) * s) / 2;
    const at = (p: MapPoint) => ({ x: ox + (vx1 - p.x) * s, y: oy + (vz1 - p.z) * s });
    this.full = { ox, oy, s, vx1, vz1 };
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, (this.x1 - vx1) * PX, (this.z1 - vz1) * PX, (vx1 - vx0) * PX, (vz1 - vz0) * PX, ox, oy, (vx1 - vx0) * s, (vz1 - vz0) * s);
    const u = W / 1200;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(13 * u)}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = 'rgba(233,228,218,0.8)';
    for (const st of STREETS) {
      const a = at({ x: (vx0 + vx1) / 2 + 150, z: st.z });
      const b = at({ x: (vx0 + vx1) / 2 - 150, z: st.z });
      ctx.fillText(st.name.toUpperCase(), a.x, a.y);
      ctx.fillText(st.name.toUpperCase(), b.x, b.y);
    }
    for (const av of AVENUES) {
      for (const zz of [-64, 64]) {
        const p = at({ x: av.x, z: zz });
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(av.name.toUpperCase(), 0, 0);
        ctx.restore();
      }
    }
    drawOverlay(ctx, v, at, s, 1.6 * u);
    if (v.waypoint) {
      const p = at(v.waypoint);
      drawWaypoint(ctx, p.x, p.y, 1.6 * u);
    }
    ctx.font = `500 ${Math.round(12 * u)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'left';
    for (const pin of this.pins) {
      const p = at(pin);
      drawPin(ctx, p.x, p.y, pin.kind, 1.4 * u * 1.4);
      ctx.fillStyle = pin.kind === 'metro' ? '#8fb6d8' : '#e9e4da';
      ctx.fillText(pin.label, p.x + 10 * u, p.y);
    }
    for (const o of v.offers) {
      const p = at(o);
      drawPin(ctx, p.x, p.y, 'offer', 1.9 * u);
    }
    for (const j of v.jobs) {
      const p = at(j);
      drawPin(ctx, p.x, p.y, 'job', 1.9 * u);
    }
    for (const t of v.threats) {
      const p = at(t);
      ctx.fillStyle = '#d8483a';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    if (v.objective) {
      const p = at(v.objective);
      drawPin(ctx, p.x, p.y, 'objective', 2 * u);
    }
    const p = at(v.player);
    drawPlayer(ctx, p.x, p.y, v.yaw, 1.6 * u);
  }
}

/** The GPS line and the police search circle, under the pins. */
function drawOverlay(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  at: (p: MapPoint) => { x: number; y: number },
  s: number,
  k: number,
): void {
  if (v.search) {
    const c = at(v.search);
    ctx.fillStyle = 'rgba(80,120,230,0.16)';
    ctx.strokeStyle = 'rgba(120,160,255,0.7)';
    ctx.lineWidth = 1.5 * k;
    ctx.setLineDash([5 * k, 4 * k]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, v.search.r * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (v.route && v.route.length > 1) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [w, col] of [[7, 'rgba(0,0,0,0.55)'], [4, '#c08ae8']] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = w * k;
      ctx.beginPath();
      const first = at(v.player);
      ctx.moveTo(first.x, first.y);
      for (const p of v.route) {
        const q = at(p);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
    }
  }
}

function drawWaypoint(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
  ctx.fillStyle = '#c08ae8';
  ctx.strokeStyle = '#1a1420';
  ctx.lineWidth = 1.5 * k;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 6 * k, y - 12 * k);
  ctx.arc(x, y - 13 * k, 6 * k, Math.PI * 0.85, Math.PI * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function shade(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (sh: number) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, kind: MapPin['kind'], k: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  if (kind === 'objective') {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#f2b25c';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-5, -5, 10, 10);
    ctx.strokeRect(-5, -5, 10, 10);
  } else if (kind === 'job') {
    // A side job's next step: a hollow diamond, so it never reads as the main objective.
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(-4, -4, 8, 8);
    ctx.strokeStyle = '#7fd0c0';
    ctx.lineWidth = 2;
    ctx.strokeRect(-4, -4, 8, 8);
  } else if (kind === 'offer') {
    ctx.fillStyle = '#7fd0c0';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0d1a18';
    ctx.font = '800 8px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, 0.5);
  } else if (kind === 'metro') {
    ctx.fillStyle = '#2f5d8a';
    ctx.fillRect(-5, -5, 10, 10);
    ctx.fillStyle = '#e9e4da';
    ctx.font = '700 8px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M', 0, 0.5);
  } else {
    ctx.fillStyle = '#c9b48a';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** An arrow pointing where the player faces. Screen right is -X, so a turn to +X turns the arrow left. */
function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, yaw: number, k: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-yaw);
  ctx.scale(k, k);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
