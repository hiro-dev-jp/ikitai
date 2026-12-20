import { emptyDraft, isCategory, isTag, type PlaceDraft, type Tag } from '../types';
import { normalizeUrl } from '../lib/url';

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

/** コードブロック記号（```json など）を外す */
export function stripFence(text: string): string {
  const fence = /^\s*```[a-zA-Z]*\s*\n?([\s\S]*?)\n?\s*```\s*$/.exec(text);
  if (fence) return fence[1].trim();
  // 前後に説明文がある場合: 最初の ``` から最後の ``` まで
  const first = text.indexOf('```');
  const last = text.lastIndexOf('```');
  if (first !== -1 && last > first) return text.slice(first, last).replace(/^```[a-zA-Z]*\s*/, '').trim();
  return text.trim();
}

/**
 * テキストから JSON を読み取る。
 * 1) そのまま 2) コードブロック記号を外して 3) 括弧の位置を順に試して、の順で最初に読めたものを返す。
 * 「[抽出結果]」のような説明文の括弧があっても、次の候補を試すので読める。
 */
export function extractJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const tryParse = (s: string): { ok: true; value: unknown } | null => {
    try {
      return { ok: true, value: JSON.parse(s) };
    } catch {
      return null;
    }
  };
  const whole = tryParse(text.trim());
  if (whole) return whole;
  const s = stripFence(text);
  const unfenced = tryParse(s);
  if (unfenced) return unfenced;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '[' && c !== '{') continue;
    const end = s.lastIndexOf(c === '[' ? ']' : '}');
    if (end <= i) continue;
    const r = tryParse(s.slice(i, end + 1));
    if (r) return r;
  }
  return { ok: false };
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const FIELD_KEYS = ['name', 'area', 'category', 'tags', 'memo', 'url'] as const;
const LABELS: Record<(typeof FIELD_KEYS)[number], string> = { name: '場所名', area: 'エリア', category: 'カテゴリ', tags: 'タグ', memo: 'メモ', url: 'URL' };

function toItem(raw: unknown, index: number): BridgeItem | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return `${index + 1}件目がオブジェクト（{ ... }）になっていません`;
  }
  const r = raw as Record<string, unknown>;
  // 場所の項目が1つもない（{"places": [...]} など別の形）は読めないものとして扱う
  if (!FIELD_KEYS.some((k) => k in r)) {
    return `${index + 1}件目に場所の項目（name など）が見つかりません`;
  }
  const notes: string[] = [];
  const uncertain: Uncertain = {};
  const draft = emptyDraft();

  // 文字列のはずの項目に別の型が入っていたら、空にして要確認
  for (const k of ['name', 'area', 'memo', 'url'] as const) {
    if (r[k] !== undefined && r[k] !== null && typeof r[k] !== 'string') {
      notes.push(`${LABELS[k]}の形式が正しくないため空にしました`);
      uncertain[k] = true;
    }
  }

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

  if (r.tags !== undefined && r.tags !== null && !Array.isArray(r.tags)) {
    notes.push('タグの形式が正しくない（配列でない）ため空にしました');
    uncertain.tags = true;
  }
  const rawTags = Array.isArray(r.tags) ? r.tags : [];
  const tags: Tag[] = [];
  for (const t of rawTags) {
    const v = str(t);
    if (isTag(v)) {
      if (!tags.includes(v)) tags.push(v);
    } else {
      notes.push(v ? `タグ「${v}」は候補にないため外しました` : `タグに読めない値（${JSON.stringify(t)}）があったため外しました`);
      uncertain.tags = true;
    }
  }
  draft.tags = tags;

  // 確からしさが「高」「中」以外（低・欠落・不正）の項目は要確認にする
  const conf = typeof r.confidence === 'object' && r.confidence !== null && !Array.isArray(r.confidence) ? (r.confidence as Record<string, unknown>) : {};
  for (const k of CONFIDENCE_KEYS) {
    const v = str(conf[k]);
    if (v !== '高' && v !== '中') uncertain[k] = true;
  }
  if (!draft.name) uncertain.name = true;

  return { draft, uncertain, notes };
}

/** AIチャットから返ってきたテキストを読み取る。形式が崩れていても例外を投げない */
export function parseBridgeJson(text: string): BridgeResult {
  if (!text.trim()) return { ok: false, error: '貼り付け欄が空です。' };

  const parsed = extractJson(text);
  if (!parsed.ok) {
    // ブラウザの英語エラー文は出さず、よくある原因だけ伝える
    return { ok: false, error: 'JSONとして読めませんでした。返答の一部だけをコピーしたか、AIの返答が途中で切れている可能性があります。' };
  }
  const data = parsed.value;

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

/** AIブリッジ形式の1件（AIが返す・/api/extract が返す形） */
export interface BridgeRaw {
  name: string;
  area: string;
  category: string;
  tags: string[];
  memo: string;
  url: string;
  confidence: { name: Level; area: Level; category: Level; tags: Level };
}
type Level = '高' | '中' | '低';
const isLevel = (v: unknown): v is Level => v === '高' || v === '中' || v === '低';

/** 各項目の長さの上限（AIの出力が暴走したときの保険。超えた分は切って、その項目を「要確認」にする） */
export const SANITIZE_LIMITS = { name: 200, area: 100, memo: 500, url: 2048 } as const;

/**
 * AIの出力（配列、または { places: [...] }）を AIブリッジ形式に整える。サーバー側の検証用。
 * カテゴリ・タグ・確からしさは決まった値だけにする（カテゴリの不正値は「その他」＋確からしさ「低」、
 * タグの不正値は外して確からしさ「低」、確からしさの不正値は「低」）。文字でない値・長すぎる値を直した項目も「低」。
 * 場所の項目が何もない要素は捨てる。
 * 形が読めない、または空でない配列から1件も残らなければ null（「場所なし」の空配列と区別する）。
 */
export function sanitizeExtracted(value: unknown): BridgeRaw[] | null {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'object' && value !== null && Array.isArray((value as Record<string, unknown>).places)
      ? ((value as Record<string, unknown>).places as unknown[])
      : null;
  if (!list) return null;

  const out: BridgeRaw[] = [];
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const conf = typeof r.confidence === 'object' && r.confidence !== null && !Array.isArray(r.confidence) ? (r.confidence as Record<string, unknown>) : {};
    const level = (k: string): Level => (isLevel(conf[k]) ? (conf[k] as Level) : '低');

    const confidence = { name: level('name'), area: level('area'), category: level('category'), tags: level('tags') };
    // 文字でない・長すぎる値は直して、その項目を「低」にする（確認フォームで要確認として目立たせる）
    const fixed = new Set<string>();
    const text = (k: 'name' | 'area' | 'memo' | 'url', max: number) => {
      const v = r[k];
      if (v !== undefined && v !== null && typeof v !== 'string') fixed.add(k);
      const s = str(v);
      if (s.length > max) fixed.add(k);
      return s.slice(0, max);
    };
    const name = text('name', SANITIZE_LIMITS.name);
    const area = text('area', SANITIZE_LIMITS.area);
    const memo = text('memo', SANITIZE_LIMITS.memo);
    const url = normalizeUrl(text('url', SANITIZE_LIMITS.url));
    if (!name && !area && !memo && !url) continue;
    if (fixed.has('name')) confidence.name = '低';
    if (fixed.has('area')) confidence.area = '低';

    const catRaw = str(r.category);
    const category = isCategory(catRaw) ? catRaw : 'その他';
    if (!isCategory(catRaw)) confidence.category = '低';

    const rawTags = Array.isArray(r.tags) ? r.tags : [];
    const tags: Tag[] = [];
    for (const t of rawTags) {
      const v = str(t);
      if (isTag(v)) {
        if (!tags.includes(v)) tags.push(v);
      } else confidence.tags = '低';
    }
    if (r.tags !== undefined && r.tags !== null && !Array.isArray(r.tags)) confidence.tags = '低';
    if (!name) confidence.name = '低';

    out.push({ name, area, category, tags, memo, url, confidence });
  }
  if (list.length > 0 && out.length === 0) return null;
  return out;
}
