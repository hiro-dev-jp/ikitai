import { emptyDraft, isCategory, isTag, type PlaceDraft, type Tag } from '../types';
import { normalizeUrl } from '../db';

/** 確認フォームで「要確認」として目立たせる項目 */
export type Uncertain = Partial<Record<keyof PlaceDraft, boolean>>;

export interface BridgeItem {
  draft: PlaceDraft;
  uncertain: Uncertain;
  /** 取り込み時に除外・補正した内容（例: 不正なタグ） */
  notes: string[];
}

export type BridgeResult = { ok: true; items: BridgeItem[] } | { ok: false; error: string };

const CONFIDENCE_KEYS = ['name', 'area', 'category', 'tags'] as const;

/** ```json ... ``` などのコードブロック記号と、前後の説明文を取り除いて JSON 部分だけにする */
export function stripToJson(text: string): string {
  let s = text.trim();
  const fence = /```[a-zA-Z]*\s*([\s\S]*?)```/.exec(s);
  if (fence) s = fence[1].trim();
  // 先頭の [ または { から、対応する最後の ] または } までを取り出す
  const start = s.search(/[[{]/);
  if (start === -1) return s;
  const close = s[start] === '[' ? ']' : '}';
  const end = s.lastIndexOf(close);
  return end > start ? s.slice(start, end + 1) : s.slice(start);
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function toItem(raw: unknown, index: number): BridgeItem | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return `${index + 1}件目がオブジェクト（{ ... }）になっていません`;
  }
  const r = raw as Record<string, unknown>;
  const notes: string[] = [];
  const uncertain: Uncertain = {};
  const draft = emptyDraft();

  draft.name = str(r.name);
  draft.area = str(r.area);
  draft.memo = str(r.memo);

  const url = str(r.url);
  draft.url = normalizeUrl(url);
  if (url && !draft.url) notes.push(`URL「${url}」は形式が正しくないため外しました`);

  const cat = str(r.category);
  if (isCategory(cat)) {
    draft.category = cat;
  } else {
    // 不正・空のカテゴリは「その他」にして要確認にする
    if (cat) notes.push(`カテゴリ「${cat}」は使えないため「その他」にしました`);
    uncertain.category = true;
  }

  const rawTags = Array.isArray(r.tags) ? r.tags : [];
  const tags: Tag[] = [];
  for (const t of rawTags) {
    const v = str(t);
    if (isTag(v)) {
      if (!tags.includes(v)) tags.push(v);
    } else if (v) {
      notes.push(`タグ「${v}」は候補にないため外しました`);
    }
  }
  draft.tags = tags;

  const conf = typeof r.confidence === 'object' && r.confidence !== null ? (r.confidence as Record<string, unknown>) : {};
  for (const k of CONFIDENCE_KEYS) {
    if (str(conf[k]) === '低') uncertain[k] = true;
  }
  if (!draft.name) uncertain.name = true;

  return { draft, uncertain, notes };
}

/** AIチャットから返ってきたテキストを読み取る。形式が崩れていても例外を投げない */
export function parseBridgeJson(text: string): BridgeResult {
  if (!text.trim()) return { ok: false, error: '貼り付け欄が空です。' };

  let data: unknown;
  try {
    data = JSON.parse(stripToJson(text));
  } catch {
    // ブラウザの英語エラー文は出さず、よくある原因だけ伝える
    return { ok: false, error: 'JSONとして読めませんでした。返答の一部だけをコピーしたか、AIが説明文まじりで返した可能性があります。' };
  }

  const list = Array.isArray(data) ? data : [data]; // 1件だけオブジェクトで返ってきた場合も受け付ける
  if (list.length === 0) return { ok: false, error: '場所が1件も含まれていません。' };

  const items: BridgeItem[] = [];
  const errors: string[] = [];
  list.forEach((raw, i) => {
    const r = toItem(raw, i);
    if (typeof r === 'string') errors.push(r);
    else items.push(r);
  });

  if (items.length === 0) return { ok: false, error: errors.join('\n') };
  // 読めた分は取り込み、読めなかった分は最初の要素の notes で知らせる
  if (errors.length) items[0].notes.unshift(...errors);
  return { ok: true, items };
}
