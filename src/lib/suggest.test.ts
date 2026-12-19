import { describe, expect, it } from 'vitest';
import { defaultCondition, filterCandidates, monthsSince, reasonFor, score, suggest, weightedSample, type SuggestCondition } from './suggest';
import type { Place } from '../types';

const NOW = new Date('2026-12-20T00:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const base: Place = {
  id: '',
  name: '',
  url: '',
  area: '',
  category: 'その他',
  tags: [],
  desire: 2,
  memo: '',
  status: '行きたい',
  visitedAt: null,
  visitMemo: '',
  createdAt: daysAgo(0),
  updatedAt: daysAgo(0),
  lastSuggestedAt: null,
};
const mk = (id: string, p: Partial<Place> = {}): Place => ({ ...base, id, name: id, ...p });
const cond = (c: Partial<SuggestCondition> = {}) => ({ ...defaultCondition(), ...c });
const zero = () => 0;

describe('filterCandidates', () => {
  const places = [
    mk('want', { area: '駅前', category: 'グルメ', tags: ['雨の日OK', '駐車場あり'] }),
    mk('again', { status: 'また行きたい', area: '駅前', tags: ['雨の日OK'] }),
    mk('went', { status: '行った' }),
    mk('skip', { status: '見送り' }),
  ];
  const ids = (c: Partial<SuggestCondition>) => filterCandidates(places, cond(c)).map((p) => p.id);

  it('未訪問のみ（既定）は「行きたい」だけ', () => expect(ids({})).toEqual(['want']));
  it('未訪問のみ OFF は「行きたい」「また行きたい」', () => expect(ids({ unvisitedOnly: false })).toEqual(['want', 'again']));
  it('行った・見送りは出ない', () => expect(ids({ unvisitedOnly: false })).not.toContain('went'));
  it('カテゴリで絞る（エリア・タグが同じでもカテゴリが違えば外れる）', () => {
    const same = { area: '駅前', tags: ['雨の日OK' as const] };
    const list = [mk('gourmet', { ...same, category: 'グルメ' }), mk('cafe', { ...same, category: 'カフェ' })];
    expect(filterCandidates(list, cond({ category: 'カフェ', area: '駅前', tags: ['雨の日OK'] })).map((p) => p.id)).toEqual(['cafe']);
  });
  it('エリア・カテゴリ・タグは AND', () => {
    expect(ids({ unvisitedOnly: false, area: '駅前', tags: ['雨の日OK'] })).toEqual(['want', 'again']);
    expect(ids({ unvisitedOnly: false, tags: ['雨の日OK', '駐車場あり'] })).toEqual(['want']);
    expect(ids({ unvisitedOnly: false, category: 'グルメ', area: '湖畔' })).toEqual([]);
  });
});

describe('score', () => {
  it('行きたい度×2 + 経過月数 + ランダム', () => {
    expect(score(mk('a', { desire: 3, createdAt: daysAgo(95) }), NOW, zero)).toBe(6 + 3);
    expect(score(mk('a', { desire: 1 }), NOW, () => 0.5)).toBe(2 + 0 + 1);
  });
  it('経過月数は 6 で頭打ち', () => {
    expect(score(mk('a', { desire: 1, createdAt: daysAgo(400) }), NOW, zero)).toBe(2 + 6);
  });
  it('直近7日以内に提案したものは半分', () => {
    expect(score(mk('a', { desire: 3, lastSuggestedAt: daysAgo(3) }), NOW, zero)).toBe(3);
  });
  it('8日前の提案は減衰しない', () => {
    expect(score(mk('a', { desire: 3, lastSuggestedAt: daysAgo(8) }), NOW, zero)).toBe(6);
  });
  it('monthsSince は30日単位', () => {
    expect(monthsSince(daysAgo(29), NOW)).toBe(0);
    expect(monthsSince(daysAgo(60), NOW)).toBe(2);
  });
});

describe('weightedSample', () => {
  it('重複なしで n 件', () => {
    const items = ['a', 'b', 'c', 'd'].map((item) => ({ item, weight: 1 }));
    const picked = weightedSample(items, 3, Math.random);
    expect(new Set(picked).size).toBe(3);
  });
  it('重いものほど選ばれやすい', () => {
    let heavy = 0;
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 2000; i++) {
      const [p] = weightedSample([{ item: 'light', weight: 1 }, { item: 'heavy', weight: 9 }], 1, rand);
      if (p === 'heavy') heavy++;
    }
    expect(heavy / 2000).toBeGreaterThan(0.85);
  });
});

describe('suggest', () => {
  it('最大3件、重複なし', () => {
    const places = Array.from({ length: 8 }, (_, i) => mk(`p${i}`));
    const r = suggest(places, cond(), { now: NOW });
    expect(r).toHaveLength(3);
    expect(new Set(r.map((s) => s.place.id)).size).toBe(3);
  });
  it('候補が3件未満ならある分だけ', () => {
    expect(suggest([mk('a'), mk('b')], cond(), { now: NOW })).toHaveLength(2);
  });
  it('候補0件なら空', () => {
    expect(suggest([mk('a', { status: '行った' })], cond(), { now: NOW })).toEqual([]);
  });
  it('直近に提案したものは出にくい', () => {
    let recentPicked = 0;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const places = [mk('recent', { lastSuggestedAt: daysAgo(1) }), mk('x'), mk('y'), mk('z')];
    for (let i = 0; i < 500; i++) {
      if (suggest(places, cond(), { now: NOW, random: rand, count: 1 })[0].place.id === 'recent') recentPicked++;
    }
    // 4件均等なら約25%。減衰で明らかに少なくなる
    expect(recentPicked / 500).toBeLessThan(0.18);
  });
});

describe('reasonFor', () => {
  it('一致した条件と経過を並べる', () => {
    const p = mk('a', { createdAt: daysAgo(95), tags: ['雨の日OK', '駐車場あり'] });
    expect(reasonFor(p, cond({ tags: ['雨の日OK', '駐車場あり'] }), NOW)).toBe('雨の日OK・駐車場あり・3か月前に登録');
  });
  it('条件なしなら経過だけ', () => {
    expect(reasonFor(mk('a', { createdAt: daysAgo(3) }), cond(), NOW)).toBe('3日前に登録');
  });
});
