-- かんたん登録（Workers AI 抽出）の利用回数。1人1日30回まで。
-- 入力本文・画像・抽出結果は記録しない。回数だけ。date は日本時間の YYYY-MM-DD
CREATE TABLE extract_usage (
  email  TEXT NOT NULL,
  date   TEXT NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, date)
);
