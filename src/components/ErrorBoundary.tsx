import { Component, type ReactNode } from 'react';

/**
 * 画面の描画中に起きたエラー（IndexedDB が使えない・読み込み失敗など）で
 * 真っ白にならないよう、案内と再読み込みボタンを出す。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="app">
        <main className="main">
          <div className="empty" role="alert">
            <p>データを読み込めませんでした。</p>
            <p>ブラウザのプライベートモードではデータを保存できないことがあります。通常のモードで開き直すか、再読み込みしてください。</p>
            <button className="btn primary" onClick={() => location.reload()}>
              再読み込み
            </button>
          </div>
        </main>
      </div>
    );
  }
}
