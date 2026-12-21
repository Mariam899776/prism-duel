export const ROWS = 8;
export const COLS = 8;
export const TYPES = 6;
export const COLORS = ['#ff3b6b', '#ffb703', '#2ee6a8', '#4d7cff', '#b06bff', '#22d3ee'];

interface Tile { [key: string]: number; t: number; ox: number; oy: number; s: number; a: number }
interface Tween { obj: Record<string, number>; from: Record<string, number>; to: Record<string, number>; dur: number; el: number; ease: (t: number) => number; done?: () => void }

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EngineHooks {
  onScore: (total: number) => void;
  onCombo: (combo: number) => void;
}

export class PrismEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hooks: EngineHooks;
  private grid: (Tile | null)[][] = [];
  private tweens: Tween[] = [];
  private cell = 44;
  private size = 360;
  private raf = 0;
  private last = 0;
  private busy = false;
  private enabled = false;
  private score = 0;
  private rng: () => number = Math.random;
  private selected: { r: number; c: number } | null = null;
  private drag: { r: number; c: number; x: number; y: number } | null = null;
  private audio: AudioContext | null = null;
  private sound = true;

  constructor(canvas: HTMLCanvasElement, hooks: EngineHooks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    this.ctx = ctx;
    this.hooks = hooks;
    this.resize();
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.loop(0);
  }

  setSound(on: boolean) { this.sound = on; }
  setEnabled(on: boolean) { this.enabled = on; }
  getScore() { return this.score; }

  resize() {
    const wrap = this.canvas.parentElement;
    const availW = wrap ? wrap.clientWidth : 360;
    const availH = typeof window === 'undefined' ? 600 : window.innerHeight * 0.6;
    const px = Math.floor(Math.min(availW, availH, 460));
    this.cell = Math.max(24, Math.floor(px / COLS));
    this.size = this.cell * COLS;
    const dpr = Math.min(2, (typeof window === 'undefined' ? 1 : window.devicePixelRatio) || 1);
    this.canvas.width = Math.floor(this.size * dpr);
    this.canvas.height = Math.floor(this.size * dpr);
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
  }

  start(seed: number) {
    this.rng = mulberry32(seed);
    this.score = 0;
    this.busy = false;
    this.enabled = false;
    this.selected = null;
    this.drag = null;
    this.tweens = [];
    this.grid = this.freshGrid();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c];
        if (!tile) continue;
        tile.oy = -(ROWS - r) * this.cell;
        this.tween(tile, { oy: 0 }, 380 + (ROWS - r) * 22, easeOut);
      }
    }
    if (!this.hasMove()) this.reshuffle();
    this.hooks.onScore(0);
  }

  stop() { this.enabled = false; this.busy = true; }

  /* ---------------- board ---------------- */
  private tile(t: number): Tile { return { t, ox: 0, oy: 0, s: 1, a: 1 }; }

  private freshGrid(): (Tile | null)[][] {
    const g: (Tile | null)[][] = [];
    for (let r = 0; r < ROWS; r++) {
      const row: (Tile | null)[] = [];
      for (let c = 0; c < COLS; c++) {
        let t = 0;
        let guard = 0;
        do {
          t = Math.floor(this.rng() * TYPES);
          guard++;
        } while (
          guard < 60 &&
          ((c >= 2 && row[c - 1]!.t === t && row[c - 2]!.t === t) ||
            (r >= 2 && g[r - 1][c]!.t === t && g[r - 2][c]!.t === t))
        );
        row.push(this.tile(t));
      }
      g.push(row);
    }
    return g;
  }

  private matches(): string[] {
    const found: Record<string, 1> = {};
    for (let r = 0; r < ROWS; r++) {
      let c = 0;
      while (c < COLS) {
        const t = this.grid[r][c] ? this.grid[r][c]!.t : -1;
        let run = 1;
        while (c + run < COLS && this.grid[r][c + run] && this.grid[r][c + run]!.t === t) run++;
        if (t >= 0 && run >= 3) for (let i = 0; i < run; i++) found[`${r},${c + i}`] = 1;
        c += run;
      }
    }
    for (let c = 0; c < COLS; c++) {
      let r = 0;
      while (r < ROWS) {
        const t = this.grid[r][c] ? this.grid[r][c]!.t : -1;
        let run = 1;
        while (r + run < ROWS && this.grid[r + run][c] && this.grid[r + run][c]!.t === t) run++;
        if (t >= 0 && run >= 3) for (let i = 0; i < run; i++) found[`${r + i},${c}`] = 1;
        r += run;
      }
    }
    return Object.keys(found);
  }

  private swap(r1: number, c1: number, r2: number, c2: number) {
    const a = this.grid[r1][c1];
    this.grid[r1][c1] = this.grid[r2][c2];
    this.grid[r2][c2] = a;
  }

  private hasMove(): boolean {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (c + 1 < COLS) {
          this.swap(r, c, r, c + 1);
          const ok = this.matches().length > 0;
          this.swap(r, c, r, c + 1);
          if (ok) return true;
        }
        if (r + 1 < ROWS) {
          this.swap(r, c, r + 1, c);
          const ok = this.matches().length > 0;
          this.swap(r, c, r + 1, c);
          if (ok) return true;
        }
      }
    }
    return false;
  }

  /* ---------------- animation ---------------- */
  private tween(obj: Record<string, number>, to: Record<string, number>, dur: number, ease: (t: number) => number, done?: () => void) {
    const from: Record<string, number> = {};
    for (const k of Object.keys(to)) from[k] = obj[k];
    this.tweens.push({ obj, from, to, dur, el: 0, ease, done });
  }

  private step(dt: number) {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.el += dt;
      const p = Math.min(1, tw.el / tw.dur);
      const e = tw.ease(p);
      for (const k of Object.keys(tw.to)) tw.obj[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
      if (p >= 1) {
        this.tweens.splice(i, 1);
        tw.done?.();
      }
    }
  }

  private wait(ms: number) { return new Promise<void>((res) => setTimeout(res, ms)); }

  private gravity() {
    for (let c = 0; c < COLS; c++) {
      let write = ROWS - 1;
      for (let r = ROWS - 1; r >= 0; r--) {
        const tile = this.grid[r][c];
        if (!tile) continue;
        if (write !== r) {
          this.grid[write][c] = tile;
          this.grid[r][c] = null;
          tile.oy = (r - write) * this.cell;
          this.tween(tile, { oy: 0 }, 190, easeOut);
        }
        write--;
      }
      let spawn = 0;
      for (let r = write; r >= 0; r--) {
        spawn++;
        const tile = this.tile(Math.floor(this.rng() * TYPES));
        tile.oy = -(spawn + 0.6) * this.cell;
        this.grid[r][c] = tile;
        this.tween(tile, { oy: 0 }, 210 + spawn * 18, easeOut);
      }
    }
  }

  private blip(combo: number) {
    if (!this.sound) return;
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.audio = this.audio ?? new Ctor();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const now = this.audio.currentTime;
      const osc = this.audio.createOscillator();
      const gain = this.audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360 * Math.pow(1.11, Math.min(combo, 8)), now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.05, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      osc.connect(gain);
      gain.connect(this.audio.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } catch {
      /* audio is optional */
    }
  }

  private async resolve() {
    this.busy = true;
    let combo = 0;
    for (;;) {
      const found = this.matches();
      if (!found.length) break;
      combo++;
      let gained = 0;
      for (const key of found) gained += 60 + (found.length > 3 ? 25 : 0);
      this.score += gained * combo;
      this.hooks.onScore(this.score);
      if (combo >= 2) this.hooks.onCombo(combo);
      this.blip(combo);
      for (const key of found) {
        const [r, c] = key.split(',').map(Number);
        const tile = this.grid[r][c];
        if (tile) this.tween(tile as unknown as Record<string, number>, { s: 0.1, a: 0 }, 180, easeIn);
      }
      await this.wait(185);
      for (const key of found) {
        const [r, c] = key.split(',').map(Number);
        this.grid[r][c] = null;
      }
      this.gravity();
      await this.wait(215);
    }
    this.busy = false;
    if (!this.hasMove()) this.reshuffle();
  }

  private async reshuffle() {
    this.busy = true;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c];
        if (tile) this.tween(tile as unknown as Record<string, number>, { s: 0.1, a: 0 }, 160, easeIn);
      }
    }
    await this.wait(170);
    let tries = 0;
    do {
      this.grid = this.freshGrid();
      tries++;
    } while (!this.hasMove() && tries < 40);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c]!;
        tile.s = 0.1;
        tile.a = 0;
        this.tween(tile as unknown as Record<string, number>, { s: 1, a: 1 }, 220, easeOut);
      }
    }
    await this.wait(230);
    this.busy = false;
  }

  private async attempt(r1: number, c1: number, r2: number, c2: number) {
    if (!this.enabled || this.busy) return;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    const a = this.grid[r1][c1];
    const b = this.grid[r2][c2];
    if (!a || !b) return;
    this.busy = true;
    this.selected = null;
    const dx = (c2 - c1) * this.cell;
    const dy = (r2 - r1) * this.cell;
    this.grid[r1][c1] = b;
    this.grid[r2][c2] = a;
    a.ox = -dx; a.oy = -dy; b.ox = dx; b.oy = dy;
    this.tween(a as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
    this.tween(b as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
    await this.wait(150);
    if (!this.matches().length) {
      this.grid[r1][c1] = a;
      this.grid[r2][c2] = b;
      a.ox = dx; a.oy = dy; b.ox = -dx; b.oy = -dy;
      this.tween(a as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
      this.tween(b as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
      await this.wait(150);
      this.busy = false;
      return;
    }
    await this.resolve();
  }

  /* ---------------- input ---------------- */
  private cellAt(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (this.size / rect.width);
    const y = (e.clientY - rect.top) * (this.size / rect.height);
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    return { r, c };
  }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled || this.busy) return;
    const p = this.cellAt(e);
    if (!p) return;
    e.preventDefault();
    if (this.selected && Math.abs(this.selected.r - p.r) + Math.abs(this.selected.c - p.c) === 1) {
      void this.attempt(this.selected.r, this.selected.c, p.r, p.c);
      this.selected = null;
      this.drag = null;
      return;
    }
    this.selected = p;
    this.drag = { r: p.r, c: p.c, x: e.clientX, y: e.clientY };
  };

  private onMove = (e: PointerEvent) => {
    if (!this.drag || !this.enabled) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    if (Math.hypot(dx, dy) < this.cell * 0.42) return;
    const dr = Math.abs(dx) > Math.abs(dy) ? 0 : dy > 0 ? 1 : -1;
    const dc = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : -1) : 0;
    const start = this.drag;
    this.drag = null;
    this.selected = null;
    const r = start.r + dr;
    const c = start.c + dc;
    if (r >= 0 && r < ROWS && c >= 0 && c < COLS) void this.attempt(start.r, start.c, r, c);
  };

  private onUp = () => { this.drag = null; };

  /* ---------------- drawing ---------------- */
  private shade(hex: string, amt: number) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (n & 255) + amt));
    return `rgb(${r},${g},${b})`;
  }

  private path(ctx: CanvasRenderingContext2D, cx: number, cy: number, rad: number, type: number) {
    ctx.beginPath();
    if (type === 0) {
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx + rad * 0.86, cy);
      ctx.lineTo(cx, cy + rad);
      ctx.lineTo(cx - rad * 0.86, cy);
      ctx.closePath();
    } else if (type === 1) {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        const x = cx + rad * Math.cos(a);
        const y = cy + rad * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (type === 2) {
      ctx.arc(cx, cy, rad * 0.92, 0, Math.PI * 2);
    } else if (type === 3) {
      for (let i = 0; i < 3; i++) {
        const a = ((Math.PI * 2) / 3) * i - Math.PI / 2;
        const x = cx + rad * 1.02 * Math.cos(a);
        const y = cy + rad * 1.02 * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (type === 4) {
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? rad : rad * 0.46;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const x = cx + rr * Math.cos(a);
        const y = cy + rr * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else {
      const s = rad * 0.86;
      const k = rad * 0.34;
      ctx.moveTo(cx - s + k, cy - s);
      ctx.arcTo(cx + s, cy - s, cx + s, cy + s, k);
      ctx.arcTo(cx + s, cy + s, cx - s, cy + s, k);
      ctx.arcTo(cx - s, cy + s, cx - s, cy - s, k);
      ctx.arcTo(cx - s, cy - s, cx + s, cy - s, k);
      ctx.closePath();
    }
  }

  private drawPiece(x: number, y: number, rad: number, type: number, scale: number, alpha: number) {
    const ctx = this.ctx;
    const col = COLORS[type];
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(x, y);
    ctx.scale(Math.max(0.001, scale), Math.max(0.001, scale));
    ctx.translate(-x, -y);
    const grad = ctx.createRadialGradient(x - rad * 0.34, y - rad * 0.4, rad * 0.12, x, y, rad * 1.18);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.3, col);
    grad.addColorStop(1, this.shade(col, -78));
    this.path(ctx, x, y, rad, type);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = Math.max(1, rad * 0.075);
    ctx.strokeStyle = 'rgba(255,255,255,.42)';
    ctx.stroke();
    ctx.save();
    this.path(ctx, x, y, rad * 0.96, type);
    ctx.clip();
    const gloss = ctx.createLinearGradient(x, y - rad, x, y + rad * 0.2);
    gloss.addColorStop(0, 'rgba(255,255,255,.55)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 1.2);
    ctx.restore();
    ctx.restore();
  }

  private draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.size, this.size);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * this.cell;
        const y = r * this.cell;
        ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.015)';
        const rr = this.cell * 0.24;
        const pad = this.cell * 0.045;
        ctx.beginPath();
        ctx.moveTo(x + pad + rr, y + pad);
        ctx.arcTo(x + this.cell - pad, y + pad, x + this.cell - pad, y + this.cell - pad, rr);
        ctx.arcTo(x + this.cell - pad, y + this.cell - pad, x + pad, y + this.cell - pad, rr);
        ctx.arcTo(x + pad, y + this.cell - pad, x + pad, y + pad, rr);
        ctx.arcTo(x + pad, y + pad, x + this.cell - pad, y + pad, rr);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (this.selected) {
      const m = this.cell * 0.08;
      const sx = this.selected.c * this.cell;
      const sy = this.selected.r * this.cell;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = Math.max(2, this.cell * 0.06);
      ctx.shadowColor = 'rgba(255,255,255,.6)';
      ctx.shadowBlur = this.cell * 0.35;
      ctx.beginPath();
      ctx.roundRect(sx + m, sy + m, this.cell - m * 2, this.cell - m * 2, this.cell * 0.22);
      ctx.stroke();
      ctx.restore();
    }
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r]?.[c];
        if (!tile) continue;
        this.drawPiece(c * this.cell + this.cell / 2 + tile.ox, r * this.cell + this.cell / 2 + tile.oy, this.cell * 0.4, tile.t, tile.s, tile.a);
      }
    }
  }

  private loop = (ts: number) => {
    const dt = Math.min(50, ts - this.last || 16);
    this.last = ts;
    this.step(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };
}
export const ROWS = 8;
export const COLS = 8;
export const TYPES = 6;
export const COLORS = ['#ff3b6b', '#ffb703', '#2ee6a8', '#4d7cff', '#b06bff', '#22d3ee'];

interface Tile { [key: string]: number; t: number; ox: number; oy: number; s: number; a: number }
interface Tween { obj: Record<string, number>; from: Record<string, number>; to: Record<string, number>; dur: number; el: number; ease: (t: number) => number; done?: () => void }

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EngineHooks {
  onScore: (total: number) => void;
  onCombo: (combo: number) => void;
}

export class PrismEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hooks: EngineHooks;
  private grid: (Tile | null)[][] = [];
  private tweens: Tween[] = [];
  private cell = 44;
  private size = 360;
  private raf = 0;
  private last = 0;
  private busy = false;
  private enabled = false;
  private score = 0;
  private rng: () => number = Math.random;
  private selected: { r: number; c: number } | null = null;
  private drag: { r: number; c: number; x: number; y: number } | null = null;
  private audio: AudioContext | null = null;
  private sound = true;

  constructor(canvas: HTMLCanvasElement, hooks: EngineHooks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    this.ctx = ctx;
    this.hooks = hooks;
    this.resize();
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.loop(0);
  }

  setSound(on: boolean) { this.sound = on; }
  setEnabled(on: boolean) { this.enabled = on; }
  getScore() { return this.score; }

  resize() {
    const wrap = this.canvas.parentElement;
    const availW = wrap ? wrap.clientWidth : 360;
    const availH = typeof window === 'undefined' ? 600 : window.innerHeight * 0.6;
    const px = Math.floor(Math.min(availW, availH, 460));
    this.cell = Math.max(24, Math.floor(px / COLS));
    this.size = this.cell * COLS;
    const dpr = Math.min(2, (typeof window === 'undefined' ? 1 : window.devicePixelRatio) || 1);
    this.canvas.width = Math.floor(this.size * dpr);
    this.canvas.height = Math.floor(this.size * dpr);
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
  }

  start(seed: number) {
    this.rng = mulberry32(seed);
    this.score = 0;
    this.busy = false;
    this.enabled = false;
    this.selected = null;
    this.drag = null;
    this.tweens = [];
    this.grid = this.freshGrid();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c];
        if (!tile) continue;
        tile.oy = -(ROWS - r) * this.cell;
        this.tween(tile, { oy: 0 }, 380 + (ROWS - r) * 22, easeOut);
      }
    }
    if (!this.hasMove()) this.reshuffle();
    this.hooks.onScore(0);
  }

  stop() { this.enabled = false; this.busy = true; }

  /* ---------------- board ---------------- */
  private tile(t: number): Tile { return { t, ox: 0, oy: 0, s: 1, a: 1 }; }

  private freshGrid(): (Tile | null)[][] {
    const g: (Tile | null)[][] = [];
    for (let r = 0; r < ROWS; r++) {
      const row: (Tile | null)[] = [];
      for (let c = 0; c < COLS; c++) {
        let t = 0;
        let guard = 0;
        do {
          t = Math.floor(this.rng() * TYPES);
          guard++;
        } while (
          guard < 60 &&
          ((c >= 2 && row[c - 1]!.t === t && row[c - 2]!.t === t) ||
            (r >= 2 && g[r - 1][c]!.t === t && g[r - 2][c]!.t === t))
        );
        row.push(this.tile(t));
      }
      g.push(row);
    }
    return g;
  }

  private matches(): string[] {
    const found: Record<string, 1> = {};
    for (let r = 0; r < ROWS; r++) {
      let c = 0;
      while (c < COLS) {
        const t = this.grid[r][c] ? this.grid[r][c]!.t : -1;
        let run = 1;
        while (c + run < COLS && this.grid[r][c + run] && this.grid[r][c + run]!.t === t) run++;
        if (t >= 0 && run >= 3) for (let i = 0; i < run; i++) found[`${r},${c + i}`] = 1;
        c += run;
      }
    }
    for (let c = 0; c < COLS; c++) {
      let r = 0;
      while (r < ROWS) {
        const t = this.grid[r][c] ? this.grid[r][c]!.t : -1;
        let run = 1;
        while (r + run < ROWS && this.grid[r + run][c] && this.grid[r + run][c]!.t === t) run++;
        if (t >= 0 && run >= 3) for (let i = 0; i < run; i++) found[`${r + i},${c}`] = 1;
        r += run;
      }
    }
    return Object.keys(found);
  }

  private swap(r1: number, c1: number, r2: number, c2: number) {
    const a = this.grid[r1][c1];
    this.grid[r1][c1] = this.grid[r2][c2];
    this.grid[r2][c2] = a;
  }

  private hasMove(): boolean {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (c + 1 < COLS) {
          this.swap(r, c, r, c + 1);
          const ok = this.matches().length > 0;
          this.swap(r, c, r, c + 1);
          if (ok) return true;
        }
        if (r + 1 < ROWS) {
          this.swap(r, c, r + 1, c);
          const ok = this.matches().length > 0;
          this.swap(r, c, r + 1, c);
          if (ok) return true;
        }
      }
    }
    return false;
  }

  /* ---------------- animation ---------------- */
  private tween(obj: Record<string, number>, to: Record<string, number>, dur: number, ease: (t: number) => number, done?: () => void) {
    const from: Record<string, number> = {};
    for (const k of Object.keys(to)) from[k] = obj[k];
    this.tweens.push({ obj, from, to, dur, el: 0, ease, done });
  }

  private step(dt: number) {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.el += dt;
      const p = Math.min(1, tw.el / tw.dur);
      const e = tw.ease(p);
      for (const k of Object.keys(tw.to)) tw.obj[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
      if (p >= 1) {
        this.tweens.splice(i, 1);
        tw.done?.();
      }
    }
  }

  private wait(ms: number) { return new Promise<void>((res) => setTimeout(res, ms)); }

  private gravity() {
    for (let c = 0; c < COLS; c++) {
      let write = ROWS - 1;
      for (let r = ROWS - 1; r >= 0; r--) {
        const tile = this.grid[r][c];
        if (!tile) continue;
        if (write !== r) {
          this.grid[write][c] = tile;
          this.grid[r][c] = null;
          tile.oy = (r - write) * this.cell;
          this.tween(tile, { oy: 0 }, 190, easeOut);
        }
        write--;
      }
      let spawn = 0;
      for (let r = write; r >= 0; r--) {
        spawn++;
        const tile = this.tile(Math.floor(this.rng() * TYPES));
        tile.oy = -(spawn + 0.6) * this.cell;
        this.grid[r][c] = tile;
        this.tween(tile, { oy: 0 }, 210 + spawn * 18, easeOut);
      }
    }
  }

  private blip(combo: number) {
    if (!this.sound) return;
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.audio = this.audio ?? new Ctor();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const now = this.audio.currentTime;
      const osc = this.audio.createOscillator();
      const gain = this.audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360 * Math.pow(1.11, Math.min(combo, 8)), now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.05, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      osc.connect(gain);
      gain.connect(this.audio.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } catch {
      /* audio is optional */
    }
  }

  private async resolve() {
    this.busy = true;
    let combo = 0;
    for (;;) {
      const found = this.matches();
      if (!found.length) break;
      combo++;
      let gained = 0;
      for (const key of found) gained += 60 + (found.length > 3 ? 25 : 0);
      this.score += gained * combo;
      this.hooks.onScore(this.score);
      if (combo >= 2) this.hooks.onCombo(combo);
      this.blip(combo);
      for (const key of found) {
        const [r, c] = key.split(',').map(Number);
        const tile = this.grid[r][c];
        if (tile) this.tween(tile as unknown as Record<string, number>, { s: 0.1, a: 0 }, 180, easeIn);
      }
      await this.wait(185);
      for (const key of found) {
        const [r, c] = key.split(',').map(Number);
        this.grid[r][c] = null;
      }
      this.gravity();
      await this.wait(215);
    }
    this.busy = false;
    if (!this.hasMove()) this.reshuffle();
  }

  private async reshuffle() {
    this.busy = true;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c];
        if (tile) this.tween(tile as unknown as Record<string, number>, { s: 0.1, a: 0 }, 160, easeIn);
      }
    }
    await this.wait(170);
    let tries = 0;
    do {
      this.grid = this.freshGrid();
      tries++;
    } while (!this.hasMove() && tries < 40);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c]!;
        tile.s = 0.1;
        tile.a = 0;
        this.tween(tile as unknown as Record<string, number>, { s: 1, a: 1 }, 220, easeOut);
      }
    }
    await this.wait(230);
    this.busy = false;
  }

  private async attempt(r1: number, c1: number, r2: number, c2: number) {
    if (!this.enabled || this.busy) return;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    const a = this.grid[r1][c1];
    const b = this.grid[r2][c2];
    if (!a || !b) return;
    this.busy = true;
    this.selected = null;
    const dx = (c2 - c1) * this.cell;
    const dy = (r2 - r1) * this.cell;
    this.grid[r1][c1] = b;
    this.grid[r2][c2] = a;
    a.ox = -dx; a.oy = -dy; b.ox = dx; b.oy = dy;
    this.tween(a as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
    this.tween(b as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
    await this.wait(150);
    if (!this.matches().length) {
      this.grid[r1][c1] = a;
      this.grid[r2][c2] = b;
      a.ox = dx; a.oy = dy; b.ox = -dx; b.oy = -dy;
      this.tween(a as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
      this.tween(b as unknown as Record<string, number>, { ox: 0, oy: 0 }, 140, easeOut);
      await this.wait(150);
      this.busy = false;
      return;
    }
    await this.resolve();
  }

  /* ---------------- input ---------------- */
  private cellAt(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (this.size / rect.width);
    const y = (e.clientY - rect.top) * (this.size / rect.height);
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    return { r, c };
  }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled || this.busy) return;
    const p = this.cellAt(e);
    if (!p) return;
    e.preventDefault();
    if (this.selected && Math.abs(this.selected.r - p.r) + Math.abs(this.selected.c - p.c) === 1) {
      void this.attempt(this.selected.r, this.selected.c, p.r, p.c);
      this.selected = null;
      this.drag = null;
      return;
    }
    this.selected = p;
    this.drag = { r: p.r, c: p.c, x: e.clientX, y: e.clientY };
  };

  private onMove = (e: PointerEvent) => {
    if (!this.drag || !this.enabled) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    if (Math.hypot(dx, dy) < this.cell * 0.42) return;
    const dr = Math.abs(dx) > Math.abs(dy) ? 0 : dy > 0 ? 1 : -1;
    const dc = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : -1) : 0;
    const start = this.drag;
    this.drag = null;
    this.selected = null;
    const r = start.r + dr;
    const c = start.c + dc;
    if (r >= 0 && r < ROWS && c >= 0 && c < COLS) void this.attempt(start.r, start.c, r, c);
  };

  private onUp = () => { this.drag = null; };

  /* ---------------- drawing ---------------- */
  private shade(hex: string, amt: number) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (n & 255) + amt));
    return `rgb(${r},${g},${b})`;
  }

  private path(ctx: CanvasRenderingContext2D, cx: number, cy: number, rad: number, type: number) {
    ctx.beginPath();
    if (type === 0) {
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx + rad * 0.86, cy);
      ctx.lineTo(cx, cy + rad);
      ctx.lineTo(cx - rad * 0.86, cy);
      ctx.closePath();
    } else if (type === 1) {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        const x = cx + rad * Math.cos(a);
        const y = cy + rad * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (type === 2) {
      ctx.arc(cx, cy, rad * 0.92, 0, Math.PI * 2);
    } else if (type === 3) {
      for (let i = 0; i < 3; i++) {
        const a = ((Math.PI * 2) / 3) * i - Math.PI / 2;
        const x = cx + rad * 1.02 * Math.cos(a);
        const y = cy + rad * 1.02 * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (type === 4) {
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? rad : rad * 0.46;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const x = cx + rr * Math.cos(a);
        const y = cy + rr * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else {
      const s = rad * 0.86;
      const k = rad * 0.34;
      ctx.moveTo(cx - s + k, cy - s);
      ctx.arcTo(cx + s, cy - s, cx + s, cy + s, k);
      ctx.arcTo(cx + s, cy + s, cx - s, cy + s, k);
      ctx.arcTo(cx - s, cy + s, cx - s, cy - s, k);
      ctx.arcTo(cx - s, cy - s, cx + s, cy - s, k);
      ctx.closePath();
    }
  }

  private drawPiece(x: number, y: number, rad: number, type: number, scale: number, alpha: number) {
    const ctx = this.ctx;
    const col = COLORS[type];
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(x, y);
    ctx.scale(Math.max(0.001, scale), Math.max(0.001, scale));
    ctx.translate(-x, -y);
    const grad = ctx.createRadialGradient(x - rad * 0.34, y - rad * 0.4, rad * 0.12, x, y, rad * 1.18);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.3, col);
    grad.addColorStop(1, this.shade(col, -78));
    this.path(ctx, x, y, rad, type);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = Math.max(1, rad * 0.075);
    ctx.strokeStyle = 'rgba(255,255,255,.42)';
    ctx.stroke();
    ctx.save();
    this.path(ctx, x, y, rad * 0.96, type);
    ctx.clip();
    const gloss = ctx.createLinearGradient(x, y - rad, x, y + rad * 0.2);
    gloss.addColorStop(0, 'rgba(255,255,255,.55)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 1.2);
    ctx.restore();
    ctx.restore();
  }

  private draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.size, this.size);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * this.cell;
        const y = r * this.cell;
        ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.015)';
        const rr = this.cell * 0.24;
        const pad = this.cell * 0.045;
        ctx.beginPath();
        ctx.moveTo(x + pad + rr, y + pad);
        ctx.arcTo(x + this.cell - pad, y + pad, x + this.cell - pad, y + this.cell - pad, rr);
        ctx.arcTo(x + this.cell - pad, y + this.cell - pad, x + pad, y + this.cell - pad, rr);
        ctx.arcTo(x + pad, y + this.cell - pad, x + pad, y + pad, rr);
        ctx.arcTo(x + pad, y + pad, x + this.cell - pad, y + pad, rr);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (this.selected) {
      const m = this.cell * 0.08;
      const sx = this.selected.c * this.cell;
      const sy = this.selected.r * this.cell;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = Math.max(2, this.cell * 0.06);
      ctx.shadowColor = 'rgba(255,255,255,.6)';
      ctx.shadowBlur = this.cell * 0.35;
      ctx.beginPath();
      ctx.roundRect(sx + m, sy + m, this.cell - m * 2, this.cell - m * 2, this.cell * 0.22);
      ctx.stroke();
      ctx.restore();
    }
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r]?.[c];
        if (!tile) continue;
        this.drawPiece(c * this.cell + this.cell / 2 + tile.ox, r * this.cell + this.cell / 2 + tile.oy, this.cell * 0.4, tile.t, tile.s, tile.a);
      }
    }
  }

  private loop = (ts: number) => {
    const dt = Math.min(50, ts - this.last || 16);
    this.last = ts;
    this.step(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };
}
