// Rescue Labs - admin dashboard (no frameworks, no build step).
(function () {
  "use strict";

  var CFG = window.RESCUE_LABS_CONFIG;
  var L = window.RL_LISTS;
  var $ = function (id) { return document.getElementById(id); };
  var qsa = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var PERAMBALUR = [11.2342, 78.8807];

  var REPORT_STATUSES = ["Pending", "In Progress", "Successfully Rescued", "Unable to Rescue"];
  var ANIMAL_STATUSES = ["Under Treatment", "Recovered", "Released", "Adopted", "Ongoing Care", "Deceased", "Unknown"];
  var OUTCOMES = ["Successfully Rescued", "Under Treatment", "Released to Natural Habitat", "Ongoing Care", "Adopted", "Unable to Rescue"];
  var MEDICAL_TYPES = ["Injury", "Treatment", "Vaccination", "Sterilisation", "Check-up", "Medicine", "Sighting", "Note"];
  var VOL_STATUSES = ["New", "Contacted", "Approved", "Inactive"];
  var ROLES = L.roles.map(function (r) { return r.value; });
  var SURVEY_STATUSES = ["Not Surveyed", "In Progress", "Completed"];
  var GENDERS = ["Unknown", "Male", "Female"];
  var TYPES = L.animalTypes.map(function (a) { return a.value; });

  var pin = sessionStorage.getItem("rl-admin-pin") || "";
  var D = null;                 // everything from the backend
  var tab = "overview";
  var maps = {};

  // ---------- helpers ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") el.textContent = v;
      else if (k === "cls") el.className = v;
      else if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function options(sel, list, current) {
    list.forEach(function (v) { sel.appendChild(h("option", { value: v, text: v })); });
    if (current != null) sel.value = current;
    return sel;
  }
  function toast(msg) {
    var el = $("toast"); el.textContent = msg; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 4000);
  }
  function fmt(iso, time) {
    if (!iso) return "";
    var d = new Date(iso); if (isNaN(d)) return String(iso);
    var o = { day: "2-digit", month: "short", year: "numeric" };
    if (time) { o.hour = "2-digit"; o.minute = "2-digit"; }
    return d.toLocaleString("en-IN", o);
  }
  function dateInput(iso) {
    if (!iso) return "";
    var d = new Date(iso); if (isNaN(d)) return "";
    var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }
  function today() { return dateInput(new Date().toISOString()); }
  function mapsLink(lat, lng) { return "https://www.google.com/maps?q=" + lat + "," + lng; }
  function hasLL(lat, lng) { return lat !== "" && lng !== "" && lat != null && isFinite(Number(lat)) && isFinite(Number(lng)) && !(Number(lat) === 0 && Number(lng) === 0); }
  function waLink(phone, text) { return "https://wa.me/91" + String(phone).replace(/\D/g, "").slice(-10) + (text ? "?text=" + encodeURIComponent(text) : ""); }
  function profileUrl(id) { return CFG.APP_URL.replace(/\/?$/, "/") + "#animal/" + id; }

  function api(op, extra) {
    var body = Object.assign({ type: "admin", pin: pin, op: op }, extra || {});
    return fetch(CFG.BACKEND_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }, function () { throw new Error("Could not reach the server. Check the internet."); })
      .then(function (res) {
        if (!res || !res.ok) {
          var code = res && res.error;
          if (code === "WRONG_PIN" || code === "LOCKED") { logout(); }
          throw new Error(code === "WRONG_PIN" ? "Wrong PIN." : code === "LOCKED" ? "Too many wrong PINs. Try again in 10 minutes." : (code || "Something went wrong"));
        }
        return res;
      });
  }
  function resizeImage(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(); };
      img.src = url;
    });
  }

  // ---------- login ----------
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var p = $("pin").value.trim(), err = $("loginError");
    err.hidden = true;
    if (!p) return;
    $("loginBtn").disabled = true; $("loginBtn").textContent = "Checking…";
    pin = p;
    api("login").then(function () {
      sessionStorage.setItem("rl-admin-pin", pin);
      showApp();
    }).catch(function (x) { err.textContent = x.message; err.hidden = false; })
      .then(function () { $("loginBtn").disabled = false; $("loginBtn").textContent = "Log in"; });
  });
  function logout() {
    pin = ""; sessionStorage.removeItem("rl-admin-pin");
    $("app").hidden = true; $("login").hidden = false;
    $("logoutBtn").hidden = true; $("refreshBtn").hidden = true;
  }
  $("logoutBtn").addEventListener("click", logout);
  $("refreshBtn").addEventListener("click", function () { load(); });

  function showApp() {
    $("login").hidden = true; $("app").hidden = false;
    $("logoutBtn").hidden = false; $("refreshBtn").hidden = false;
    load();
  }
  var seen = null;               // report ids the admin has already seen
  try { seen = JSON.parse(localStorage.getItem("rl-admin-seen") || "null"); } catch (e) { seen = null; }
  var lastLoad = 0;
  function load(silent) {
    $("refreshBtn").disabled = true;
    return api("dashboard").then(function (res) {
      var fresh = [];
      if (seen) fresh = res.reports.filter(function (r) { return seen.indexOf(r.id) < 0; });
      else seen = res.reports.map(function (r) { return r.id; });  // first visit: nothing is "new"
      D = res; D.fresh = {};
      fresh.forEach(function (r) { D.fresh[r.id] = true; });
      lastLoad = Date.now();
      if (silent && fresh.length && document.hidden === false) toast(fresh.length === 1 ? "🔔 1 new report" : "🔔 " + fresh.length + " new reports");
      document.title = (fresh.length ? "(" + fresh.length + ") " : "") + "Rescue Labs – Admin Dashboard";
      if (!silent || !busy()) render();
      updatedLabel();
    }).catch(function (e) { if (!silent) toast(e.message); })
      .then(function () { $("refreshBtn").disabled = false; });
  }
  function markSeen(id) {
    if (!seen || !D || !D.fresh || !D.fresh[id]) return;
    seen.push(id); delete D.fresh[id];
    localStorage.setItem("rl-admin-seen", JSON.stringify(seen.slice(-2000)));
    var n = Object.keys(D.fresh).length;
    document.title = (n ? "(" + n + ") " : "") + "Rescue Labs – Admin Dashboard";
  }
  // The admin is typing or a form is open: don't redraw under their fingers.
  function busy() {
    var a = document.activeElement;
    return $("modal").open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $("app").contains(a));
  }
  function updatedLabel() {
    var el = $("updatedAt"); if (!el || !lastLoad) return;
    var m = Math.round((Date.now() - lastLoad) / 60000);
    el.textContent = m < 1 ? "Updated just now" : "Updated " + m + " min ago";
  }
  // Auto-refresh every minute while the dashboard is open and visible.
  setInterval(function () {
    updatedLabel();
    if (!pin || $("app").hidden || document.hidden) return;
    if (Date.now() - lastLoad >= 60000) load(true);
  }, 15000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && pin && !$("app").hidden && Date.now() - lastLoad >= 60000) load(true);
  });

  // ---------- tabs ----------
  qsa("#tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      tab = b.getAttribute("data-tab");
      qsa("#tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
      qsa(".tab").forEach(function (s) { s.hidden = s.id !== "tab-" + tab; });
      render();
    });
  });
  function render() {
    if (!D) return;
    var pending = D.reports.filter(function (r) { return r.status === "Pending"; }).length;
    $("pendingPill").hidden = !pending; $("pendingPill").textContent = pending;
    var newVol = D.volunteers.filter(function (v) { return v.status === "New"; }).length;
    $("volPill").hidden = !newVol; $("volPill").textContent = newVol;
    var dl = $("volDatalist");
    if (!dl) { dl = h("datalist", { id: "volDatalist" }); document.body.appendChild(dl); }
    dl.innerHTML = "";
    volunteerNames().forEach(function (n) { dl.appendChild(h("option", { value: n })); });
    if (tab === "overview") renderOverview();
    if (tab === "reports") renderReports();
    if (tab === "animals") renderAnimals();
    if (tab === "rescues") renderRescues();
    if (tab === "volunteers") renderVolunteers();
    if (tab === "survey") renderSurvey();
    if (tab === "users") renderUsers();
  }

  // ---------- maps ----------
  function makeMap(id) {
    if (!window.L || !$(id)) return null;
    if (!maps[id]) {
      maps[id] = window.L.map(id).setView(PERAMBALUR, 12);
      addBaseLayers(maps[id]);
      maps[id]._rl = window.L.layerGroup().addTo(maps[id]);
    }
    maps[id]._rl.clearLayers();
    setTimeout(function () { maps[id].invalidateSize(); }, 50);
    return maps[id];
  }
  // Every map has a Map / Satellite switch (top right). The last choice is remembered.
  // Satellite photos: Esri World Imagery (free, with credit), with road and place names on top.
  function addBaseLayers(map) {
    var L = window.L;
    var street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" });
    var esri = "https://server.arcgisonline.com/ArcGIS/rest/services/";
    var sat = L.layerGroup([
      L.tileLayer(esri + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18, attribution: "Satellite © Esri, Maxar, Earthstar Geographics" }),
      L.tileLayer(esri + "Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18 }),
      L.tileLayer(esri + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18 })
    ]);
    var choice = localStorage.getItem("rl-admin-map") === "sat" ? sat : street;
    choice.addTo(map);
    L.control.layers({ "🗺️ Map": street, "🛰️ Satellite": sat }, null, { collapsed: false, position: "topright" }).addTo(map);
    map.on("baselayerchange", function (e) { localStorage.setItem("rl-admin-map", e.layer === sat ? "sat" : "map"); });
  }
  function dot(map, lat, lng, color, popup) {
    var m = window.L.circleMarker([Number(lat), Number(lng)], { radius: 8, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 });
    if (popup) m.bindPopup(popup);
    m.addTo(map._rl);
    return m;
  }
  function segPoints(s) {
    try { var a = JSON.parse(s.area || "[]"); } catch (e) { return null; }
    if (!Array.isArray(a) || a.length < 3) return null;
    return a.filter(function (p) { return Array.isArray(p) && hasLL(p[0], p[1]); }).map(function (p) { return [Number(p[0]), Number(p[1])]; });
  }
  // Area in km² of a small polygon (flat-earth approximation, fine for a town).
  function areaKm2(pts) {
    if (!pts || pts.length < 3) return 0;
    var lat0 = pts.reduce(function (a, p) { return a + p[0]; }, 0) / pts.length * Math.PI / 180, R = 6371.0088, sum = 0;
    var xy = pts.map(function (p) { return [p[1] * Math.PI / 180 * R * Math.cos(lat0), p[0] * Math.PI / 180 * R]; });
    for (var i = 0; i < xy.length; i++) { var j = (i + 1) % xy.length; sum += xy[i][0] * xy[j][1] - xy[j][0] * xy[i][1]; }
    return Math.abs(sum) / 2;
  }
  function areaText(km2) { return km2 >= 1 ? km2.toFixed(2) + " km²" : Math.round(km2 * 1e6).toLocaleString("en-IN") + " m²"; }
  function segCircle(map, s) {
    var poly = segPoints(s);
    var c = poly ? window.L.polygon(poly, { color: "#173b59", weight: 2, fillOpacity: .15 })
      : window.L.circle([Number(s.lat), Number(s.lng)], { radius: Number(s.radius) || 1500, color: "#173b59", weight: 2, fillOpacity: .12 });
    var dogs = (Number(s.maleDogs) || 0) + (Number(s.femaleDogs) || 0);
    c.bindPopup(h("div", {}, [h("b", { text: s.id + " · " + s.name }), h("div", { text: s.surveyStatus + " · " + dogs + " dogs, " + (Number(s.cats) || 0) + " cats" })]));
    c.addTo(map._rl);
    return poly || [[Number(s.lat), Number(s.lng)]];
  }
  function segVisible(s) { return !!segPoints(s) || hasLL(s.lat, s.lng); }
  function fit(map, pts) {
    if (pts.length) map.fitBounds(window.L.latLngBounds(pts).pad(0.2), { maxZoom: 15 });
  }
  function statusColor(s) { return s === "Pending" ? "#f59e0b" : s === "In Progress" ? "#2563eb" : s === "Unable to Rescue" ? "#94a3b8" : "#2a9d61"; }

  // =========================== OVERVIEW ===========================
  function stat(n, label, cls) { return h("div", { cls: "stat " + (cls || "") }, [h("b", { text: String(n) }), h("span", { text: label })]); }
  function goTab(name) {
    var b = document.querySelector('#tabs button[data-tab="' + name + '"]');
    if (b) { b.click(); window.scrollTo(0, 0); }
  }
  function renderOverview() {
    var R = D.reports, by = function (f) { return R.filter(f).length; };
    var V = D.volunteers;

    // 1. Needs attention: open reports first, then volunteers waiting for approval
    var att = $("attention"); att.innerHTML = "";
    var open = R.filter(function (r) { return r.status === "Pending" || r.status === "In Progress"; })
      .sort(function (a, b) { return (a.status === "Pending" ? 0 : 1) - (b.status === "Pending" ? 0 : 1); });
    var newVol = V.filter(function (v) { return (v.status || "New") === "New"; });
    if (!open.length && !newVol.length) {
      att.appendChild(h("div", { cls: "empty", text: "✅ All caught up. No open reports and no volunteers waiting." }));
    }
    open.slice(0, 6).forEach(function (r) { att.appendChild(reportCard(r)); });
    if (open.length > 6) att.appendChild(h("button", { type: "button", cls: "btn btn-ghost wide", text: "See all " + open.length + " open reports →", onclick: function () { $("fStatus").value = ""; goTab("reports"); } }));
    newVol.forEach(function (v) { att.appendChild(volCard(v, true)); });

    // 2. Four key numbers (tap to open that list)
    var st = $("stats"); st.innerHTML = "";
    function tapStat(n, label, cls, fn) { var x = stat(n, label, cls); if (fn) { x.classList.add("tap"); x.setAttribute("role", "button"); x.tabIndex = 0; x.addEventListener("click", fn); } return x; }
    [tapStat(D.rescued, "Animals rescued", "green", function () { goTab("rescues"); }),
     tapStat(by(function (r) { return r.status === "Pending"; }), "New reports", "amber", function () { $("fStatus").value = "Pending"; goTab("reports"); }),
     tapStat(by(function (r) { return r.status === "In Progress"; }), "In progress", "blue", function () { $("fStatus").value = "In Progress"; goTab("reports"); }),
     tapStat(V.filter(function (v) { return v.status === "Approved"; }).length, "Approved volunteers", "", function () { goTab("volunteers"); })
    ].forEach(function (x) { st.appendChild(x); });

    // 3. The rest, folded away
    var more = $("moreStats"); more.innerHTML = "";
    [stat(R.length, "Total reports"),
     stat(by(function (r) { return r.status === "Successfully Rescued"; }), "Reports rescued", "green"),
     stat(by(function (r) { return r.status === "Unable to Rescue"; }), "Unable to rescue"),
     stat(by(function (r) { return r.animalType === "Dog"; }), "Dog reports"),
     stat(by(function (r) { return r.animalType === "Cat"; }), "Cat reports"),
     stat(by(function (r) { return r.animalType !== "Dog" && r.animalType !== "Cat"; }), "Other animal reports"),
     stat(by(function (r) { return r.method === "QR report"; }), "RL Collar reports"),
     stat(D.animals.length, "Registered animals"),
     stat(V.length, "Volunteer registrations"),
     stat(V.filter(function (v) { return v.role === "Veterinary doctor" && v.status === "Approved"; }).length, "Approved vets", "green"),
     D.users ? stat(D.users.length, "App users signed in") : null
    ].forEach(function (x) { if (x) more.appendChild(x); });

    var S = D.segments, sum = function (k) { return S.reduce(function (a, s) { return a + (Number(s[k]) || 0); }, 0); };
    var ss = $("surveyStats"); ss.innerHTML = "";
    [stat(S.length, "Segments"), stat(S.filter(function (s) { return s.surveyStatus === "Completed"; }).length, "Surveyed", "green"),
     stat(sum("maleDogs") + sum("femaleDogs"), "Surveyed dogs (" + sum("maleDogs") + " M + " + sum("femaleDogs") + " F)"),
     stat(sum("cats"), "Surveyed cats"), stat(sum("others"), "Other animals"), stat(sum("injured"), "Injured identified", "amber")
    ].forEach(function (x) { ss.appendChild(x); });

    var map = makeMap("overviewMap"); if (!map) return;
    var pts = [];
    R.forEach(function (r) {
      if (!hasLL(r.lat, r.lng)) return;
      pts.push([Number(r.lat), Number(r.lng)]);
      dot(map, r.lat, r.lng, statusColor(r.status), h("div", {}, [
        h("b", { text: r.id }), h("div", { text: (r.animalType || "Animal") + " · " + r.status }),
        h("div", { text: r.conditions || "" }), h("div", { text: fmt(r.received, true) })
      ]));
    });
    D.animals.forEach(function (a) {
      if (!hasLL(a.lastLat, a.lastLng)) return;
      pts.push([Number(a.lastLat), Number(a.lastLng)]);
      dot(map, a.lastLat, a.lastLng, "#e11d48", h("div", {}, [h("b", { text: a.id + (a.name ? " · " + a.name : "") }), h("div", { text: "Last seen: " + (a.lastSeen || "") })]));
    });
    D.segments.forEach(function (s) { if (segVisible(s)) pts = pts.concat(segCircle(map, s)); });
    fit(map, pts);
  }

  // =========================== REPORTS ===========================
  options($("fStatus"), REPORT_STATUSES);
  options($("fType"), TYPES);
  options($("fCond"), L.conditions.map(function (c) { return c.value; }));
  ["fStatus", "fType", "fCond", "fSearch"].forEach(function (id) { $(id).addEventListener("input", renderReports); });

  function volunteerNames() {
    return D.volunteers.filter(function (v) { return v.status === "Approved"; })
      .map(function (v) { return v.name + " (" + v.phone + ")"; });
  }
  function shareText(r) {
    return "🐾 Rescue Labs – help needed\nReport " + r.id + "\nAnimal: " + (r.animalType || "?") + (r.animalId ? " (" + r.animalId + ")" : "") +
      "\nCondition: " + (r.conditions || "-") + (r.description ? "\nDetails: " + r.description : "") +
      "\nPlace: " + (r.landmark || r.address || "-") + "\nMap: " + mapsLink(r.lat, r.lng) + "\nReporter: " + r.name + " " + r.phone;
  }
  function renderReports() {
    if (!D) return;
    var fs = $("fStatus").value, ft = $("fType").value, fc = $("fCond").value, q = $("fSearch").value.trim().toLowerCase();
    var list = D.reports.filter(function (r) {
      if (fs && r.status !== fs) return false;
      if (ft && r.animalType !== ft) return false;
      if (fc && String(r.conditions).indexOf(fc) < 0) return false;
      if (q && [r.id, r.name, r.phone, r.email, r.address, r.landmark, r.animalId, r.description].join(" ").toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var box = $("reportList"); box.innerHTML = "";
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: D.reports.length ? "No reports match." : "No reports yet." })); return; }
    list.forEach(function (r) { box.appendChild(reportCard(r)); });
  }
  var openCards = {};             // report ids whose details are open (kept across refreshes)
  function ago(iso) {
    var d = new Date(iso); if (!iso || isNaN(d)) return "";
    var m = Math.round((Date.now() - d) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    var hr = Math.round(m / 60); if (hr < 24) return hr + (hr === 1 ? " hour ago" : " hours ago");
    return fmt(iso, true);
  }
  function showPhoto(src, link, title) {
    var body = h("div", { cls: "photo-big" }, [
      h("img", { src: src, alt: "Photo" }),
      link ? h("a", { cls: "btn btn-ghost", href: link, target: "_blank", text: "Open the original in Google Drive" }) : null
    ]);
    openModal(title || "Photo", body);
  }
  var SHORT = { "Pending": "Pending", "In Progress": "In progress", "Successfully Rescued": "Rescued", "Unable to Rescue": "Unable" };
  function statusButtons(r) {
    var box = h("div", { cls: "seg-status", role: "group", "aria-label": "Change status" });
    REPORT_STATUSES.forEach(function (s) {
      var st = L.status[s] || { cls: "" };
      var b = h("button", { type: "button", cls: "s-" + (st.cls || "done") + (r.status === s ? " on" : ""), "aria-pressed": r.status === s ? "true" : "false", text: SHORT[s] });
      b.addEventListener("click", function () {
        if (r.status === s) return;
        qsa("button", box).forEach(function (x) { x.disabled = true; });
        b.textContent = "Saving…";
        api("updateReport", { id: r.id, status: s })
          .then(function () {
            markSeen(r.id);
            toast(r.id + " is now " + s + (s === "Successfully Rescued" ? ". Tap ❤️ Record rescue to add it to the counter." : ""));
            return load();
          })
          .catch(function (e) { toast(e.message); qsa("button", box).forEach(function (x) { x.disabled = false; }); b.textContent = SHORT[s]; });
      });
      box.appendChild(b);
    });
    return box;
  }
  function reportCard(r) {
    // Big photo of the animal; the RL logo when there is no photo (or it can't load).
    function noPhoto(el) {
      el.className = "rphoto none"; el.innerHTML = "";
      el.appendChild(h("img", { src: "icons/logo-clear.png?v=10", alt: "" }));
      el.appendChild(h("span", { text: "No photo" }));
      el.removeAttribute("aria-label"); el.disabled = true;
    }
    var thumb = h("button", { type: "button", cls: "rphoto", "aria-label": "Show the photo bigger", onclick: function () { if (r.photo) showPhoto(r.photo, r.photoLink, "Report " + r.id); } });
    if (r.photo) thumb.appendChild(h("img", { src: r.photo, alt: "Photo of the " + (r.animalType || "animal").toLowerCase(), loading: "lazy", onerror: function () { noPhoto(thumb); } }));
    else noPhoto(thumb);
    var place = r.landmark || r.address || (hasLL(r.lat, r.lng) ? "GPS location" : "");
    var main = h("div", { cls: "main" }, [
      h("p", { cls: "mono" }, [r.id + " · " + (r.method === "QR report" ? "RL Collar" : "Photo") + " · " + ago(r.received),
        D.fresh && D.fresh[r.id] ? h("span", { cls: "new-tag", text: "NEW" }) : null]),
      h("h3", { text: (r.animalType || "Animal") + (r.animalId ? " · " + r.animalId : "") + (r.conditions ? " – " + r.conditions : "") }),
      place ? h("p", { cls: "meta", text: "📍 " + place }) : null,
      r.assignedTo ? h("p", { cls: "meta assigned", text: "👤 " + r.assignedTo }) : null
    ]);

    var quick = h("div", { cls: "row-actions" }, [
      hasLL(r.lat, r.lng) ? h("a", { cls: "btn btn-ghost tiny", href: mapsLink(r.lat, r.lng), target: "_blank", text: "📍 Map" }) : null,
      r.phone ? h("a", { cls: "btn btn-ghost tiny", href: "tel:" + r.phone, text: "📞 Call" }) : null,
      h("a", { cls: "btn btn-ghost tiny", href: "https://wa.me/?text=" + encodeURIComponent(shareText(r)), target: "_blank", text: "📤 Send to volunteer" })
    ]);

    var kv = h("dl", { cls: "kv" });
    [["Reporter", r.name], ["Phone", r.phone], ["Email", r.email], ["Address", r.address], ["Landmark", r.landmark],
     ["Description", r.description], ["Received", fmt(r.received, true)],
     ["GPS", hasLL(r.lat, r.lng) ? Number(r.lat).toFixed(6) + ", " + Number(r.lng).toFixed(6) + (r.accuracy ? " (±" + r.accuracy + " m)" : "") : ""]
    ].forEach(function (p) { if (p[1]) { kv.appendChild(h("dt", { text: p[0] })); kv.appendChild(h("dd", { text: p[1] })); } });

    var more = h("div", { cls: "row-actions" }, [
      r.phone ? h("a", { cls: "btn btn-ghost tiny", href: waLink(r.phone), target: "_blank", text: "💬 WhatsApp reporter" }) : null,
      r.animalId ? h("button", { type: "button", cls: "btn btn-ghost tiny", text: "🐾 Animal " + r.animalId, onclick: function () { openAnimal(findAnimal(r.animalId)); } }) : null,
      !r.animalId ? h("button", { type: "button", cls: "btn btn-ghost tiny", text: "＋ Register animal (RL Collar)", onclick: function () {
        openAnimal(null, { animalType: TYPES.indexOf(r.animalType) >= 0 ? r.animalType : "Other", regLocation: r.landmark || r.address,
          lat: r.lat, lng: r.lng, injury: [r.conditions, r.description].filter(String).join(" - "), rescueDate: today(), fromReport: r.id });
      } }) : null,
      h("button", { type: "button", cls: "btn btn-primary tiny", text: "❤️ Record rescue", onclick: function () {
        openRescue(null, { reportId: r.id, animalType: r.animalType, animalId: r.animalId, location: r.landmark || r.address, date: today() });
      } })
    ]);

    var assigned = h("input", { type: "text", value: r.assignedTo || "", list: "volDatalist", placeholder: "Volunteer name / phone" });
    var animalId = h("input", { type: "text", value: r.animalId || "", placeholder: "RLA-0001" });
    var remarks = h("textarea", { rows: "2", value: r.remarks || "", placeholder: "Notes for the team" });
    var save = h("button", { type: "button", cls: "btn btn-primary tiny", text: "Save notes" });
    save.addEventListener("click", function () {
      save.disabled = true; save.textContent = "Saving…";
      api("updateReport", { id: r.id, assignedTo: assigned.value, animalId: animalId.value, remarks: remarks.value })
        .then(function () { markSeen(r.id); toast("Report " + r.id + " saved"); return load(); })
        .catch(function (e) { toast(e.message); save.disabled = false; save.textContent = "Save notes"; });
    });
    var edit = h("div", { cls: "edit" }, [
      h("div", {}, [h("label", { text: "Assigned volunteer" }), assigned]),
      h("div", {}, [h("label", { text: "Linked Animal ID" }), animalId]),
      h("div", { cls: "full" }, [h("label", { text: "Admin remarks" }), remarks]),
      h("div", { cls: "full" }, [save])
    ]);
    var log = r.updates ? h("div", { cls: "updates-log", text: "History: " + r.updates.split("\n").join(" · ") }) : null;
    var det = h("details", { cls: "more" }, [h("summary", { text: "Details, notes and more" }), kv, more, edit, log]);
    if (openCards[r.id]) det.open = true;
    det.addEventListener("toggle", function () { openCards[r.id] = det.open; if (det.open) markSeen(r.id); });

    return h("div", { cls: "acard report" + (D.fresh && D.fresh[r.id] ? " is-new" : "") }, [
      h("div", { cls: "acard-top" }, [thumb, main]), statusButtons(r), quick, det]);
  }

  // =========================== ANIMALS ===========================
  $("newAnimal").addEventListener("click", function () { openAnimal(null); });
  $("aSearch").addEventListener("input", renderAnimals);
  function findAnimal(id) { return D.animals.filter(function (a) { return a.id === id; })[0] || null; }
  function renderAnimals() {
    if (!D) return;
    var q = $("aSearch").value.trim().toLowerCase();
    var box = $("animalList"); box.innerHTML = "";
    var list = D.animals.slice().reverse().filter(function (a) {
      return !q || [a.id, a.name, a.animalType, a.regLocation, a.lastSeen, a.collarNo, a.segment].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: D.animals.length ? "No animals match." : "No animals registered yet. Register a rescued animal to create its Animal ID and QR code." })); return; }
    list.forEach(function (a) {
      box.appendChild(h("div", { cls: "acard" }, [
        h("div", { cls: "acard-top" }, [
          h("div", { cls: "thumb" }, [a.photo ? h("img", { src: a.photo, alt: "", loading: "lazy" }) : h("span", { text: "🐾" })]),
          h("div", { cls: "main" }, [
            h("p", { cls: "mono", text: a.id + (a.collarNo ? " · Collar " + a.collarNo : "") }),
            h("h3", { text: a.name || a.animalType }),
            h("p", { cls: "meta", text: [a.animalType, a.gender, a.segment].filter(Boolean).join(" · ") }),
            h("span", { cls: "badge", text: a.status || "–" }),
            a.lastSeen ? h("p", { cls: "meta", text: "Last seen: " + a.lastSeen + (a.lastSeenAt ? " (" + fmt(a.lastSeenAt) + ")" : "") }) : null
          ])
        ]),
        h("div", { cls: "row-actions" }, [
          h("button", { type: "button", cls: "btn btn-ghost tiny", text: "✏️ Edit", onclick: function () { openAnimal(a); } }),
          h("button", { type: "button", cls: "btn btn-ghost tiny", text: "🩺 History", onclick: function () { openHistory(a); } }),
          h("button", { type: "button", cls: "btn btn-primary tiny", text: "🔳 QR tag", onclick: function () { openTag(a); } }),
          h("a", { cls: "btn btn-ghost tiny", href: profileUrl(a.id), target: "_blank", text: "Public profile ↗" })
        ])
      ]));
    });
  }

  // ---------- modal helpers ----------
  function openModal(title, body) {
    $("modalTitle").textContent = title;
    var mb = $("modalBody"); mb.innerHTML = ""; mb.appendChild(body);
    if (!$("modal").open) $("modal").showModal();
  }
  function closeModal() { if ($("modal").open) $("modal").close(); }
  function field(labelText, input, full) {
    var id = "f" + Math.random().toString(36).slice(2, 8);
    input.id = id;
    return h("div", { cls: full ? "full" : "" }, [h("label", { cls: "lbl", for: id, text: labelText }), input]);
  }
  function photoField(current, onChange) {
    var img = h("img", { alt: "", src: current || null, hidden: !current });
    var inp = h("input", { type: "file", accept: "image/*" });
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      resizeImage(f, 1280).then(function (d) { img.src = d; img.hidden = false; onChange(d); });
    });
    return h("div", { cls: "photo-row" }, [img, inp]);
  }
  function locPicker(latIn, lngIn) {
    var box = h("div", { cls: "mini-map" });
    setTimeout(function () {
      if (!window.L) return;
      var start = hasLL(latIn.value, lngIn.value) ? [Number(latIn.value), Number(lngIn.value)] : PERAMBALUR;
      var m = window.L.map(box).setView(start, hasLL(latIn.value, lngIn.value) ? 16 : 12);
      addBaseLayers(m);
      var mk = hasLL(latIn.value, lngIn.value) ? window.L.marker(start).addTo(m) : null;
      m.on("click", function (e) {
        latIn.value = e.latlng.lat.toFixed(6); lngIn.value = e.latlng.lng.toFixed(6);
        if (mk) mk.setLatLng(e.latlng); else mk = window.L.marker(e.latlng).addTo(m);
      });
    }, 80);
    return box;
  }
  function saveButton(labelText, fn) {
    var b = h("button", { type: "button", cls: "btn btn-primary wide big", text: labelText });
    var err = h("p", { cls: "field-error", hidden: true });
    b.addEventListener("click", function () {
      err.hidden = true; b.disabled = true; b.textContent = "Saving…";
      fn().then(function () { closeModal(); return load(); })
        .catch(function (e) { err.textContent = e.message; err.hidden = false; })
        .then(function () { b.disabled = false; b.textContent = labelText; });
    });
    return h("div", { cls: "full" }, [err, b]);
  }

  // ---------- animal form ----------
  function openAnimal(a, prefill) {
    var v = Object.assign({}, prefill || {}, a || {});
    var photo = null;
    var f = {
      name: h("input", { type: "text", value: v.name || "", placeholder: "e.g. Kutty" }),
      animalType: options(h("select", {}), TYPES, v.animalType || "Dog"),
      gender: options(h("select", {}), GENDERS, v.gender || "Unknown"),
      age: h("input", { type: "text", value: v.age || "", placeholder: "e.g. 2 years" }),
      marks: h("input", { type: "text", value: v.marks || "", placeholder: "Colour, spots, ear notch…" }),
      status: options(h("select", {}), ANIMAL_STATUSES, v.status || "Under Treatment"),
      segment: options(h("select", {}), [""].concat(D.segments.map(function (s) { return s.id + " · " + s.name; })), v.segment || ""),
      regLocation: h("input", { type: "text", value: v.regLocation || "", placeholder: "Street / landmark" }),
      lat: h("input", { type: "number", step: "any", value: v.lat === "" ? "" : v.lat }),
      lng: h("input", { type: "number", step: "any", value: v.lng === "" ? "" : v.lng }),
      rescueDate: h("input", { type: "date", value: dateInput(v.rescueDate) }),
      collarNo: h("input", { type: "text", value: v.collarNo || "", placeholder: "Printed collar number" }),
      collarDate: h("input", { type: "date", value: dateInput(v.collarDate) }),
      injury: h("textarea", { rows: "2", value: v.injury || "" }),
      treatment: h("textarea", { rows: "2", value: v.treatment || "" }),
      notes: h("textarea", { rows: "2", value: v.notes || "" })
    };
    var grid = h("div", { cls: "form-grid" }, [
      a ? h("p", { cls: "mono full", text: "Animal ID " + a.id + " · registered " + fmt(a.registered) }) : h("p", { cls: "muted full", text: "A new Animal ID (RLA-…) and QR code are created when you save." + (v.fromReport ? " From report " + v.fromReport + "." : "") }),
      field("Photo", photoField(a && a.photo, function (d) { photo = d; }), true),
      field("Name (optional)", f.name), field("Animal type", f.animalType),
      field("Gender", f.gender), field("Approx. age", f.age),
      field("Colour / marks", f.marks, true),
      field("Status", f.status), field("Area segment", f.segment),
      field("Registered location", f.regLocation, true),
      field("Latitude", f.lat), field("Longitude", f.lng),
      h("div", { cls: "full" }, [h("p", { cls: "muted small-note", text: "Tap the map to set the location." }), locPicker(f.lat, f.lng)]),
      field("Rescue date", f.rescueDate), field("Collar issued on", f.collarDate),
      field("Collar number", f.collarNo, true),
      field("Injury details", f.injury, true), field("Treatment details", f.treatment, true),
      field("Team notes (not public)", f.notes, true),
      saveButton(a ? "Save changes" : "Register animal", function () {
        var data = { id: a ? a.id : "" };
        Object.keys(f).forEach(function (k) { data[k] = f[k].value; });
        return api("saveAnimal", { animal: data, photo: photo }).then(function (res) {
          if (v.fromReport && !a) return api("updateReport", { id: v.fromReport, animalId: res.id }).then(function () { toast("Registered " + res.id); });
          toast(a ? "Saved " + res.id : "Registered " + res.id + " – open its QR tag to print");
        });
      })
    ]);
    openModal(a ? "Edit " + a.id : "Register a new animal", grid);
  }

  // ---------- medical history ----------
  function openHistory(a) {
    var recs = D.medical.filter(function (m) { return m.animalId === a.id; })
      .sort(function (x, y) { return new Date(y.date) - new Date(x.date); });
    var list = h("ul", { cls: "hist" });
    if (!recs.length) list.appendChild(h("li", { text: "No records yet." }));
    recs.forEach(function (m) {
      var del = h("button", { type: "button", cls: "btn btn-danger tiny del", text: "Delete" });
      del.addEventListener("click", function () {
        if (del.dataset.sure) { api("deleteMedical", { id: m.id }).then(function () { return load(); }).then(function () { openHistory(findAnimal(a.id)); }).catch(function (e) { toast(e.message); }); }
        else { del.dataset.sure = "1"; del.textContent = "Tap again to delete"; }
      });
      list.appendChild(h("li", {}, [del, h("b", { text: m.type }), " · " + fmt(m.date) + (m.by ? " · " + m.by : ""),
        h("div", { text: m.details }), m.reportId ? h("small", { cls: "muted", text: "Report " + m.reportId }) : null]));
    });
    var f = {
      date: h("input", { type: "date", value: today() }),
      recordType: options(h("select", {}), MEDICAL_TYPES, "Treatment"),
      by: h("input", { type: "text", placeholder: "Vet / volunteer name" }),
      details: h("textarea", { rows: "3", placeholder: "What was found or done" }),
      setCondition: h("input", { type: "checkbox" })
    };
    var body = h("div", {}, [
      h("p", { cls: "muted", text: (a.name || a.animalType) + " · " + a.id + " · Status: " + (a.status || "–") }),
      list,
      h("h3", { text: "Add a record" }),
      h("div", { cls: "form-grid" }, [
        field("Date", f.date), field("Type", f.recordType), field("Vet / recorded by", f.by, true), field("Details", f.details, true),
        h("label", { cls: "full", style: "display:flex;gap:8px;align-items:center;margin-top:10px" }, [f.setCondition, "Also show this as the animal's latest condition"]),
        saveButton("Add record", function () {
          return api("addMedical", { animalId: a.id, date: f.date.value, recordType: f.recordType.value, by: f.by.value,
            details: f.details.value, setCondition: f.setCondition.checked }).then(function () { toast("Record added"); });
        })
      ])
    ]);
    openModal("Medical history · " + a.id, body);
  }

  // ---------- RL Collar QR tag ----------
  function qrSvg(text) {
    var qr = window.qrcode(0, "M");
    qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  }
  function tagElement(a) {
    var qr = h("div", { cls: "qr" });
    qr.innerHTML = qrSvg(profileUrl(a.id));   // SVG made by the QR library from our own URL
    return h("div", { cls: "rl-tag" }, [
      h("div", { cls: "tag-head" }, [h("img", { src: "icons/icon-192.png", alt: "" }), "RESCUE LABS"]),
      qr,
      h("div", { cls: "tag-id", text: a.id }),
      a.name ? h("div", { cls: "tag-name", text: a.name }) : null,
      h("div", { cls: "tag-msg", text: "If I am hurt or sick, scan me" }),
      h("div", { cls: "tag-ta", text: "நான் காயமடைந்திருந்தால் ஸ்கேன் செய்யுங்கள்" }),
      h("div", { cls: "tag-phone", text: "📞 " + CFG.EMERGENCY_PHONE_DISPLAY })
    ]);
  }
  function openTag(a) {
    var body = h("div", {}, [
      h("div", { cls: "tag-wrap" }, [tagElement(a)]),
      h("p", { cls: "muted small-note", text: "QR opens: " + profileUrl(a.id) }),
      h("p", { cls: "muted small-note", text: "Print it, cut it out and laminate it for the detachable keychain on the reflective neon-red collar. The QR code is for identification and reporting only, it is not a GPS tracker." }),
      h("div", { cls: "row-actions" }, [
        h("button", { type: "button", cls: "btn btn-primary", text: "🖨️ Print tag", onclick: function () { printTags([a]); } }),
        h("button", { type: "button", cls: "btn btn-ghost", text: "⬇️ Download QR (PNG)", onclick: function () { downloadQr(a); } }),
        h("button", { type: "button", cls: "btn btn-ghost", text: "🖨️ Print all tags", onclick: function () { printTags(D.animals); } })
      ])
    ]);
    openModal("RL Collar tag · " + a.id, body);
  }
  function printTags(list) {
    var area = $("printArea"); area.innerHTML = "";
    list.forEach(function (a) { area.appendChild(tagElement(a)); });
    closeModal();
    setTimeout(function () { window.print(); }, 150);
  }
  function downloadQr(a) {
    var qr = window.qrcode(0, "M"); qr.addData(profileUrl(a.id)); qr.make();
    var n = qr.getModuleCount(), cell = 16, margin = 4 * cell, size = n * cell + margin * 2;
    var c = document.createElement("canvas"); c.width = size; c.height = size + 70;
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#000";
    for (var r = 0; r < n; r++) for (var col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(margin + col * cell, margin + r * cell, cell, cell);
    g.font = "bold 44px monospace"; g.textAlign = "center"; g.fillText(a.id, size / 2, size + 40);
    var link = document.createElement("a");
    link.download = a.id + "-QR.png"; link.href = c.toDataURL("image/png"); link.click();
  }

  // =========================== RESCUES ===========================
  $("newRescue").addEventListener("click", function () { openRescue(null, { date: today() }); });
  function renderRescues() {
    if (!D) return;
    $("rescueR").textContent = D.rescued;
    var box = $("rescueAdminList"); box.innerHTML = "";
    var list = D.rescues.slice().sort(function (a, b) { return Number(b.no) - Number(a.no); });
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: "No rescue records yet. Only verified rescues should be added here: each one raises the public counter." })); return; }
    list.forEach(function (r) {
      var confirm = h("div", { cls: "confirm", hidden: true }, [
        h("span", { text: "Delete Rescue " + r.no + "?" }),
        h("button", { type: "button", cls: "btn btn-danger tiny", text: "Delete", onclick: function () {
          api("deleteRescue", { no: r.no }).then(function () { toast("Rescue deleted"); return load(); }).catch(function (e) { toast(e.message); });
        } }),
        h("button", { type: "button", cls: "btn btn-ghost tiny", text: "Cancel", onclick: function () { confirm.hidden = true; } })
      ]);
      box.appendChild(h("div", { cls: "acard" }, [
        h("div", { cls: "acard-top" }, [
          h("div", { cls: "thumb" }, [r.photo ? h("img", { src: r.photo, alt: "", loading: "lazy" }) : h("span", { text: "❤️" })]),
          h("div", { cls: "main" }, [
            h("h3", { text: "Rescue " + r.no }),
            h("p", { cls: "meta", text: [r.animalType, r.location, fmt(r.date)].filter(Boolean).join(" · ") }),
            h("span", { cls: "badge" + (r.outcome === "Unable to Rescue" ? " unable" : ""), text: r.outcome }),
            r.details ? h("p", { text: r.details }) : null,
            h("p", { cls: "meta", text: [r.animalId && "Animal " + r.animalId, r.reportId && "Report " + r.reportId, r.verifiedBy && "Verified by " + r.verifiedBy].filter(Boolean).join(" · ") })
          ])
        ]),
        h("div", { cls: "row-actions" }, [
          h("button", { type: "button", cls: "btn btn-ghost tiny", text: "✏️ Edit", onclick: function () { openRescue(r); } }),
          h("button", { type: "button", cls: "btn btn-danger tiny", text: "Delete", onclick: function () { confirm.hidden = false; } })
        ]),
        confirm
      ]));
    });
  }
  function openRescue(r, prefill) {
    var v = Object.assign({}, prefill || {}, r || {});
    var photo = null;
    var f = {
      date: h("input", { type: "date", value: dateInput(v.date) }),
      animalType: options(h("select", {}), [""].concat(TYPES), TYPES.indexOf(v.animalType) >= 0 ? v.animalType : (v.animalType ? "Other" : "")),
      animalId: h("input", { type: "text", value: v.animalId || "", placeholder: "RLA-0001 (if registered)" }),
      reportId: h("input", { type: "text", value: v.reportId || "", placeholder: "RL-… (if from a report)" }),
      location: h("input", { type: "text", value: v.location || "" }),
      outcome: options(h("select", {}), OUTCOMES, v.outcome || "Successfully Rescued"),
      releaseDate: h("input", { type: "date", value: dateInput(v.releaseDate) }),
      verifiedBy: h("input", { type: "text", value: v.verifiedBy || "", placeholder: "Who checked this rescue" }),
      details: h("textarea", { rows: "3", value: v.details || "" }),
      videos: h("textarea", { rows: "2", value: v.videos || "", placeholder: "One link per line (https://…)" })
    };
    var grid = h("div", { cls: "form-grid" }, [
      h("p", { cls: "muted full", text: r ? "Rescue " + r.no : "The rescue number is given automatically. Every outcome except \"Unable to Rescue\" raises the public counter." + (v.reportId ? " The linked report will be marked Successfully Rescued." : "") }),
      field("Rescue date", f.date), field("Animal type", f.animalType),
      field("Animal ID", f.animalId), field("Report ID", f.reportId),
      field("Location", f.location, true),
      field("Outcome", f.outcome), field("Release date", f.releaseDate),
      field("Verified by", f.verifiedBy, true),
      field("Rescue & treatment details", f.details, true),
      field("Photo", photoField(r && r.photo, function (d) { photo = d; }), true),
      field("Video links", f.videos, true),
      saveButton(r ? "Save changes" : "Save rescue", function () {
        var data = { no: r ? r.no : "" };
        Object.keys(f).forEach(function (k) { data[k] = f[k].value; });
        return api("saveRescue", { rescue: data, photo: photo }).then(function (res) { toast("Saved. Counter is now " + res.rescued); });
      })
    ]);
    openModal(r ? "Edit Rescue " + r.no : "Add a rescue record", grid);
  }

  // =========================== VOLUNTEERS ===========================
  options($("vStatus"), VOL_STATUSES);
  options($("vRole"), ROLES);
  ["vStatus", "vRole", "vSearch"].forEach(function (id) { $(id).addEventListener("input", renderVolunteers); });
  function renderVolunteers() {
    if (!D) return;
    var fs = $("vStatus").value, fr = $("vRole").value, q = $("vSearch").value.trim().toLowerCase();
    var list = D.volunteers.filter(function (v) {
      if (fs && v.status !== fs) return false;
      if (fr && (v.role || "Volunteer") !== fr) return false;
      return !q || [v.name, v.area, v.help, v.availability, v.vehicle, v.phone, v.email].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    var box = $("volList"); box.innerHTML = "";
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: D.volunteers.length ? "No volunteers match." : "No volunteer registrations yet." })); return; }
    list.forEach(function (v) { box.appendChild(volCard(v)); });
  }
  function volCard(v, compact) {
    function saveVol(patch, btn) {
      btn.disabled = true;
      return api("updateVolunteer", Object.assign({ id: v.id, status: v.status || "New", notes: v.notes || "" }, patch))
        .then(function (res) {
          toast(res && res.emailed ? "Approved " + v.name + ". An approval email was sent to " + v.email + "." : "Saved " + v.name);
          return load();
        })
        .catch(function (e) { toast(e.message); btn.disabled = false; });
    }
    var isNew = (v.status || "New") === "New";
    var approve = (isNew || v.status === "Contacted") ? h("button", { type: "button", cls: "btn btn-primary tiny", text: "✓ Approve" + (v.email ? " and email them" : "") }) : null;
    if (approve) approve.addEventListener("click", function () { approve.textContent = "Approving…"; saveVol({ status: "Approved" }, approve); });

    var status = options(h("select", {}), VOL_STATUSES, v.status || "New");
    var notes = h("textarea", { rows: "2", value: v.notes || "", placeholder: "Notes for the team" });
    var save = h("button", { type: "button", cls: "btn btn-primary tiny", text: "Save" });
    save.addEventListener("click", function () { saveVol({ status: status.value, notes: notes.value }, save); });
    var kv = h("dl", { cls: "kv" });
    [["Phone", v.phone], ["Email", v.email], ["Area", v.area], ["Can help with", v.help], ["Availability", v.availability],
     ["Vehicle", v.vehicle], ["About", v.about], ["Registered", fmt(v.received, true)], ["Language", v.lang]
    ].forEach(function (p) { if (p[1]) { kv.appendChild(h("dt", { text: p[0] })); kv.appendChild(h("dd", { text: p[1] })); } });
    var det = h("details", { cls: "more" }, [h("summary", { text: compact ? "All details" : "Details, status and notes" }), kv,
      h("div", { cls: "edit" }, [
        h("div", {}, [h("label", { text: "Status" }), status]),
        h("div", { cls: "full" }, [h("label", { text: "Team notes" }), notes]),
        h("div", {}, [save])
      ])]);
    return h("div", { cls: "acard vol" }, [
      h("p", { cls: "mono", text: v.id + " · registered " + ago(v.received) }),
      h("h3", { text: "🤝 " + v.name + " · " + (v.role || "Volunteer") }),
      h("p", { cls: "meta", text: [v.area, v.help].filter(String).join(" · ") }),
      h("span", { cls: "badge" + (isNew ? " pending" : v.status === "Inactive" ? " unable" : v.status === "Contacted" ? " progress" : ""), text: isNew ? "New – needs approval" : v.status }),
      h("div", { cls: "row-actions" }, [
        approve,
        v.phone ? h("a", { cls: "btn btn-ghost tiny", href: "tel:" + v.phone, text: "📞 Call" }) : null,
        v.phone ? h("a", { cls: "btn btn-ghost tiny", href: waLink(v.phone, "Hello " + v.name + ", this is the Rescue Labs team. Thank you for registering as a volunteer!"), target: "_blank", text: "💬 WhatsApp" }) : null,
        v.email && !compact ? h("a", { cls: "btn btn-ghost tiny", href: "mailto:" + v.email, text: "✉️ Email" }) : null
      ]),
      det
    ]);
  }

  // =========================== USERS ===========================
  $("uSearch").addEventListener("input", renderUsers);
  function renderUsers() {
    if (!D) return;
    var box = $("userList"); box.innerHTML = "";
    if (!D.users) { box.appendChild(h("div", { cls: "empty", text: "To see app users here, paste the new backend code into Apps Script and deploy a new version (see SETUP.md)." })); return; }
    var q = $("uSearch").value.trim().toLowerCase();
    var list = D.users.filter(function (u) { return !q || [u.name, u.email, u.phone].join(" ").toLowerCase().indexOf(q) >= 0; });
    $("userCount").textContent = D.users.length + (D.users.length === 1 ? " person has" : " people have") + " signed in to the app.";
    if (!list.length) { box.appendChild(h("div", { cls: "empty", text: D.users.length ? "No one matches." : "No one has signed in yet." })); return; }
    list.forEach(function (u) {
      var nRep = D.reports.filter(function (r) { return r.email && u.email && String(r.email).toLowerCase() === String(u.email).toLowerCase(); }).length;
      box.appendChild(h("div", { cls: "acard user" }, [
        h("div", { cls: "user-row" }, [
          h("span", { cls: "u-avatar", text: (String(u.name || u.email || "?").trim()[0] || "?").toUpperCase() }),
          h("div", { cls: "main" }, [
            h("h3", { text: u.name || "(no name)" }),
            h("p", { cls: "meta", text: [u.email, u.phone].filter(String).join(" · ") }),
            h("p", { cls: "meta", text: "Joined " + fmt(u.firstSeen) + (u.lastSeen ? " · last seen " + ago(u.lastSeen) : "") + (nRep ? " · " + nRep + (nRep === 1 ? " report" : " reports") : "") })
          ]),
          u.phone ? h("a", { cls: "btn btn-ghost tiny", href: "tel:" + u.phone, "aria-label": "Call " + (u.name || ""), text: "📞" }) : null
        ])
      ]));
    });
  }

  // =========================== SURVEY ===========================
  $("newSegment").addEventListener("click", function () { openSegment(null); });
  function renderSurvey() {
    if (!D) return;
    var map = makeMap("surveyMap");
    var pts = [];
    if (map) D.segments.forEach(function (s) { if (segVisible(s)) pts = pts.concat(segCircle(map, s)); });
    if (map) fit(map, pts);
    var box = $("segmentList"); box.innerHTML = "";
    if (!D.segments.length) { box.appendChild(h("div", { cls: "empty", text: "No segments yet. Add one for each part of the district you survey." })); return; }
    D.segments.forEach(function (s) {
      var dogs = (Number(s.maleDogs) || 0) + (Number(s.femaleDogs) || 0);
      var confirm = h("div", { cls: "confirm", hidden: true }, [
        h("span", { text: "Delete " + s.id + "?" }),
        h("button", { type: "button", cls: "btn btn-danger tiny", text: "Delete", onclick: function () {
          api("deleteSegment", { id: s.id }).then(function () { return load(); }).catch(function (e) { toast(e.message); });
        } }),
        h("button", { type: "button", cls: "btn btn-ghost tiny", text: "Cancel", onclick: function () { confirm.hidden = true; } })
      ]);
      box.appendChild(h("div", { cls: "acard" }, [
        h("p", { cls: "mono", text: s.id }),
        h("h3", { text: s.name }),
        h("span", { cls: "badge" + (s.surveyStatus === "Completed" ? "" : s.surveyStatus === "In Progress" ? " progress" : " pending"), text: s.surveyStatus }),
        h("p", { cls: "meta", text: [s.description, s.surveyDate && "Surveyed " + fmt(s.surveyDate), segPoints(s) ? "Area " + areaText(areaKm2(segPoints(s))) + " (" + segPoints(s).length + " pins)" : "Radius " + (s.radius || 1500) + " m"].filter(Boolean).join(" · ") }),
        h("p", { text: "🐕 " + dogs + " dogs (" + (Number(s.maleDogs) || 0) + " M, " + (Number(s.femaleDogs) || 0) + " F) · 🐈 " + (Number(s.cats) || 0) + " cats · 🐾 " + (Number(s.others) || 0) + " others · 🚑 " + (Number(s.injured) || 0) + " injured" }),
        s.remarks ? h("p", { cls: "meta", text: s.remarks }) : null,
        h("div", { cls: "row-actions" }, [
          h("button", { type: "button", cls: "btn btn-ghost tiny", text: "✏️ Edit", onclick: function () { openSegment(s); } }),
          h("button", { type: "button", cls: "btn btn-danger tiny", text: "Delete", onclick: function () { confirm.hidden = false; } })
        ]),
        confirm
      ]));
    });
  }
  // Tap the map to drop pins around the area, then press Done: the pins become the segment's outline.
  function areaDrawer(initial, v, onDone) {
    var pins = (initial || []).slice(), done = pins.length >= 3, m = null, markers = [], shape = null, old = null;
    var info = h("p", { cls: "draw-info" });
    var undo = h("button", { type: "button", cls: "btn btn-ghost tiny", text: "↩ Undo last pin" });
    var clear = h("button", { type: "button", cls: "btn btn-ghost tiny", text: "🗑 Clear" });
    var finish = h("button", { type: "button", cls: "btn btn-primary tiny", text: "✓ Done" });
    var redraw = h("button", { type: "button", cls: "btn btn-ghost tiny", text: "✏️ Redraw the area" });
    var box = h("div", { cls: "draw-map" });
    var el = h("div", { cls: "drawer" }, [info, box, h("div", { cls: "row-actions" }, [undo, clear, finish, redraw])]);
    var pinIcon = function (n) { return window.L.divIcon({ className: "pin-num", html: "<span>" + n + "</span>", iconSize: [26, 26], iconAnchor: [13, 13] }); };

    function centreOf(p) { return [p.reduce(function (a, x) { return a + x[0]; }, 0) / p.length, p.reduce(function (a, x) { return a + x[1]; }, 0) / p.length]; }
    function draw() {
      if (!m) return;
      markers.forEach(function (x) { m.removeLayer(x); }); markers = [];
      if (shape) { m.removeLayer(shape); shape = null; }
      if (pins.length >= 3 || (done && pins.length)) shape = window.L.polygon(pins, { color: done ? "#173b59" : "#2a9d61", weight: 3, fillOpacity: done ? .2 : .12, dashArray: done ? null : "6 6" }).addTo(m);
      else if (pins.length === 2) shape = window.L.polyline(pins, { color: "#2a9d61", weight: 3, dashArray: "6 6" }).addTo(m);
      if (!done) pins.forEach(function (p, i) {
        var mk = window.L.marker(p, { icon: pinIcon(i + 1), draggable: true }).addTo(m);
        mk.on("drag", function (e) { pins[i] = [e.latlng.lat, e.latlng.lng]; if (shape && shape.setLatLngs) shape.setLatLngs(pins); });
        markers.push(mk);
      });
      if (done) {
        info.className = "draw-info ok";
        info.textContent = "✅ Area set: " + areaText(areaKm2(pins)) + " inside " + pins.length + " pins. Tap Redraw to change it.";
      } else {
        info.className = "draw-info";
        info.textContent = pins.length === 0 ? "Tap the map to drop pins around the edge of the area, one after another. Then press Done."
          : pins.length < 3 ? pins.length + " pin" + (pins.length > 1 ? "s" : "") + " so far. Drop at least " + (3 - pins.length) + " more."
          : pins.length + " pins. Keep adding, drag a pin to move it, or press Done.";
      }
      undo.hidden = done || !pins.length; clear.hidden = done || !pins.length; finish.hidden = done; redraw.hidden = !done;
      finish.disabled = pins.length < 3;
    }
    undo.addEventListener("click", function () { pins.pop(); draw(); });
    clear.addEventListener("click", function () { pins = []; draw(); });
    finish.addEventListener("click", function () { if (pins.length < 3) return; done = true; draw(); if (shape) m.fitBounds(shape.getBounds().pad(0.2)); if (onDone) onDone(true); });
    redraw.addEventListener("click", function () { pins = []; done = false; draw(); if (onDone) onDone(false); });

    setTimeout(function () {
      if (!window.L) return;
      m = window.L.map(box, { doubleClickZoom: false }).setView(PERAMBALUR, 13);
      addBaseLayers(m);
      // An old circle segment is shown faintly as a guide while drawing.
      if (!initial && v && hasLL(v.lat, v.lng)) {
        old = window.L.circle([Number(v.lat), Number(v.lng)], { radius: Number(v.radius) || 1500, color: "#94a3b8", weight: 1, dashArray: "4 4", fillOpacity: .05 }).addTo(m);
        m.fitBounds(old.getBounds());
      }
      m.on("click", function (e) { if (done) return; pins.push([e.latlng.lat, e.latlng.lng]); draw(); });
      draw();
      if (pins.length) m.fitBounds(window.L.latLngBounds(pins).pad(0.2));
      setTimeout(function () { m.invalidateSize(); }, 200);
    }, 80);
    draw();

    return {
      el: el,
      value: function () {
        if (!pins.length) return (v && hasLL(v.lat, v.lng)) ? {} : { error: "Mark the segment area: tap the map to drop pins, then press Done." };
        if (!done) return { error: pins.length < 3 ? "Drop at least 3 pins to make an area." : "Press ✓ Done under the map to finish the area." };
        var c = centreOf(pins), R = 6371008.8, rad = 0;
        pins.forEach(function (p) {
          var dy = (p[0] - c[0]) * Math.PI / 180 * R, dx = (p[1] - c[1]) * Math.PI / 180 * R * Math.cos(c[0] * Math.PI / 180);
          rad = Math.max(rad, Math.sqrt(dx * dx + dy * dy));
        });
        return { pts: pins.map(function (p) { return [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]; }), centre: c, radius: Math.round(rad) };
      }
    };
  }
  function openSegment(s) {
    var v = s || {};
    var num = function (val) { return h("input", { type: "number", min: "0", step: "1", value: val === "" || val == null ? "" : val }); };
    var f = {
      name: h("input", { type: "text", value: v.name || "", placeholder: "e.g. Perambalur Town North" }),
      description: h("input", { type: "text", value: v.description || "" }),
      surveyDate: h("input", { type: "date", value: dateInput(v.surveyDate) }),
      surveyStatus: options(h("select", {}), SURVEY_STATUSES, v.surveyStatus || "Not Surveyed"),
      maleDogs: num(v.maleDogs), femaleDogs: num(v.femaleDogs), cats: num(v.cats), others: num(v.others), injured: num(v.injured),
      remarks: h("textarea", { rows: "2", value: v.remarks || "" })
    };
    var isNew = !s;
    f.name.placeholder = "e.g. Perambalur Town North";
    var nameStep, details;
    var drawer = areaDrawer(segPoints(v), v, function (isDone) {
      if (!isNew) return;
      nameStep.hidden = !isDone;
      if (isDone) setTimeout(function () { nameStep.scrollIntoView({ behavior: "smooth", block: "start" }); f.name.focus(); }, 150);
    });
    var surveyFields = [
      field("Survey date", f.surveyDate), field("Survey status", f.surveyStatus),
      field("Male dogs", f.maleDogs), field("Female dogs", f.femaleDogs),
      field("Cats", f.cats), field("Other animals", f.others),
      field("Injured identified", f.injured, true),
      field("Remarks", f.remarks, true)
    ];
    var saveBtn =
      saveButton(s ? "Save changes" : "Save segment", function () {
        var data = { id: s ? s.id : "" };
        Object.keys(f).forEach(function (k) { data[k] = f[k].value; });
        var area = drawer.value();
        if (area.error) return Promise.reject(new Error(area.error));
        if (area.pts) {
          data.area = JSON.stringify(area.pts);
          data.lat = area.centre[0].toFixed(6); data.lng = area.centre[1].toFixed(6); data.radius = area.radius;
        } else { data.lat = v.lat; data.lng = v.lng; data.radius = v.radius; }
        return api("saveSegment", { segment: data }).then(function () { toast("Segment saved"); });
      });
    var grid;
    if (isNew) {
      details = h("details", { cls: "fold full" }, [h("summary", { text: "Add survey counts now (optional)" }), h("div", { cls: "form-grid" }, surveyFields)]);
      nameStep = h("div", { cls: "full name-step", hidden: true }, [
        h("p", { cls: "step-title", text: "Step 2 · Name it" }), h("label", { cls: "lbl big-q", text: "What name are you giving this segment?" }), f.name,
        field("Description (optional)", f.description, true),
        details,
        saveBtn
      ]);
      grid = h("div", { cls: "form-grid" }, [
        h("div", { cls: "full" }, [h("p", { cls: "step-title", text: "Step 1 · Mark the area" }), drawer.el]),
        nameStep
      ]);
    } else {
      grid = h("div", { cls: "form-grid" }, [
        field("Segment name", f.name, true), field("Description (optional)", f.description, true),
        h("div", { cls: "full" }, [h("label", { cls: "lbl", text: "Segment area" }), drawer.el])
      ].concat(surveyFields, [saveBtn]));
    }
    f.name.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); saveBtn.querySelector("button").click(); } });
    openModal(s ? "Edit " + s.id : "Add a segment", grid);
  }

  // ---------- start ----------
  if (!CFG.BACKEND_URL) {
    $("loginError").textContent = "BACKEND_URL is empty in config.js. See SETUP.md.";
    $("loginError").hidden = false;
  } else if (pin) {
    api("login").then(showApp).catch(function () { logout(); });
  }
})();
