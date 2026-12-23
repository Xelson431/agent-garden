/**
 * GardenWorld — the PixiJS v8 diorama renderer.
 *
 * Layers (back to front):
 *   background sprite → depth-sorted actors (+ shadows & bubbles) → FX
 *   (tickets, work effects, sparkles) → ambient particles.
 * A pixi-viewport gives drag / pinch / wheel camera controls clamped to the
 * map so the background can never be lost; navigation goes through a
 * walkability grid (NavGrid) so agents stay on paths/plazas.
 */
import { Application, Assets, Container, Graphics, Sprite, Texture, Ticker, TilingSprite } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import type { AmbientKind, MapManifest, RoleId, SessionView, SessionState } from '../../shared/types';
import { pickStation, stationSlot } from '../../shared/roles';
import {
  BADGE_TEX_SIZE,
  BUBBLE_WORLD_H,
  BUBBLE_WORLD_W,
  EMOJI,
  EMOJI_TEX_SIZE,
  SPRITE_WORLD_H,
  birdTexture,
  bubbleTexture,
  cloudTexture,
  emojiForTool,
  emojiTexture,
  harnessTexture,
  loadGameAssets,
  roleAspect,
  roleSignature,
  roleTexture,
  shadowTexture,
  sparkTexture,
  waterRippleTexture,
  type BubbleTone,
} from './sprites';
import {
  OVERLAP_SPACING,
  STEER_SPACING,
  pickFreeSlot,
  resolveOverlaps,
  walkerSteering,
  type CrowdBody,
  type Vec2,
  type WalkerSteer,
} from './crowd';
import { NavGrid, type NavPoint } from './nav';
import { RigInstance } from './rig';
import { loadRoleSheets, roleSheet, type RoleSheetManifest } from './sheets';
import {
  SNORE_FIRST_MAX_MS,
  SNORE_FIRST_MIN_MS,
  SNORE_MAX_MS,
  SNORE_MIN_MS,
  STEP_INTERVAL_MS,
  workCueCadence,
  type AgentCue,
} from '../lib/agentSounds';

const WALK_SPEED = 380; // world px / second
const CROWD_LATERAL_SPEED = 110; // world px / second max side-step while steering
const STEER_EASE_RATE = 12; // 1/s smoothing for lateral steer
const SPEED_EASE_RATE = 9; // 1/s smoothing for crowd speed multiplier
const MAX_TWEENS = 260; // hard cap: protects frame budget with 50 agents
const CHAR_W = SPRITE_WORLD_H;

export interface GardenWorldOptions {
  container: HTMLDivElement;
  onSelect: (sessionId: string | null) => void;
  onHover: (session: SessionView | null) => void;
  onReady?: () => void;
  /** Gentle life cues for the ambient audio engine (work/snore/steps/done). */
  onCue?: (cue: AgentCue) => void;
  reducedMotion?: boolean;
}

interface Tween {
  t: number;
  dur: number;
  update: (p: number) => void;
  done?: () => void;
}

interface WorkStyle {
  /** tilt amplitude in radians */
  tilt: number;
  speed: number;
  /** vertical squash/bounce in px */
  bob: number;
  /** signature particle emoji emitted periodically while working */
  fx: string[];
  /** where the particle pops relative to the feet (x, y) */
  fxAt: [number, number];
  fxScale: number;
  fxRate: number; // seconds between bursts
}

const WORK_STYLES: Record<RoleId, WorkStyle> = {
  keeper: { tilt: 0.03, speed: 2.2, bob: 2, fx: [EMOJI.incoming, EMOJI.sparkles], fxAt: [34, -86], fxScale: 0.55, fxRate: 0.9 },
  artisan: { tilt: 0.055, speed: 8.5, bob: 2.5, fx: [EMOJI.sparkles, EMOJI.boom], fxAt: [32, -62], fxScale: 0.5, fxRate: 0.55 },
  scout: { tilt: 0.035, speed: 2.6, bob: 1.5, fx: [EMOJI.search, EMOJI.sparkles], fxAt: [30, -78], fxScale: 0.55, fxRate: 0.8 },
  painter: { tilt: 0.05, speed: 3.6, bob: 2, fx: [EMOJI.palette, EMOJI.sparkles], fxAt: [32, -76], fxScale: 0.55, fxRate: 0.65 },
  inspector: { tilt: 0.022, speed: 2.4, bob: 1.5, fx: [EMOJI.check, EMOJI.pen], fxAt: [26, -80], fxScale: 0.55, fxRate: 0.8 },
  warden: { tilt: 0.022, speed: 1.8, bob: 1.5, fx: [EMOJI.sparkles, EMOJI.sparkles, EMOJI.lantern], fxAt: [-30, -40], fxScale: 0.42, fxRate: 0.95 },
  gardener: { tilt: 0.045, speed: 2.8, bob: 2, fx: [EMOJI.droplet, EMOJI.droplet, EMOJI.herb], fxAt: [30, -62], fxScale: 0.5, fxRate: 0.5 },
  scribe: { tilt: 0.032, speed: 4.2, bob: 1.5, fx: [EMOJI.pen, EMOJI.scroll], fxAt: [30, -70], fxScale: 0.5, fxRate: 0.7 },
  starfarer: { tilt: 0.022, speed: 1.6, bob: 5, fx: [EMOJI.sparkles, EMOJI.star], fxAt: [28, -92], fxScale: 0.55, fxRate: 0.55 },
  helper: { tilt: 0.04, speed: 4.5, bob: 2.5, fx: [EMOJI.gear, EMOJI.wrench], fxAt: [30, -68], fxScale: 0.5, fxRate: 0.6 },
};

function hexNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16);
}
function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}
function easeInOutSine(t: number) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}
function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------------------
//  Actor
// ---------------------------------------------------------------------------

class Actor {
  session: SessionView;
  root: Container;
  pos: NavPoint;
  target: NavPoint;
  private body: Container;
  private rig: RigInstance | null = null;
  private sheet: Sprite | null = null;
  private sheetManifest: RoleSheetManifest | null = null;
  private sheetRows: Record<string, Texture[]> | null = null;
  private sheetRowName = '';
  private sheetT = 0;
  private sheetFrameIdx = -1;
  private moveDx = 0;
  private moveDy = 1;
  private shadow: Sprite;
  private contact: Sprite;
  private ring: Graphics;
  private bubble: Container;
  private bubbleBg: Sprite;
  private bubbleIcon: Sprite;
  private bubbleBadge: Sprite;
  private hit: Graphics;
  private bubbleTone: BubbleTone | null = null;
  private bubbleEmoji = '';
  private bubbleInfo: { tone: BubbleTone; emoji: string; bounce: boolean } = {
    tone: 'paper',
    emoji: '',
    bounce: false,
  };
  private badgeKey = '';
  private route: NavPoint[] = [];
  private routeIdx = 0;
  private walkSpeed = WALK_SPEED;
  walking = false;
  facing: 1 | -1 = 1;
  /** Crowd steering speed multiplier (1 = full walk speed), eased by applyCrowd. */
  speedScale = 1;
  /** Smoothed lateral steer vector in world space (magnitude 0..1). */
  steerX = 0;
  steerY = 0;
  private walkBack = false;
  private transient: { kind: 'done' | 'failed'; until: number } | null = null;
  selected = false;
  dying = false;
  dieAt = 0;
  spawnAt: number;
  private seed: number;
  private baseScale: number;
  private hop = 0;
  private lastHopY = 0;
  fxTimer: number;
  lastState: SessionState;
  lifeState: SessionState | null = null;
  lifeStepAt = 0;
  lifeWorkAt = 0;
  lifeSnoreAt = 0;
  pendingCheer = false;
  private spawnPop = 1;

  constructor(
    session: SessionView,
    pos: NavPoint,
    now: number,
    handlers: {
      onTap: (session: SessionView) => void;
      onOver: (session: SessionView) => void;
      onOut: (session: SessionView) => void;
    },
  ) {
    this.session = session;
    this.pos = { ...pos };
    this.target = { ...pos };
    this.spawnAt = now;
    this.seed = (hash32(session.id) % 1000) / 1000 * Math.PI * 2;
    this.lastState = session.state;
    this.fxTimer = this.seed; // stagger first signature effect
    this.root = new Container();
    this.root.position.set(pos.x, pos.y);

    const soft = shadowTexture();
    this.shadow = new Sprite(soft ?? Texture.EMPTY);
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0x0c0f14;
    this.shadow.alpha = 0.34;
    this.shadow.eventMode = 'none';
    this.root.addChild(this.shadow);

    this.contact = new Sprite(soft ?? Texture.EMPTY);
    this.contact.anchor.set(0.5);
    this.contact.tint = 0x0c0f14;
    this.contact.alpha = 0.4;
    this.contact.scale.set(0.3, 0.27);
    this.contact.eventMode = 'none';
    this.root.addChild(this.contact);

    this.ring = new Graphics();
    this.ring.ellipse(0, -6, 42, 15).stroke({ color: 0xffd873, width: 5, alpha: 0.95 });
    this.ring.ellipse(0, -6, 50, 19).stroke({ color: 0xffd873, width: 2.5, alpha: 0.45 });
    this.ring.visible = false;
    this.ring.eventMode = 'none';
    this.root.addChild(this.ring);

    this.body = new Container();
    this.body.eventMode = 'none';
    this.baseScale = 1;
    this.root.addChild(this.body);

    // bubble (background + emoji icon + harness badge)
    // Layout matches the 336×304 bubble canvas: body center ≈ (42, 28) from top,
    // badge chip sits on the top-right corner. Container anchored at bubble bottom.
    this.bubble = new Container();
    this.bubble.position.set(0, -CHAR_W - 4);
    this.bubbleBg = new Sprite(bubbleTexture('paper') ?? Texture.EMPTY);
    this.bubbleBg.anchor.set(0.5, 1);
    this.bubbleBg.scale.set(BUBBLE_WORLD_W / 336, BUBBLE_WORLD_H / 304);
    this.bubble.addChild(this.bubbleBg);
    this.bubbleIcon = new Sprite(Texture.EMPTY);
    this.bubbleIcon.anchor.set(0.5);
    this.bubbleIcon.scale.set(38 / EMOJI_TEX_SIZE);
    this.bubbleIcon.y = -BUBBLE_WORLD_H + 28;
    this.bubble.addChild(this.bubbleIcon);
    this.bubbleBadge = new Sprite(Texture.EMPTY);
    this.bubbleBadge.anchor.set(0.5);
    this.bubbleBadge.scale.set(26 / BADGE_TEX_SIZE);
    this.bubbleBadge.position.set(28, -BUBBLE_WORLD_H + 10);
    this.bubble.addChild(this.bubbleBadge);
    this.bubble.eventMode = 'none';
    this.root.addChild(this.bubble);

    this.hit = new Graphics();
    this.hit.rect(-38, -CHAR_W - 6, 76, CHAR_W + 12).fill({ color: 0xffffff, alpha: 0.001 });
    this.hit.eventMode = 'static';
    this.hit.cursor = 'pointer';
    this.hit.on('pointertap', () => handlers.onTap(this.session));
    this.hit.on('pointerover', () => handlers.onOver(this.session));
    this.hit.on('pointerout', () => handlers.onOut(this.session));
    this.root.addChild(this.hit);

    this.applyLook();
  }

  setSession(next: SessionView, now: number) {
    const prevState = this.lastState;
    const prevRole = this.session.role;
    const prevHarness = this.session.harness;
    this.session = next;
    if (prevRole !== next.role) this.applyLook();
    if (prevHarness !== next.harness) this.applyBadge();
    if (prevState !== next.state) {
      if (next.state === 'done') {
        this.transient = { kind: 'done', until: now + 2000 };
        this.pendingCheer = true;
      }
      if (next.state === 'failed') this.transient = { kind: 'failed', until: now + 2400 };
    }
    this.lastState = next.state;
  }

  private applyLook() {
    const candidate = roleSheet(this.session.role);
    const sheet = candidate && candidate.rows.idle?.length && candidate.rows.walk_down?.length ? candidate : null;
    if (sheet) {
      this.sheetManifest = sheet.manifest;
      this.sheetRows = sheet.rows;
      if (!this.sheet) {
        this.sheet = new Sprite(Texture.EMPTY);
        this.body.addChild(this.sheet);
      }
      this.sheet.anchor.set(
        sheet.manifest.centerX / sheet.manifest.frameW,
        sheet.manifest.baselineY / sheet.manifest.frameH,
      );
      if (this.rig) {
        this.rig.mesh.removeFromParent();
        this.rig.destroy();
        this.rig = null;
      }
      this.baseScale = SPRITE_WORLD_H / Math.max(1, sheet.manifest.characterHeight);
      this.sheetRowName = '';
      this.sheetFrameIdx = -1;
      this.sheetT = 0;
    } else {
      if (this.sheet) {
        this.sheet.removeFromParent();
        this.sheet.destroy();
        this.sheet = null;
        this.sheetManifest = null;
        this.sheetRows = null;
      }
      const tex = roleTexture(this.session.role) ?? roleTexture('helper');
      if (!tex) return;
      if (!this.rig) {
        this.rig = new RigInstance(this.session.role, tex);
        this.body.addChild(this.rig.mesh);
      } else {
        this.rig.setRole(this.session.role, tex);
      }
      this.baseScale = SPRITE_WORLD_H / Math.max(1, tex.height);
    }
    this.body.scale.set(this.baseScale * this.facing, this.baseScale);
    this.bubbleTone = null;
    this.bubbleEmoji = '';
  }

  /** Pick and play the right sheet row for the current state; returns facing flip. */
  private advanceSheet(dt: number, now: number): 1 | -1 {
    const manifest = this.sheetManifest;
    const rows = this.sheetRows;
    const sprite = this.sheet;
    if (!manifest || !rows || !sprite) return this.facing;
    const has = (name: string) => Boolean(rows[name]?.length);
    let row = 'idle';
    let facing: 1 | -1 = 1;
    const trans = this.transient && now < this.transient.until ? this.transient : null;
    if (trans && trans.kind === 'done' && has('cheer')) {
      row = 'cheer';
    } else if (this.walking) {
      if (Math.abs(this.moveDy) > Math.abs(this.moveDx) * 1.15) {
        row = this.moveDy >= 0 ? 'walk_down' : 'walk_up';
        if (!has(row)) {
          row = 'walk_right';
          facing = 1;
        }
      } else {
        row = 'walk_right';
        facing = this.moveDx >= 0 ? 1 : -1;
        if (!has(row)) {
          row = this.moveDy >= 0 ? 'walk_down' : 'walk_up';
          facing = 1;
        }
      }
    } else if (this.session.state === 'working' && has('work')) {
      row = 'work';
    } else if (
      (this.session.state === 'resting' || this.session.state === 'done') &&
      !(this.session.isRoot && this.session.delegator) &&
      has('nap')
    ) {
      row = 'nap';
    }
    if (!has(row)) row = Object.keys(rows)[0] ?? '';
    if (row !== this.sheetRowName) {
      this.sheetRowName = row;
      this.sheetT = 0;
      this.sheetFrameIdx = -1;
    }
    const info = manifest.rows[row];
    const frames = rows[row];
    if (!info || !frames || frames.length === 0) return facing;
    this.sheetT += dt * info.fps;
    const idx = Math.floor(this.sheetT) % frames.length;
    if (idx !== this.sheetFrameIdx) {
      this.sheetFrameIdx = idx;
      sprite.texture = frames[idx];
    }
    return facing;
  }

  private applyBadge() {
    const tex = harnessTexture(this.session.harness);
    if (tex) this.bubbleBadge.texture = tex;
    this.badgeKey = this.session.harness;
  }

  setSelected(v: boolean) {
    this.selected = v;
    this.ring.visible = v;
  }

  /** Current travel heading (unit vector, updated each frame while walking). */
  heading(): Vec2 {
    return { x: this.moveDx, y: this.moveDy };
  }

  /** Give the actor a new destination; path-finds with the map's NavGrid. */
  assignTarget(target: NavPoint, now: number, nav: NavGrid | null) {
    const goal = nav ? nav.nearestWalkable(target.x, target.y) : target;
    // Same goal: keep the in-flight route instead of re-running A* every sync.
    if (Math.hypot(goal.x - this.target.x, goal.y - this.target.y) < 4) {
      if (!this.walking) this.target = { ...goal };
      return;
    }
    this.target = { ...goal };
    const route = nav ? nav.findPath(this.pos, goal) : [goal];
    if (route.length === 0) {
      this.walking = false;
      this.route = [];
      this.speedScale = 1;
      this.steerX = 0;
      this.steerY = 0;
      return;
    }
    this.route = route;
    this.routeIdx = 0;
    const len = this.routeLength(route);
    // Long trips speed up a little so nobody crosses the whole island for 8 seconds.
    this.walkSpeed = len > 1800 ? Math.min(680, len / 4.2) : WALK_SPEED;
    this.walking = true;
    void now;
  }

  private routeLength(route: NavPoint[]): number {
    let len = 0;
    let prev = this.pos;
    for (const p of route) {
      len += Math.hypot(p.x - prev.x, p.y - prev.y);
      prev = p;
    }
    return len;
  }

  /** Reuses this.bubbleInfo so the per-frame bubble check allocates nothing. */
  private bubbleSpec(now: number): { tone: BubbleTone; emoji: string; bounce: boolean } {
    const info = this.bubbleInfo;
    info.bounce = false;
    if (this.transient && now < this.transient.until) {
      if (this.transient.kind === 'done') {
        info.tone = 'leaf';
        info.emoji = EMOJI.party;
        info.bounce = true;
      } else {
        info.tone = 'rose';
        info.emoji = EMOJI.boom;
      }
      return info;
    }
    switch (this.session.state) {
      case 'working':
        info.tone = 'paper';
        info.emoji = this.session.currentTool
          ? emojiForTool(this.session.currentTool)
          : roleSignature(this.session.role);
        break;
      case 'thinking':
        info.tone = 'sky';
        info.emoji = EMOJI.thinking;
        break;
      case 'waiting':
        info.tone = 'rose';
        info.emoji = EMOJI.alert;
        info.bounce = true;
        break;
      case 'failed':
        info.tone = 'slate';
        info.emoji = EMOJI.boom;
        break;
      case 'resting':
      case 'done':
        info.tone = 'lilac';
        info.emoji = this.session.isRoot && this.session.delegator ? EMOJI.coffee : EMOJI.sleep;
        break;
      default:
        info.tone = 'paper';
        info.emoji = roleSignature(this.session.role);
        break;
    }
    return info;
  }

  update(dt: number, now: number, opts: { light: NavPoint | null; bounds: { x0: number; y0: number; x1: number; y1: number } | null; crowd?: boolean; hovered?: boolean; visible?: boolean }) {
    const time = now / 1000;
    // ----- movement along route -----
    if (this.walking && this.route.length > 0) {
      let remaining = this.walkSpeed * this.speedScale * dt;
      let guard = 0;
      while (remaining > 0 && this.routeIdx < this.route.length && guard++ < 8) {
        const wp = this.route[this.routeIdx];
        const dx = wp.x - this.pos.x;
        const dy = wp.y - this.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01) {
          this.moveDx = dx / dist;
          this.moveDy = dy / dist;
        }
        if (dist <= remaining || dist < 0.5) {
          this.pos.x = wp.x;
          this.pos.y = wp.y;
          remaining -= dist;
          this.routeIdx++;
        } else {
          this.pos.x += (dx / dist) * remaining;
          this.pos.y += (dy / dist) * remaining;
          if (Math.abs(dx) > 0.05) this.facing = dx >= 0 ? 1 : -1;
          this.walkBack = dy < -0.25 && Math.abs(dy) > Math.abs(dx) * 1.1;
          this.hop = Math.abs(Math.sin(time * 9 + this.seed)) * 3.2;
          remaining = 0;
        }
      }
      if (this.routeIdx >= this.route.length) {
        this.walking = false;
        this.pos.x = this.target.x;
        this.pos.y = this.target.y;
        this.walkBack = false;
        this.facing = 1;
        this.speedScale = 1;
        this.steerX = 0;
        this.steerY = 0;
      }
    }

    // ----- sprite sheet playback (preferred when a role sheet exists) -----
    const sheetFacing = this.sheet ? this.advanceSheet(dt, now) : this.facing;

    // ----- body transform: pose per state -----
    const state = this.session.state;
    let tilt = 0;
    let scaleMul = 1;
    let hopY = this.hop;
    if (this.transient && now < this.transient.until) {
      if (this.transient.kind === 'done') {
        hopY = Math.abs(Math.sin(time * 11 + this.seed)) * 12;
        tilt = Math.sin(time * 11 + this.seed) * 0.07;
        scaleMul = 1 + Math.sin(time * 22 + this.seed) * 0.03;
      } else {
        tilt = Math.sin(time * 26 + this.seed) * 0.06;
        scaleMul = 0.97;
      }
    } else if (this.walking) {
      tilt = Math.sin(time * 9 + this.seed) * 0.05 * this.facing;
      scaleMul = 1 + Math.sin(time * 18 + this.seed) * 0.02;
    } else {
      switch (state) {
        case 'working': {
          const w = WORK_STYLES[this.session.role] ?? WORK_STYLES.helper;
          tilt = Math.sin(time * w.speed + this.seed) * w.tilt;
          hopY = Math.max(0, Math.abs(Math.sin(time * w.speed * 0.5 + this.seed)) * w.bob);
          scaleMul = 1 + Math.sin(time * w.speed + this.seed) * 0.016;
          break;
        }
        case 'thinking':
          tilt = Math.sin(time * 1.8 + this.seed) * 0.04;
          scaleMul = 1 + Math.sin(time * 2.2 + this.seed) * 0.015;
          break;
        case 'waiting':
          hopY = Math.abs(Math.sin(time * 5 + this.seed)) * 5;
          tilt = Math.sin(time * 5 + this.seed) * 0.05;
          break;
        case 'failed':
          tilt = Math.sin(time * 16 + this.seed) * 0.04;
          scaleMul = 0.96;
          break;
        case 'resting':
        case 'done': {
          const sleep = !(this.session.isRoot && this.session.delegator);
          if (sleep) {
            tilt = 0.018 * this.facing;
            scaleMul = 0.99 + Math.sin(time * 1.5 + this.seed) * 0.008;
          } else {
            tilt = Math.sin(time * 1.6 + this.seed) * 0.02;
            scaleMul = 1 + Math.sin(time * 2 + this.seed) * 0.008;
          }
          break;
        }
        default:
          break;
      }
    }
    // Sprite-sheet frames already carry their own motion: keep root transforms
    // minimal so frame animation reads cleanly.
    if (this.sheet) {
      const trans = this.transient && now < this.transient.until ? this.transient : null;
      if (trans && trans.kind === 'done') {
        hopY = 0;
        tilt = 0;
        scaleMul = 1;
      } else if (trans && trans.kind === 'failed') {
        // keep flinch shake
      } else if (this.walking) {
        tilt = 0;
        scaleMul = 1;
      } else if (state === 'waiting') {
        hopY = Math.abs(Math.sin(time * 5 + this.seed)) * 3;
        tilt = 0;
        scaleMul = 1;
      } else if (state === 'failed') {
        // keep persistent shake
      } else {
        hopY = 0;
        tilt = 0;
        scaleMul = 1;
      }
    }
    // spawn pop
    const sinceSpawn = (now - this.spawnAt) / 1000;
    this.spawnPop = sinceSpawn < 0.3 ? 0.72 + 0.28 * easeOutCubic(sinceSpawn / 0.3) : 1;
    this.lastHopY = hopY;
    this.root.position.set(Math.round(this.pos.x), Math.round(this.pos.y - hopY));
    this.root.zIndex = Math.round(this.pos.y);
    if (this.rig && opts.visible !== false) {
      this.rig.update({
        state,
        walking: this.walking,
        delegator: Boolean(this.session.isRoot && this.session.delegator),
        seed: this.seed,
        now,
        dt,
        transient: this.transient && now < this.transient.until ? this.transient : null,
      });
    }
    this.body.rotation = tilt;
    const sc = this.baseScale * this.spawnPop * scaleMul;
    this.body.scale.set(sc * (this.sheet ? sheetFacing : this.facing), sc);

    // ----- shadows respecting the map's light source -----
    this.contact.y = -hopY * 0 + hopY * 0; // contact stays under feet
    this.contact.position.set(0, -6 + hopY * 0);
    const soft = shadowTexture();
    if (soft && opts.light) {
      const lx = opts.light.x - this.pos.x;
      const ly = opts.light.y - this.pos.y;
      const d = Math.hypot(lx, ly) || 1;
      // shadow falls away from the light
      const dx = -lx / d;
      const dy = -ly / d;
      const len = 27 + (state === 'working' ? 0 : 2);
      this.shadow.rotation = Math.atan2(dy, dx);
      this.shadow.position.set(dx * len, -4 + dy * len * 0.55);
      this.shadow.scale.set(0.78, 0.5);
      this.shadow.alpha = 0.32 - hopY * 0.006;
    } else {
      this.shadow.alpha = 0;
    }

    // ----- bubble -----
    const spec = this.bubbleSpec(now);
    if (spec.tone !== this.bubbleTone || spec.emoji !== this.bubbleEmoji) {
      this.bubbleTone = spec.tone;
      this.bubbleEmoji = spec.emoji;
      const bg = bubbleTexture(spec.tone);
      if (bg) this.bubbleBg.texture = bg;
      const ic = emojiTexture(spec.emoji);
      if (ic) this.bubbleIcon.texture = ic;
    }
    if (this.badgeKey !== this.session.harness) this.applyBadge();
    const bounce = spec.bounce ? Math.abs(Math.sin(time * 5 + this.seed)) * 5 : 0;
    const float = spec.emoji === EMOJI.sleep ? Math.sin(time * 1.7 + this.seed) * 2.5 : 0;
    this.bubble.y = -CHAR_W - 4 - hopY - bounce - float;
    // In a crowded garden (~30+ agents) only working / waiting / focused agents
    // keep their bubble so the map stays readable.
    const quietInCrowd = Boolean(opts.crowd) && !this.selected && !opts.hovered && state !== 'working' && state !== 'waiting';
    this.bubble.visible = !quietInCrowd;
    this.bubble.alpha = spec.emoji === EMOJI.sleep || spec.emoji === EMOJI.coffee ? 0.78 + 0.22 * Math.sin(time * 1.8 + this.seed) : 1;

    // selection ring pulse
    if (this.selected) {
      const s = 1 + Math.sin(time * 4 + this.seed) * 0.05;
      this.ring.scale.set(s, s);
      this.ring.y = -hopY;
    }

    if (this.dying) {
      const k = Math.max(0, 1 - (now - this.dieAt) / 420);
      this.root.alpha = k;
      this.root.y = this.pos.y - (1 - k) * 10;
    }
    void opts.bounds;
  }

  /** World point where signature work effects should pop (above hands / tool). */
  fxPoint(): NavPoint {
    const w = WORK_STYLES[this.session.role] ?? WORK_STYLES.helper;
    const k = SPRITE_WORLD_H / 128;
    return { x: this.pos.x + w.fxAt[0] * this.facing, y: this.pos.y + w.fxAt[1] * k };
  }

  /** Apply a small crowd-avoidance displacement (world px). */
  nudge(dx: number, dy: number) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.pos.x += dx;
    this.pos.y += dy;
    this.root.position.x = Math.round(this.pos.x);
    this.root.position.y = Math.round(this.pos.y - this.lastHopY);
    this.root.zIndex = Math.round(this.pos.y);
  }

  rigDebug(): { role: RoleId; height: number; pose: number[] } | null {
    if (this.sheet && this.sheetManifest) {
      return {
        role: this.session.role,
        height: 128,
        pose: [this.sheetFrameIdx, Number((this.sheetT % 1000).toFixed(3)), this.sheetRowName.length, 1],
      };
    }
    if (!this.rig) return null;
    const d = this.rig.debugPose();
    return { role: d.role, height: d.height, pose: d.pose };
  }

  destroy() {
    if (this.sheet) {
      this.sheet.removeFromParent();
      this.sheet.destroy();
      this.sheet = null;
    }
    if (this.rig) {
      this.rig.mesh.removeFromParent();
      this.rig.destroy();
      this.rig = null;
    }
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------------------
//  Ambient particles
// ---------------------------------------------------------------------------

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  phase: number;
  base: number;
  drift: number;
  age: number;
  sx?: number;
  sy?: number;
}

class AmbientSystem {
  layer = new Container();
  private groups: Array<{ kind: AmbientKind; particles: Particle[]; color: string }> = [];
  private textures = new Map<string, Texture>();

  private dotTex(color: string, size = 4, soft = true): Texture {
    const key = `${color}:${size}:${soft}`;
    const hit = this.textures.get(key);
    if (hit) return hit;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    if (soft && size >= 6) {
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(size >= 4 ? 1 : 0, size >= 4 ? 1 : 0, Math.max(1, size - 2), Math.max(1, size - 2));
    }
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'linear';
    this.textures.set(key, tex);
    return tex;
  }

  private petalTex(color: string): Texture {
    const key = `petal:${color}`;
    const hit = this.textures.get(key);
    if (hit) return hit;
    const canvas = document.createElement('canvas');
    canvas.width = 7;
    canvas.height = 5;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(1, 1, 4, 1);
    ctx.fillRect(0, 2, 6, 1);
    ctx.fillRect(2, 3, 3, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(1, 1, 2, 1);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'nearest';
    this.textures.set(key, tex);
    return tex;
  }

  configure(map: MapManifest, fxLayer: Container, reduced: boolean) {
    this.layer.removeChildren().forEach((c) => c.destroy());
    this.groups = [];
    for (const spec of map.ambient ?? []) {
      const count = Math.max(1, Math.round(spec.count * (reduced ? 0.35 : 1)));
      const color = spec.color ?? '#ffffff';
      const particles: Particle[] = [];
      const W = map.width;
      const H = map.height;
      for (let i = 0; i < count; i++) {
        const p = this.spawn(spec.type, color, W, H, true);
        particles.push(p);
        this.layer.addChild(p.sprite);
      }
      this.groups.push({ kind: spec.type, particles, color });
    }
    this.layer.eventMode = 'none';
    if (this.layer.parent !== fxLayer) fxLayer.addChild(this.layer);
  }

  private spawn(kind: AmbientKind, color: string, W: number, H: number, initial: boolean): Particle {
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    let sprite: Sprite;
    const p: Particle = { sprite: null as unknown as Sprite, vx: 0, vy: 0, phase: rnd(0, 6.28), base: 1, drift: 0, age: 0 };
    switch (kind) {
      case 'petals': {
        sprite = new Sprite(this.petalTex(color));
        sprite.anchor.set(0.5);
        sprite.scale.set(rnd(1.1, 2.2));
        p.vx = rnd(-16, 12);
        p.vy = rnd(20, 44);
        p.base = rnd(0.5, 0.95);
        p.drift = rnd(0.6, 1.6);
        sprite.position.set(rnd(0, W), initial ? rnd(0, H) : rnd(-60, W));
        break;
      }
      case 'leaves': {
        sprite = new Sprite(this.petalTex(color));
        sprite.anchor.set(0.5);
        sprite.scale.set(rnd(1.4, 2.4));
        p.vx = rnd(-34, 26);
        p.vy = rnd(14, 34);
        p.base = rnd(0.45, 0.85);
        p.drift = rnd(0.8, 1.9);
        sprite.position.set(rnd(0, W), initial ? rnd(0, H) : rnd(-40, H * 0.5));
        break;
      }
      case 'snow': {
        sprite = new Sprite(this.dotTex('#ffffff', 8, false));
        sprite.anchor.set(0.5);
        sprite.scale.set(rnd(0.5, 1.2));
        p.vx = rnd(-16, 8);
        p.vy = rnd(26, 58);
        p.base = rnd(0.55, 1);
        p.drift = rnd(0.8, 2.0);
        sprite.position.set(rnd(0, W), initial ? rnd(0, H) : rnd(-20, 0));
        break;
      }
      case 'fireflies': {
        sprite = new Sprite(this.dotTex(color, 16, true));
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        sprite.scale.set(rnd(0.9, 1.8));
        p.vx = rnd(-10, 10);
        p.vy = rnd(-8, 8);
        p.base = rnd(0.45, 0.95);
        p.drift = rnd(0.15, 0.4);
        sprite.position.set(rnd(W * 0.12, W * 0.88), initial ? rnd(H * 0.32, H * 0.86) : rnd(H * 0.35, H * 0.85));
        break;
      }
      case 'embers': {
        sprite = new Sprite(this.dotTex(color, 8, true));
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        sprite.scale.set(rnd(0.5, 1.1));
        p.vx = rnd(-10, 14);
        p.vy = rnd(-34, -14);
        p.base = rnd(0.5, 1);
        p.drift = rnd(0.3, 0.9);
        sprite.position.set(rnd(W * 0.25, W * 0.8), initial ? rnd(H * 0.3, H * 0.85) : rnd(H * 0.6, H * 0.9));
        break;
      }
      case 'clouds': {
        sprite = new Sprite(cloudTexture());
        sprite.anchor.set(0.5);
        sprite.tint = hexNum(color && color.startsWith('#') ? color : '#0b1a2e');
        const sx = rnd(4.5, 8.5);
        const sy = rnd(2.0, 3.6);
        sprite.scale.set(sx, sy);
        p.sx = sx;
        p.sy = sy;
        p.vx = rnd(7, 15);
        p.vy = rnd(-2, 2);
        p.base = rnd(0.1, 0.19);
        p.drift = rnd(0.1, 0.22);
        sprite.position.set(initial ? rnd(-200, W) : -480, rnd(H * 0.2, H * 0.92));
        break;
      }
      case 'birds': {
        sprite = new Sprite(birdTexture());
        sprite.anchor.set(0.5);
        sprite.tint = hexNum(color && color.startsWith('#') ? color : '#2b3a44');
        const baseS = rnd(0.85, 1.5);
        p.sx = baseS;
        sprite.scale.set(baseS, baseS);
        p.vx = (Math.random() < 0.5 ? 1 : -1) * rnd(16, 30);
        p.vy = rnd(-5, 5);
        p.base = rnd(0.5, 0.8);
        p.drift = rnd(0.6, 1.3);
        sprite.position.set(
          p.vx > 0 ? (initial ? rnd(0, W) : -40) : initial ? rnd(0, W) : W + 40,
          rnd(H * 0.08, H * 0.5),
        );
        break;
      }
      case 'sparkles':
      default: {
        sprite = new Sprite(this.dotTex(color, 10, true));
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        sprite.scale.set(rnd(0.5, 1.2));
        p.drift = rnd(0.5, 1.4);
        p.age = Math.random() * 4;
        p.base = rnd(0.4, 0.9);
        sprite.position.set(rnd(W * 0.15, W * 0.85), rnd(H * 0.3, H * 0.86));
        break;
      }
    }
    p.sprite = sprite;
    sprite.alpha = 0;
    return p;
  }

  update(dt: number, W: number, H: number, time: number) {
    if (this.layer.parent === null || !this.layer.visible) return;
    for (const group of this.groups) {
      for (const p of group.particles) {
        const s = p.sprite;
        p.age += dt;
        s.x += (p.vx + Math.sin(time * p.drift + p.phase) * (group.kind === 'fireflies' || group.kind === 'sparkles' ? 16 : 22)) * dt;
        s.y += (p.vy + Math.cos(time * p.drift * 0.8 + p.phase) * (group.kind === 'petals' || group.kind === 'leaves' ? 10 : 0)) * dt;
        switch (group.kind) {
          case 'petals':
          case 'leaves':
            s.rotation += dt * (0.7 + p.drift * 0.6) * (p.vx >= 0 ? 1 : -1);
            s.alpha = p.base;
            if (s.y > H * 1.02) {
              s.y = -20;
              s.x = Math.random() * W;
            }
            if (s.x < -30) s.x = W + 20;
            if (s.x > W + 30) s.x = -20;
            break;
          case 'snow':
            s.alpha = p.base;
            if (s.y > H * 1.02) {
              s.y = -12;
              s.x = Math.random() * W;
            }
            if (s.x < -20) s.x = W + 10;
            break;
          case 'fireflies': {
            s.alpha = p.base * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * p.drift * 3 + p.phase)));
            if (s.x < W * 0.08 || s.x > W * 0.92) p.vx *= -1;
            if (s.y < H * 0.28 || s.y > H * 0.9) p.vy *= -1;
            break;
          }
          case 'embers':
            s.alpha = p.base * Math.max(0, 1 - p.age / 4.5);
            if (p.age > 4.5) {
              p.age = 0;
              s.x = W * (0.25 + Math.random() * 0.55);
              s.y = H * (0.65 + Math.random() * 0.25);
              s.alpha = p.base;
            }
            break;
          case 'clouds': {
            s.alpha = p.base * (0.82 + 0.18 * Math.sin(time * p.drift * 2.6 + p.phase));
            if (s.x > W + 620) {
              s.x = -620;
              s.y = H * (0.2 + Math.random() * 0.72);
            }
            if (s.y < -320) s.y = H + 300;
            else if (s.y > H + 320) s.y = -300;
            break;
          }
          case 'birds': {
            const baseS = p.sx ?? 1;
            const flap = 0.55 + 0.45 * Math.abs(Math.sin(time * 9 + p.phase));
            s.scale.set(baseS, baseS * flap);
            s.alpha = p.base;
            s.rotation = Math.sin(time * 1.2 + p.phase) * 0.1;
            if (s.x > W + 50) {
              s.x = -40;
              s.y = H * (0.06 + Math.random() * 0.46);
            } else if (s.x < -50) {
              s.x = W + 40;
              s.y = H * (0.06 + Math.random() * 0.46);
            }
            if (s.y < H * 0.03) p.vy = Math.abs(p.vy);
            else if (s.y > H * 0.58) p.vy = -Math.abs(p.vy);
            break;
          }
          case 'sparkles': {
            const tw = Math.sin(time * p.drift * 2.2 + p.phase);
            s.alpha = Math.max(0, tw) * p.base;
            s.scale.set(0.5 + Math.max(0, tw) * 0.7);
            break;
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
//  GardenWorld
// ---------------------------------------------------------------------------

export class GardenWorld {
  private app: Application | null = null;
  private viewport: Viewport | null = null;
  private bgSprite: Sprite | null = null;
  private actorsLayer = new Container();
  private fxLayer = new Container();
  private ambient = new AmbientSystem();
  private waterLayer: Container | null = null;
  private waterSprites: Array<{ spr: TilingSprite; vx: number; vy: number; speed: number; baseAlpha: number; pulse: number }> = [];
  private slotOffsets: Vec2[] | null = null;
  private slotOffsetsW = 0;
  private crowdEntries: Array<{ actor: Actor; body: CrowdBody }> = [];
  private crowdBodies: CrowdBody[] = [];
  private crowdTargets: Array<WalkerSteer | null> = [];
  private crowdStill: CrowdBody[] = [];
  private actors = new Map<string, Actor>();
  private map: MapManifest | null = null;
  private nav: NavGrid | null = null;
  private lightWorld: NavPoint | null = null;
  private sessions: SessionView[] = [];
  private selectedId: string | null = null;
  private tweens: Tween[] = [];
  private elapsed = 0;
  private ready = false;
  private destroyed = false;
  private resizeObs: ResizeObserver | null = null;
  private initialScale = 1;
  private minScale = 0.2;
  private maxScale = 2;
  private needsInitialCamera = true;
  private mapNonce = 0;
  private ambientEnabled = true;
  private reduced: boolean;
  private pointerDown: { x: number; y: number } | null = null;
  private dragDistance = 0;

  constructor(private opts: GardenWorldOptions) {
    this.reduced = Boolean(opts.reducedMotion);
    this.actorsLayer.sortableChildren = true;
    this.fxLayer.eventMode = 'none';
    this.ambient.layer.eventMode = 'none';
  }

  async init(): Promise<void> {
    const app = new Application();
    const w = Math.max(1, this.opts.container.clientWidth);
    const h = Math.max(1, this.opts.container.clientHeight);
    await Promise.all([
      loadGameAssets(),
      loadRoleSheets(),
      app.init({
        width: w,
        height: h,
        backgroundAlpha: 0,
        antialias: false,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        roundPixels: false,
        preference: 'webgl',
        powerPreference: 'high-performance',
        resizeTo: this.opts.container,
      }),
    ]);
    if (this.destroyed) {
      app.destroy(true);
      return;
    }
    this.app = app;
    this.opts.container.appendChild(app.canvas);
    app.canvas.style.display = 'block';
    app.canvas.style.touchAction = 'none';
    app.canvas.setAttribute('aria-label', 'Agent Garden diorama');
    app.canvas.addEventListener('pointerdown', this.handlePointerDown);
    app.canvas.addEventListener('pointermove', this.handlePointerMove);
    app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const viewport = new Viewport({
      screenWidth: w,
      screenHeight: h,
      worldWidth: 1920,
      worldHeight: 1080,
      events: app.renderer.events,
      passiveWheel: false,
    });
    this.viewport = viewport;
    app.stage.addChild(viewport);
    viewport.eventMode = 'static';
    viewport
      .drag({ mouseButtons: 'left', wheel: false, pressDrag: true, underflow: 'center' })
      .pinch()
      .wheel({ smooth: 4, percent: -0.14 })
      .decelerate({ friction: 0.93 })
      .clamp({ direction: 'all', underflow: 'center' })
      .clampZoom({ minScale: this.minScale, maxScale: this.maxScale });
    viewport.on('moved', () => {
      this.dragDistance += 2;
    });

    viewport.addChild(this.actorsLayer, this.fxLayer);
    app.ticker.add(this.tick);

    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(this.opts.container);

    if (this.map) {
      await this.setMap(this.map);
      if (this.destroyed) return;
    }
    if (this.destroyed) return;
    this.ready = true;
    this.opts.onReady?.();
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
    this.dragDistance = 0;
  };
  private handlePointerMove = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    const d = Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y);
    if (d > this.dragDistance) this.dragDistance = d;
  };

  private wasDrag(): boolean {
    return this.dragDistance > 7;
  }

  private cameraBounds() {
    return { W: this.map?.width ?? 1920, H: this.map?.height ?? 1080 };
  }

  /**
   * Zoom limits derived from cover = max(w/W, h/H): minScale = cover * 1.002
   * (never letterboxed / never empty side bars), maxScale = cover * 3.8,
   * initial = cover * 1.05, clamped with underflow 'center'.
   */
  private computeScales() {
    const vp = this.viewport;
    const app = this.app;
    if (!vp || !app) return;
    const w = app.screen.width;
    const h = app.screen.height;
    const { W, H } = this.cameraBounds();
    const cover = Math.max(w / W, h / H);
    // Never zoom out past the image: the minimum zoom is COVER so the background
    // always fills the viewport edge to edge (no empty side bars).
    this.minScale = cover * 1.002;
    this.maxScale = cover * 3.8;
    this.initialScale = cover * 1.05;
  }

  private applyZoomLimits() {
    const vp = this.viewport;
    if (!vp) return;
    vp.clampZoom({ minScale: this.minScale, maxScale: this.maxScale });
    vp.clamp({ direction: 'all', underflow: 'center' });
  }

  private handleResize() {
    const app = this.app;
    const vp = this.viewport;
    if (!app || !vp || !this.map) return;
    const w = Math.max(1, this.opts.container.clientWidth);
    const h = Math.max(1, this.opts.container.clientHeight);
    app.renderer.resize(w, h, Math.min(window.devicePixelRatio || 1, 2));
    vp.resize(w, h);
    const prevInitial = this.initialScale;
    this.computeScales();
    this.applyZoomLimits();
    if (this.needsInitialCamera) {
      this.resetCamera();
    } else if (prevInitial > 0 && Math.abs(vp.scale.x - prevInitial) < 0.001) {
      vp.setZoom(this.initialScale);
    }
    vp.clamp({ direction: 'all', underflow: 'center' });
  }

  private resetCamera() {
    const vp = this.viewport;
    const app = this.app;
    if (!vp || !app || !this.map) return;
    this.computeScales();
    this.applyZoomLimits();
    const { W, H } = this.cameraBounds();
    vp.setZoom(this.initialScale);
    const kiosk = this.map.stations.find((s) => s.kind === 'kiosk');
    const cx = (kiosk ? kiosk.at[0] : 0.5) * W;
    const cy = (kiosk ? kiosk.at[1] - 0.05 : 0.5) * H;
    vp.moveCenter(cx, cy);
    this.needsInitialCamera = false;
  }

  /** Load a map, swap the background and re-seat every actor. */
  async setMap(map: MapManifest): Promise<void> {
    const app = this.app;
    const vp = this.viewport;
    if (!app || !vp) {
      this.map = map;
      return;
    }
    this.map = map;
    this.destroyWater();
    const nonce = ++this.mapNonce;
    let texture: Texture | null = null;
    try {
      texture = (await Assets.load(map.background)) as Texture;
    } catch (err) {
      console.warn('[agent-garden] failed to load background', map.background, err);
    }
    if (this.destroyed || nonce !== this.mapNonce) return;
    this.nav = new NavGrid(map.width, map.height, map.nav);
    this.lightWorld = map.light ? { x: map.light[0] * map.width, y: map.light[1] * map.height } : null;
    for (const a of this.actors.values()) a.destroy();
    this.actors.clear();
    // In-flight FX tweens are world-space and clean up their own sprites when
    // they finish, so let them complete instead of leaking frozen sprites.
    this.bgSprite?.destroy();
    this.bgSprite = null;
    if (texture) {
      texture.source.scaleMode = 'linear';
      texture.source.autoGenerateMipmaps = true;
      const bg = new Sprite(texture);
      bg.x = 0;
      bg.y = 0;
      bg.width = map.width;
      bg.height = map.height;
      bg.eventMode = 'static';
      bg.on('pointertap', () => {
        if (!this.wasDrag()) this.opts.onSelect(null);
      });
      vp.addChildAt(bg, 0);
      this.bgSprite = bg;
    }
    vp.worldWidth = map.width;
    vp.worldHeight = map.height;
    this.buildWater(map);
    this.ambient.configure(map, this.fxLayer, this.reduced);
    this.applyAmbientVisibility();
    this.computeScales();
    this.needsInitialCamera = true;
    this.resetCamera();
    this.syncActors(true);
  }

  setSessions(sessions: SessionView[]) {
    this.sessions = sessions;
    this.syncActors(false);
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    for (const [aid, actor] of this.actors) actor.setSelected(aid === id);
  }

  setAmbient(enabled: boolean) {
    this.ambientEnabled = enabled;
    this.applyAmbientVisibility();
  }

  private applyAmbientVisibility() {
    this.ambient.layer.visible = this.ambientEnabled;
  }

  setReducedMotion(v: boolean) {
    this.reduced = v;
    if (this.map) {
      this.ambient.configure(this.map, this.fxLayer, this.reduced);
      this.applyAmbientVisibility();
    }
  }

  // ---------- water overlay ----------

  private buildWater(map: MapManifest): void {
    const vp = this.viewport;
    const water = map.water;
    if (!vp || !water || !water.areas?.length) return;
    const layer = new Container();
    layer.eventMode = 'none';
    layer.zIndex = 1;
    const mask = new Graphics();
    mask.eventMode = 'none';
    for (const poly of water.areas) {
      if (!poly || poly.length < 3) continue;
      const flat: number[] = [];
      for (const [x, y] of poly) flat.push(x * map.width, y * map.height);
      mask.poly(flat).fill({ color: 0xffffff });
    }
    layer.addChild(mask);
    const tex = waterRippleTexture();
    const defs = [
      { scale: 0.25, alpha: 0.22, speed: 17, tint: 0xffffff },
      { scale: 0.44, alpha: 0.13, speed: 10, tint: 0xcdeeff },
    ];
    for (const def of defs) {
      const spr = new TilingSprite({ texture: tex, width: map.width, height: map.height });
      spr.tileScale.set(def.scale);
      spr.alpha = def.alpha;
      spr.blendMode = 'screen';
      spr.tint = def.tint;
      spr.eventMode = 'none';
      spr.mask = mask;
      layer.addChild(spr);
      this.waterSprites.push({
        spr,
        vx: water.flow[0],
        vy: water.flow[1],
        speed: def.speed,
        baseAlpha: def.alpha,
        pulse: Math.random() * 6,
      });
    }
    this.waterLayer = layer;
    vp.addChildAt(layer, 1);
  }

  private destroyWater(): void {
    if (this.waterLayer) {
      this.waterLayer.removeFromParent();
      this.waterLayer.destroy({ children: true });
      this.waterLayer = null;
    }
    this.waterSprites = [];
  }

  private updateWater(dt: number): void {
    if (this.waterSprites.length === 0) return;
    const t = this.elapsed;
    for (const w of this.waterSprites) {
      w.spr.tilePosition.x += w.vx * w.speed * dt;
      w.spr.tilePosition.y += w.vy * w.speed * dt;
      w.spr.alpha = w.baseAlpha * (0.82 + 0.18 * Math.sin(t * 0.7 + w.pulse));
    }
  }

  // ---------- crowd avoidance ----------

  private getSlotOffsets(width: number): Vec2[] {
    if (this.slotOffsets && this.slotOffsetsW === width) return this.slotOffsets;
    const stepX = Math.max(38, width * 0.029);
    const stepY = Math.max(27, width * 0.023);
    const list: Array<{ x: number; y: number; d: number }> = [];
    for (let gy = -2; gy <= 4; gy++) {
      for (let gx = -5; gx <= 5; gx++) {
        list.push({ x: gx * stepX, y: gy * stepY, d: gx * gx * 1.35 + gy * gy });
      }
    }
    list.sort((a, b) => a.d - b.d || Math.abs(a.x) - Math.abs(b.x) || a.y - b.y || a.x - b.x);
    this.slotOffsets = list.map(({ x, y }) => ({ x, y }));
    this.slotOffsetsW = width;
    return this.slotOffsets;
  }

  /** Move an actor by a small crowd offset only while staying on walkable ground. */
  private nudgeWalkable(actor: Actor, dx: number, dy: number): boolean {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
    if (Math.abs(dx) + Math.abs(dy) < 1e-4) return false;
    let mx = dx;
    let my = dy;
    if (this.nav) {
      const x = actor.pos.x;
      const y = actor.pos.y;
      if (this.nav.isWalkable(x + mx, y + my)) {
        // full lateral step fits
      } else if (this.nav.isWalkable(x + dx, y)) {
        my = 0;
      } else if (this.nav.isWalkable(x, y + dy)) {
        mx = 0;
      } else {
        return false; // blocked by wall/water: never snap or teleport
      }
    }
    actor.nudge(mx, my);
    return true;
  }

  private applyCrowd(dt: number): void {
    const entries = this.crowdEntries;
    let n = 0;
    for (const [id, actor] of this.actors) {
      if (actor.dying) continue;
      const h = actor.heading();
      let e = entries[n];
      if (!e) {
        e = { actor, body: { id, x: 0, y: 0, moving: false, hx: 0, hy: 0 } };
        entries[n] = e;
      }
      e.actor = actor;
      const b = e.body;
      b.id = id;
      b.x = actor.pos.x;
      b.y = actor.pos.y;
      b.moving = actor.walking;
      b.hx = actor.walking ? h.x : 0;
      b.hy = actor.walking ? h.y : 0;
      n++;
    }
    if (entries.length > n) entries.length = n;
    if (n < 2) {
      if (n === 1) {
        const actor = entries[0].actor;
        actor.speedScale = 1;
        actor.steerX = 0;
        actor.steerY = 0;
      }
      return;
    }

    const bodies = this.crowdBodies;
    bodies.length = n;
    const targets = this.crowdTargets;
    targets.length = n;
    for (let i = 0; i < n; i++) {
      const b = entries[i].body;
      bodies[i] = b;
      targets[i] = null;
    }
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.moving) targets[i] = walkerSteering(b, bodies, { spacing: STEER_SPACING });
    }
    const steerK = 1 - Math.exp(-dt * STEER_EASE_RATE);
    const speedK = 1 - Math.exp(-dt * SPEED_EASE_RATE);

    for (let i = 0; i < n; i++) {
      const e = entries[i];
      const actor = e.actor;
      const st = targets[i];
      if (!st) {
        actor.speedScale = 1;
        actor.steerX = 0;
        actor.steerY = 0;
        continue;
      }
      actor.speedScale += (st.speed - actor.speedScale) * speedK;
      actor.steerX += (st.steerX - actor.steerX) * steerK;
      actor.steerY += (st.steerY - actor.steerY) * steerK;
      // Small checked side-step; waypoints keep pulling the actor back to its route.
      const vx = actor.steerX * CROWD_LATERAL_SPEED * dt;
      const vy = actor.steerY * CROWD_LATERAL_SPEED * dt;
      if (vx !== 0 || vy !== 0) this.nudgeWalkable(actor, vx, vy);
      e.body.x = actor.pos.x;
      e.body.y = actor.pos.y;
    }

    // Only stationary bodies settle overlaps with each other (walkers steer, so
    // they are never shoved backward along their path or snapped across walls).
    const still = this.crowdStill;
    still.length = 0;
    for (let i = 0; i < n; i++) {
      const b = entries[i].body;
      if (!b.moving) still.push(b);
    }
    if (still.length < 2) return;
    const fixes = resolveOverlaps(still, { spacing: OVERLAP_SPACING, maxPush: 6 });
    for (const [id, f] of fixes) {
      const actor = this.actors.get(id);
      if (!actor || actor.walking || actor.dying) continue;
      this.nudgeWalkable(actor, f.x, f.y);
    }
  }

  // ---------- station targeting ----------

  private stationTargets(sessions: SessionView[]): Map<string, NavPoint> {
    const map = this.map;
    const out = new Map<string, NavPoint>();
    if (!map) return out;
    const { W, H } = this.cameraBounds();
    const kioskStation = map.stations.find((s) => s.kind === 'kiosk') ?? map.stations[0];
    const rest = map.rest?.length ? map.rest : [kioskStation.at];
    const occupied: Vec2[] = [];
    const stationUse: Record<string, number> = {};
    const offsets = this.getSlotOffsets(W);

    const ordered = [...sessions].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    for (const s of ordered) {
      const keeperRoot = s.isRoot && s.delegator;
      const isResting = !keeperRoot && (s.state === 'resting' || s.state === 'done' || s.state === 'failed');
      if (isResting) {
        const h = hash32(s.id);
        const anchor = { x: rest[h % rest.length][0] * W, y: rest[h % rest.length][1] * H };
        const off = pickFreeSlot(anchor, offsets, occupied, 54);
        const pt = { x: anchor.x + off.x, y: anchor.y + off.y };
        out.set(s.id, pt);
        occupied.push(pt);
        continue;
      }
      const st =
        pickStation(
          { stations: map.stations },
          { isRoot: s.isRoot, role: s.role, children: s.children, delegator: s.delegator },
          stationUse,
        ) ?? kioskStation;
      stationUse[st.id] = (stationUse[st.id] ?? 0) + 1;
      const anchor = { x: st.at[0] * W, y: st.at[1] * H };
      const off = pickFreeSlot(anchor, offsets, occupied, 54);
      const pt = { x: anchor.x + off.x, y: anchor.y + off.y };
      out.set(s.id, pt);
      occupied.push(pt);
    }
    return out;
  }

  private kioskPoint(): NavPoint {
    const { W, H } = this.cameraBounds();
    const kiosk = this.map?.stations.find((s) => s.kind === 'kiosk');
    return { x: (kiosk?.at[0] ?? 0.5) * W, y: (kiosk?.at[1] ?? 0.6) * H };
  }

  private syncActors(fresh: boolean) {
    const map = this.map;
    if (!map || !this.app) return;
    const now = performance.now();
    const targets = this.stationTargets(this.sessions);
    const seen = new Set<string>();

    for (const s of this.sessions) {
      seen.add(s.id);
      const target = targets.get(s.id) ?? this.kioskPoint();
      const existing = this.actors.get(s.id);
      if (existing && !existing.dying) {
        existing.setSession(s, now);
        existing.assignTarget(target, now, this.nav);
      } else if (!existing) {
        const kiosk = this.kioskPoint();
        const h = hash32(s.id);
        const offsetX = ((h % 11) - 5) * 9;
        const offsetY = (((h >> 4) % 7) - 1) * 5;
        const startRaw = fresh ? target : { x: kiosk.x + offsetX, y: kiosk.y + offsetY + 6 };
        const start = this.nav ? this.nav.nearestWalkable(startRaw.x, startRaw.y) : startRaw;
        const actor = new Actor(s, start, now, {
          onTap: (sess) => {
            if (!this.wasDrag()) this.opts.onSelect(sess.id);
          },
          onOver: (sess) => this.opts.onHover(sess),
          onOut: () => this.opts.onHover(null),
        });
        actor.root.zIndex = Math.round(start.y);
        actor.setSelected(s.id === this.selectedId);
        this.actorsLayer.addChild(actor.root);
        this.actors.set(s.id, actor);
        if (!fresh) {
          if (s.parentId) this.spawnTicket(this.kioskPoint(), target);
          else this.spawnSparkle(start.x, start.y - 50, 6, '#ffe08a');
        }
        actor.assignTarget(target, now, this.nav);
      }
    }

    for (const [id, actor] of this.actors) {
      if (!seen.has(id) && !actor.dying) {
        actor.dying = true;
        actor.dieAt = now;
        actor.root.removeAllListeners();
      }
    }

    if (this.selectedId && !seen.has(this.selectedId)) {
      this.selectedId = null;
      this.opts.onSelect(null);
    }
  }

  // ---------- FX ----------

  /** Queue a tween; returns false when the cap is hit so callers can drop the sprite. */
  private tween(dur: number, update: (p: number) => void, done?: () => void): boolean {
    if (this.tweens.length >= MAX_TWEENS) return false;
    this.tweens.push({ t: 0, dur, update, done });
    return true;
  }

  spawnSparkle(x: number, y: number, count = 6, color = '#ffe08a') {
    const tex = sparkTexture(color);
    for (let i = 0; i < count; i++) {
      const spr = new Sprite(tex);
      spr.anchor.set(0.5);
      spr.position.set(x, y);
      spr.blendMode = 'add';
      spr.scale.set(0.55);
      this.fxLayer.addChild(spr);
      const ang = (Math.PI * 2 * i) / Math.max(1, count) + Math.random() * 0.6;
      const dist = 22 + Math.random() * 34;
      const delay = Math.random() * 0.1;
      const queued = this.tween(0.62 + delay, (p) => {
        if (p < 0.2) {
          spr.alpha = p / 0.2;
          return;
        }
        const k = (p - 0.2) / 0.8;
        spr.x = x + Math.cos(ang) * dist * k;
        spr.y = y + Math.sin(ang) * dist * k - k * 22;
        spr.alpha = 1 - k;
        spr.scale.set(0.5 + k * 0.35);
      }, () => spr.destroy());
      if (!queued) spr.destroy();
    }
  }

  /** Floating emoji particle (signature work effects, tickets drops…). Works with shared textures. */
  floatEmoji(code: string, x: number, y: number, opts: { dx?: number; dy?: number; scale?: number; dur?: number; pop?: boolean } = {}) {
    const tex = emojiTexture(code);
    if (!tex) return;
    const spr = new Sprite(tex);
    spr.anchor.set(0.5);
    const base = (opts.scale ?? 0.5) * (72 / EMOJI_TEX_SIZE);
    spr.position.set(x, y);
    spr.scale.set(base * 0.5);
    this.fxLayer.addChild(spr);
    const dx = opts.dx ?? 0;
    const dy = opts.dy ?? -46;
    const dur = opts.dur ?? 0.85;
    const queued = this.tween(dur, (p) => {
      const e = easeOutCubic(p);
      spr.x = x + dx * e;
      spr.y = y + dy * e;
      spr.rotation = Math.sin(p * Math.PI * 2) * 0.12;
      const appear = Math.min(1, p / 0.18);
      spr.alpha = p > 0.65 ? 1 - (p - 0.65) / 0.35 : 1;
      spr.scale.set(base * (0.5 + 0.5 * easeOutCubic(appear)));
    }, () => spr.destroy());
    if (!queued) spr.destroy();
  }

  spawnTicket(from: NavPoint, to: NavPoint) {
    const tex = emojiTexture(EMOJI.envelope);
    if (!tex) {
      this.spawnSparkle(to.x, to.y - 60, 5, '#ffd873');
      return;
    }
    const env = new Sprite(tex);
    env.anchor.set(0.5);
    const envScale = 0.42 * (72 / EMOJI_TEX_SIZE);
    env.scale.set(envScale);
    this.fxLayer.addChild(env);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    const dur = Math.min(1.05, Math.max(0.5, dist / 900));
    const startY = from.y - 96;
    const endY = to.y - 70;
    const lift = Math.min(160, dist * 0.22);
    const queued = this.tween(dur, (p) => {
      const e = easeInOutSine(p);
      const x = from.x + dx * e;
      const y = startY + (endY - startY) * e - Math.sin(Math.PI * e) * lift;
      env.x = x;
      env.y = y;
      env.rotation = Math.sin(p * Math.PI) * 0.4 * (dx >= 0 ? 1 : -1);
      env.scale.set(envScale * (0.9 + 0.2 * Math.sin(p * Math.PI)));
      env.alpha = p > 0.92 ? (1 - p) / 0.08 : 0.4 + 0.6 * Math.min(1, p * 6);
    }, () => {
      env.destroy();
      this.spawnSparkle(to.x, endY + 10, 5, '#ffd873');
    });
    if (!queued) env.destroy();
  }

  private spawnWorkFx(actor: Actor) {
    const style = WORK_STYLES[actor.session.role] ?? WORK_STYLES.helper;
    const pt = actor.fxPoint();
    const code = style.fx[Math.floor(Math.random() * style.fx.length)];
    this.floatEmoji(code, pt.x, pt.y, {
      dx: (Math.random() - 0.3) * 26 * actor.facing,
      dy: -30 - Math.random() * 18,
      scale: style.fxScale,
      dur: 0.72,
    });
    if (Math.random() < 0.35) this.spawnSparkle(pt.x, pt.y + 10, 1, '#ffe6a0');
  }

  /** Fly the camera to an actor (called from the roster / inspector). */
  focusActor(sessionId: string) {
    const actor = this.actors.get(sessionId);
    const vp = this.viewport;
    if (!actor || !vp || !this.map) return;
    const targetScale = Math.max(vp.scale.x, Math.min(this.maxScale, this.initialScale * 1.35));
    this.focusPoint(actor.pos.x, actor.pos.y - 40, targetScale);
  }

  focusPoint(x: number, y: number, scale?: number) {
    const vp = this.viewport;
    if (!vp || !this.map) return;
    const { W, H } = this.cameraBounds();
    const targetScale = Math.min(this.maxScale, Math.max(this.minScale, scale ?? vp.scale.x));
    const cx = Math.max(0, Math.min(W, x));
    const cy = Math.max(0, Math.min(H, y));
    if (this.reduced) {
      vp.setZoom(targetScale);
      vp.moveCenter(cx, cy);
      return;
    }
    vp.animate({
      position: { x: cx, y: cy },
      scale: targetScale,
      time: 550,
      ease: easeInOutSine,
      removeOnInterrupt: true,
    });
  }

  zoomBy(factor: number) {
    const vp = this.viewport;
    if (!vp) return;
    const next = Math.min(this.maxScale, Math.max(this.minScale, vp.scale.x * factor));
    if (this.reduced) {
      vp.setZoom(next);
      vp.clamp({ direction: 'all', underflow: 'center' });
      return;
    }
    vp.animate({ scale: next, time: 180, ease: easeOutCubic, removeOnInterrupt: true });
  }

  resetView() {
    const vp = this.viewport;
    if (!vp || !this.map) return;
    if (this.reduced) {
      this.resetCamera();
      return;
    }
    const { W, H } = this.cameraBounds();
    const kiosk = this.map.stations.find((s) => s.kind === 'kiosk');
    const cx = (kiosk ? kiosk.at[0] : 0.5) * W;
    const cy = (kiosk ? kiosk.at[1] - 0.05 : 0.5) * H;
    vp.animate({ position: { x: cx, y: cy }, scale: this.initialScale, time: 450, ease: easeInOutSine, removeOnInterrupt: true });
  }

  getZoom() {
    return this.viewport?.scale.x ?? 1;
  }

  /** Debug snapshot for the browser console / automated checks. */
  debugState() {
    const vp = this.viewport;
    return {
      map: this.map?.id ?? null,
      camera: vp ? { x: vp.center.x, y: vp.center.y, scale: vp.scale.x, min: this.minScale, max: this.maxScale } : null,
      navCheck: this.nav
        ? Object.fromEntries(
            (this.map?.stations ?? []).map((st) => {
              const kiosk = this.map?.stations.find((x) => x.kind === 'kiosk') ?? st;
              const route = this.nav!.findPath(
                { x: kiosk.at[0] * (this.map?.width ?? 1920), y: kiosk.at[1] * (this.map?.height ?? 1080) },
                { x: st.at[0] * (this.map?.width ?? 1920), y: st.at[1] * (this.map?.height ?? 1080) },
              );
              return [st.kind, route.length];
            }),
          )
        : null,
      actors: [...this.actors.entries()].map(([id, a]) => ({
        id,
        title: a.session.title,
        agent: a.session.agent,
        role: a.session.role,
        harness: a.session.harness,
        state: a.session.state,
        x: Math.round(a.pos.x),
        y: Math.round(a.pos.y),
        targetX: Math.round(a.target.x),
        targetY: Math.round(a.target.y),
        walking: a.walking,
      })),
    };
  }

  /** Current bone pose of an actor's rig (used by tests + debugging). */
  rigPose(sessionId: string) {
    return this.actors.get(sessionId)?.rigDebug() ?? null;
  }

  /** World → CSS pixel screen position of an actor (used by tests + tooltips). */
  actorScreenPosition(sessionId: string): { x: number; y: number } | null {
    const actor = this.actors.get(sessionId);
    const vp = this.viewport;
    const app = this.app;
    if (!actor || !vp || !app) return null;
    const bounds = this.opts.container.getBoundingClientRect();
    const sx = (actor.pos.x - vp.left) * vp.scale.x + bounds.left;
    const sy = (actor.pos.y - 60 - vp.top) * vp.scale.y + bounds.top;
    return { x: sx, y: sy };
  }

  // ---------- main loop ----------

  private tick = (ticker: Ticker) => {
    const dt = Math.min(0.05, ticker.deltaMS / 1000);
    this.elapsed += dt;
    const now = performance.now();
    const { W, H } = this.cameraBounds();

    // viewport bounds for effect throttling
    const vp = this.viewport;
    let bounds: { x0: number; y0: number; x1: number; y1: number } | null = null;
    if (vp) {
      const halfW = app_half(vp, 'width');
      const halfH = app_half(vp, 'height');
      bounds = { x0: vp.center.x - halfW, y0: vp.center.y - halfH, x1: vp.center.x + halfW, y1: vp.center.y + halfH };
    }

    const crowd = this.actors.size > 28;
    for (const [id, actor] of this.actors) {
      const visible =
        !bounds ||
        (actor.pos.x > bounds.x0 - 170 &&
          actor.pos.x < bounds.x1 + 170 &&
          actor.pos.y > bounds.y0 - 240 &&
          actor.pos.y < bounds.y1 + 260);
      actor.update(dt, now, { light: this.lightWorld, bounds, crowd, hovered: id === this.selectedId, visible });
      if (visible && !actor.dying) this.emitLifeCues(actor, now);
      else actor.pendingCheer = false;
      // signature work effects, throttled & only near the viewport
      if (actor.session.state === 'working' && !actor.walking && !actor.dying) {
        actor.fxTimer -= dt;
        const onScreen = !bounds || (actor.pos.x > bounds.x0 - 120 && actor.pos.x < bounds.x1 + 120 && actor.pos.y > bounds.y0 - 60 && actor.pos.y < bounds.y1 + 180);
        if (actor.fxTimer <= 0 && onScreen && !this.reduced) {
          const style = WORK_STYLES[actor.session.role] ?? WORK_STYLES.helper;
          actor.fxTimer = style.fxRate * (0.75 + Math.random() * 0.5);
          this.spawnWorkFx(actor);
        } else if (actor.fxTimer <= -0.5) {
          actor.fxTimer = 0.1;
        }
      }
      if (actor.dying && now - actor.dieAt > 430) {
        actor.destroy();
        this.actors.delete(id);
      }
    }
    if (this.actors.size > 1) this.applyCrowd(dt);
    if (this.actors.size > 0) this.actorsLayer.sortDirty = true;

    this.updateWater(dt);

    // tweens (done callbacks may spawn new tweens)
    let ti = 0;
    while (ti < this.tweens.length) {
      const tw = this.tweens[ti];
      tw.t += dt;
      const p = Math.min(1, tw.t / tw.dur);
      tw.update(p);
      if (p >= 1) {
        this.tweens.splice(ti, 1);
        tw.done?.();
      } else {
        ti++;
      }
    }

    this.ambient.update(dt, W, H, this.elapsed);
  };

  /** Schedules gentle, throttled life cues for on-screen actors (audio engine gates overlaps). */
  private emitLifeCues(actor: Actor, now: number) {
    const onCue = this.opts.onCue;
    if (!onCue) return;
    const s = actor.session;
    if (actor.lifeState !== s.state) {
      actor.lifeState = s.state;
      actor.lifeWorkAt = now + 180 + Math.random() * 220;
      actor.lifeSnoreAt =
        now + SNORE_FIRST_MIN_MS + Math.random() * (SNORE_FIRST_MAX_MS - SNORE_FIRST_MIN_MS);
      actor.lifeStepAt = 0;
    }
    if (actor.pendingCheer) {
      actor.pendingCheer = false;
      onCue({ kind: 'done', role: s.role });
    }
    if (actor.walking) {
      if (now >= actor.lifeStepAt) {
        actor.lifeStepAt = now + STEP_INTERVAL_MS * (0.86 + Math.random() * 0.25);
        onCue({ kind: 'step', role: s.role });
      }
      return;
    }
    if (s.state === 'working') {
      if (now >= actor.lifeWorkAt) {
        actor.lifeWorkAt = now + workCueCadence(s.role) * 1000 * (0.86 + Math.random() * 0.28);
        onCue({ kind: 'work', role: s.role });
      }
    } else if ((s.state === 'resting' || s.state === 'done') && !(s.isRoot && s.delegator)) {
      if (now >= actor.lifeSnoreAt) {
        actor.lifeSnoreAt = now + SNORE_MIN_MS + Math.random() * (SNORE_MAX_MS - SNORE_MIN_MS);
        onCue({ kind: 'snore', role: s.role });
      }
    }
  }

  destroy() {
    this.destroyed = true;
    this.destroyWater();
    this.resizeObs?.disconnect();
    this.app?.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.app?.canvas.removeEventListener('pointermove', this.handlePointerMove);
    try {
      this.app?.destroy(true, { children: true });
    } catch {
      // already gone
    }
    this.app = null;
    this.viewport = null;
    this.actors.clear();
  }
}

function app_half(vp: Viewport, axis: 'width' | 'height'): number {
  const dim = axis === 'width' ? vp.screenWidth : vp.screenHeight;
  return dim / 2 / vp.scale.x;
}
