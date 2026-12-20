import { describe, expect, it } from 'vitest';
import { fitSize } from './image';

describe('fitSize（画像を縮める大きさ）', () => {
  it('長辺を上限に合わせ、縦横の比は保つ', () => {
    expect(fitSize(1170, 2532, 1600)).toEqual({ w: 739, h: 1600 });
    expect(fitSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
  });
  it('小さい画像は広げない', () => {
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
  });
});
