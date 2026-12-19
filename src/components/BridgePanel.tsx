import { useRef, useState } from 'react';
import { EXTRACTION_PROMPT } from '../extract/prompt';
import { parseBridgeJson, type BridgeItem } from '../extract/bridge';
import { addPlace } from '../db';
import { PlaceForm } from './PlaceForm';

type Review = { items: BridgeItem[]; index: number; saved: number; skipped: number };

export function BridgePanel() {
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'failed'>('idle');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<Review | null>(null);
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
    session.current += 1;
    setReview({ items: r.items, index: 0, saved: 0, skipped: 0 });
    window.scrollTo(0, 0);
  };

  const next = (r: Review, savedNow: boolean) => {
    const n = { ...r, index: r.index + 1, saved: r.saved + (savedNow ? 1 : 0), skipped: r.skipped + (savedNow ? 0 : 1) };
    if (n.index >= n.items.length) {
      setReview(null);
      setSummary({ saved: n.saved, skipped: n.skipped });
      setText('');
    } else {
      setReview(n);
    }
    window.scrollTo(0, 0);
  };

  // ---- 確認・修正（1件ずつ） ----
  if (review) {
    const item = review.items[review.index];
    const total = review.items.length;
    const hasUncertain = Object.values(item.uncertain).some(Boolean);
    return (
      <section className="bridge-review">
        <p className="progress">
          {total > 1 ? `${review.index + 1} / ${total} 件目を確認中` : '内容を確認して保存してください'}
        </p>
        {hasUncertain && <p className="note warn">枠で囲んだ「要確認」の項目は、AIの自信が低いか空欄です。確かめてください。</p>}
        {item.notes.length > 0 && (
          <ul className="note">
            {item.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <PlaceForm
          key={review.index}
          initial={item.draft}
          uncertain={item.uncertain}
          submitLabel={review.index + 1 < total ? '保存して次へ' : '保存する'}
          cancelLabel="スキップ"
          onCancel={() => next(review, false)}
          onSubmit={async (draft) => {
            const s = session.current;
            await addPlace(draft);
            if (s === session.current) next(review, true);
          }}
        />
        <button
          className="link"
          onClick={() => {
            session.current += 1;
            setReview(null);
          }}
        >
          取り込みをやめて貼り付けに戻る
        </button>
      </section>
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
        <li>下のボタンで抽出用プロンプトをコピー</li>
        <li>ふだん使っているAIチャットに、プロンプトと投稿文（または画像）を一緒に送る</li>
        <li>返ってきたJSONをコピーして、下の欄に貼り付け</li>
      </ol>

      <p className="note warn">
        ⚠ 家族の顔や自宅が写った写真など、私的なスクリーンショットはAIチャットへ送らないでください。お店の投稿文だけを送るのがおすすめです。
      </p>

      <button className="btn primary big" onClick={copy}>
        {copyState === 'done' ? '✓ コピーしました' : '抽出プロンプトをコピー'}
      </button>
      {copyState === 'failed' && <p className="error">コピーできませんでした。下の「プロンプト全文」を長押しでコピーしてください。</p>}
      <details className="prompt-box" open={copyState === 'failed'}>
        <summary>プロンプト全文</summary>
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
