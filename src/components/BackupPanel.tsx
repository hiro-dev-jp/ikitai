import { useRef, useState } from 'react';
import { livePlaces } from '../db';
import { api, ApiError } from '../api';
import { lastSyncedAt, syncNow } from '../sync';
import { toPlainPlace } from '../merge';
import { backupFileName, parseBackup, toBackupJson } from '../lib/backup';
import { formatDate } from '../lib/format';

type Pending = { text: string; count: number; skipped: number; fileName: string };

/** 設定: JSON エクスポート／インポート。取り込みは家族共有データへの追加（同じ ID は上書きしない） */
export function BackupPanel() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const exportAll = async () => {
    setMessage(null);
    try {
      // 最新を取ってから書き出す（端末内版と同じ形式。作成者のメールアドレスは入れない）
      const sync = await syncNow();
      const syncedAt = await lastSyncedAt();
      if (!syncedAt) {
        setMessage({ kind: 'error', text: `まだ家族のリストを一度も取得できていないので、書き出せません。${sync.ok ? '' : `（${sync.message}）`}` });
        return;
      }
      const places = (await livePlaces()).map(toPlainPlace);
      const blob = new Blob([toBackupJson(places)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backupFileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        sync.ok
          ? { kind: 'ok', text: `${places.length}件を書き出しました。` }
          : {
              kind: 'error',
              text: `最新の内容を取得できなかったため、この端末に保存されている内容（${formatDate(syncedAt)} に取得）の${places.length}件を書き出しました。家族の最近の更新が入っていない場合があります。`,
            },
      );
    } catch (err) {
      console.error(err);
      setMessage({ kind: 'error', text: '書き出しに失敗しました。' });
    }
  };

  const onFile = async (file: File | undefined) => {
    setMessage(null);
    setPending(null);
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch (err) {
      console.error(err);
      setMessage({ kind: 'error', text: 'ファイルを読み込めませんでした。' });
      return;
    } finally {
      if (fileRef.current) fileRef.current.value = ''; // 同じファイルを選び直せるように
    }
    // 送る前に端末でも中身を確かめ、件数を見せる（取り込みの判定はサーバーが行う）
    const r = parseBackup(text);
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error });
      return;
    }
    if (r.places.length === 0) {
      setMessage({ kind: 'error', text: '取り込める場所が1件もありませんでした。' });
      return;
    }
    setPending({ text, count: r.places.length, skipped: r.skipped, fileName: file.name });
  };

  const runImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const r = await api.importBackup(pending.text);
      const parts = [`${r.added}件を追加しました。`];
      if (r.existing) parts.push(`すでにあった${r.existing}件はそのままにしました。`);
      if (r.skipped) parts.push(`形式が正しくない${r.skipped}件は取り込みませんでした。`);
      setMessage({ kind: 'ok', text: parts.join('') });
      setPending(null);
      await syncNow();
    } catch (err) {
      console.error(err);
      setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : '取り込みに失敗しました。' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="settings">
      <summary>⚙ データのバックアップ</summary>
      <div className="settings-body">
        <p className="sub">家族で共有しているリストを、JSON ファイルに書き出せます。念のための保存に使ってください。</p>
        <button className="btn" onClick={exportAll}>
          JSONで書き出す
        </button>
        <label className="btn file-btn">
          JSONファイルを取り込む
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>

        {pending && (
          <div className="note">
            <p>
              「{pending.fileName}」に {pending.count} 件あります。
              {pending.skipped > 0 && `（形式が正しくない ${pending.skipped} 件は取り込みません）`}
            </p>
            <p className="sub">家族のリストに追加します。同じデータ（同じID）がすでにあるものは、上書きせずにそのまま残します。</p>
            <div className="form-actions">
              <button className="btn" disabled={busy} onClick={() => setPending(null)}>
                やめる
              </button>
              <button className="btn primary" disabled={busy} onClick={runImport}>
                追加する
              </button>
            </div>
          </div>
        )}

        {message && (
          <p className={message.kind === 'ok' ? 'toast' : 'error'} role={message.kind === 'ok' ? 'status' : 'alert'}>
            {message.text}
          </p>
        )}
      </div>
    </details>
  );
}
