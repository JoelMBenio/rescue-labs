// Runs backend/Code.gs in Node with a fake (in-memory) Google Apps Script environment,
// and serves the app, so everything can be tested without a Google account.
//   node tests/mock-gas.js [port]   ->  app at http://localhost:PORT/ , backend at /exec
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const MAIL = [], FILES = {};

function pad(n, w = 2) { return String(n).padStart(w, "0"); }
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function formatDate(d, tz, f) {
  const x = new Date(d.getTime() + 5.5 * 3600e3); // IST
  const H = x.getUTCHours(), h12 = (H % 12) || 12;
  return f.replace(/yyyy|yy|MMM|MM|dd|HH|hh|mm|ss|a|d/g, t => ({
    yyyy: x.getUTCFullYear(), yy: pad(x.getUTCFullYear() % 100), MMM: MON[x.getUTCMonth()], MM: pad(x.getUTCMonth() + 1),
    dd: pad(x.getUTCDate()), d: x.getUTCDate(), HH: pad(H), hh: pad(h12), mm: pad(x.getUTCMinutes()), ss: pad(x.getUTCSeconds()), a: H < 12 ? "AM" : "PM"
  })[t]);
}
class Range {
  constructor(sh, r, c, nr = 1, nc = 1) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = this.sh.rows[this.r - 1 + i] || []; out.push(Array.from({ length: this.nc }, (_, j) => row[this.c - 1 + j] ?? "")); } return out; }
  setValue(v) { const row = this.sh.rows[this.r - 1] || (this.sh.rows[this.r - 1] = []); row[this.c - 1] = v; return this; }
  setFontWeight() { return this; } setBackground() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; } setName(n) { this.name = n; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  appendRow(a) { this.rows.push(a.map(v => typeof v === "string" && v[0] === "'" ? v.slice(1) : v)); }
  deleteRow(i) { this.rows.splice(i - 1, 1); }
  setFrozenRows() {}
}
const BOOKS = {};
function makeBook(title) {
  const id = "SHEET" + Object.keys(BOOKS).length;
  return (BOOKS[id] = { title, sheets: [new Sheet("Sheet1")],
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; },
    insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; },
    getSheets() { return this.sheets; }, deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); },
    getId() { return id; }, getUrl() { return "https://docs.google.com/spreadsheets/d/" + id; } });
}
const props = {};
const ctx = {
  console, JSON, Math, Date, Number, String, Array, Object, isFinite, isNaN, Error,
  SpreadsheetApp: { create: t => makeBook(t), openById: id => BOOKS[id] },
  Session: { getEffectiveUser: () => ({ getEmail: () => "rescuelabs.help@gmail.com" }) },
  // Fake Google sign-in check: a token "test:<email>:<name>" is accepted.
  UrlFetchApp: { fetch: url => { const m = decodeURIComponent(url.split("id_token=")[1] || "").match(/^test:([^:]+):(.*)$/);
    return { getResponseCode: () => m ? 200 : 400, getContentText: () => JSON.stringify(m ? { email: m[1], name: m[2], email_verified: "true", aud: "TEST" } : {}) }; } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  DriveApp: {
    Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
    createFolder: () => ({ getId: () => "FOLDER" }),
    getFileById: id => ({ getBlob: () => FILES[id] }),
    getFolderById: () => ({ getUrl: () => "https://drive.google.com/drive/folders/FOLDER",
      createFile: blob => { const id = "F" + Object.keys(FILES).length; FILES[id] = blob; return { getId: () => id, getUrl: () => "https://drive.google.com/file/d/" + id, setSharing() {} }; } })
  },
  Utilities: { formatDate, sleep() {}, base64Decode: s => Buffer.from(s, "base64"), newBlob: (bytes, type, name) => ({ bytes, type, name }) },
  MailApp: { sendEmail: o => MAIL.push(o), getRemainingDailyQuota: () => 100 },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  CacheService: { getScriptCache: () => { const c = ctx._cache; return { get: k => c[k] ?? null, put: (k, v) => { c[k] = v; } }; } },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
  Logger: { log: m => console.log("[Logger]", m) },
  _cache: {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "backend/Code.gs"), "utf8"), ctx);
ctx.setup();
props.ADMIN_PIN = "1234";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const cors = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
  if (u.pathname === "/exec") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", () => {
      const e = { parameter: Object.fromEntries(u.searchParams), postData: { contents: body } };
      const out = req.method === "POST" ? ctx.doPost(e) : ctx.doGet(e);
      res.writeHead(200, cors); res.end(out.s);
    });
    return;
  }
  if (u.pathname === "/thumbnail") {
    const f = FILES[u.searchParams.get("id")];
    if (!f) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": f.type }); return res.end(f.bytes);
  }
  if (u.pathname === "/_books") { res.writeHead(200, cors); return res.end(JSON.stringify(Object.values(BOOKS).map(b => ({ title: b.title, tabs: b.sheets.map(x => [x.name, x.rows.length]) })))); }
  if (u.pathname === "/_mail") { res.writeHead(200, cors); return res.end(JSON.stringify(MAIL.map(m => ({ to: m.to, subject: m.subject })))); }
  let p = path.join(ROOT, decodeURIComponent(u.pathname));
  if (u.pathname.endsWith("/")) p = path.join(p, "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
server.listen(Number(process.argv[2] || 8123), () => console.log("mock ready"));
