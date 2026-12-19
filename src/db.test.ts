import { describe, expect, it } from 'vitest';
import { normalizeUrl } from './db';

describe('normalizeUrl', () => {
  it('空欄は空のまま', () => expect(normalizeUrl('  ')).toBe(''));
  it('スキームがなければ https を補う', () => expect(normalizeUrl('example.com/a')).toBe('https://example.com/a'));
  it('http(s) はそのまま', () => expect(normalizeUrl('http://example.com/')).toBe('http://example.com/'));
  it('javascript: などは捨てる', () => expect(normalizeUrl('javascript:alert(1)')).toBe(''));
});
