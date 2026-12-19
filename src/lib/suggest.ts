import type { Category, Place, Tag } from '../types';
import { elapsedLabel } from './format';

/** 週末提案で選べるタグ（ブリーフ 4.1） */
export const SUGGEST_TAGS = ['雨の日OK', '駐車場あり', '子連れOK'] as const satisfies readonly Tag[];

export interface SuggestCondition {
  area: string; // '' はすべて
  category: Category | ''; // '' はすべて
  tags: Tag[]; // すべて含むもの
  unvisitedOnly: boolean;
}

export const defaultCondition = (): SuggestCondition => ({ area: '', category: '', tags: [], unvisitedOnly: true });

export interface Suggestion {
  place: Place;
  /** なぜ出たか（例: 雨の日OK・駐車場あり・3か月前に登録） */
  reason: string;
}

const DAY = 86_400_000;
/** 抽選の母集団にするスコア上位の件数 */
export const POOL_SIZE = 10;

/** 条件に合う候補（すべて AND） */
export function filterCandidates(places: Place[], c: SuggestCondition): Place[] {
  return places.filter((p) => {
    if (c.unvisitedOnly ? p.status !== '行きたい' : p.status !== '行きたい' && p.status !== 'また行きたい') return false;
    if (c.area && p.area !== c.area) return false;
    if (c.category && p.category !== c.category) return false;
    return c.tags.every((t) => p.tags.includes(t));
  });
}

/** 登録からの経過月数（30日で1か月） */
export function monthsSince(iso: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / (30 * DAY)));
}

/**
 * スコア = 行きたい度×2 + 経過月数（上限6）+ ランダム（0〜2）。
 * 直近7日以内に提案されたものは半分にする。
 */
export function score(p: Place, now: Date, random: () => number): number {
  const base = p.desire * 2 + Math.min(monthsSince(p.createdAt, now), 6) + random() * 2;
  const recent = p.lastSuggestedAt !== null && now.getTime() - new Date(p.lastSuggestedAt).getTime() < 7 * DAY;
  return recent ? base / 2 : base;
}

/** 重みに比例した確率で、重複なしに n 件選ぶ */
export function weightedSample<T>(items: { item: T; weight: number }[], n: number, random: () => number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (picked.length < n && pool.length > 0) {
    const total = pool.reduce((s, x) => s + x.weight, 0);
    let r = random() * total;
    let i = 0;
    while (i < pool.length - 1 && r >= pool[i].weight) {
      r -= pool[i].weight;
      i++;
    }
    picked.push(pool[i].item);
    pool.splice(i, 1);
  }
  return picked;
}

export function reasonFor(p: Place, c: SuggestCondition, now: Date): string {
  const parts: string[] = [];
  if (c.area) parts.push(c.area);
  if (c.category) parts.push(c.category);
  parts.push(...c.tags);
  parts.push(elapsedLabel(p.createdAt, now));
  return parts.join('・');
}

/** 週末の候補を最大 count 件選ぶ（純粋関数。now と random を渡せばテストで結果を固定できる） */
export function suggest(
  places: Place[],
  c: SuggestCondition,
  opts: { now?: Date; random?: () => number; count?: number } = {},
): Suggestion[] {
  const { now = new Date(), random = Math.random, count = 3 } = opts;
  const scored = filterCandidates(places, c)
    .map((p) => ({ item: p, weight: score(p, now, random) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, POOL_SIZE); // スコア上位から
  return weightedSample(scored, count, random).map((p) => ({ place: p, reason: reasonFor(p, c, now) }));
}
