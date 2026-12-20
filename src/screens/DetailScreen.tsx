import { useState } from 'react';
import type { Nav } from '../nav';
import { usePlace } from '../hooks';
import { changeStatus, deletePlace, type CachedPlace } from '../db';
import { ApiError } from '../api';
import { StatusBadge } from '../components/PlaceRow';
import { STATUSES, type Status } from '../types';
import { elapsedLabel, formatDate, mapUrl, todayInput } from '../lib/format';

export function DetailScreen({ id, nav }: { id: string; nav: Nav }) {
  const place = usePlace(id);
  // base は「行った」の入力を始めたときの内容。その version で保存する（入力中に他の人が更新したら 409 で気づける）
  const [visitForm, setVisitForm] = useState<{ date: string; memo: string; base: CachedPlace } | null>(null);
  const [error, setError] = useState('');

  // 書き込みの失敗を画面に出す（オフライン・ログイン切れ・他の人の更新など）
  const run = async (fn: () => Promise<void>) => {
    setError('');
    try {
      await fn();
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.kind === 'conflict') {
        setError('他の人が更新しました。最新の内容に読み込み直したので、内容を確かめてからもう一度操作してください。');
      } else {
        setError(err instanceof ApiError ? err.message : '保存できませんでした。もう一度お試しください。');
      }
    }
  };

  if (place === undefined) return null;
  if (place === null) {
    return (
      <div className="empty">
        <p>この場所は見つかりませんでした（削除済みかもしれません）。</p>
        <button className="btn" onClick={nav.back}>
          戻る
        </button>
      </div>
    );
  }

  const onStatus = async (s: Status) => {
    if (s === '行った') {
      setVisitForm({ date: place.visitedAt?.slice(0, 10) ?? todayInput(), memo: place.visitMemo, base: place });
      return;
    }
    setVisitForm(null);
    await run(() => changeStatus(place, s));
  };

  const onDelete = async () => {
    if (!window.confirm(`「${place.name}」を削除します。家族全員のリストから消え、元に戻せません。よろしいですか？`)) return;
    await run(async () => {
      await deletePlace(place);
      nav.back();
    });
  };

  return (
    <>
      <div className="topbar">
        <button className="btn ghost" onClick={nav.back}>
          ← 戻る
        </button>
        <button className="btn ghost" onClick={() => nav.openEdit(place.id)}>
          編集
        </button>
      </div>

      <header className="page-head">
        <h1>{place.name}</h1>
        <p className="sub">
          <StatusBadge status={place.status} /> {'★'.repeat(place.desire)} ・ {elapsedLabel(place.createdAt)}
        </p>
      </header>

      <dl className="detail">
        <dt>エリア</dt>
        <dd>{place.area || '—'}</dd>
        <dt>カテゴリ</dt>
        <dd>{place.category}</dd>
        <dt>タグ</dt>
        <dd>{place.tags.length ? place.tags.join('・') : '—'}</dd>
        <dt>メモ</dt>
        <dd className="pre">{place.memo || '—'}</dd>
        {(place.visitedAt || place.visitMemo) && (
          <>
            <dt>行った日</dt>
            <dd>{formatDate(place.visitedAt) || '—'}</dd>
            <dt>感想</dt>
            <dd className="pre">{place.visitMemo || '—'}</dd>
          </>
        )}
        <dt>登録日</dt>
        <dd>{formatDate(place.createdAt)}</dd>
        <dt>更新日</dt>
        <dd>{formatDate(place.updatedAt)}</dd>
      </dl>

      <div className="link-buttons">
        {/^https?:\/\//.test(place.url) && (
          <a className="btn" href={place.url} target="_blank" rel="noopener noreferrer">
            元のページを開く
          </a>
        )}
        <a className="btn" href={mapUrl(place.name, place.area)} target="_blank" rel="noopener noreferrer">
          地図で開く
        </a>
      </div>

      <section>
        <h2>状態を変える</h2>
        <div className="chips">
          {STATUSES.map((s) => (
            <button key={s} className={'chip' + (place.status === s ? ' on' : '')} onClick={() => onStatus(s)} aria-pressed={place.status === s}>
              {s}
            </button>
          ))}
        </div>

        {visitForm && (
          <form
            className="visit-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              try {
                await changeStatus(visitForm.base, '行った', { visitedAt: visitForm.date, visitMemo: visitForm.memo });
                setVisitForm(null);
              } catch (err) {
                console.error(err);
                if (err instanceof ApiError && err.kind === 'conflict') {
                  // 入力は残したまま、上の表示を最新にする。確かめてから押し直したときは最新の内容に対して保存する
                  setVisitForm((v) => (v ? { ...v, base: { ...v.base, ...(err.current ?? {}) } } : v));
                  setError('他の人が更新しました。上の表示を最新にしました。内容を確かめてから、もう一度ボタンを押してください。');
                } else {
                  setError(err instanceof ApiError ? err.message : '保存できませんでした。もう一度お試しください。');
                }
              }
            }}
          >
            <label className="field">
              <span className="label">行った日</span>
              <input type="date" value={visitForm.date} required onChange={(e) => setVisitForm({ ...visitForm, date: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">感想メモ</span>
              <textarea rows={3} value={visitForm.memo} onChange={(e) => setVisitForm({ ...visitForm, memo: e.target.value })} />
            </label>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setVisitForm(null)}>
                やめる
              </button>
              <button type="submit" className="btn primary">
                「行った」にする
              </button>
            </div>
          </form>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <div className="danger-zone">
        <button className="btn danger" onClick={onDelete}>
          削除する
        </button>
      </div>
    </>
  );
}
