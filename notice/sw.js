// 前の版（端末内版）の Service Worker を置き換えて、自分ごと消すための SW。
// 前の版は起動時に sw.js の更新を確かめるので、これが入ると前の版のキャッシュを消して登録を外し、開いている画面を読み込み直す。
// 遅れて開かれる端末のために、このファイルは公開したまま残しておく。
// 消すのは /ikitai/ のもの（前の版の workbox のキャッシュ名には scope の URL が入る）だけ。同じ github.io の他のアプリには触れない。
self.addEventListener('install', function () {
  self.skipWaiting();
});
self.addEventListener('activate', function (event) {
  var scope = self.registration.scope; // 例: https://hiro-dev-jp.github.io/ikitai/
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf(scope) !== -1; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.registration.unregister(); })
      .then(function () { return self.clients.matchAll({ type: 'window' }); })
      .then(function (clients) {
        // 1つの画面で失敗しても、ほかの画面の読み込み直しは続ける
        return Promise.allSettled(clients.map(function (c) { return c.navigate(c.url); }));
      })
  );
});
