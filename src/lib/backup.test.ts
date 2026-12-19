import { describe, expect, it } from 'vitest';
import { backupFileName, normDateOnly, normIsoDateTime, parseBackup, toBackupJson } from './backup';
import type { Place } from '../types';

const place: Place = {
  id: 'p1',
  name: 'こもれび食堂',
  url: 'https://example.com/',
  area: '駅前',
  category: 'グルメ',
  tags: ['駐車場あり'],
  desire: 3,
  memo: '日替わり',
  status: 'また行きたい',
  visitedAt: '2026-11-03',
  visitMemo: 'おいしかった',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-11-03T00:00:00.000Z',
  lastSuggestedAt: null,
};

describe('バックアップ', () => {
  it('書き出したものをそのまま読み戻せる', () => {
    const r = parseBackup(toBackupJson([place]));
    expect(r).toEqual({ ok: true, places: [place], skipped: 0 });
  });

  it('ファイル名に日付が入る', () => {
    expect(backupFileName(new Date(2026, 11, 20))).toBe('ikitai-backup-20261220.json');
  });

  it('JSON でなければエラー', () => {
    expect(parseBackup('not json').ok).toBe(false);
  });

  it('別アプリの JSON はエラー', () => {
    expect(parseBackup(JSON.stringify([place])).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'other', version: 1, places: [] })).ok).toBe(false);
  });

  it('未対応の版はエラー', () => {
    expect(parseBackup(JSON.stringify({ app: 'ikitai', version: 2, places: [] })).ok).toBe(false);
  });

  it('版数が変な値でも例外を投げない', () => {
    expect(parseBackup('{"app":"ikitai","version":{"toString":null},"places":[]}').ok).toBe(false);
  });

  it('日時は ISO 形式だけ受け付ける', () => {
    expect(normIsoDateTime('2026-12-20T09:00:00.000Z')).toBe('2026-12-20T09:00:00.000Z');
    expect(normIsoDateTime('2026-12-20T18:00:00+09:00')).toBe('2026-12-20T09:00:00.000Z');
    expect(normIsoDateTime('1')).toBeNull();
    expect(normIsoDateTime('2026-12-20')).toBeNull();
  });

  it('行った日は実在する YYYY-MM-DD だけ', () => {
    expect(normDateOnly('2026-02-28')).toBe('2026-02-28');
    expect(normDateOnly('2026-02-30')).toBeNull();
    expect(normDateOnly('2026/02/01')).toBeNull();
  });

  it('createdAt が不正な件は取り込まない', () => {
    const r = parseBackup(JSON.stringify({ app: 'ikitai', version: 1, places: [{ ...place, createdAt: '1' }] }));
    expect(r.ok && r.skipped).toBe(1);
  });

  it('壊れた件は飛ばして数える', () => {
    const json = JSON.stringify({
      app: 'ikitai',
      version: 1,
      places: [place, { ...place, id: 'p2', name: '' }, { ...place, id: 'p3', category: '温泉' }, { ...place }],
    });
    const r = parseBackup(json);
    expect(r.ok && r.places.map((p) => p.id)).toEqual(['p1']);
    expect(r.ok && r.skipped).toBe(3); // 名前なし・不正カテゴリ・id 重複
  });

  it('任意項目が欠けていれば既定値で補う', () => {
    const { id, name, category, status, createdAt } = place;
    const r = parseBackup(JSON.stringify({ app: 'ikitai', version: 1, places: [{ id, name, category, status, createdAt, tags: ['駐車場あり', 'ペットOK'] }] }));
    expect(r.ok && r.places[0]).toMatchObject({ url: '', tags: ['駐車場あり'], desire: 2, visitedAt: null, updatedAt: createdAt });
  });
});
