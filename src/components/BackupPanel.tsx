import { useRef, useState } from 'react';
import { db } from '../db';
import { backupFileName, parseBackup, toBackupJson } from '../lib/backup';
import type { Place } from '../types';

type Pending = { places: Place[]; skipped: number; fileName: string };

/** 設定: JSON エクスポート／インポート（ブリーフ 4.6） */
export function BackupPanel() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const exportAll = async () => {
    setMessage(null);
    try {
      const places = await db.places.toArray();
      const blob = new Blob([toBackupJson(places)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backupFileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ kind: 'ok', text: `${places.length}件を書き出しました。` });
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
    const r = parseBackup(text);
    if (!r.ok) {
      setMessage({ kind: 'error', text: r.error });
      return;
    }
    if (r.places.length === 0) {
      setMessage({ kind: 'error', text: '取り込める場所が1件もありませんでした。' });
      return;
    }
    setPending({ places: r.places, skipped: r.skipped, fileName: file.name });
  };

  const runImport = async (mode: 'add' | 'replace') => {
    if (!pending) return;
    if (mode === 'replace' && !window.confirm('いまのデータをすべて消して、ファイルの内容に置き換えます。元に戻せません。よろしいですか？')) return;
    setBusy(true);
    try {
      await db.transaction('rw', db.places, async () => {
        if (mode === 'replace') await db.places.clear();
        await db.places.bulkPut(pending.places); // 同じ id は上書き
      });
      setMessage({ kind: 'ok', text: `${pending.places.length}件を${mode === 'replace' ? '置き換えて' : '追加して'}取り込みました。` });
      setPending(null);
    } catch (err) {
      console.error(err);
      setMessage({ kind: 'error', text: '取り込みに失敗しました。データは変わっていません。' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="settings">
      <summary>⚙ データのバックアップ</summary>
      <div className="settings-body">
        <p className="sub">データはこの端末の中だけにあります。機種変更や念のための保存に使ってください。</p>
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
              「{pending.fileName}」に {pending.places.length} 件あります。
              {pending.skipped > 0 && `（形式が正しくない ${pending.skipped} 件は取り込みません）`}
            </p>
            <p>どちらで取り込みますか？</p>
            <div className="form-actions">
              <button className="btn" disabled={busy} onClick={() => runImport('replace')}>
                置き換える
              </button>
              <button className="btn primary" disabled={busy} onClick={() => runImport('add')}>
                追加する
              </button>
            </div>
            <p className="sub">追加: いまのデータに足します（同じデータ＝同じIDは上書き。場所名では重複を判定しません）。置き換える: いまのデータを消してから取り込みます。</p>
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
