import { describe, expect, it } from 'vitest';
import { estimate } from './keywords';

describe('estimate（キーワード辞書）', () => {
  it('タグを部分一致で推定する', () => {
    expect(estimate('無料駐車場あり、キッズスペース完備').tags).toEqual(['駐車場あり', '子連れOK', '無料']);
  });

  it('ベビーカー・予約・雨の日', () => {
    expect(estimate('ベビーカーで入れる室内施設。要予約').tags).toEqual(['ベビーカー可', '予約必要', '雨の日OK']);
  });

  it('公園は屋外タグとカテゴリの両方に当たる', () => {
    expect(estimate('芝生の広い公園')).toEqual({ tags: ['屋外'], category: '公園' });
  });

  it('カテゴリ: カフェ・グルメ', () => {
    expect(estimate('自家焙煎コーヒーの店').category).toBe('カフェ');
    expect(estimate('人気の日替わりランチ').category).toBe('グルメ');
  });

  it('当てはまらなければ空', () => {
    expect(estimate('静かな美術館')).toEqual({ tags: [], category: undefined });
  });
});
