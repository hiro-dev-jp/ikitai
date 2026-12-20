import { useSyncState } from '../syncState';
import { syncNow } from '../sync';

/** 画面上部の案内: ログイン切れ・オフライン・取得の失敗・初回の読み込み中 */
export function SyncBanner({ onRelogin }: { onRelogin: () => void }) {
  const s = useSyncState();

  if (s.authRequired) {
    return (
      <div className="banner warn" role="alert">
        <p>ログインの有効期限が切れました。もう一度ログインすると、いまの画面に戻ります。</p>
        <button className="btn primary" onClick={onRelogin}>
          ログインし直す
        </button>
      </div>
    );
  }
  if (!s.online) {
    return (
      <div className="banner" role="status">
        <p>オフラインです。保存されている内容を表示しています。登録・編集・削除には接続が必要です。</p>
      </div>
    );
  }
  if (s.error) {
    return (
      <div className="banner warn" role="alert">
        <p>最新の内容を取得できませんでした。保存されている内容を表示しています。（{s.error}）</p>
        <button className="btn" onClick={() => void syncNow()} disabled={s.syncing}>
          もう一度取得する
        </button>
      </div>
    );
  }
  if (!s.loaded && s.syncing) {
    return (
      <div className="banner" role="status">
        <p>家族のリストを読み込んでいます…</p>
      </div>
    );
  }
  return null;
}
