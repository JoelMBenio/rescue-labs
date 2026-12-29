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
  function load() {
    $("refreshBtn").disabled = true;
    return api("dashboard").then(function (res) { D = res; render(); })
      .catch(function (e) { toast(e.message); })
      .then(function () { $("refreshBtn").disabled = false; });
  }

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
  }

  // ---------- maps ----------
  function makeMap(id) {
    if (!window.L || !$(id)) return null;
    if (!maps[id]) {
      maps[id] = window.L.map(id).setView(PERAMBALUR, 12);
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: "© OpenStreetMap contributors"
      }).addTo(maps[id]);
      maps[id]._rl = window.L.layerGroup().addTo(maps[id]);
    }
    maps[id]._rl.clearLayers();
    setTimeout(function () { maps[id].invalidateSize(); }, 50);
    return maps[id];
  }
  function dot(map, lat, lng, color, popup) {
    var m = window.L.circleMarker([Number(lat), Number(lng)], { radius: 8, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 });
    if (popup) m.bindPopup(popup);
    m.addTo(map._rl);
    return m;
  }
  function segCircle(map, s) {
    var c = window.L.circle([Number(s.lat), Number(s.lng)], { radius: Number(s.radius) || 1500, color: "#173b59", weight: 2, fillOpacity: .12 });
    var dogs = (Number(s.maleDogs) || 0) + (Number(s.femaleDogs) || 0);
    c.bindPopup(h("div", {}, [h("b", { text: s.id + " · " + s.name }), h("div", { text: s.surveyStatus + " · " + dogs + " dogs, " + (Number(s.cats) || 0) + " cats" })]));
    c.addTo(map._rl);
  }
  function fit(map, pts) {
    if (pts.length) map.fitBounds(window.L.latLngBounds(pts).pad(0.2), { maxZoom: 15 });
  }
  function statusColor(s) { return s === "Pending" ? "#f59e0b" : s === "In Progress" ? "#2563eb" : s === "Unable to Rescue" ? "#94a3b8" : "#2a9d61"; }

  // =========================== OVERVIEW ===========================
  function stat(n, label, cls) { return h("div", { cls: "stat " + (cls || "") }, [h("b", { text: String(n) }), h("span", { text: label })]); }
  function renderOverview() {
    var R = D.reports, by = function (f) { return R.filter(f).length; };
    var st = $("stats"); st.innerHTML = "";
    [stat(D.rescued, "Animals rescued (counter R)", "green"),
     stat(R.length, "Total reports"),
     stat(by(function (r) { return r.status === "Pending"; }), "Pending reports", "amber"),
     stat(by(function (r) { return r.status === "In Progress"; }), "In progress", "blue"),
     stat(by(function (r) { return r.animalType === "Dog"; }), "Dog reports"),
     stat(by(function (r) { return r.animalType === "Cat"; }), "Cat reports"),
     stat(by(function (r) { return r.animalType !== "Dog" && r.animalType !== "Cat"; }), "Other animal reports"),
     stat(by(function (r) { return r.method === "QR report"; }), "QR (collar) reports"),
     stat(D.animals.length, "Registered animals"),
     stat(D.volunteers.length, "Volunteers"),
     stat(D.volunteers.filter(function (v) { return v.status === "Approved"; }).length, "Approved volunteers", "green"),
     stat(D.volunteers.filter(function (v) { return v.role === "Veterinary doctor" && v.status === "Approved"; }).length, "Approved vets", "green")
    ].forEach(function (x) { st.appendChild(x); });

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
    D.segments.forEach(function (s) { if (hasLL(s.lat, s.lng)) { segCircle(map, s); pts.push([Number(s.lat), Number(s.lng)]); } });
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
  function reportCard(r) {
    var st = L.status[r.status] || { cls: "pending" };
    var thumb = h("button", { type: "button", cls: "thumb", "aria-label": "Open photo", onclick: function () { if (r.photoLink) window.open(r.photoLink, "_blank"); } },
      [r.photo ? h("img", { src: r.photo, alt: "", loading: "lazy" }) : h("span", { text: "🐾" })]);
    var tags = h("div", {});
    String(r.conditions || "").split(", ").filter(String).forEach(function (c) { tags.appendChild(h("span", { cls: "chip-tag", text: c })); });
    var main = h("div", { cls: "main" }, [
      h("p", { cls: "mono", text: r.id + " · " + r.method }),
      h("h3", { text: (r.animalType || "Animal") + (r.animalId ? " · " + r.animalId : "") }),
      h("span", { cls: "badge " + st.cls, text: r.status }),
      h("p", { cls: "meta", text: fmt(r.received, true) }),
      tags
    ]);
    var kv = h("dl", { cls: "kv" });
    [["Reporter", r.name], ["Phone", r.phone], ["Email", r.email], ["Address", r.address], ["Landmark", r.landmark],
     ["Description", r.description], ["GPS", hasLL(r.lat, r.lng) ? Number(r.lat).toFixed(6) + ", " + Number(r.lng).toFixed(6) + (r.accuracy ? " (±" + r.accuracy + " m)" : "") : ""]
    ].forEach(function (p) { if (p[1]) { kv.appendChild(h("dt", { text: p[0] })); kv.appendChild(h("dd", { text: p[1] })); } });

    var actions = h("div", { cls: "row-actions" }, [
      hasLL(r.lat, r.lng) ? h("a", { cls: "btn btn-ghost tiny", href: mapsLink(r.lat, r.lng), target: "_blank", text: "📍 Map" }) : null,
      r.phone ? h("a", { cls: "btn btn-ghost tiny", href: "tel:" + r.phone, text: "📞 Call reporter" }) : null,
      r.phone ? h("a", { cls: "btn btn-ghost tiny", href: waLink(r.phone), target: "_blank", text: "💬 WhatsApp reporter" }) : null,
      h("a", { cls: "btn btn-ghost tiny", href: "https://wa.me/?text=" + encodeURIComponent(shareText(r)), target: "_blank", text: "📤 Share to volunteer" }),
      r.animalId ? h("button", { type: "button", cls: "btn btn-ghost tiny", text: "🐾 Animal " + r.animalId, onclick: function () { openAnimal(findAnimal(r.animalId)); } }) : null,
      !r.animalId ? h("button", { type: "button", cls: "btn btn-ghost tiny", text: "＋ Register animal (RL Collar)", onclick: function () {
        openAnimal(null, { animalType: TYPES.indexOf(r.animalType) >= 0 ? r.animalType : "Other", regLocation: r.landmark || r.address,
          lat: r.lat, lng: r.lng, injury: [r.conditions, r.description].filter(String).join(" - "), rescueDate: today(), fromReport: r.id });
      } }) : null,
      h("button", { type: "button", cls: "btn btn-primary tiny", text: "❤️ Record rescue", onclick: function () {
        openRescue(null, { reportId: r.id, animalType: r.animalType, animalId: r.animalId, location: r.landmark || r.address, date: today() });
      } })
    ]);

    // Editable: status, assigned volunteer, animal ID, remarks
    var status = options(h("select", {}), REPORT_STATUSES, r.status);
    var assigned = h("input", { type: "text", value: r.assignedTo || "", list: "volDatalist", placeholder: "Volunteer name / phone" });
    var animalId = h("input", { type: "text", value: r.animalId || "", placeholder: "RLA-0001" });
    var remarks = h("textarea", { rows: "2", value: r.remarks || "", placeholder: "Notes for the team" });
    var save = h("button", { type: "button", cls: "btn btn-primary tiny", text: "Save changes" });
    save.addEventListener("click", function () {
      save.disabled = true; save.textContent = "Saving…";
      api("updateReport", { id: r.id, status: status.value, assignedTo: assigned.value, animalId: animalId.value, remarks: remarks.value })
        .then(function () { toast("Report " + r.id + " saved"); return load(); })
        .catch(function (e) { toast(e.message); save.disabled = false; save.textContent = "Save changes"; });
    });
    var edit = h("div", { cls: "edit" }, [
      h("div", {}, [h("label", { text: "Status" }), status]),
      h("div", {}, [h("label", { text: "Assigned volunteer" }), assigned]),
      h("div", {}, [h("label", { text: "Linked Animal ID" }), animalId]),
      h("div", { cls: "full" }, [h("label", { text: "Admin remarks" }), remarks]),
      h("div", { cls: "full" }, [save])
    ]);
    var log = r.updates ? h("div", { cls: "updates-log", text: "Updates: " + r.updates.split("\n").join(" · ") }) : null;
    return h("div", { cls: "acard" }, [h("div", { cls: "acard-top" }, [thumb, main]), kv, actions, edit, log]);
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
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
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
    list.forEach(function (v) {
      var status = options(h("select", {}), VOL_STATUSES, v.status || "New");
      var notes = h("textarea", { rows: "2", value: v.notes || "", placeholder: "Notes for the team" });
      var save = h("button", { type: "button", cls: "btn btn-primary tiny", text: "Save" });
      save.addEventListener("click", function () {
        save.disabled = true;
        api("updateVolunteer", { id: v.id, status: status.value, notes: notes.value })
          .then(function (res) { toast(res && res.emailed ? "Approved " + v.name + ". An approval email was sent to " + v.email + "." : "Saved " + v.name); return load(); })
          .catch(function (e) { toast(e.message); save.disabled = false; });
      });
      var kv = h("dl", { cls: "kv" });
      [["Phone", v.phone], ["Email", v.email], ["Area", v.area], ["Can help with", v.help], ["Availability", v.availability],
       ["Vehicle", v.vehicle], ["About", v.about], ["Registered", fmt(v.received, true)], ["Language", v.lang]
      ].forEach(function (p) { if (p[1]) { kv.appendChild(h("dt", { text: p[0] })); kv.appendChild(h("dd", { text: p[1] })); } });
      box.appendChild(h("div", { cls: "acard" }, [
        h("p", { cls: "mono", text: v.id }),
        h("h3", { text: v.name + " · " + (v.role || "Volunteer") }),
        h("span", { cls: "badge" + (v.status === "New" ? " pending" : v.status === "Inactive" ? " unable" : v.status === "Contacted" ? " progress" : ""), text: v.status === "New" ? "New – needs approval" : (v.status || "New") }),
        kv,
        h("div", { cls: "row-actions" }, [
          h("a", { cls: "btn btn-ghost tiny", href: "tel:" + v.phone, text: "📞 Call" }),
          h("a", { cls: "btn btn-ghost tiny", href: waLink(v.phone, "Hello " + v.name + ", this is the Rescue Labs team. Thank you for registering as a volunteer!"), target: "_blank", text: "💬 WhatsApp" }),
          h("a", { cls: "btn btn-ghost tiny", href: "mailto:" + v.email, text: "✉️ Email" })
        ]),
        h("div", { cls: "edit" }, [
          h("div", {}, [h("label", { text: "Status" }), status]),
          h("div", { cls: "full" }, [h("label", { text: "Team notes" }), notes]),
          h("div", {}, [save])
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
    if (map) D.segments.forEach(function (s) { if (hasLL(s.lat, s.lng)) { segCircle(map, s); pts.push([Number(s.lat), Number(s.lng)]); } });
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
        h("p", { cls: "meta", text: [s.description, s.surveyDate && "Surveyed " + fmt(s.surveyDate), "Radius " + (s.radius || 1500) + " m"].filter(Boolean).join(" · ") }),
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
  function openSegment(s) {
    var v = s || {};
    var num = function (val) { return h("input", { type: "number", min: "0", step: "1", value: val === "" || val == null ? "" : val }); };
    var f = {
      name: h("input", { type: "text", value: v.name || "", placeholder: "e.g. Perambalur Town North" }),
      description: h("input", { type: "text", value: v.description || "" }),
      lat: h("input", { type: "number", step: "any", value: v.lat === "" || v.lat == null ? "" : v.lat }),
      lng: h("input", { type: "number", step: "any", value: v.lng === "" || v.lng == null ? "" : v.lng }),
      radius: num(v.radius || 1500),
      surveyDate: h("input", { type: "date", value: dateInput(v.surveyDate) }),
      surveyStatus: options(h("select", {}), SURVEY_STATUSES, v.surveyStatus || "Not Surveyed"),
      maleDogs: num(v.maleDogs), femaleDogs: num(v.femaleDogs), cats: num(v.cats), others: num(v.others), injured: num(v.injured),
      remarks: h("textarea", { rows: "2", value: v.remarks || "" })
    };
    var grid = h("div", { cls: "form-grid" }, [
      field("Segment name", f.name, true), field("Description (optional)", f.description, true),
      field("Centre latitude", f.lat), field("Centre longitude", f.lng),
      h("div", { cls: "full" }, [h("p", { cls: "muted small-note", text: "Tap the map to set the centre." }), locPicker(f.lat, f.lng)]),
      field("Area radius (metres)", f.radius), field("Survey date", f.surveyDate),
      field("Survey status", f.surveyStatus, true),
      field("Male dogs", f.maleDogs), field("Female dogs", f.femaleDogs),
      field("Cats", f.cats), field("Other animals", f.others),
      field("Injured identified", f.injured, true),
      field("Remarks", f.remarks, true),
      saveButton(s ? "Save changes" : "Add segment", function () {
        var data = { id: s ? s.id : "" };
        Object.keys(f).forEach(function (k) { data[k] = f[k].value; });
        return api("saveSegment", { segment: data }).then(function () { toast("Segment saved"); });
      })
    ]);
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
