import { useEffect, useMemo, useState } from 'react';
import type { Nav, Tab, View } from './nav';
import { HomeScreen } from './screens/HomeScreen';
import { StockScreen } from './screens/StockScreen';
import { AddScreen } from './screens/AddScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { DetailScreen } from './screens/DetailScreen';
import { EditScreen } from './screens/EditScreen';
import { SyncBanner } from './components/SyncBanner';
import { startSync } from './sync';
import { relogin, takeReturnStack } from './relogin';

const TABS: { tab: Tab; label: string; icon: string }[] = [
  { tab: 'home', label: 'ホーム', icon: '🏠' },
  { tab: 'stock', label: 'ストック', icon: '📚' },
  { tab: 'add', label: '登録', icon: '➕' },
  { tab: 'history', label: '履歴', icon: '🕘' },
];

export default function App() {
  // 詳細→編集→戻る、のために小さな履歴スタックを持つ
  // ログインし直したあとは、その前に見ていた画面に戻す
  const [stack, setStack] = useState<View[]>(() => takeReturnStack() ?? [{ tab: 'home' }]);
  const view = stack[stack.length - 1];

  const nav: Nav = useMemo(
    () => ({
      goTab: (tab) => setStack([{ tab }]),
      openDetail: (id) => setStack((s) => [...s, { tab: s[s.length - 1].tab, overlay: { kind: 'detail', id } }]),
      openEdit: (id) => setStack((s) => [...s, { tab: s[s.length - 1].tab, overlay: { kind: 'edit', id } }]),
      back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
    }),
    [],
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // 起動時・画面に戻ったときに、家族の最新の内容を取りに行く
  useEffect(() => {
    startSync();
  }, []);

  let screen;
  if (view.overlay?.kind === 'detail') screen = <DetailScreen id={view.overlay.id} nav={nav} />;
  else if (view.overlay?.kind === 'edit') screen = <EditScreen id={view.overlay.id} nav={nav} />;
  else if (view.tab === 'home') screen = <HomeScreen nav={nav} />;
  else if (view.tab === 'stock') screen = <StockScreen nav={nav} />;
  else if (view.tab === 'add') screen = <AddScreen nav={nav} />;
  else screen = <HistoryScreen nav={nav} />;

  return (
    <div className="app">
      <SyncBanner onRelogin={() => relogin(stack)} />
      <main className="main">{screen}</main>
      <nav className="tabbar" aria-label="メインメニュー">
        {TABS.map((t) => (
          <button key={t.tab} className={'tab' + (view.tab === t.tab ? ' active' : '')} onClick={() => nav.goTab(t.tab)} aria-current={view.tab === t.tab ? 'page' : undefined}>
            <span className="tab-icon" aria-hidden>
              {t.icon}
            </span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
