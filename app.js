// Rescue Labs - public app logic (no frameworks, no build step).
(function () {
  "use strict";

  var CFG = window.RESCUE_LABS_CONFIG;
  var L = window.RL_LISTS;
  var PAGES = ["home", "signin", "profile", "report", "animal", "myreports", "volunteer", "rescues", "about", "done"];
  var $ = function (id) { return document.getElementById(id); };
  var qsa = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  // Small helper to build elements safely (text is never parsed as HTML).
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "cls") el.className = attrs[k];
      else if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }

  // ---------- Language ----------
  var lang = localStorage.getItem("rl-lang") ||
    ((navigator.language || "").toLowerCase().indexOf("ta") === 0 ? "ta" : "en");

  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace("{" + k + "}", vars[k]); });
    return s;
  }
  function label(item) { return item[lang] || item.en; }
  function typeLabel(value) {
    var it = L.animalTypes.filter(function (a) { return a.value === value; })[0];
    return it ? label(it) : (value || t("animalWord"));
  }
  function statusInfo(s) { return L.status[s] || { en: s || "Pending", ta: s || "Pending", cls: "pending" }; }
  function fmtDate(iso, withTime) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    var o = { day: "2-digit", month: "short", year: "numeric" };
    if (withTime) { o.hour = "2-digit"; o.minute = "2-digit"; }
    return d.toLocaleString(lang === "ta" ? "ta-IN" : "en-IN", o);
  }

  function applyLanguage() {
    document.documentElement.lang = lang;
    qsa("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    qsa(".lang-toggle button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-lang") === lang); });
    if ($("outboxBar")) renderOutbox();
    $("typeOther").placeholder = t("typeOtherPh");
    renderChips();
    if (state.loc) showLocation();
    refreshCurrentPage();
  }
  qsa(".lang-toggle button").forEach(function (b) {
    b.addEventListener("click", function () {
      lang = b.getAttribute("data-lang");
      localStorage.setItem("rl-lang", lang);
      applyLanguage();
    });
  });

  // ---------- Contact details from config ----------
  qsa(".phone-display").forEach(function (el) { el.textContent = CFG.EMERGENCY_PHONE_DISPLAY; });
  qsa(".emergency-link").forEach(function (el) { el.href = "tel:" + CFG.EMERGENCY_PHONE; });
  qsa(".insta-link").forEach(function (el) { if (CFG.INSTAGRAM_URL) el.href = CFG.INSTAGRAM_URL; else el.hidden = true; });
  qsa(".insta-handle").forEach(function (el) { el.textContent = CFG.INSTAGRAM_HANDLE; });
  qsa(".public-email").forEach(function (el) { el.href = "mailto:" + CFG.PUBLIC_EMAIL; el.lastElementChild.textContent = CFG.PUBLIC_EMAIL; });
  $("devNotice").hidden = !CFG.SHOW_DEV_NOTICE;

  // ---------- Router: #home, #report, #report/qr, #report/RLA-0001, #animal/RLA-0001 ... ----------
  // A QR code may also open ?animal=RLA-0001
  var qAnimal = new URLSearchParams(location.search).get("animal");
  if (qAnimal) history.replaceState(null, "", location.pathname + "#animal/" + encodeURIComponent(qAnimal));

  var current = { page: "home", arg: "" };
  function route() {
    var parts = (location.hash || "#home").slice(1).split("/");
    var name = parts[0], arg = decodeURIComponent(parts.slice(1).join("/") || "");
    if (PAGES.indexOf(name) < 0) name = "home";
    // Everyone signs in once. Emergency call, About and an RL Collar profile work without it.
    if (!me() && ["signin", "about", "animal"].indexOf(name) < 0) {
      afterSignin = location.hash && name !== "home" ? location.hash : "#home";
      name = "signin";
    }
    if (name === "signin" && me() && !editingProfile) name = "home";
    if (name === "done" && !doneShown) name = "home";
    current = { page: name, arg: arg };
    PAGES.forEach(function (p) { $("page-" + p).hidden = p !== name; });
    var navKey = ["report", "animal", "myreports", "done", "signin", "profile"].indexOf(name) >= 0 ? "home" : name;
    qsa(".bottom-nav a").forEach(function (a) { a.classList.toggle("active", a.getAttribute("data-nav") === navKey); });
    window.scrollTo(0, 0);
    if (name !== "report") stopScanner();
    if (name === "home") loadStats();
    if (name === "report") startReport(arg);
    if (name === "signin") startSignin();
    if (name === "profile") renderProfile();
    if (name === "volunteer") renderVolWho();
    if (name !== "signin") editingProfile = false;
    if (name === "animal") loadAnimal(arg);
    if (name === "myreports") loadMyReports();
    if (name === "rescues") loadRescues(arg);
    if (name !== "done") doneShown = false;
  }
  function refreshCurrentPage() {
    if (current.page === "animal" && animalData) renderAnimal(animalData);
    if (current.page === "myreports" && myReportsData) renderMyReports(myReportsData);
    if (current.page === "rescues" && rescuesData) renderRescues(rescuesData, current.arg);
    if (current.page === "report") showStep(state.step, true);
    if (current.page === "signin") showSigninStep($("signinStep2").hidden ? 1 : 2);
  }
  window.addEventListener("hashchange", route);

  // ---------- Helpers ----------
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.hidden = true; }, 4500);
  }
  function showError(id, msg) {
    var el = $(id);
    el.textContent = msg || "";
    el.hidden = !msg;
    if (msg) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }
  // Accepts 98765 43210, +91 98765 43210, 098765 43210 -> returns 10 digits or "".
  function cleanPhone(s) {
    var d = String(s).replace(/\D/g, "");
    if (d.length === 12 && d.indexOf("91") === 0) d = d.slice(2);
    if (d.length === 11 && d[0] === "0") d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? d : "";
  }
  function errMessage(code) {
    if (code === "ANIMAL_NOT_FOUND") return t("errAnimalNotFound");
    return t("errServer", { msg: code || "?" });
  }
  function netError() { var e = new Error(t("errNetwork")); e.network = true; return e; }
  function post(payload) {
    if (!CFG.BACKEND_URL) return Promise.reject(new Error(t("errNotSetup")));
    if (!navigator.onLine) return Promise.reject(netError());
    // text/plain avoids a CORS "preflight", which Google Apps Script does not answer.
    return fetch(CFG.BACKEND_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload)
    }).then(function (r) { return r.json().catch(function () { throw netError(); }); }, function () { throw netError(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error(errMessage(res && res.error));
        return res;
      });
  }
  function get(params) {
    if (!CFG.BACKEND_URL) return Promise.reject(new Error(t("errNotSetup")));
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return fetch(CFG.BACKEND_URL + "?" + qs).then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) { var e = new Error(errMessage(res && res.error)); e.code = res && res.error; throw e; }
        return res;
      });
  }
  function busy(btn, on, labelKey) {
    btn.disabled = on;
    btn.textContent = on ? t("sending") : t(labelKey);
  }
  var doneShown = false;
  function showDone(titleKey, textKey, id, saved) {
    doneShown = true;
    $("doneCall").hidden = !saved;
    $("page-done").classList.toggle("saved", !!saved);
    $("page-done").querySelector(".done-burst span").textContent = saved ? "📦" : "🐾";
    $("doneTitle").textContent = t(titleKey);
    $("doneText").textContent = t(textKey);
    $("doneId").hidden = !id;
    if (id) $("doneId").textContent = t("reportNumber", { id: id });
    $("doneThanks").hidden = !id;
    $("doneMyReports").hidden = !id;
    location.hash = "#done";
  }

  // ---------- Live rescue counter ----------
  function setCount(n) { qsa(".rescue-count").forEach(function (el) { el.textContent = n; }); }
  function loadStats() {
    var cached = store("rl-count");
    if (cached != null) setCount(cached);
    if (!CFG.BACKEND_URL) return;
    get({ action: "stats" }).then(function (res) { store("rl-count", res.rescued); setCount(res.rescued); }).catch(function () {});
  }

  // =====================================================================
  //  REPORT WIZARD
  // =====================================================================
  var state = {};
  function resetReport() {
    state = { step: "method", flow: [], animal: null, photo: null, type: "", conditions: [], loc: null, address: "" };
    $("photoPreview").hidden = true; $("photoPrompt").hidden = false;
    $("rDesc").value = ""; $("landmark").value = ""; $("typeOther").value = ""; $("typeOther").hidden = true;
    $("locResult").hidden = true; $("manualId").value = "";
    ["photoError", "detailsError", "locError", "contactError", "scanError"].forEach(function (id) { showError(id, ""); });
    renderChips();
  }
  // Without collar: photo -> injury -> live location -> send.  With RL Collar: scan -> injury -> live location -> send.
  var FLOW_PHOTO = ["method", "photo", "details", "location"];
  var FLOW_QR = ["method", "scan", "details", "location"];

  function startReport(arg) {
    resetReport();
    state.flow = FLOW_PHOTO;
    if (arg === "qr") { state.flow = FLOW_QR; showStep("scan"); return; }
    if (/^RLA-?\d+$/i.test(arg)) {
      state.flow = FLOW_QR;
      showStep("scan");
      findAnimal(arg);
      return;
    }
    showStep("method");
  }

  function showStep(step, quiet) {
    state.step = step;
    qsa(".rstep").forEach(function (el) { el.hidden = el.getAttribute("data-step") !== step; });
    var i = state.flow.indexOf(step);
    $("repProgress").style.width = Math.round(((i < 0 ? 0 : i) / (state.flow.length - 1)) * 100) + "%";
    if (step === "photo") {
      $("photoHelp").textContent = state.animal ? t("photoOptional") : t("photoHelp");
      renderAnimalBanner();
    }
    if (step === "details") {
      $("typeBox").hidden = !!state.animal;
      renderAnimalBanner("animalBanner2");
    }
    if (step === "location") renderSummary();
    if (step !== "scan") stopScanner();
    if (!quiet) window.scrollTo(0, 0);
  }

  $("repBack").addEventListener("click", function () {
    var i = state.flow.indexOf(state.step);
    if (i <= 0 || (state.step === "scan" && current.arg === "qr")) { location.hash = "#home"; return; }
    var prev = state.flow[i - 1];
    if (prev === "scan" && state.animal) prev = "method";
    showStep(prev);
  });
  $("chooseQr").addEventListener("click", function () { state.flow = FLOW_QR; showStep("scan"); });
  $("choosePhoto").addEventListener("click", function () { state.flow = FLOW_PHOTO; state.animal = null; showStep("photo"); });

  qsa(".next-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = btn.getAttribute("data-next");
      if (state.step === "photo" && !state.photo && !state.animal) return showError("photoError", t("errPhoto"));
      if (state.step === "details") {
        if (!state.type) return showError("detailsError", t("errType"));
        if (state.type === "Other" && !$("typeOther").value.trim()) return showError("detailsError", t("errTypeOther"));
        showError("detailsError", "");
      }
      if (state.step === "location" && !state.loc) return showError("locError", t("errLocation"));
      showStep(next);
    });
  });

  // ---------- Chips (animal type, condition, volunteer choices) ----------
  function chipButton(item, pressed, onClick, withSub) {
    var kids = [];
    if (item.e) kids.push(h("span", { cls: "e", "aria-hidden": "true", text: item.e }));
    var txt = h("span", { text: label(item) });
    if (withSub) txt.appendChild(h("small", { text: lang === "ta" ? item.tas : item.ens }));
    kids.push(txt);
    return h("button", { type: "button", cls: "chip", "aria-pressed": pressed ? "true" : "false", onclick: onClick }, kids);
  }
  var vol = { role: "Volunteer", help: [], availability: [], vehicle: "" };
  function renderChips() {
    var tc = $("typeChips"); tc.innerHTML = "";
    L.animalTypes.forEach(function (a) {
      tc.appendChild(chipButton(a, state.type === a.value, function () {
        state.type = state.type === a.value ? "" : a.value;
        showError("detailsError", "");
        $("typeOther").hidden = state.type !== "Other";
        renderChips();
      }));
    });
    var cc = $("condChips"); cc.innerHTML = "";
    L.conditions.forEach(function (c) {
      cc.appendChild(chipButton(c, (state.conditions || []).indexOf(c.value) >= 0, function () {
        var i = state.conditions.indexOf(c.value);
        if (i >= 0) state.conditions.splice(i, 1); else state.conditions.push(c.value);
        renderChips();
      }, true));
    });
    [["roleChips", "roles", false, "role"], ["helpChips", "help", true], ["availChips", "availability", true], ["vehicleChips", "vehicle", false]].forEach(function (cfg) {
      var box = $(cfg[0]); box.innerHTML = "";
      var key = cfg[3] || cfg[1];
      L[cfg[1]].forEach(function (it) {
        var on = cfg[2] ? vol[key].indexOf(it.value) >= 0 : vol[key] === it.value;
        box.appendChild(chipButton(it, on, function () {
          if (cfg[2]) {
            var i = vol[key].indexOf(it.value);
            if (i >= 0) vol[key].splice(i, 1); else vol[key].push(it.value);
          } else if (key === "role") vol.role = it.value;
          else vol[key] = vol[key] === it.value ? "" : it.value;
          renderChips();
        }));
      });
    });
  }

  // ---------- QR scan (RL Collar) ----------
  var scan = { stream: null, timer: null, on: false };
  function stopScanner() {
    scan.on = false;
    clearTimeout(scan.timer);
    if (scan.stream) scan.stream.getTracks().forEach(function (tr) { tr.stop(); });
    scan.stream = null;
    $("scanIdle").hidden = false;
  }
  $("scanStart").addEventListener("click", function () {
    showError("scanError", "");
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices) return showError("scanError", t("errNoScanner"));
    var detector;
    try { detector = new window.BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { return showError("scanError", t("errNoScanner")); }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(function (stream) {
      scan.stream = stream; scan.on = true;
      var v = $("scanVideo"); v.srcObject = stream; v.play();
      $("scanIdle").hidden = true;
      (function tick() {
        if (!scan.on) return;
        if (v.readyState === 4) {
          detector.detect(v).then(function (codes) {
            var raw = codes && codes[0] && codes[0].rawValue;
            var m = raw && String(raw).match(/RLA-?\d+/i);
            if (m) { stopScanner(); findAnimal(m[0]); } else scan.timer = setTimeout(tick, 350);
          }).catch(function () { scan.timer = setTimeout(tick, 500); });
        } else scan.timer = setTimeout(tick, 300);
      })();
    }).catch(function () { stopScanner(); showError("scanError", t("errCamera")); });
  });
  function normId(s) {
    var m = String(s).toUpperCase().match(/RLA-?(\d+)/);
    return m ? "RLA-" + ("000" + Number(m[1])).slice(-4) : "";
  }
  $("manualGo").addEventListener("click", function () { findAnimal($("manualId").value); });
  $("manualId").addEventListener("keydown", function (e) { if (e.key === "Enter") findAnimal($("manualId").value); });

  function findAnimal(raw) {
    var id = normId(raw);
    showError("scanError", "");
    if (!id) return showError("scanError", t("errAnimalNotFound"));
    $("manualId").value = id;
    $("manualGo").disabled = true;
    get({ action: "animal", id: id }).then(function (res) {
      state.animal = res.animal;
      state.type = res.animal.animalType && L.animalTypes.some(function (a) { return a.value === res.animal.animalType; })
        ? res.animal.animalType : (res.animal.animalType ? "Other" : "");
      if (state.type === "Other") { $("typeOther").value = res.animal.animalType; $("typeOther").hidden = false; }
      renderChips();
      showStep("details");
    }).catch(function (err) {
      showError("scanError", err.code === "ANIMAL_NOT_FOUND" ? t("errAnimalNotFound") : err.message);
    }).then(function () { $("manualGo").disabled = false; });
  }
  function renderAnimalBanner(boxId) {
    var b = $(boxId || "animalBanner"), a = state.animal;
    b.hidden = !a;
    if (!a) return;
    b.innerHTML = "";
    b.appendChild(a.photo ? h("img", { src: a.photo, alt: "" }) : h("span", { cls: "ph", text: "🐾" }));
    b.appendChild(h("div", {}, [
      h("small", { text: t("reportingAbout") }),
      h("b", { text: a.id + (a.name ? " · " + a.name : "") }),
      h("small", { text: [typeLabel(a.animalType), a.regLocation].filter(Boolean).join(" · ") })
    ]));
  }

  // ---------- Photo (resized on the phone so it uploads fast; this also removes GPS/EXIF data) ----------
  function onPhoto(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    resizeImage(file, 1280, 0.78).then(function (dataUrl) {
      state.photo = dataUrl;
      $("photoPreview").src = dataUrl; $("photoPreview").hidden = false; $("photoPrompt").hidden = true;
      showError("photoError", "");
    }).catch(function () { toast(t("errPhoto")); });
    e.target.value = "";
  }
  $("photoCamera").addEventListener("change", onPhoto);
  $("photoGallery").addEventListener("change", onPhoto);
  function resizeImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(); };
      img.src = url;
    });
  }

  // ---------- Location (phone GPS + street address) ----------
  function showLocation() {
    var loc = state.loc;
    $("locAddr").textContent = state.address || "";
    $("locAddr").hidden = !state.address;
    $("locText").textContent = loc.lat.toFixed(6) + ", " + loc.lng.toFixed(6) + " (" + t("locAccuracy", { m: Math.round(loc.accuracy) }) + ")";
    $("locMap").href = "https://www.google.com/maps?q=" + loc.lat + "," + loc.lng;
    $("locResult").hidden = false;
    if (state.step === "location") renderSummary();
  }
  $("locBtn").addEventListener("click", function () {
    var btn = $("locBtn");
    if (!("geolocation" in navigator)) return showError("locError", t("errLocUnsupported"));
    btn.disabled = true;
    btn.lastElementChild.textContent = t("gettingLocation");
    showError("locError", "");
    navigator.geolocation.getCurrentPosition(function (pos) {
      state.loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      state.address = "";
      showLocation();
      btn.disabled = false; btn.lastElementChild.textContent = t("getLocation");
      // Street address from OpenStreetMap (free). If it fails, the GPS point is still sent.
      fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=en&lat=" +
        state.loc.lat + "&lon=" + state.loc.lng)
        .then(function (r) { return r.json(); })
        .then(function (j) { if (j && j.display_name) { state.address = j.display_name.slice(0, 240); showLocation(); } })
        .catch(function () {});
    }, function (err) {
      showError("locError", err.code === 1 ? t("errLocDenied") : t("errLocOther"));
      btn.disabled = false; btn.lastElementChild.textContent = t("getLocation");
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });

  function animalTypeValue() { return state.type === "Other" ? ($("typeOther").value.trim() || "Other") : state.type; }
  function renderSummary() {
    var box = $("repSummary"); box.innerHTML = "";
    var conds = state.conditions.map(function (v) {
      var c = L.conditions.filter(function (x) { return x.value === v; })[0]; return c ? label(c) : v;
    }).join(", ");
    [[t("sumAnimal"), (state.type === "Other" ? animalTypeValue() : typeLabel(state.type)) + (state.animal ? " · " + state.animal.id : "")],
     [t("sumCondition"), conds || "–"],
     [t("sumPlace"), $("landmark").value.trim() || state.address || (state.loc ? state.loc.lat.toFixed(5) + ", " + state.loc.lng.toFixed(5) : "–")]
    ].forEach(function (r) { box.appendChild(h("div", {}, [h("span", { text: r[0] }), h("b", { text: r[1] })])); });
  }

  $("reportSubmit").addEventListener("click", function () {
    var p = me();
    showError("contactError", "");
    if (!p) { location.hash = "#signin"; return; }
    if (!state.loc) return showError("contactError", t("errLocation"));
    var name = p.name, email = p.email, phone = p.phone;

    var btn = $("reportSubmit");
    busy(btn, true, "submitReport");
    var payload = {
      type: "report", lang: lang, clientId: newClientId(), seenAt: new Date().toISOString(),
      animalId: state.animal ? state.animal.id : "",
      animalType: animalTypeValue(), conditions: state.conditions, description: $("rDesc").value.trim(),
      name: name, email: email, phone: phone,
      lat: state.loc.lat, lng: state.loc.lng, accuracy: Math.round(state.loc.accuracy),
      address: state.address, landmark: $("landmark").value.trim(),
      photo: state.photo || ""
    };
    post(payload).then(function (res) {
      rememberReport(res.id);
      resetReport();
      showDone("reportDoneTitle", "reportDoneText", res.id);
    }).catch(function (err) {
      if (!err.network || !window.RLOutbox) return showError("contactError", err.message);
      // No internet: keep the report on this phone and send it later by itself.
      return saveForLater(payload).then(function () {
        resetReport();
        showDone("savedTitle", "savedText", null, true);
      }, function () { showError("contactError", t("errSaveOffline")); });
    }).then(function () { busy(btn, false, "submitReport"); });
  });

  // =====================================================================
  //  OFFLINE REPORTS: saved on the phone, sent when the internet is back
  // =====================================================================
  function newClientId() {
    var r = (window.crypto && crypto.getRandomValues) ? Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(8)), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("")
      : Math.random().toString(16).slice(2);
    return "P-" + Date.now().toString(36) + "-" + r;
  }
  function rememberReport(id) {
    var mine = store("rl-myreports") || [];
    if (mine.indexOf(id) < 0) mine.unshift(id);
    store("rl-myreports", mine.slice(0, 30));
  }
  function saveForLater(payload) {
    return window.RLOutbox.add({ clientId: payload.clientId, url: CFG.BACKEND_URL, payload: payload, savedAt: payload.seenAt })
      .then(function () {
        askBackgroundSend();
        renderOutbox();
      });
  }
  function askBackgroundSend() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) { if (reg.sync) return reg.sync.register("rl-outbox"); }).catch(function () {});
  }
  function collectSent(list) {
    list.forEach(function (x) { rememberReport(x.id); });
    if (list.length === 1) toast(t("savedSentOne", { id: list[0].id }));
    else if (list.length > 1) toast(t("savedSentMany", { n: list.length }));
    if (list.length && current.page === "myreports") loadMyReports();
  }
  var flushing = false;
  function sendSaved() {
    if (!window.RLOutbox || flushing || !navigator.onLine || !CFG.BACKEND_URL) return Promise.resolve();
    flushing = true;
    return window.RLOutbox.flush().then(function () { return window.RLOutbox.takeSent(); })
      .then(collectSent).catch(function () {})
      .then(function () { flushing = false; renderOutbox(); });
  }
  function renderOutbox() {
    var box = $("outboxBar");
    if (!window.RLOutbox) { box.hidden = true; return; }
    window.RLOutbox.all().then(function (items) {
      box.innerHTML = "";
      box.hidden = !items.length;
      if (!items.length) return;
      var waiting = items.filter(function (i) { return !i.error; }), failed = items.filter(function (i) { return i.error; });
      if (waiting.length) {
        box.appendChild(h("p", { cls: "ob-title", text: "📦 " + t(waiting.length === 1 ? "savedWaitingOne" : "savedWaitingMany", { n: waiting.length }) }));
        box.appendChild(h("p", { cls: "ob-sub", text: t(navigator.onLine ? "savedSending" : "savedWhenOnline") }));
        if (navigator.onLine) box.appendChild(h("button", { type: "button", cls: "btn btn-secondary", text: t("sendNow"), onclick: function (e) { e.target.disabled = true; e.target.textContent = t("sending"); sendSaved(); } }));
      }
      failed.forEach(function (it) {
        var p = it.payload;
        box.appendChild(h("div", { cls: "ob-failed" }, [
          h("p", { text: "⚠️ " + t("savedFailed") + " " + errMessage(it.error) }),
          h("small", { text: [typeLabel(p.animalType), fmtDate(it.savedAt, true)].filter(Boolean).join(" · ") }),
          h("button", { type: "button", cls: "btn btn-ghost small", text: t("removeSaved"), onclick: function () { window.RLOutbox.remove(it.clientId).then(renderOutbox); } })
        ]));
      });
    }).catch(function () { box.hidden = true; });
  }
  window.addEventListener("online", function () { sendSaved(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) sendSaved(); });
  setInterval(function () { if (navigator.onLine && !document.hidden) sendSaved(); }, 30000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) {
    if (e.data && e.data.type === "rl-outbox" && window.RLOutbox) window.RLOutbox.takeSent().then(collectSent).then(renderOutbox);
  });

  // =====================================================================
  //  ANIMAL PROFILE (opened from the RL Collar QR code)
  // =====================================================================
  var animalData = null;
  function loadAnimal(raw) {
    var id = normId(raw);
    animalData = null;
    $("animalBody").hidden = true; $("animalLoading").hidden = false; showError("animalError", "");
    if (!id) { $("animalLoading").hidden = true; return showError("animalError", t("errAnimalNotFound")); }
    get({ action: "animal", id: id }).then(function (res) {
      animalData = res; renderAnimal(res);
    }).catch(function (err) {
      showError("animalError", err.code === "ANIMAL_NOT_FOUND" ? t("errAnimalNotFound") : err.message);
    }).then(function () { $("animalLoading").hidden = true; });
  }
  function renderAnimal(res) {
    var a = res.animal;
    $("animalBody").hidden = false;
    $("anPhoto").hidden = !a.photo; $("anPhotoNone").hidden = !!a.photo;
    if (a.photo) $("anPhoto").src = a.photo;
    $("anId").textContent = a.id;
    $("anName").textContent = a.name || typeLabel(a.animalType);
    $("anMeta").textContent = [typeLabel(a.animalType), a.gender].filter(Boolean).join(" · ");
    $("anStatus").textContent = a.status || "";
    $("anStatus").hidden = !a.status;
    var facts = $("anFacts"); facts.innerHTML = "";
    [[t("registered"), fmtDate(a.registered)], [t("place"), a.regLocation], [t("collar"), a.collarNo],
     [t("age"), a.age], [t("marks"), a.marks]].forEach(function (f) {
      if (f[1]) facts.appendChild(h("div", {}, [h("dt", { text: f[0] }), h("dd", { text: f[1] })]));
    });
    $("anCondition").textContent = a.condition || t("noneYet");
    $("anLastSeen").textContent = a.lastSeen ? a.lastSeen + (a.lastSeenAt ? " · " + fmtDate(a.lastSeenAt, true) : "") : t("noneYet");
    $("anMap").hidden = a.lastLat == null;
    if (a.lastLat != null) $("anMap").href = "https://www.google.com/maps?q=" + a.lastLat + "," + a.lastLng;
    $("anReportBtn").href = "#report/" + a.id;
    var list = $("anHistory"); list.innerHTML = "";
    (res.history || []).forEach(function (m) {
      list.appendChild(h("li", {}, [h("b", { text: m.type }), h("small", { text: fmtDate(m.date) }), h("div", { text: m.details })]));
    });
  }

  // =====================================================================
  //  YOUR REPORTS (reports sent from this phone)
  // =====================================================================
  var myReportsData = null;
  function loadMyReports() {
    var ids = store("rl-myreports") || [];
    var box = $("myReportsList");
    if (!ids.length) { box.innerHTML = ""; box.appendChild(h("div", { cls: "empty", text: t("noReports") })); return; }
    if (!myReportsData) { box.innerHTML = ""; box.appendChild(h("div", { cls: "loading", text: t("loading") })); }
    get({ action: "myreports", ids: ids.join(",") }).then(function (res) {
      myReportsData = res.reports; renderMyReports(res.reports);
    }).catch(function () { if (!myReportsData) { box.innerHTML = ""; box.appendChild(h("div", { cls: "empty", text: t("reportsError") })); } });
  }
  function renderMyReports(list) {
    var box = $("myReportsList"); box.innerHTML = "";
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: t("noReports") })); return; }
    list.forEach(function (r) {
      var st = statusInfo(r.status);
      var info = h("div", { cls: "rep-info" }, [
        h("div", { cls: "head" }, [h("p", { cls: "mono", text: r.id }), h("span", { cls: "badge " + st.cls, text: label(st) })]),
        h("h3", { text: typeLabel(r.animalType) + (r.animalId ? " · " + r.animalId : "") }),
        h("p", { text: fmtDate(r.date, true) })
      ]);
      var card = h("div", { cls: "rep-card" }, [
        h("div", { cls: "rep-top" }, [
          h("div", { cls: "rep-thumb" }, [r.photo ? h("img", { src: r.photo, alt: "", loading: "lazy" }) : h("span", { text: "🐾" })]),
          info
        ])
      ]);
      if (r.conditions) {
        var tags = h("div", { cls: "rep-loc" });
        r.conditions.split(", ").forEach(function (v) {
          var c = L.conditions.filter(function (x) { return x.value === v; })[0];
          tags.appendChild(h("span", { cls: "chip-tag", text: c ? label(c) : v }));
        });
        card.appendChild(tags);
      }
      if (r.address) card.appendChild(h("p", { cls: "rep-loc", text: "📍 " + r.address }));
      if (isFinite(r.lat)) card.appendChild(h("a", { href: "https://www.google.com/maps?q=" + r.lat + "," + r.lng, target: "_blank", rel: "noopener", text: "↗ " + t("latestOnMap") }));
      if (r.updates && r.updates.length > 1) {
        var up = h("div", { cls: "rep-updates" }, [h("b", { text: t("updates") })]);
        r.updates.slice(1).forEach(function (u) { up.appendChild(h("div", { text: u })); });
        card.appendChild(up);
      }
      box.appendChild(card);
    });
  }

  // =====================================================================
  //  VOLUNTEER
  // =====================================================================
  $("volForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var p = me();
    if (p) { $("vName").value = p.name; $("vEmail").value = p.email; $("vPhone").value = p.phone; }
    var name = $("vName").value.trim(), email = $("vEmail").value.trim(), area = $("vArea").value.trim();
    var phone = cleanPhone($("vPhone").value);
    showError("volError", "");
    if (!name || !email || !$("vPhone").value.trim() || !area) return showError("volError", t("errVolRequired"));
    if (!phone) return showError("volError", t("errPhone"));
    if (!validEmail(email)) return showError("volError", t("errEmail"));
    var btn = $("volSubmit");
    busy(btn, true, "submitVol");
    post({
      type: "volunteer", lang: lang, role: vol.role, name: name, email: email, phone: phone, area: area,
      help: vol.help.join(", "), availability: vol.availability.join(", "), vehicle: vol.vehicle,
      message: $("vMsg").value.trim()
    }).then(function () {
      $("volForm").reset(); renderVolWho(); vol = { role: "Volunteer", help: [], availability: [], vehicle: "" }; renderChips();
      showDone("volDoneTitle", "volDoneText");
    }).catch(function (err) { showError("volError", err.message); })
      .then(function () { busy(btn, false, "submitVol"); });
  });

  // =====================================================================
  //  OUR RESCUES
  // =====================================================================
  var rescuesData = store("rl-rescues");
  function loadRescues(arg) {
    if (rescuesData) renderRescues(rescuesData, arg);
    if (!CFG.BACKEND_URL) return;
    get({ action: "rescues" }).then(function (res) {
      rescuesData = res; store("rl-rescues", res); store("rl-count", res.count);
      if (current.page === "rescues") renderRescues(res, current.arg);
    }).catch(function () { if (!rescuesData) toast(t("rescuesError")); });
  }
  function renderRescues(data, arg) {
    setCount(data.count);
    var list = $("rescueList"), detail = $("rescueDetail");
    var pick = arg && data.rescues.filter(function (r) { return String(r.no) === String(arg); })[0];
    list.hidden = !!pick; detail.hidden = !pick;
    list.innerHTML = "";
    if (pick) return renderRescueDetail(pick);
    if (!data.rescues.length) { list.appendChild(h("div", { cls: "empty", text: t("rescuesEmpty") })); return; }
    data.rescues.forEach(function (r) {
      list.appendChild(h("button", { type: "button", cls: "rescue-card", onclick: function () { location.hash = "#rescues/" + r.no; } }, [
        h("div", { cls: "rescue-thumb" }, [r.photo ? h("img", { src: r.photo, alt: "", loading: "lazy" }) : h("span", { text: "🐾" })]),
        h("div", {}, [
          h("h3", { text: t("rescueN", { n: r.no }) }),
          h("p", { text: [typeLabel(r.animalType), r.location].filter(Boolean).join(" · ") }),
          h("p", { text: fmtDate(r.date) }),
          h("span", { cls: "badge", text: r.outcome }),
          h("div", { cls: "link", text: t("viewDetails") })
        ])
      ]));
    });
  }
  function renderRescueDetail(r) {
    var d = $("rescueDetail"); d.innerHTML = "";
    d.appendChild(h("a", { href: "#rescues", text: t("backToRescues") }));
    var card = h("div", { cls: "card" }, [
      h("h2", { text: t("rescueN", { n: r.no }) }),
      h("span", { cls: "badge", text: r.outcome })
    ]);
    if (r.photo) card.appendChild(h("img", { cls: "rescue-photo", src: r.photo, alt: "" }));
    var facts = h("dl", { cls: "facts" });
    [[t("sumAnimal"), typeLabel(r.animalType) + (r.animalId ? " · " + r.animalId : "")], [t("rescueDate"), fmtDate(r.date)],
     [t("location"), r.location], [t("releaseDate"), fmtDate(r.releaseDate)]].forEach(function (f) {
      if (f[1]) facts.appendChild(h("div", {}, [h("dt", { text: f[0] }), h("dd", { text: f[1] })]));
    });
    card.appendChild(facts);
    if (r.details) card.appendChild(h("p", { text: r.details }));
    if (r.animalId) card.appendChild(h("a", { cls: "btn btn-secondary wide", href: "#animal/" + r.animalId, text: t("animalProfile") }));
    (r.videos || []).forEach(function (u, i) { card.appendChild(h("p", {}, [h("a", { href: u, target: "_blank", rel: "noopener", text: "▶ " + t("videos") + " " + (i + 1) })])); });
    d.appendChild(card);
  }

  // =====================================================================
  //  SIGN IN (once) + PROFILE
  //  Google sign-in gives name and email. Google does not share phone or date of birth,
  //  so the app asks for those once and remembers them on this phone.
  // =====================================================================
  var afterSignin = "#home", editingProfile = false, pending = null, gsiLoaded = false;
  function me() {
    var p = store("rl-profile");
    return p && p.name && p.email && p.phone ? p : null;
  }
  function initials(name) {
    var w = String(name || "").trim().split(/\s+/).filter(Boolean);
    return ((w[0] || "")[0] || "").toUpperCase() + ((w[1] || "")[0] || "").toUpperCase();
  }
  function paintAvatar(el, p) {
    el.innerHTML = "";
    if (p && p.picture) el.appendChild(h("img", { src: p.picture, alt: "", referrerpolicy: "no-referrer" }));
    else el.appendChild(h("span", { text: p ? initials(p.name) || "🙂" : "🙂" }));
  }
  function renderAvatar() { paintAvatar($("avatarBtn"), me()); }
  function whoBox(el, p) {
    el.innerHTML = "";
    var av = h("div", { cls: "avatar" }); paintAvatar(av, p);
    el.appendChild(av);
    el.appendChild(h("div", {}, [h("b", { text: p.name }), h("small", { text: [p.email, p.phone].filter(Boolean).join(" · ") })]));
  }
  // Reads the name, email and photo inside Google's sign-in token (UTF-8 safe for Tamil names).
  function readGoogleToken(jwt) {
    var b = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(b + "===".slice((b.length + 3) % 4));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function loadGsi(cb) {
    if (window.google && google.accounts && google.accounts.id) return cb();
    if (gsiLoaded) return;
    gsiLoaded = true;
    var sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client"; sc.async = true;
    sc.onload = cb;
    sc.onerror = function () { gsiLoaded = false; showError("signinError", t("errNetwork")); };
    document.head.appendChild(sc);
  }
  function startSignin() {
    showError("signinError", "");
    var p = editingProfile ? me() : null;
    pending = p ? { name: p.name, email: p.email, picture: p.picture || "", idToken: "" } : null;
    showSigninStep(pending ? 2 : 1);
    if (p) { $("sPhone").value = p.phone || ""; $("sDob").value = p.dob || ""; }
    if (!pending && CFG.GOOGLE_CLIENT_ID) {
      $("gsiBox").hidden = false; $("manualSignin").hidden = true; $("signinGo").hidden = true;
      loadGsi(function () {
        google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: onGoogle, auto_select: false });
        $("gsiBtn").innerHTML = "";
        google.accounts.id.renderButton($("gsiBtn"), {
          theme: "outline", size: "large", shape: "pill", text: "signin_with",
          width: Math.min(320, $("gsiBox").clientWidth || 300), locale: lang === "ta" ? "ta" : "en"
        });
      });
    } else if (!pending) {
      // No Google Client ID yet: type name and email instead.
      $("gsiBox").hidden = true; $("manualSignin").hidden = false; $("signinGo").hidden = false;
    }
  }
  function showSigninStep(n) {
    $("signinStep1").hidden = n !== 1; $("signinStep2").hidden = n !== 2;
    $("signinGo").hidden = n === 1 && !!CFG.GOOGLE_CLIENT_ID;
    $("signinGo").textContent = t(n === 2 ? "saveContinue" : "continue");
    if (n === 2 && pending) whoBox($("signinWho"), pending);
  }
  function onGoogle(resp) {
    try {
      var info = readGoogleToken(resp.credential);
      pending = { name: info.name || "", email: info.email || "", picture: info.picture || "", idToken: resp.credential };
      showError("signinError", "");
      showSigninStep(2);
      $("sPhone").focus();
    } catch (e) { showError("signinError", t("errSignin")); }
  }
  $("signinGo").addEventListener("click", function () {
    showError("signinError", "");
    if (!pending) {
      var n = $("sName").value.trim(), em = $("sEmail").value.trim();
      if (!n || !em) return showError("signinError", t("errRequired"));
      if (!validEmail(em)) return showError("signinError", t("errEmail"));
      pending = { name: n, email: em, picture: "", idToken: "" };
      return showSigninStep(2);
    }
    var phone = cleanPhone($("sPhone").value), dob = $("sDob").value;
    if (!$("sPhone").value.trim() || !dob) return showError("signinError", t("errRequired"));
    if (!phone) return showError("signinError", t("errPhone"));
    if (dob > new Date().toISOString().slice(0, 10)) return showError("signinError", t("errDob"));
    var btn = $("signinGo");
    busy(btn, true, "saveContinue");
    post({ type: "signin", idToken: pending.idToken, name: pending.name, email: pending.email, phone: phone, dob: dob })
      .then(function (res) {
        store("rl-profile", { name: res.name || pending.name, email: res.email || pending.email, picture: pending.picture,
          phone: phone, dob: dob, google: !!pending.idToken });
        pending = null; editingProfile = false;
        renderAvatar();
        location.hash = afterSignin && afterSignin !== "#signin" ? afterSignin : "#home";
        afterSignin = "#home";
      })
      .catch(function (err) { showError("signinError", err.message === "GOOGLE_CHECK_FAILED" ? t("errSignin") : err.message); })
      .then(function () { busy(btn, false, "saveContinue"); });
  });
  function renderProfile() {
    var p = me(); if (!p) return;
    paintAvatar($("profAvatar"), p);
    $("profName").textContent = p.name;
    $("profEmail").textContent = p.email;
    var f = $("profFacts"); f.innerHTML = "";
    [[t("phone"), p.phone], [t("dob"), p.dob ? fmtDate(p.dob) : ""]].forEach(function (x) {
      if (x[1]) f.appendChild(h("div", {}, [h("dt", { text: x[0] }), h("dd", { text: x[1] })]));
    });
  }
  $("profEdit").addEventListener("click", function () { editingProfile = true; afterSignin = "#profile"; location.hash = "#signin"; });
  $("profOut").addEventListener("click", function () {
    localStorage.removeItem("rl-profile");
    try { if (window.google && google.accounts) google.accounts.id.disableAutoSelect(); } catch (e) {}
    renderAvatar();
    location.hash = "#signin";
  });
  function renderVolWho() {
    var p = me();
    $("volContact").hidden = !!p; $("volWho").hidden = !p;
    if (p) whoBox($("volWho"), p);
  }

  // ---------- Offline notice ----------
  function updateOnline() { $("offlineBar").hidden = navigator.onLine; renderOutbox(); }
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);

  // ---------- Install as app (PWA) ----------
  var installEvent = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); installEvent = e; $("installBtn").hidden = false;
  });
  $("installBtn").addEventListener("click", function () {
    if (!installEvent) return;
    installEvent.prompt(); installEvent = null; $("installBtn").hidden = true;
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    // Check for a new version on every start; when one takes over, reload once so the screen shows it.
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (reg) { reg.update(); }).catch(function () {});
    });
  }

  // ---------- Start ----------
  // Old versions kept the reporter's details under "rl-me"; nothing to move, people sign in once.
  renderAvatar();
  resetReport();
  applyLanguage();
  updateOnline();
  route();
  sendSaved();
})();
