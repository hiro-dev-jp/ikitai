import { describe, expect, it } from 'vitest';
import { onlyUrl } from './url';

describe('onlyUrl（かんたん登録で URL として読むか）', () => {
  it('URL だけなら URL として読む（前後の空白・改行は無視）', () => {
    expect(onlyUrl('  https://example.com/hidamari\n')).toBe('https://example.com/hidamari');
    expect(onlyUrl('http://example.com')).toBe('http://example.com');
  });
  it('文の中に URL があるだけなら文として読む', () => {
    expect(onlyUrl('ひだまりベーカリー https://example.com/hidamari')).toBeNull();
    expect(onlyUrl('example.com')).toBeNull();
    expect(onlyUrl('ftp://example.com')).toBeNull();
  });
});
