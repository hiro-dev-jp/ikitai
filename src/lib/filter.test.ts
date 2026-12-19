import { describe, expect, it } from 'vitest';
import { defaultFilter, filterPlaces, type StockFilter } from './filter';
import type { Place } from '../types';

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
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastSuggestedAt: null,
};

const places: Place[] = [
  { ...base, id: 'a', name: 'こもれび食堂', area: '駅前', category: 'グルメ', tags: ['駐車場あり'], desire: 1, createdAt: '2026-03-01T00:00:00.000Z', memo: '日替わりランチ' },
  { ...base, id: 'b', name: 'そよかぜカフェ', area: '湖畔', category: 'カフェ', tags: ['駐車場あり', '子連れOK'], desire: 3, createdAt: '2026-01-01T00:00:00.000Z' },
  { ...base, id: 'c', name: 'ひだまり公園', area: '駅前', category: '公園', tags: ['屋外', '無料'], desire: 3, status: '行った', createdAt: '2026-02-01T00:00:00.000Z' },
];

const run = (f: Partial<StockFilter>) => filterPlaces(places, { ...defaultFilter(), ...f }).map((p) => p.id);

describe('filterPlaces', () => {
  it('既定は新しい順で全件', () => expect(run({})).toEqual(['a', 'c', 'b']));
  it('古い順', () => expect(run({ sort: 'old' })).toEqual(['b', 'c', 'a']));
  it('行きたい度順（同じなら新しい順）', () => expect(run({ sort: 'desire' })).toEqual(['c', 'b', 'a']));

  it('キーワードは場所名・エリア・メモを対象にする', () => {
    expect(run({ keyword: 'カフェ' })).toEqual(['b']);
    expect(run({ keyword: '湖畔' })).toEqual(['b']);
    expect(run({ keyword: 'ランチ' })).toEqual(['a']);
  });
  it('前後の空白は無視し、文字列そのままで探す', () => {
    expect(run({ keyword: ' 食堂 ' })).toEqual(['a']);
    expect(run({ keyword: '駅前 公園' })).toEqual([]);
  });

  it('カテゴリ・エリア・状態で絞る', () => {
    expect(run({ category: 'グルメ' })).toEqual(['a']);
    expect(run({ area: '駅前' })).toEqual(['a', 'c']);
    expect(run({ status: '行った' })).toEqual(['c']);
  });
  it('タグはすべて含むもの', () => {
    expect(run({ tags: ['駐車場あり'] })).toEqual(['a', 'b']);
    expect(run({ tags: ['駐車場あり', '子連れOK'] })).toEqual(['b']);
  });
  it('条件は AND で組み合わさる', () => expect(run({ area: '駅前', tags: ['駐車場あり'] })).toEqual(['a']));
  it('元の配列を並べ替えない', () => {
    run({ sort: 'old' });
    expect(places.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });
});
