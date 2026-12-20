import { describe, expect, it } from 'vitest';
import { parseBridgeJson } from '../extract/bridge';
import { advance, startReview, withOpIds } from './ReviewStep';

const items = () => {
  const r = parseBridgeJson(JSON.stringify([{ name: 'ひだまりベーカリー' }, { name: 'みどりの森公園' }]));
  if (!r.ok) throw new Error('parse');
  return r.items;
};

describe('確認の進め方（かんたん登録・AIブリッジ共通）', () => {
  it('件ごとに別々の二重保存防止 ID を持つ', () => {
    const r = startReview(items());
    expect(r.opIds).toHaveLength(2);
    expect(new Set(r.opIds).size).toBe(2);
  });

  it('進めても ID は変わらず、最後まで終わったら件数をまとめる', () => {
    const r = startReview(items());
    const a = advance(r, true);
    expect(a.next?.index).toBe(1);
    expect(a.next?.opIds).toEqual(r.opIds);
    const b = advance(a.next!, false);
    expect(b).toEqual({ next: null, saved: 1, skipped: 1 });
  });

  it('下書きから戻したときは ID をそのまま使い、無い・壊れていれば作り直す', () => {
    const r = startReview(items());
    const restored = JSON.parse(JSON.stringify(r));
    expect(withOpIds(restored).opIds).toEqual(r.opIds);
    const { opIds: _drop, ...old } = r;
    expect(withOpIds(old).opIds).toHaveLength(2);
    expect(withOpIds({ ...r, opIds: ['x'] }).opIds).toHaveLength(2);
  });
});
