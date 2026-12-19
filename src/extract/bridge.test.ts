import { describe, expect, it } from 'vitest';
import { parseBridgeJson, stripToJson } from './bridge';

const one = {
  name: 'こもれび食堂',
  area: '駅前',
  category: 'グルメ',
  tags: ['駐車場あり', '子連れOK'],
  memo: '木の温もりある店内で日替わり定食',
  url: 'https://example.com/komorebi',
  confidence: { name: '高', area: '低', category: '中', tags: '高' },
};

describe('parseBridgeJson 正常系', () => {
  it('1件（配列）を読める', () => {
    const r = parseBridgeJson(JSON.stringify([one]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items).toHaveLength(1);
    expect(r.items[0].draft).toMatchObject({ name: 'こもれび食堂', area: '駅前', category: 'グルメ', tags: ['駐車場あり', '子連れOK'], desire: 2 });
  });

  it('1件（オブジェクト単体）も読める', () => {
    const r = parseBridgeJson(JSON.stringify(one));
    expect(r.ok && r.items.length).toBe(1);
  });

  it('複数件を読める', () => {
    const r = parseBridgeJson(JSON.stringify([one, { ...one, name: 'そよかぜ公園', category: '公園' }]));
    expect(r.ok && r.items.map((i) => i.draft.name)).toEqual(['こもれび食堂', 'そよかぜ公園']);
  });

  it('confidence が「低」の項目を要確認にする', () => {
    const r = parseBridgeJson(JSON.stringify([one]));
    expect(r.ok && r.items[0].uncertain).toEqual({ area: true });
  });

  it('場所名が空なら要確認にする', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, name: '' }]));
    expect(r.ok && r.items[0].uncertain.name).toBe(true);
  });
});

describe('コードブロック・前後の文', () => {
  it('```json で囲まれていても読める', () => {
    const r = parseBridgeJson('```json\n' + JSON.stringify([one], null, 2) + '\n```');
    expect(r.ok).toBe(true);
  });

  it('前後に説明文があっても読める', () => {
    const r = parseBridgeJson('抽出結果です。\n' + JSON.stringify([one]) + '\nご確認ください。');
    expect(r.ok).toBe(true);
  });

  it('stripToJson は言語名なしの ``` も外す', () => {
    expect(stripToJson('```\n[1]\n```')).toBe('[1]');
  });
});

describe('形式崩れ', () => {
  it('空欄はエラー', () => {
    const r = parseBridgeJson('   ');
    expect(r.ok).toBe(false);
  });

  it('壊れた JSON でも例外を投げずエラーを返す', () => {
    const r = parseBridgeJson('[{"name": "こもれび食堂", ');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('JSONとして読めませんでした');
  });

  it('JSON ではない文章はエラー', () => {
    expect(parseBridgeJson('すみません、画像が読めませんでした').ok).toBe(false);
  });

  it('空配列はエラー', () => {
    expect(parseBridgeJson('[]').ok).toBe(false);
  });

  it('要素がオブジェクトでないものだけならエラー', () => {
    expect(parseBridgeJson('["a", 1]').ok).toBe(false);
  });

  it('一部だけ壊れていれば読めた分を取り込み、注意を残す', () => {
    const r = parseBridgeJson(JSON.stringify([one, 'x']));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.items).toHaveLength(1);
      expect(r.items[0].notes[0]).toContain('2件目');
    }
  });
});

describe('不正なカテゴリ・タグの除外', () => {
  it('候補にないタグは外して注意を残す', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, tags: ['駐車場あり', 'ペットOK', 42] }]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items[0].draft.tags).toEqual(['駐車場あり']);
    expect(r.items[0].notes.join()).toContain('ペットOK');
  });

  it('候補にないカテゴリは「その他」にして要確認', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, category: '温泉' }]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items[0].draft.category).toBe('その他');
    expect(r.items[0].uncertain.category).toBe(true);
  });

  it('プロンプトのひな形のまま（"グルメ|カフェ|…"）でも「その他」になる', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, category: 'グルメ|カフェ|公園' }]));
    expect(r.ok && r.items[0].draft.category).toBe('その他');
  });

  it('不正な URL は外す', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, url: 'javascript:alert(1)' }]));
    expect(r.ok && r.items[0].draft.url).toBe('');
  });

  it('tags が配列でなくても落ちない', () => {
    const r = parseBridgeJson(JSON.stringify([{ ...one, tags: '駐車場あり' }]));
    expect(r.ok && r.items[0].draft.tags).toEqual([]);
  });
});
