import { useState } from 'react';
import type { Nav } from '../nav';
import { useAreas, usePlaces } from '../hooks';
import { PlaceRow, TagList } from '../components/PlaceRow';
import { CATEGORIES, type Category, type Tag } from '../types';
import { livePlaces, markSuggested } from '../db';
import { defaultCondition, filterCandidates, reasonFor, suggest, SUGGEST_TAGS, type SuggestCondition } from '../lib/suggest';

/**
 * 出した候補。id と抽選時の条件だけ覚え、表示は最新データから作る。
 * 詳細で「行った」にしたりタグを外したりして条件に合わなくなった候補は表示しない。
 */
type Result = { ids: string[]; cond: SuggestCondition; matched: number; saveFailed: boolean };

// 詳細を開いて戻っても条件と候補が残るよう、画面の外に覚えておく（アプリを開いている間だけ）
let remembered: { cond: SuggestCondition; result: Result | null } = { cond: defaultCondition(), result: null };

const sameCond = (a: SuggestCondition, b: SuggestCondition) => JSON.stringify(a) === JSON.stringify(b);

export function HomeScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  const areas = useAreas();
  const [cond, setCondState] = useState(() => remembered.cond);
  const [result, setResultState] = useState(() => remembered.result);
  const [busy, setBusy] = useState(false);

  if (!places) return null;

  const setCond = (c: SuggestCondition) => {
    remembered = { ...remembered, cond: c };
    setCondState(c);
  };
  const setResult = (r: Result | null) => {
    remembered = { ...remembered, result: r };
    setResultState(r);
  };
  const toggleTag = (t: Tag) => setCond({ ...cond, tags: cond.tags.includes(t) ? cond.tags.filter((x) => x !== t) : [...cond.tags, t] });

  const run = async () => {
    if (busy) return; // 連打で古いデータのまま再抽選しないように
    setBusy(true);
    try {
      // 直前の lastSuggestedAt を確実に反映させるため、画面のデータではなく DB から読む
      const all = await livePlaces();
      const picked = suggest(all, cond);
      const base: Result = { ids: picked.map((s) => s.place.id), cond, matched: filterCandidates(all, cond).length, saveFailed: false };
      setResult(base);
      // 出した候補は lastSuggestedAt を更新し、しばらく出にくくする
      try {
        await markSuggested(base.ids);
      } catch (err) {
        console.error(err);
        setResult({ ...base, saveFailed: true }); // 候補は出したまま、記録できなかったことだけ知らせる
      }
    } finally {
      setBusy(false);
    }
  };

  // 条件を変えたら前の結果は隠す（別の条件の結果と取り違えないように）
  const current = result && sameCond(result.cond, cond) ? result : null;
  const valid = current ? new Set(filterCandidates(places, current.cond).map((p) => p.id)) : new Set<string>();
  const now = new Date();
  const shown = (current?.ids ?? []).flatMap((id) => {
    const place = places.find((p) => p.id === id);
    return place && valid.has(id) ? [{ place, reason: reasonFor(place, current!.cond, now) }] : [];
  });
  const dropped = (current?.ids.length ?? 0) - shown.length;

  if (places.length === 0) {
    return (
      <>
        <Head />
        <div className="empty">
          <p>まだ登録がありません。</p>
          <p>気になったお店やおでかけ先を、まず1件登録してみましょう。</p>
          <button className="btn primary" onClick={() => nav.goTab('add')}>
            登録する
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <Head />

      <section className="suggest-box" aria-label="週末の候補を出す">
        <div className="filter-grid">
          <label>
            <span className="label">エリア</span>
            <select value={cond.area} onChange={(e) => setCond({ ...cond, area: e.target.value })}>
              <option value="">すべて</option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
              {cond.area && !areas.includes(cond.area) && <option value={cond.area}>{cond.area}（該当なし）</option>}
            </select>
          </label>
          <label>
            <span className="label">カテゴリ</span>
            <select value={cond.category} onChange={(e) => setCond({ ...cond, category: e.target.value as Category | '' })}>
              <option value="">すべて</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="chips">
          {SUGGEST_TAGS.map((t) => (
            <button key={t} className={'chip' + (cond.tags.includes(t) ? ' on' : '')} onClick={() => toggleTag(t)} aria-pressed={cond.tags.includes(t)}>
              {t}
            </button>
          ))}
        </div>
        <label className="switch">
          <input type="checkbox" checked={cond.unvisitedOnly} onChange={(e) => setCond({ ...cond, unvisitedOnly: e.target.checked })} />
          <span>まだ行っていない場所だけ</span>
        </label>
        <button className="btn primary big" onClick={run} disabled={busy}>
          {current ? '別の候補' : '候補を出す'}
        </button>
      </section>

      {current && (
        <section aria-live="polite">
          <h2>今週末の候補</h2>
          {current.saveFailed && <p className="error">提案した記録を保存できませんでした。次回も同じ候補が出やすくなります。</p>}
          {current.matched === 0 ? (
            <div className="empty">
              <p>条件に合う場所がありません。</p>
              <p>タグやエリアを外すか、「まだ行っていない場所だけ」をオフにしてみてください。</p>
            </div>
          ) : shown.length === 0 ? (
            <div className="empty">
              <p>出した候補は、変更や削除で条件に合わなくなりました。</p>
              <p>「別の候補」で出し直してください。</p>
            </div>
          ) : (
            <>
              {current.matched < 3 && <p className="sub">条件に合うのは {current.matched} 件でした。</p>}
              {dropped > 0 && <p className="sub">変更・削除で条件に合わなくなった {dropped} 件を外しました。</p>}
              <ol className="list suggestions">
                {shown.map(({ place, reason }) => (
                  <li key={place.id}>
                    <button className="row" onClick={() => nav.openDetail(place.id)}>
                      <span className="row-head">
                        <span className="name">{place.name}</span>
                        <span className="stars" aria-label={`行きたい度${place.desire}`}>
                          {'★'.repeat(place.desire)}
                        </span>
                      </span>
                      <TagList place={place} />
                      <span className="reason">💡 {reason}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      )}

      <section>
        <h2>最近登録した場所</h2>
        <ul className="list">
          {places.slice(0, 5).map((p) => (
            <PlaceRow key={p.id} place={p} onOpen={nav.openDetail} />
          ))}
        </ul>
      </section>
    </>
  );
}

function Head() {
  return (
    <header className="page-head">
      <h1>行きたい</h1>
      <p className="sub">今週末、どこ行く？</p>
    </header>
  );
}
