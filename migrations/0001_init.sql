-- 家族共有版の正本テーブル。lastSuggestedAt（週末提案の記録）は端末ごとなので持たない
CREATE TABLE places (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL DEFAULT '',
  area        TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL,
  tags        TEXT NOT NULL DEFAULT '[]',   -- JSON 配列の文字列
  desire      INTEGER NOT NULL DEFAULT 2,
  memo        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT '行きたい',
  visited_at  TEXT,                          -- YYYY-MM-DD
  visit_memo  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,                 -- ISO 日時（toISOString 形式）
  updated_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL,                 -- Access のメールアドレス（サーバーが付ける）
  updated_by  TEXT NOT NULL,
  deleted_at  TEXT,                          -- 削除フラグ。即消ししない
  version     INTEGER NOT NULL DEFAULT 1     -- 楽観ロック。更新のたびに +1
);

CREATE INDEX idx_places_updated_at ON places (updated_at);
