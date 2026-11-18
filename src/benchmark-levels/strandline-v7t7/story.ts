import type { Vector3 } from 'three';
import type { EventBus } from '../../events';

// The engine bus carries the shared rail-shooter vocabulary. Strandline's own
// story — webbing dying back strand by strand, the jellyfish coming back to
// life — rides a small level-local channel keyed to the same bus instance, so
// gameplay, visuals, and audio all hear it without touching the engine.

export type StoryEvents = {
  /** The parent convulses and pumps a brood out through its pores. */
  pump: { wave: number; count: number };
  /** One brood member died; the web filament it fed withers. */
  websegment: { ring: number; index: number; remaining: number; worldPosition: Vector3 };
  /** A whole ring of webbing has died back. */
  ringdead: { ring: number; ringsLeft: number };
  /** The last ring is gone: the parent is bare and can be torn loose. */
  bare: undefined;
  /** The parent lost part of its grip and thrashes, unlockable for a breath. */
  flinch: { seconds: number };
  /** The parent is dead: the animal is free. */
  cleansed: { runTime: number };
  /** The deadline passed with the parent still dug in. */
  lost: { runTime: number };
  /** The parent spits spores. */
  spit: undefined;
};

type Handler<K extends keyof StoryEvents> = (payload: StoryEvents[K]) => void;

export type Latch = {
  /** Index into the world's strand table. */
  strand: number;
  /** Distance along the trail from the crown at the latch point. */
  d: number;
  /** Rest position on the strand (before sway). */
  point: Vector3;
};

export type StoryState = {
  /** 0..1 — how alive the animal is. Rises with every parasite cleared. */
  vitality: number;
  /** Segments left alive in each webbing ring. */
  ringSegments: number[];
  bossActive: boolean;
  /** Seconds until the parent pumps its next brood (Infinity when none is pending). */
  pumpIn: number;
  bare: boolean;
  cleansedAt: number | null;
  lostAt: number | null;
  /** Strand home of each live enemy, so a kill can send light down its strand. */
  homes: Map<number, Latch>;
};

export type Story = {
  state: StoryState;
  on<K extends keyof StoryEvents>(type: K, handler: Handler<K>): () => void;
  emit<K extends keyof StoryEvents>(type: K, payload: StoryEvents[K]): void;
  reset(): void;
};

export const RING_SEGMENTS = [5, 6, 6] as const;
export const BASE_VITALITY = 0.14;

const stories = new WeakMap<object, Story>();

function createStory(): Story {
  type AnyHandler = (payload: StoryEvents[keyof StoryEvents]) => void;
  const handlers: Partial<Record<keyof StoryEvents, Set<AnyHandler>>> = {};
  const state: StoryState = {
    vitality: BASE_VITALITY,
    ringSegments: [...RING_SEGMENTS],
    bossActive: false,
    pumpIn: Infinity,
    bare: false,
    cleansedAt: null,
    lostAt: null,
    homes: new Map(),
  };
  return {
    state,
    on(type, handler) {
      const bucket = (handlers[type] ??= new Set<AnyHandler>());
      const anyHandler = handler as AnyHandler;
      bucket.add(anyHandler);
      return () => bucket.delete(anyHandler);
    },
    emit(type, payload) {
      const bucket = handlers[type];
      if (!bucket) return;
      for (const handler of bucket) handler(payload);
    },
    reset() {
      state.vitality = BASE_VITALITY;
      state.ringSegments = [...RING_SEGMENTS];
      state.bossActive = false;
      state.pumpIn = Infinity;
      state.bare = false;
      state.cleansedAt = null;
      state.lostAt = null;
      state.homes.clear();
    },
  };
}

/** One story channel per engine bus (i.e. per mounted level instance). */
export function storyFor(bus: EventBus): Story {
  let story = stories.get(bus);
  if (!story) {
    story = createStory();
    stories.set(bus, story);
  }
  return story;
}
