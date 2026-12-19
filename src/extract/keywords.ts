import type { Category, Tag } from '../types';

/** キーワード辞書（ブリーフ 4.3）。部分一致で推定する */
const TAG_WORDS: [Tag, string[]][] = [
  ['駐車場あり', ['駐車場']],
  ['子連れOK', ['子連れ', 'キッズ', '子ども']],
  ['ベビーカー可', ['ベビーカー']],
  ['予約必要', ['予約']],
  ['雨の日OK', ['雨の日', '屋内', '室内']],
  ['屋外', ['公園', '屋外', 'テラス']],
  ['無料', ['無料', '入場無料']],
];

// 上から順に見て、最初に当たったカテゴリを候補にする
const CATEGORY_WORDS: [Category, string[]][] = [
  ['カフェ', ['カフェ', 'コーヒー']],
  ['グルメ', ['ランチ', 'レストラン', '食堂', 'グルメ']],
  ['公園', ['公園']],
];

export interface Estimate {
  tags: Tag[];
  category?: Category;
}

export function estimate(text: string): Estimate {
  const tags = TAG_WORDS.filter(([, words]) => words.some((w) => text.includes(w))).map(([t]) => t);
  const category = CATEGORY_WORDS.find(([, words]) => words.some((w) => text.includes(w)))?.[0];
  return { tags, category };
}
