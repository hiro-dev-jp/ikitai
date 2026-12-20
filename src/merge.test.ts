import { describe, expect, it } from 'vitest';
import { mergeRemote, toPlainPlace, type CachedPlace } from './merge';
import type { RemotePlace } from './types';

const remote = (over: Partial<RemotePlace> = {}): RemotePlace => ({
  id: 'p1',
  name: 'こもれび食堂',
  url: '',
  area: '駅前',
  category: 'グルメ',
  tags: [],
  desire: 2,
  memo: '',
  status: '行きたい',
  visitedAt: null,
  visitMemo: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  createdBy: 'family-a@example.com',
  updatedBy: 'family-a@example.com',
  deletedAt: null,
  version: 1,
  ...over,
});

describe('mergeRemote', () => {
  it('新しく届いたものはそのまま入れる', () => {
    expect(mergeRemote(undefined, remote())).toEqual({ ...remote(), lastSuggestedAt: null });
  });

  it('端末の lastSuggestedAt（週末提案の記録）は残す', () => {
    const old: CachedPlace = { ...remote(), lastSuggestedAt: '2026-12-19T00:00:00.000Z' };
    expect(mergeRemote(old, remote({ memo: '更新', version: 2 }))).toMatchObject({ memo: '更新', version: 2, lastSuggestedAt: '2026-12-19T00:00:00.000Z' });
  });

  it('削除フラグが立っていれば、削除済みの印として残す（画面には出さない）', () => {
    const r = mergeRemote({ ...remote(), lastSuggestedAt: null }, remote({ deletedAt: '2026-12-20T00:00:00.000Z', version: 2 }));
    expect(r).toMatchObject({ deletedAt: '2026-12-20T00:00:00.000Z', version: 2 });
  });

  it('キャッシュのほうが新しければ、遅れて届いた古い内容で巻き戻さない', () => {
    expect(mergeRemote({ ...remote({ version: 3 }), lastSuggestedAt: null }, remote({ version: 2 }))).toBe('skip');
  });

  it('バックアップには端末内版と同じ項目だけを入れる（メールアドレスは入れない）', () => {
    const plain = toPlainPlace({ ...remote(), lastSuggestedAt: null });
    expect(Object.keys(plain)).not.toContain('createdBy');
    expect(JSON.stringify(plain)).not.toContain('@');
  });
});
