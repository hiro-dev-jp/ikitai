import { useState } from 'react';
import type { Nav } from '../nav';
import { useAreas, usePlaces } from '../hooks';
import { PlaceRow, TagList } from '../components/PlaceRow';
import { CATEGORIES, type Category, type Tag } from '../types';
import { markSuggested } from '../db';
import { defaultCondition, suggest, SUGGEST_TAGS, type SuggestCondition } from '../lib/suggest';

/** 出した候補は id で覚え、表示は最新のデータから引く（詳細で編集・削除しても古い内容が残らない） */
type Picked = { id: string; reason: string };

// 詳細を開いて戻っても条件と候補が残るよう、画面の外に覚えておく（アプリを開いている間だけ）
let remembered: { cond: SuggestCondition; results: Picked[] | null; resultCond: string } = { cond: defaultCondition(), results: null, resultCond: '' };

export function HomeScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  const areas = useAreas();
  const [cond, setCondState] = useState(() => remembered.cond);
  const [results, setResultsState] = useState(() => remembered.results);
  // 候補を出したときの条件。条件を変えたらボタンを「候補を出す」に戻す
  const [resultCond, setResultCond] = useState(() => remembered.resultCond);

  if (!places) return null;

  const setCond = (c: SuggestCondition) => {
    remembered = { ...remembered, cond: c };
    setCondState(c);
  };
  const setResults = (r: Picked[] | null) => {
    const key = JSON.stringify(cond);
    remembered = { ...remembered, results: r, resultCond: key };
    setResultsState(r);
    setResultCond(key);
  };
  const toggleTag = (t: Tag) => setCond({ ...cond, tags: cond.tags.includes(t) ? cond.tags.filter((x) => x !== t) : [...cond.tags, t] });

  const run = async () => {
    const r = suggest(places, cond).map((s) => ({ id: s.place.id, reason: s.reason }));
    setResults(r);
    // 出した候補は lastSuggestedAt を更新し、しばらく出にくくする
    try {
      await markSuggested(r.map((s) => s.id));
    } catch (err) {
      console.error(err); // 失敗しても提案の表示には影響させない
    }
  };

  const shown = (results ?? []).flatMap(({ id, reason }) => {
    const place = places.find((p) => p.id === id);
    return place ? [{ place, reason }] : [];
  });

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
        <button className="btn primary big" onClick={run}>
          {results && resultCond === JSON.stringify(cond) ? '別の候補' : '候補を出す'}
        </button>
      </section>

      {results && (
        <section aria-live="polite">
          <h2>今週末の候補</h2>
          {shown.length === 0 ? (
            <div className="empty">
              <p>条件に合う場所がありません。</p>
              <p>タグやエリアを外すか、「まだ行っていない場所だけ」をオフにしてみてください。</p>
            </div>
          ) : (
            <>
              {shown.length < 3 && <p className="sub">条件に合うのは {shown.length} 件でした。</p>}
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
      <h1>いきたい</h1>
      <p className="sub">今週末、どこ行く？</p>
    </header>
  );
}
