// Rescue Labs - app logic (no frameworks, no build step).
(function () {
  "use strict";

  var CFG = window.RESCUE_LABS_CONFIG;
  var PAGES = ["home", "report", "volunteer", "rescues", "about", "done", "admin"];
  var $ = function (id) { return document.getElementById(id); };

  // ---------- Language ----------
  var lang = localStorage.getItem("rl-lang") ||
    ((navigator.language || "").toLowerCase().indexOf("ta") === 0 ? "ta" : "en");

  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace("{" + k + "}", vars[k]); });
    return s;
  }

  function applyLanguage() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    $("langBtn").textContent = t("langSwitch");
    if (lastLocation) showLocation(lastLocation);
  }

  $("langBtn").addEventListener("click", function () {
    lang = lang === "en" ? "ta" : "en";
    localStorage.setItem("rl-lang", lang);
    applyLanguage();
  });

  // ---------- Contact details from config ----------
  document.querySelectorAll(".phone-display").forEach(function (el) { el.textContent = CFG.EMERGENCY_PHONE_DISPLAY; });
  $("emergencyBtn").href = "tel:" + CFG.EMERGENCY_PHONE;
  document.querySelectorAll(".phone-link").forEach(function (el) { el.href = "tel:" + CFG.EMERGENCY_PHONE; });
  $("teamEmail").href = "mailto:" + CFG.TEAM_EMAIL;
  $("teamEmail").textContent = CFG.TEAM_EMAIL;

  // ---------- Simple page router (#home, #report, ...) ----------
  function route() {
    var name = (location.hash || "#home").slice(1);
    if (PAGES.indexOf(name) < 0) name = "home";
    PAGES.forEach(function (p) { $("page-" + p).hidden = p !== name; });
    document.querySelectorAll(".bottom-nav a").forEach(function (a) {
      a.classList.toggle("active", a.getAttribute("data-nav") === name);
    });
    window.scrollTo(0, 0);
    if (name === "rescues") loadRescues();
  }
  window.addEventListener("hashchange", route);

  // ---------- Helpers ----------
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.hidden = true; }, 4000);
  }

  function showError(id, msg) {
    var el = $(id);
    el.textContent = msg || "";
    el.hidden = !msg;
    if (msg) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }

  // Accepts 98765 43210, +91 98765 43210, 098765 43210 → returns 10 digits or "".
  function cleanPhone(s) {
    var d = String(s).replace(/\D/g, "");
    if (d.length === 12 && d.indexOf("91") === 0) d = d.slice(2);
    if (d.length === 11 && d[0] === "0") d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? d : "";
  }

  function send(payload) {
    if (!CFG.BACKEND_URL) return Promise.reject(new Error(t("errNotSetup")));
    if (!navigator.onLine) return Promise.reject(new Error(t("errNetwork")));
    // text/plain avoids a CORS "preflight", which Google Apps Script does not answer.
    return fetch(CFG.BACKEND_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); }, function () {
      throw new Error(t("errNetwork"));
    }).then(function (res) {
      if (!res || !res.ok) {
        var e = new Error(res && res.error === "WRONG_PIN" ? t("errWrongPin") : t("errServer", { msg: (res && res.error) || "?" }));
        throw e;
      }
      return res;
    });
  }

  function busy(btn, on, labelKey) {
    btn.disabled = on;
    btn.textContent = on ? t("sending") : t(labelKey);
  }

  function showDone(titleKey, textKey) {
    $("doneTitle").textContent = t(titleKey);
    $("doneText").textContent = t(textKey);
    location.hash = "#done";
  }

  // ---------- Photo (resized on the phone so it uploads fast) ----------
  var photoData = null;

  $("photoInput").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    resizeImage(file, 1280, 0.75).then(function (dataUrl) {
      photoData = dataUrl;
      $("photoPreview").src = dataUrl;
      $("photoPreview").hidden = false;
      $("photoPrompt").hidden = true;
      showError("photoError", "");
    }).catch(function () { toast(t("errPhoto")); });
  });

  function resizeImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(); };
      img.src = url;
    });
  }

  // ---------- Location (phone GPS) ----------
  var lastLocation = null;

  function showLocation(loc) {
    $("locText").textContent = loc.lat.toFixed(6) + ", " + loc.lng.toFixed(6) +
      " (" + t("locAccuracy", { m: Math.round(loc.accuracy) }) + ")";
    $("locMap").href = "https://www.google.com/maps?q=" + loc.lat + "," + loc.lng;
    $("locResult").hidden = false;
  }

  $("locBtn").addEventListener("click", function () {
    var btn = $("locBtn");
    if (!("geolocation" in navigator)) { showError("locError", t("errLocUnsupported")); return; }
    btn.disabled = true;
    btn.lastElementChild.textContent = t("gettingLocation");
    showError("locError", "");
    navigator.geolocation.getCurrentPosition(function (pos) {
      lastLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      showLocation(lastLocation);
      btn.disabled = false;
      btn.lastElementChild.textContent = t("getLocation");
    }, function (err) {
      showError("locError", err.code === 1 ? t("errLocDenied") : t("errLocOther"));
      btn.disabled = false;
      btn.lastElementChild.textContent = t("getLocation");
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });

  // ---------- Report form ----------
  $("reportForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("rName").value.trim(), email = $("rEmail").value.trim();
    var phone = cleanPhone($("rPhone").value);
    ["photoError", "locError", "detailsError"].forEach(function (id) { showError(id, ""); });

    if (!photoData) return showError("photoError", t("errPhoto"));
    if (!lastLocation) return showError("locError", t("errLocation"));
    if (!name || !email || !$("rPhone").value.trim()) return showError("detailsError", t("errRequired"));
    if (!validEmail(email)) return showError("detailsError", t("errEmail"));
    if (!phone) return showError("detailsError", t("errPhone"));

    var btn = $("reportSubmit");
    busy(btn, true, "submitReport");
    send({
      type: "report",
      lang: lang,
      name: name, email: email, phone: phone,
      lat: lastLocation.lat, lng: lastLocation.lng, accuracy: Math.round(lastLocation.accuracy),
      landmark: $("landmark").value.trim(),
      notes: $("rNotes").value.trim(),
      photo: photoData
    }).then(function () {
      $("reportForm").reset();
      photoData = null; lastLocation = null;
      $("photoPreview").hidden = true; $("photoPrompt").hidden = false; $("locResult").hidden = true;
      showDone("reportDoneTitle", "reportDoneText");
    }).catch(function (err) {
      showError("detailsError", err.message);
    }).then(function () { busy(btn, false, "submitReport"); });
  });

  // ---------- Volunteer form ----------
  $("volForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("vName").value.trim(), email = $("vEmail").value.trim(), area = $("vArea").value.trim();
    var phone = cleanPhone($("vPhone").value);
    showError("volError", "");
    if (!name || !email || !$("vPhone").value.trim() || !area) return showError("volError", t("errVolRequired"));
    if (!validEmail(email)) return showError("volError", t("errEmail"));
    if (!phone) return showError("volError", t("errPhone"));
    var help = Array.prototype.map.call(document.querySelectorAll("#volForm input[name=help]:checked"), function (c) { return c.value; });

    var btn = $("volSubmit");
    busy(btn, true, "submitVol");
    send({
      type: "volunteer", lang: lang,
      name: name, email: email, phone: phone, area: area,
      help: help.join(", "), message: $("vMsg").value.trim()
    }).then(function () {
      $("volForm").reset();
      showDone("volDoneTitle", "volDoneText");
    }).catch(function (err) {
      showError("volError", err.message);
    }).then(function () { busy(btn, false, "submitVol"); });
  });

  // ---------- Our Rescues counter ----------
  function renderRescues(data) {
    $("rescueCount").textContent = data.count;
    var list = $("rescueList");
    list.innerHTML = "";
    (data.recent || []).forEach(function (r) {
      var li = document.createElement("li");
      li.textContent = r.animal + (r.place ? " – " + r.place : "");
      var sm = document.createElement("small");
      sm.textContent = r.date || "";
      li.appendChild(sm);
      list.appendChild(li);
    });
  }

  function loadRescues() {
    var cached = localStorage.getItem("rl-rescues");
    if (cached) { try { renderRescues(JSON.parse(cached)); } catch (e) {} }
    if (!CFG.BACKEND_URL) { if (!cached) toast(t("rescuesNotSetup")); return; }
    fetch(CFG.BACKEND_URL + "?action=rescues")
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) throw new Error();
        localStorage.setItem("rl-rescues", JSON.stringify(res));
        renderRescues(res);
      })
      .catch(function () { if (!cached) toast(t("rescuesError")); });
  }

  // ---------- Admin: add a completed rescue ----------
  $("aDate").value = new Date().toISOString().slice(0, 10);
  $("adminForm").addEventListener("submit", function (e) {
    e.preventDefault();
    showError("adminError", "");
    var pin = $("aPin").value, animal = $("aAnimal").value.trim(), date = $("aDate").value;
    if (!pin || !animal || !date) return showError("adminError", t("errAdmin"));
    var btn = $("adminSubmit");
    busy(btn, true, "adminAdd");
    send({ type: "rescue", pin: pin, animal: animal, place: $("aPlace").value.trim(), date: date, notes: $("aNotes").value.trim() })
      .then(function (res) {
        toast(t("adminAdded", { n: res.count }));
        $("aAnimal").value = ""; $("aPlace").value = ""; $("aNotes").value = "";
      })
      .catch(function (err) { showError("adminError", err.message); })
      .then(function () { busy(btn, false, "adminAdd"); });
  });

  // ---------- Offline notice ----------
  function updateOnline() { $("offlineBar").hidden = navigator.onLine; }
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);

  // ---------- Install as app (PWA) ----------
  var installEvent = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    installEvent = e;
    $("installBtn").hidden = false;
  });
  $("installBtn").addEventListener("click", function () {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent = null;
    $("installBtn").hidden = true;
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js"); });
  }

  // ---------- Start ----------
  applyLanguage();
  updateOnline();
  route();
})();
