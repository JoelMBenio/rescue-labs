// Rescue Labs - reports saved on the phone while there is no internet ("outbox").
// Used by the app page and by the service worker (sw.js), which can send them in the
// background on phones that support it. Stored in IndexedDB, so a photo fits.
(function (root) {
  "use strict";
  var DB = "rl-outbox", V = 1;
  function open() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB, V);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "clientId" });
        if (!db.objectStoreNames.contains("sent")) db.createObjectStore("sent", { keyPath: "clientId" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(store, mode), s = t.objectStore(store), out;
        var q = fn(s);
        if (q) q.onsuccess = function () { out = q.result; };
        t.oncomplete = function () { db.close(); res(out); };
        t.onerror = t.onabort = function () { db.close(); rej(t.error || new Error("IndexedDB error")); };
      });
    });
  }
  var sending = null;
  var O = {
    add: function (item) { return tx("queue", "readwrite", function (s) { return s.put(item); }); },
    all: function () { return tx("queue", "readonly", function (s) { return s.getAll(); }).then(function (a) { return a || []; }); },
    remove: function (id) { return tx("queue", "readwrite", function (s) { return s["delete"](id); }); },
    // Reports the service worker sent while the app was closed; the app shows them once.
    takeSent: function () {
      return tx("sent", "readonly", function (s) { return s.getAll(); }).then(function (list) {
        return tx("sent", "readwrite", function (s) { s.clear(); }).then(function () { return list || []; });
      });
    },
    // Send every waiting report. A report the server refuses (not a network problem) is kept
    // with its error so the person can see it; it is not retried by itself.
    flush: function () {
      if (sending) return sending;
      var result = { sent: [], failed: [], left: 0 };
      sending = O.all().then(function (items) {
        items.sort(function (a, b) { return a.savedAt < b.savedAt ? -1 : 1; });
        return items.reduce(function (p, it) {
          return p.then(function () {
            if (it.error) { result.failed.push(it); return; }
            return fetch(it.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(it.payload) })
              .then(function (r) { return r.json(); })
              .then(function (res) {
                if (res && res.ok) {
                  var rec = { clientId: it.clientId, id: res.id, at: new Date().toISOString() };
                  result.sent.push(rec);
                  return O.remove(it.clientId).then(function () {
                    return tx("sent", "readwrite", function (s) { return s.put(rec); });
                  });
                }
                it.error = (res && res.error) || "?";
                result.failed.push(it);
                return O.add(it);
              }, function () { result.left++; });   // still no internet: keep it
          });
        }, Promise.resolve());
      }).then(function () { sending = null; return result; }, function (e) { sending = null; throw e; });
      return sending;
    }
  };
  root.RLOutbox = O;
})(self);
