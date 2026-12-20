import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { parseBridgeJson } from '../extract/bridge';
import { onlyUrl } from '../lib/url';
import { SourceTooLarge, shrinkImage } from '../lib/image';
import { addPlace } from '../db';
import { forgetDraft, takeDraft, useDraftSaver } from '../drafts';
import type { PlaceDraft } from '../types';
import { isSavedBridge, type SavedBridge } from './BridgePanel';
import { ReviewStep, advance, startReview, withOpIds, type Review } from './ReviewStep';

export const EASY_DRAFT_KEY = 'easy';
/** 文章の上限文字数（サーバーと同じ） */
export const EASY_MAX_TEXT = 8000;

type Failure = { message: string };

/**
 * かんたん登録: 投稿文・URL を貼るか、スクリーンショットを選んで「読み取る」→ 1件ずつ確認して保存。
 * 画像は縮めて送り、読み取りにだけ使う（保存しない。ログインし直す下書きにも入れない）。
 * 読み取り結果は自動では保存しない。失敗しても貼った文は消さず、手入力へ移れるようにする。
 */
export function EasyPanel({ onManual, active }: { onManual: (text: string) => void; active: boolean }) {
  // ログインし直す前の状態があれば戻す（何件目まで確認したかも戻す）
  const [restored] = useState(() => takeDraft(EASY_DRAFT_KEY, isSavedBridge));
  const [text, setText] = useState(restored?.text ?? '');
  const [busy, setBusy] = useState(false);
  // 選んだスクリーンショット（縮めた data URL）。画像があるときは画像から読み取る
  const [image, setImage] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [imageError, setImageError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [review, setReview] = useState<Review | null>(restored?.review ? withOpIds(restored.review) : null);
  const [summary, setSummary] = useState<{ saved: number; skipped: number } | null>(null);
  const current = useRef<PlaceDraft | null>(null);
  // 読み取り・取り込みごとに番号を振り、やめた後に古い処理が画面を戻さないようにする
  const session = useRef(0);
  useEffect(() => forgetDraft(EASY_DRAFT_KEY), []);
  // 登録画面を離れたら、読み取り中の古い応答で画面を動かさない
  useEffect(() => () => void (session.current += 1), []);
  // 別の入口を見ているときは、読み取りが終わっても画面をスクロールしない
  const activeRef = useRef(active);
  activeRef.current = active;
  const scrollTop = () => {
    if (activeRef.current) window.scrollTo(0, 0);
  };
  useDraftSaver(() => {
    if (review) {
      const items = review.items.map((it, i) => (i === review.index && current.current ? { ...it, draft: current.current } : it));
      return { key: EASY_DRAFT_KEY, value: { text, review: { ...review, items } } satisfies SavedBridge };
    }
    return text.trim() ? { key: EASY_DRAFT_KEY, value: { text, review: null } satisfies SavedBridge } : null;
  });

  const tooLong = text.length > EASY_MAX_TEXT;
  const canRead = !busy && !preparing && (image !== null || (!!text.trim() && !tooLong));

  const pickImage = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = ''; // 同じ画像を選び直せるように
    if (!file) return;
    setImageError('');
    setFailure(null);
    setPreparing(true);
    try {
      setImage(await shrinkImage(file));
    } catch (e) {
      setImage(null);
      setImageError(
        e instanceof SourceTooLarge
          ? '画像が大きすぎます。スクリーンショットを撮り直すか、必要な部分だけに切り抜いてから選んでください。'
          : 'この画像は読み込めませんでした。別のスクリーンショット（JPEG・PNG）を選んでください。',
      );
    } finally {
      setPreparing(false);
    }
  };

  const read = async () => {
    if (!canRead) return;
    const s = ++session.current;
    setBusy(true);
    setFailure(null);
    setSummary(null);
    try {
      const url = image ? null : onlyUrl(text);
      const raw = await api.extract(image ? { image } : url ? { url } : { text });
      if (s !== session.current) return;
      if (raw.length === 0) {
        setFailure({
          message: image
            ? 'この画像から場所の情報が見つかりませんでした。お店の名前が写った画像を選ぶか、「画像を外す」を押して投稿文を貼ってください。'
            : url
            ? 'このページから場所の情報が見つかりませんでした。投稿やページの本文をコピーして、URL の代わりに貼ってください。'
            : '場所の情報が見つかりませんでした。お店や施設の名前が入った文を貼るか、手入力で登録してください。',
        });
        return;
      }
      const r = parseBridgeJson(JSON.stringify(raw));
      if (!r.ok) {
        setFailure({ message: 'AIの返事をうまく読み取れませんでした。もう一度試すか、手入力に切り替えてください。' });
        return;
      }
      current.current = null;
      setReview(startReview(r.items));
      scrollTop();
    } catch (e) {
      if (s !== session.current) return;
      setFailure({ message: e instanceof ApiError ? e.message : '読み取れませんでした。手入力に切り替えてください。' });
    } finally {
      if (s === session.current) setBusy(false);
    }
  };

  const next = (r: Review, savedNow: boolean) => {
    const n = advance(r, savedNow);
    current.current = null;
    if (!n.next) {
      forgetDraft(EASY_DRAFT_KEY);
      setReview(null);
      setSummary({ saved: n.saved, skipped: n.skipped });
      setText('');
      setImage(null);
    } else {
      setReview(n.next);
    }
    scrollTop();
  };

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
        abortLabel="確認をやめて貼り付けに戻る"
      />
    );
  }

  return (
    <section className="easy">
      {summary && (
        <p className="toast" role="status">
          {summary.saved}件を登録{summary.skipped > 0 && `、${summary.skipped}件をスキップ`}しました。
        </p>
      )}

      <p className="lead">SNSの投稿文やお店の紹介文、お店のページのURLを貼るか、スクリーンショットを選んで「読み取る」を押すと、登録の欄が自動で埋まります。保存する前に確認できます。</p>

      <label className="field">
        <span className="label">投稿文かURLを貼り付け</span>
        <textarea
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="例: 週末に駅前の〇〇ベーカリーへ。駐車場あり、子連れでも入りやすい…"
          disabled={busy}
          aria-invalid={tooLong}
          aria-describedby="easy-count"
        />
      </label>
      <p id="easy-count" className={`count${tooLong ? ' error' : ''}`}>
        {text.length.toLocaleString()} / {EASY_MAX_TEXT.toLocaleString()}文字{tooLong && '（長すぎます。場所の部分だけにしてください）'}
      </p>

      <div className="shot">
        {image ? (
          <>
            <img src={image} alt="選んだスクリーンショット" />
            <button className="btn" onClick={() => setImage(null)} disabled={busy}>
              画像を外す
            </button>
            {text.trim() && <p className="note">画像から読み取ります（上の欄の文は使いません）。</p>}
          </>
        ) : (
          <button className="btn" onClick={() => fileInput.current?.click()} disabled={busy || preparing}>
            {preparing ? '画像を準備中…' : 'スクリーンショットを選ぶ'}
          </button>
        )}
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
        <p className="note">画像は読み取りにだけ使い、保存しません。家族の顔や自宅が写る画像は選ばないでください。</p>
        <p className="sr-only" role="status">
          {preparing ? '画像を準備しています。' : image ? '画像を選びました。「読み取る」を押してください。' : ''}
        </p>
        {imageError && (
          <p className="error" role="alert">
            {imageError}
          </p>
        )}
      </div>

      <button className="btn primary big" onClick={read} disabled={!canRead}>
        {busy ? '読み取り中…' : '読み取る'}
      </button>
      {busy && (
        <p className="note" role="status">
          {image
            ? 'AIが画像を読み取っています。20秒ほどかかることがあります。'
            : onlyUrl(text)
              ? 'ページを開いて、AIが読み取っています。20秒ほどかかることがあります。'
              : 'AIが読み取っています。10秒ほどかかります。'}
        </p>
      )}

      {failure && (
        <div className="error-box" role="alert">
          <p>{failure.message}</p>
          <p>{image ? '選んだ画像と貼った文はこのまま残っています。' : '貼った文はこのまま残っています。'}</p>
          <button className="btn" onClick={() => onManual(text)}>
            手入力に切り替える
          </button>
        </div>
      )}
    </section>
  );
}
