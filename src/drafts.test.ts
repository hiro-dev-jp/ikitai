import { afterEach, describe, expect, it, vi } from 'vitest';

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('下書きの一時保存（ログインし直すとき）', () => {
  it('保存した下書きを戻せる。同じページ内で2回取り出しても同じ値（StrictMode 対策）で、保存場所からは消える', async () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    const { takeDraft } = await import('./drafts');
    storage.setItem('ikitai:draft:add-manual', JSON.stringify({ name: 'こもれび食堂' }));
    const isObj = (v: unknown): v is { name: string } => typeof v === 'object' && v !== null && 'name' in v;
    expect(takeDraft('add-manual', isObj)).toEqual({ name: 'こもれび食堂' });
    expect(takeDraft('add-manual', isObj)).toEqual({ name: 'こもれび食堂' });
    expect(storage.getItem('ikitai:draft:add-manual')).toBeNull();
  });

  it('形の合わない下書きは捨てる。使い終わったら戻らない', async () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    const { takeDraft, forgetDraft } = await import('./drafts');
    const isObj = (v: unknown): v is { name: string } => typeof v === 'object' && v !== null && 'name' in v;
    storage.setItem('ikitai:draft:x', '"壊れた値"');
    expect(takeDraft('x', isObj)).toBeNull();
    storage.setItem('ikitai:draft:y', JSON.stringify({ name: 'a' }));
    expect(takeDraft('y', isObj)).not.toBeNull();
    forgetDraft('y');
    expect(takeDraft('y', isObj)).toBeNull();
  });
});
