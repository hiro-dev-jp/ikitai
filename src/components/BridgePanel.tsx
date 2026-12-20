import { useEffect, useRef, useState } from 'react';
import { EXTRACTION_PROMPT } from '../extract/prompt';
import { parseBridgeJson } from '../extract/bridge';
import { addPlace } from '../db';
import { ReviewStep, advance, startReview, withOpIds, type Review } from './ReviewStep';
import { forgetDraft, takeDraft, useDraftSaver } from '../drafts';
import { isPlaceDraft, type PlaceDraft } from '../types';

/** ログインし直すときに保存する状態（貼り付けた文、または何件目まで確認したかと、いまの件の入力） */
export type SavedBridge = { text: string; review: Review | null };
export const BRIDGE_DRAFT_KEY = 'bridge';
const DRAFT_KEY = BRIDGE_DRAFT_KEY;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
export function isSavedBridge(v: unknown): v is SavedBridge {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as SavedBridge;
  if (typeof s.text !== 'string') return false;
  if (s.review === null) return true;
  const r = s.review;
  return (
    typeof r === 'object' &&
    Array.isArray(r.items) &&
    r.items.length > 0 &&
    r.items.every(
      (i) => i && isPlaceDraft(i.draft) && Array.isArray(i.notes) && i.notes.every((n) => typeof n === 'string') && typeof i.uncertain === 'object' && i.uncertain !== null,
    ) &&
    isNum(r.index) &&
    r.index < r.items.length &&
    isNum(r.saved) &&
    isNum(r.skipped)
  );
}

export function BridgePanel() {
  // ログインし直す前の状態があれば戻す（確認済みの件を二重に保存しないように、何件目からかも戻す）
  const [restored] = useState(() => takeDraft(DRAFT_KEY, isSavedBridge));
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'failed'>('idle');
  const [text, setText] = useState(restored?.text ?? '');
  const [error, setError] = useState('');
  const [review, setReview] = useState<Review | null>(restored?.review ? withOpIds(restored.review) : null);
  // 確認中の件の、いまの入力
  const current = useRef<PlaceDraft | null>(null);
  // 戻した下書きは一度きり（画面を開き直したときに古い状態が戻らないように）
  useEffect(() => forgetDraft(DRAFT_KEY), []);
  useDraftSaver(() => {
    if (review) {
      const items = review.items.map((it, i) => (i === review.index && current.current ? { ...it, draft: current.current } : it));
      return { key: DRAFT_KEY, value: { text, review: { ...review, items } } satisfies SavedBridge };
    }
    return text.trim() ? { key: DRAFT_KEY, value: { text, review: null } satisfies SavedBridge } : null;
  });
  const [summary, setSummary] = useState<{ saved: number; skipped: number } | null>(null);
  // 取り込みごとに番号を振り、やめた後に古い保存処理が画面を戻さないようにする
  const session = useRef(0);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(EXTRACTION_PROMPT);
      setCopyState('done');
    } catch {
      // クリップボードが使えない環境では、下の全文表示から手でコピーしてもらう
      setCopyState('failed');
    }
  };

  const load = () => {
    const r = parseBridgeJson(text);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError('');
    setSummary(null);
    current.current = null;
    session.current += 1;
    setReview(startReview(r.items));
    window.scrollTo(0, 0);
  };

  const next = (r: Review, savedNow: boolean) => {
    const n = advance(r, savedNow);
    current.current = null;
    if (!n.next) {
      forgetDraft(DRAFT_KEY);
      setReview(null);
      setSummary({ saved: n.saved, skipped: n.skipped });
      setText('');
    } else {
      setReview(n.next);
    }
    window.scrollTo(0, 0);
  };

  // ---- 確認・修正（1件ずつ） ----
  if (review) {
    return (
      <ReviewStep
        review={review}
        onChange={(d) => (current.current = d)}
        onSkip={() => next(review, false)}
        onSave={async (draft, opId) => {
          const s = session.current;
          await addPlace(draft, opId);
          if (s === session.current) next(review, true);
        }}
        onAbort={() => {
          session.current += 1;
          setReview(null);
        }}
        abortLabel="取り込みをやめて貼り付けに戻る"
      />
    );
  }

  // ---- プロンプトのコピーと貼り付け ----
  return (
    <section className="bridge">
      {summary && (
        <p className="toast" role="status">
          取り込み完了: {summary.saved}件を登録{summary.skipped > 0 && `、${summary.skipped}件をスキップ`}しました。
        </p>
      )}

      <ol className="howto">
        <li>プロンプトをコピー</li>
        <li>投稿文（または画像）と一緒にAIチャットへ送る</li>
        <li>返答を下の欄に貼り付け</li>
      </ol>

      <p className="note warn">
        ⚠ 家族の顔・自宅などが写る画像は送らないでください。お店の投稿文がおすすめです。
      </p>

      <button className="btn primary big" onClick={copy}>
        {copyState === 'done' ? '✓ コピーしました' : '抽出プロンプトをコピー'}
      </button>
      {copyState === 'failed' && <p className="error">コピーできませんでした。下の「プロンプト全文を表示」を開いて、長押しでコピーしてください。</p>}
      <details className="prompt-box" open={copyState === 'failed'}>
        <summary>プロンプト全文を表示</summary>
        <pre>{EXTRACTION_PROMPT}</pre>
      </details>

      <label className="field">
        <span className="label">AIの返答（JSON）を貼り付け</span>
        <textarea
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='[ { "name": "...", ... } ]'
          aria-invalid={!!error}
          aria-describedby={error ? 'bridge-error' : undefined}
        />
      </label>

      {error && (
        <div className="error-box" id="bridge-error" role="alert">
          <p className="pre">{error}</p>
          <p>AIの返答をもう一度まるごとコピーして貼り直してください。うまくいかないときは、AIに「JSON配列だけで返して」と頼み直すか、手入力で登録できます。</p>
        </div>
      )}

      <button className="btn primary big" onClick={load} disabled={!text.trim()}>
        読み込んで確認する
      </button>
    </section>
  );
}
