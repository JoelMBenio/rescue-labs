/**
 * Rescue Labs - backend (Google Apps Script)
 * ------------------------------------------------------------
 * Free. Runs on the Rescue Labs Google account. It:
 *   - receives injured-animal reports and volunteer registrations from the app,
 *   - keeps reports in one Google Sheet ("Rescue Labs - Reports") and volunteer
 *     registrations in a separate one ("Rescue Labs - Volunteers"),
 *   - remembers people who signed in to the app (Users tab, with Google sign-in check),
 *   - saves photos in a Google Drive folder ("Rescue Labs Photos"),
 *   - emails the team (Gmail) and sends a thank-you email to the person,
 *   - keeps the RL Collar animal register (Animal ID + QR) and medical history,
 *   - keeps the rescue counter (R = verified rescue records),
 *   - answers the admin dashboard (protected by the ADMIN_PIN).
 *
 * Setup: see SETUP.md. In short: paste this file, run setup() once,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * After changing this file: Deploy > Manage deployments > Edit > Version: New version > Deploy.
 */

// Who gets every new report / volunteer email. Leave "" to use the Google account that runs this script
// (rescuelabs.help@gmail.com). Several addresses: "a@gmail.com,b@gmail.com".
var TEAM_EMAIL = "";
var PUBLIC_EMAIL = "rescuelabs.help@gmail.com";   // shown to the public, reply-to on thank-you emails
var TEAM_PHONE = "99443 59249";
var APP_URL = "https://joelmbenio.github.io/rescue-labs/";
var TZ = "Asia/Kolkata";
var MAX_PHOTO_CHARS = 8 * 1024 * 1024; // about 6 MB photo

// Report statuses
var REPORT_STATUSES = ["Pending", "In Progress", "Successfully Rescued", "Unable to Rescue"];
// Rescue outcomes. Every outcome except "Unable to Rescue" counts in the rescue counter.
var NOT_COUNTED_OUTCOME = "Unable to Rescue";

// Each sheet: [key used in code, column header in the sheet]
var SCHEMA = {
  Reports: [
    ["id", "Report ID"], ["received", "Received"], ["status", "Status"], ["method", "Report method"],
    ["animalId", "Animal ID"], ["animalType", "Animal type"], ["conditions", "Injury / condition"],
    ["description", "Description"], ["name", "Reporter name"], ["email", "Reporter email"],
    ["phone", "Reporter phone"], ["lat", "Latitude"], ["lng", "Longitude"], ["accuracy", "Accuracy (m)"],
    ["address", "Address"], ["landmark", "Landmark"], ["mapLink", "Map link"], ["photoId", "Photo ID"],
    ["photoLink", "Photo link"], ["lang", "Language"], ["assignedTo", "Assigned to"],
    ["remarks", "Admin remarks"], ["updates", "Status updates"], ["updated", "Last updated"],
    ["seenAt", "Seen at (saved offline)"], ["clientId", "Phone copy ID"]
  ],
  Animals: [
    ["id", "Animal ID"], ["registered", "Registered on"], ["name", "Name"], ["animalType", "Animal type"],
    ["gender", "Gender"], ["age", "Approx. age"], ["marks", "Colour / marks"], ["status", "Status"],
    ["segment", "Area segment"], ["regLocation", "Registered location"], ["lat", "Latitude"], ["lng", "Longitude"],
    ["rescueDate", "Rescue date"], ["collarNo", "Collar no."], ["collarDate", "Collar issued on"],
    ["injury", "Injury details"], ["treatment", "Treatment details"], ["condition", "Latest condition"],
    ["lastSeen", "Last seen location"], ["lastLat", "Last seen lat"], ["lastLng", "Last seen lng"],
    ["lastSeenAt", "Last seen at"], ["photoId", "Photo ID"], ["notes", "Team notes"], ["updated", "Last updated"]
  ],
  Medical: [
    ["id", "Record ID"], ["animalId", "Animal ID"], ["date", "Date"], ["type", "Type"], ["details", "Details"],
    ["by", "Vet / recorded by"], ["reportId", "Report ID"], ["added", "Added on"]
  ],
  Rescues: [
    ["no", "Rescue no."], ["added", "Added on"], ["date", "Rescue date"], ["animalType", "Animal type"],
    ["animalId", "Animal ID"], ["reportId", "Report ID"], ["location", "Location"], ["outcome", "Outcome"],
    ["details", "Details"], ["releaseDate", "Release date"], ["photoId", "Photo ID"], ["videos", "Video links"],
    ["verifiedBy", "Verified by"]
  ],
  Volunteers: [
    ["id", "Volunteer ID"], ["received", "Received"], ["role", "Joining as"], ["name", "Name"], ["email", "Email"], ["phone", "Phone"],
    ["area", "Area"], ["help", "Can help with"], ["availability", "Availability"], ["vehicle", "Has vehicle"],
    ["about", "About"], ["lang", "Language"], ["status", "Status"], ["notes", "Team notes"]
  ],
  Users: [
    ["email", "Email"], ["name", "Name"], ["phone", "Phone"], ["dob", "Date of birth"],
    ["google", "Google sign-in checked"], ["firstSeen", "First signed in"], ["lastSeen", "Last signed in"]
  ],
  Segments: [
    ["id", "Segment ID"], ["name", "Name"], ["description", "Description"], ["lat", "Centre lat"],
    ["lng", "Centre lng"], ["radius", "Radius (m)"], ["surveyDate", "Survey date"], ["surveyStatus", "Survey status"],
    ["maleDogs", "Male dogs"], ["femaleDogs", "Female dogs"], ["cats", "Cats"], ["others", "Other animals"],
    ["injured", "Injured identified"], ["remarks", "Remarks"], ["area", "Area pins (lat,lng)"]
  ]
};

// ===== Run this ONCE from the editor (select "setup" and press Run). Safe to run again. =====
// Volunteers live in their own spreadsheet; every other tab is in the Reports spreadsheet.
var FILES = {
  SHEET_ID: { title: "Rescue Labs - Reports", tabs: ["Reports", "Rescues", "Animals", "Medical", "Users", "Segments"] },
  VOL_SHEET_ID: { title: "Rescue Labs - Volunteers", tabs: ["Volunteers"] }
};
function fileKeyFor(tab) { return tab === "Volunteers" ? "VOL_SHEET_ID" : "SHEET_ID"; }

function setup() {
  var props = PropertiesService.getScriptProperties();
  var stamp = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  Object.keys(FILES).forEach(function (key) {
    var ss;
    if (props.getProperty(key)) {
      ss = SpreadsheetApp.openById(props.getProperty(key));
    } else {
      ss = SpreadsheetApp.create(FILES[key].title);
      props.setProperty(key, ss.getId());
    }
    FILES[key].tabs.forEach(function (name) {
      var headers = SCHEMA[name].map(function (f) { return f[1]; });
      var sh = ss.getSheetByName(name);
      if (sh && sh.getLastRow() > 0) {
        var have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
        if (have.slice(0, headers.length).join("|") !== headers.join("|")) {
          // Older layout. Keep it, renamed, and start a fresh sheet.
          sh.setName(name + " (old " + stamp + ")");
          sh = null;
        }
      }
      if (!sh) sh = ss.insertSheet(name);
      if (sh.getLastRow() === 0) {
        sh.appendRow(headers);
        sh.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#d1fae5");
        sh.setFrozenRows(1);
      }
    });
    var blank = ss.getSheetByName("Sheet1");
    if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
    Logger.log(FILES[key].title + ": " + ss.getUrl());
  });

  if (!props.getProperty("FOLDER_ID")) {
    props.setProperty("FOLDER_ID", DriveApp.createFolder("Rescue Labs Photos").getId());
  }
  if (!props.getProperty("ADMIN_PIN")) {
    props.setProperty("ADMIN_PIN", "rl-" + Math.floor(100000 + Math.random() * 900000));
  }
  // Ask for Gmail and web permissions now, so the first real report does not fail.
  MailApp.getRemainingDailyQuota();
  UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=x", { muteHttpExceptions: true });

  Logger.log("Team emails go to: " + teamEmail());
  Logger.log("Photos folder: " + DriveApp.getFolderById(props.getProperty("FOLDER_ID")).getUrl());
  Logger.log("Admin PIN: " + props.getProperty("ADMIN_PIN") +
             "  (change it in Project Settings > Script properties > ADMIN_PIN)");
}

// ===== Public reads (GET) =====
function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === "stats") return json({ ok: true, rescued: rescueCount() });
    if (p.action === "rescues") return json(publicRescues());
    if (p.action === "animal") return json(publicAnimal(p.id));
    if (p.action === "myreports") return json(myReports(p.ids));
    return json({ ok: true, app: "Rescue Labs backend", version: 3 });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: String(err.message || err) });
  }
}

// ===== App sends something (POST, JSON as text/plain) =====
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var data = JSON.parse(e.postData.contents);
    lock.waitLock(25000);
    if (data.type === "report") return json(handleReport(data));
    if (data.type === "volunteer") return json(handleVolunteer(data));
    if (data.type === "signin") return json(handleSignin(data));
    if (data.type === "admin") return json(handleAdmin(data));
    return json({ ok: false, error: "UNKNOWN_TYPE" });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// ---------------------------------------------------------------
// Report an injured / sick animal (with or without an RL Collar)
// ---------------------------------------------------------------
function handleReport(d) {
  // A report saved on a phone without internet is sent later, maybe more than once if the
  // connection drops mid-way: the phone's own ID makes sure it is saved only once.
  var clientId = clean(d.clientId, 40);
  if (clientId) {
    var dup = findBy("Reports", "clientId", clientId);
    if (dup) return { ok: true, id: dup.id, duplicate: true };
  }
  var name = clean(d.name, 80), email = clean(d.email, 120), phone = clean(d.phone, 15);
  var lat = Number(d.lat), lng = Number(d.lng);
  var animal = null;
  if (d.animalId) {
    animal = findBy("Animals", "id", clean(d.animalId, 20).toUpperCase());
    if (!animal) throw new Error("ANIMAL_NOT_FOUND");
  }
  if (!name || !isEmail(email) || !phone) throw new Error("Missing name, email or phone");
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    throw new Error("Missing location");
  }
  var hasPhoto = d.photo && String(d.photo).indexOf("data:image/") === 0;
  if (!hasPhoto && !animal) throw new Error("Missing photo");   // a photo is optional only for collar (QR) reports
  if (hasPhoto && String(d.photo).length > MAX_PHOTO_CHARS) throw new Error("Photo too large");

  var id = newId("RL");
  var animalType = clean(d.animalType, 40) || (animal ? animal.animalType : "");
  var conditions = (Array.isArray(d.conditions) ? d.conditions : [d.conditions || ""])
    .map(function (c) { return clean(c, 60); }).filter(String).join(", ");
  var mapLink = "https://www.google.com/maps?q=" + lat + "," + lng;
  var address = clean(d.address, 250), landmark = clean(d.landmark, 200), desc = clean(d.description, 600);

  var photo = hasPhoto ? savePhoto(d.photo, id) : null;
  var now = new Date();
  // When the report waited on the phone (no internet), keep the time the animal was actually seen.
  var seenAt = d.seenAt ? new Date(d.seenAt) : null;
  if (!seenAt || isNaN(seenAt) || seenAt > now || now - seenAt < 2 * 60 * 1000 || now - seenAt > 30 * 24 * 3600 * 1000) seenAt = null;
  var rep = {
    id: id, received: now, status: "Pending", method: animal ? "QR report" : "Photo report",
    animalId: animal ? animal.id : "", animalType: animalType, conditions: conditions, description: desc,
    name: name, email: email, phone: "'" + phone, lat: lat, lng: lng, accuracy: Number(d.accuracy) || "",
    address: address, landmark: landmark, mapLink: mapLink,
    photoId: photo ? photo.id : "", photoLink: photo ? photo.url : "", lang: d.lang === "ta" ? "Tamil" : "English",
    assignedTo: "", remarks: "", updates: "Pending (" + fmtDateTime(now) + ")", updated: now,
    seenAt: seenAt || "", clientId: clientId
  };
  append("Reports", rep);

  // A collar (QR) report updates the animal's profile: latest condition + where it was last seen.
  if (animal) {
    update("Animals", "id", animal.id, {
      condition: conditions || desc || "Reported", lastSeen: address || landmark || (lat.toFixed(5) + ", " + lng.toFixed(5)),
      lastLat: lat, lastLng: lng, lastSeenAt: now, updated: now
    });
    append("Medical", {
      id: newId("MR"), animalId: animal.id, date: now, type: "Public report",
      details: [conditions, desc].filter(String).join(" - ") || "Condition reported",
      by: "Public (QR)", reportId: id, added: now
    });
  }

  // Email the team
  var rows = [
    ["Report ID", id], ["Method", rep.method]].concat(seenAt ? [["⏱ Seen at", fmtDateTime(seenAt) + " (no internet then; sent " + fmtDateTime(now) + ")"]] : []).concat([ ["Animal", animalType + (animal ? " - " + animal.id + (animal.name ? " (" + animal.name + ")" : "") : "")],
    ["Injury / condition", conditions || "-"], ["Description", desc || "-"],
    ["Reporter", name], ["Phone", phone], ["Email", email],
    ["Location", lat.toFixed(6) + ", " + lng.toFixed(6) + " (±" + (Number(d.accuracy) || "?") + " m)"],
    ["Address", address || "-"], ["Landmark", landmark || "-"]
  ]);
  var html = "<h2 style='color:#1f8a52'>🐾 New " + (animal ? "RL Collar (QR) " : "") + "animal report</h2>" +
    (seenAt ? "<p style='background:#fef3c7;padding:8px 12px;border-radius:8px'><b>Saved offline:</b> the reporter had no internet. The animal was seen at " + fmtDateTime(seenAt) + ", so it may have moved.</p>" : "") + table(rows) +
    "<p><a href='" + mapLink + "' style='font-size:18px'><b>📍 Open location in Google Maps</b></a></p>" +
    "<p><a href='tel:" + phone + "'>📞 Call the reporter</a>" + (photo ? " · <a href='" + photo.url + "'>Photo in Drive</a>" : "") +
    (animal ? " · <a href='" + APP_URL + "#animal/" + animal.id + "'>Animal profile</a>" : "") + "</p>" +
    (photo ? "<p><img src='cid:animal' style='max-width:100%;border-radius:8px'></p>" : "");
  var mail = {
    to: teamEmail(), replyTo: email, name: "Rescue Labs App", htmlBody: html,
    subject: "🐾 New report " + id + (seenAt ? " (sent late)" : "") + " – " + (animalType || "Animal") + " – " + (landmark || address.split(",")[0] || (lat.toFixed(4) + ", " + lng.toFixed(4)))
  };
  if (photo) mail.inlineImages = { animal: photo.blob };
  else if (animal && animal.photoId) {
    // RL Collar report without a new photo: show the animal's registered photo.
    try {
      mail.inlineImages = { animal: DriveApp.getFileById(animal.photoId).getBlob() };
      mail.htmlBody += "<p><small>Registered photo of " + esc(animal.id) + ":</small><br><img src='cid:animal' style='max-width:100%;border-radius:8px'></p>";
    } catch (e) { console.warn(e); }
  }
  safeMail(mail);

  // Thank-you email to the reporter
  var ta = d.lang === "ta";
  safeMail({
    to: email, replyTo: PUBLIC_EMAIL, name: "Rescue Labs",
    subject: ta ? "Rescue Labs – உங்கள் புகார் கிடைத்தது (" + id + ")" : "Rescue Labs – thank you for your report (" + id + ")",
    htmlBody: ta
      ? "<p>வணக்கம் " + esc(name) + ",</p><p>உதவி தேவைப்படும் விலங்கைப் பற்றி புகாரளித்ததற்கு நன்றி. உங்கள் புகார் எண்: <b>" + id +
        "</b>.</p><p>எங்கள் குழு விவரங்களைச் சரிபார்த்து தன்னார்வலர்கள் மற்றும் கால்நடை மருத்துவர்களுடன் உதவி ஏற்பாடு செய்ய முயலும். தேவைப்பட்டால் உங்களைத் தொடர்பு கொள்வோம்.</p>" +
        "<p>உங்கள் புகாரின் நிலையை செயலியில் \"உங்கள் புகார்கள்\" பகுதியில் பார்க்கலாம்.</p>" +
        "<p>அவசரம் எனில் அழைக்கவும்: <b>" + TEAM_PHONE + "</b></p><p>🐾 வாயில்லா ஜீவன்களின் குரலாக இருந்ததற்கு நன்றி.<br>– Rescue Labs, பெரம்பலூர்</p>"
      : "<p>Hello " + esc(name) + ",</p><p>Thank you for reporting an animal in need. Your report number is <b>" + id +
        "</b>.</p><p>Our team will check the details and try to arrange help with volunteers and veterinary professionals. We may call you if we need more information.</p>" +
        "<p>You can follow the status of your report in the app under \"Your Reports\".</p>" +
        "<p>For emergencies, call <b>" + TEAM_PHONE + "</b>.</p><p>🐾 Thank you for being the voice of the voiceless.<br>– Rescue Labs, Perambalur</p>"
  });

  return { ok: true, id: id };
}

// ---------------------------------------------------------------
// Sign in: the app signs people in with Google once, then asks for phone and date of birth.
// Google sends a signed "ID token"; Google's tokeninfo service checks it, so nobody can fake an email.
// Set GOOGLE_CLIENT_ID in Script properties (the same Client ID as in the app's config.js).
// ---------------------------------------------------------------
function checkGoogleToken(token) {
  if (!token) return null;
  var res = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(token), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  var info = JSON.parse(res.getContentText());
  var want = PropertiesService.getScriptProperties().getProperty("GOOGLE_CLIENT_ID");
  if (want && info.aud !== want) return null;
  if (String(info.email_verified) !== "true") return null;
  return info;
}
function handleSignin(d) {
  var name = clean(d.name, 80), email = clean(d.email, 120).toLowerCase(), phone = clean(d.phone, 15), dob = clean(d.dob, 10);
  var google = "No";
  if (d.idToken) {
    var info = checkGoogleToken(d.idToken);
    if (!info) throw new Error("GOOGLE_CHECK_FAILED");
    email = String(info.email).toLowerCase();
    name = name || clean(info.name, 80);
    google = "Yes";
  }
  if (!name || !isEmail(email) || !phone) throw new Error("Missing name, email or phone");
  var now = new Date();
  var row = { email: email, name: name, phone: "'" + phone, dob: dob, google: google, lastSeen: now };
  if (findBy("Users", "email", email)) update("Users", "email", email, row);
  else { row.firstSeen = now; append("Users", row); }
  return { ok: true, email: email, name: name };
}

// ---------------------------------------------------------------
// Volunteer registration
// ---------------------------------------------------------------
function handleVolunteer(d) {
  var name = clean(d.name, 80), email = clean(d.email, 120), phone = clean(d.phone, 15), area = clean(d.area, 100);
  if (!name || !isEmail(email) || !phone || !area) throw new Error("Missing details");
  var v = {
    id: newId("VOL"), received: new Date(), role: clean(d.role, 40) || "Volunteer", name: name, email: email, phone: "'" + phone, area: area,
    help: clean(d.help, 200), availability: clean(d.availability, 120), vehicle: clean(d.vehicle, 40),
    about: clean(d.message, 500), lang: d.lang === "ta" ? "Tamil" : "English", status: "New", notes: ""
  };
  append("Volunteers", v);

  safeMail({
    to: teamEmail(), replyTo: email, name: "Rescue Labs App",
    subject: "🙋 New " + v.role.toLowerCase() + " registration: " + name + " (" + area + ") – please review",
    htmlBody: "<h2 style='color:#1f8a52'>🙋 New registration – approve it in the admin dashboard</h2>" +
      table([["Volunteer ID", v.id], ["Joining as", v.role], ["Name", name], ["Phone", phone], ["Email", email], ["Area", area],
             ["Can help with", v.help || "-"], ["Availability", v.availability || "-"], ["Vehicle", v.vehicle || "-"], ["About", v.about || "-"]])
  });
  var ta = d.lang === "ta";
  safeMail({
    to: email, replyTo: PUBLIC_EMAIL, name: "Rescue Labs",
    subject: ta ? "Rescue Labs – தன்னார்வலர் பதிவு கிடைத்தது" : "Rescue Labs – thank you for registering",
    htmlBody: ta
      ? "<p>வணக்கம் " + esc(name) + ",</p><p>Rescue Labs-இல் பதிவு செய்ததற்கு நன்றி. எங்கள் குழு உங்கள் பதிவைச் சரிபார்த்து விரைவில் உங்களைத் தொடர்பு கொள்ளும்.</p><p>– Rescue Labs, பெரம்பலூர்</p>"
      : "<p>Hello " + esc(name) + ",</p><p>Thank you for registering with Rescue Labs as a " + esc(v.role.toLowerCase()) + ". Our team will review your registration and contact you soon.</p><p>– Rescue Labs, Perambalur</p>"
  });
  return { ok: true, id: v.id };
}

function sendApprovalEmail(v) {
  var ta = String(v.lang) === "Tamil";
  var role = String(v.role || "Volunteer");
  var roleTa = { "Volunteer": "தன்னார்வலர்", "Veterinary doctor": "கால்நடை மருத்துவர்", "Animal rescuer": "விலங்கு மீட்பாளர்" }[role] || role;
  safeMail({
    to: String(v.email), replyTo: PUBLIC_EMAIL, name: "Rescue Labs",
    subject: ta ? "Rescue Labs – உங்கள் பதிவு அங்கீகரிக்கப்பட்டது 🐾" : "Rescue Labs – your registration is approved 🐾",
    htmlBody: ta
      ? "<p>வணக்கம் " + esc(v.name) + ",</p><p>மகிழ்ச்சியான செய்தி! Rescue Labs-இல் <b>" + esc(roleTa) +
        "</b> ஆக உங்கள் பதிவு அங்கீகரிக்கப்பட்டது. குழுவில் உங்களை வரவேற்கிறோம்.</p>" +
        "<p>உங்கள் பகுதியில் (" + esc(v.area) + ") உதவி தேவைப்படும்போது எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.</p>" +
        "<p>கேள்விகள் இருந்தால் இந்த மின்னஞ்சலுக்குப் பதில் அனுப்புங்கள் அல்லது அழைக்கவும்: <b>" + TEAM_PHONE + "</b></p>" +
        "<p>🐾 வாயில்லா ஜீவன்களின் குரலாக இருப்பதற்கு நன்றி.<br>– Rescue Labs, பெரம்பலூர்</p>"
      : "<p>Hello " + esc(v.name) + ",</p><p>Good news! Your registration with Rescue Labs as a <b>" + esc(role.toLowerCase()) +
        "</b> has been approved. Welcome to the team.</p>" +
        "<p>Our team will contact you when help is needed in your area (" + esc(v.area) + ").</p>" +
        "<p>If you have any questions, reply to this email or call <b>" + TEAM_PHONE + "</b>.</p>" +
        "<p>🐾 Thank you for being the voice of the voiceless.<br>– Rescue Labs, Perambalur</p>"
  });
}

// ---------------------------------------------------------------
// Public data
// ---------------------------------------------------------------
function countedRescues() {
  return readAll("Rescues").filter(function (r) {
    return String(r.no) !== "" && String(r.outcome) !== NOT_COUNTED_OUTCOME;
  });
}
// R = number of verified rescue records (outcome is not "Unable to Rescue"). New reports never count.
function rescueCount() { return countedRescues().length; }

function publicRescues() {
  var list = countedRescues().reverse().slice(0, 100).map(function (r) {
    return {
      no: r.no, date: isoDate(r.date), animalType: String(r.animalType || ""), location: String(r.location || ""),
      outcome: String(r.outcome || "Successfully Rescued"), details: String(r.details || ""),
      releaseDate: isoDate(r.releaseDate), photo: photoUrl(r.photoId), animalId: String(r.animalId || ""),
      videos: String(r.videos || "").split(/\s+/).filter(function (u) { return /^https:\/\//.test(u); })
    };
  });
  return { ok: true, count: list.length, rescues: list };
}

function publicAnimal(id) {
  id = clean(id, 20).toUpperCase();
  var a = findBy("Animals", "id", id);
  if (!a) return { ok: false, error: "ANIMAL_NOT_FOUND" };
  var history = readAll("Medical").filter(function (m) { return m.animalId === id; })
    .map(function (m) { return { date: isoDate(m.date), type: String(m.type), details: String(m.details) }; })
    .sort(function (x, y) { return x.date < y.date ? 1 : -1; });
  return {
    ok: true,
    animal: {
      id: a.id, name: String(a.name || ""), animalType: String(a.animalType || ""), gender: String(a.gender || ""),
      age: String(a.age || ""), marks: String(a.marks || ""), status: String(a.status || ""),
      registered: isoDate(a.registered), regLocation: String(a.regLocation || ""), collarNo: String(a.collarNo || ""),
      collarDate: isoDate(a.collarDate), condition: String(a.condition || ""), lastSeen: String(a.lastSeen || ""),
      lastLat: a.lastLat === "" ? null : Number(a.lastLat), lastLng: a.lastLng === "" ? null : Number(a.lastLng),
      lastSeenAt: a.lastSeenAt ? new Date(a.lastSeenAt).toISOString() : "", photo: photoUrl(a.photoId)
    },
    history: history
  };
}

// "Your Reports": the app remembers the report IDs sent from this phone. No personal details are returned.
function myReports(ids) {
  var want = String(ids || "").split(",").map(function (s) { return s.trim(); }).filter(String).slice(0, 30);
  if (!want.length) return { ok: true, reports: [] };
  var reports = readAll("Reports").filter(function (r) { return want.indexOf(r.id) >= 0; }).map(function (r) {
    return {
      id: r.id, date: new Date(r.received).toISOString(), status: String(r.status || "Pending"),
      animalType: String(r.animalType || ""), animalId: String(r.animalId || ""), conditions: String(r.conditions || ""),
      address: String(r.address || r.landmark || ""), lat: Number(r.lat), lng: Number(r.lng),
      photo: photoUrl(r.photoId), updates: String(r.updates || "").split("\n").filter(String)
    };
  });
  return { ok: true, reports: reports.reverse() };
}

// ---------------------------------------------------------------
// Admin dashboard (every call needs the ADMIN_PIN)
// ---------------------------------------------------------------
function handleAdmin(d) {
  checkPin(d.pin);
  var op = d.op, now = new Date();

  if (op === "login") return { ok: true };

  if (op === "dashboard") {
    return {
      ok: true,
      rescued: rescueCount(),
      reports: readAll("Reports").reverse().slice(0, 500).map(function (r) {
        r.phone = String(r.phone).replace(/^'/, ""); r.photo = photoUrl(r.photoId); return tidy(r);
      }),
      animals: readAll("Animals").map(function (a) { a.photo = photoUrl(a.photoId); return tidy(a); }),
      medical: readAll("Medical").map(tidy),
      rescues: readAll("Rescues").map(function (r) { r.photo = photoUrl(r.photoId); return tidy(r); }),
      volunteers: readAll("Volunteers").reverse().map(function (v) { v.phone = String(v.phone).replace(/^'/, ""); return tidy(v); }),
      segments: readAll("Segments").map(tidy),
      users: readAll("Users").reverse().map(function (u) { u.phone = String(u.phone).replace(/^'/, ""); return tidy(u); })
    };
  }

  if (op === "updateReport") {
    var r = findBy("Reports", "id", d.id);
    if (!r) throw new Error("Report not found");
    var patch = { updated: now };
    if (d.status && REPORT_STATUSES.indexOf(d.status) >= 0 && d.status !== r.status) {
      patch.status = d.status;
      patch.updates = (r.updates ? r.updates + "\n" : "") + r.status + " → " + d.status + " (" + fmtDateTime(now) + ")";
    }
    if (d.assignedTo !== undefined) patch.assignedTo = clean(d.assignedTo, 120);
    if (d.remarks !== undefined) patch.remarks = clean(d.remarks, 1000);
    if (d.animalId !== undefined) {
      var aid = clean(d.animalId, 20).toUpperCase();
      if (aid && !findBy("Animals", "id", aid)) throw new Error("No animal with ID " + aid);
      patch.animalId = aid;
    }
    update("Reports", "id", d.id, patch);
    return { ok: true };
  }

  if (op === "saveAnimal") {
    var f = d.animal || {};
    var fields = {
      name: clean(f.name, 60), animalType: clean(f.animalType, 40) || "Dog", gender: clean(f.gender, 20) || "Unknown",
      age: clean(f.age, 40), marks: clean(f.marks, 200), status: clean(f.status, 40) || "Under Treatment",
      segment: clean(f.segment, 80), regLocation: clean(f.regLocation, 200), lat: num(f.lat), lng: num(f.lng),
      rescueDate: dateOrBlank(f.rescueDate), collarNo: clean(f.collarNo, 40), collarDate: dateOrBlank(f.collarDate),
      injury: clean(f.injury, 600), treatment: clean(f.treatment, 600), notes: clean(f.notes, 600), updated: now
    };
    var animalId = clean(f.id, 20).toUpperCase();
    if (d.photo && String(d.photo).indexOf("data:image/") === 0) {
      if (String(d.photo).length > MAX_PHOTO_CHARS) throw new Error("Photo too large");
      fields.photoId = savePhoto(d.photo, (animalId || "animal") + "-photo").id;
    }
    if (animalId) {
      if (!findBy("Animals", "id", animalId)) throw new Error("Animal not found");
      update("Animals", "id", animalId, fields);
    } else {
      animalId = nextAnimalId();
      fields.id = animalId; fields.registered = now;
      fields.condition = fields.injury ? "Registered - " + fields.injury : "Registered";
      fields.lastSeen = fields.regLocation; fields.lastLat = fields.lat; fields.lastLng = fields.lng; fields.lastSeenAt = now;
      append("Animals", fields);
      append("Medical", { id: newId("MR"), animalId: animalId, date: now, type: "Registered",
        details: "Registered in the Rescue Labs database" + (fields.regLocation ? " at " + fields.regLocation : ""), by: "Admin", reportId: "", added: now });
    }
    return { ok: true, id: animalId };
  }

  if (op === "addMedical") {
    var an = findBy("Animals", "id", clean(d.animalId, 20).toUpperCase());
    if (!an) throw new Error("Animal not found");
    var details = clean(d.details, 800);
    if (!details) throw new Error("Please write the details");
    append("Medical", { id: newId("MR"), animalId: an.id, date: dateOrBlank(d.date) || now, type: clean(d.recordType, 40) || "Treatment",
      details: details, by: clean(d.by, 80), reportId: clean(d.reportId, 40), added: now });
    var ap = { updated: now };
    if (d.setCondition) ap.condition = details;
    if (d.recordType === "Treatment") ap.treatment = details;
    update("Animals", "id", an.id, ap);
    return { ok: true };
  }

  if (op === "deleteMedical") { remove("Medical", "id", d.id); return { ok: true }; }

  if (op === "saveRescue") {
    var s = d.rescue || {};
    var rf = {
      date: dateOrBlank(s.date) || now, animalType: clean(s.animalType, 40), animalId: clean(s.animalId, 20).toUpperCase(),
      reportId: clean(s.reportId, 40), location: clean(s.location, 200), outcome: clean(s.outcome, 40) || "Successfully Rescued",
      details: clean(s.details, 1000), releaseDate: dateOrBlank(s.releaseDate), videos: clean(s.videos, 1000), verifiedBy: clean(s.verifiedBy, 80)
    };
    if (!rf.animalType) throw new Error("Please choose the animal type");
    if (d.photo && String(d.photo).indexOf("data:image/") === 0) rf.photoId = savePhoto(d.photo, "rescue").id;
    if (s.no) {
      update("Rescues", "no", Number(s.no), rf);
    } else {
      var all = readAll("Rescues");
      rf.no = all.reduce(function (m, r) { return Math.max(m, Number(r.no) || 0); }, 0) + 1;
      rf.added = now;
      append("Rescues", rf);
      if (rf.reportId && findBy("Reports", "id", rf.reportId) && rf.outcome !== NOT_COUNTED_OUTCOME) {
        handleAdmin({ pin: d.pin, op: "updateReport", id: rf.reportId, status: "Successfully Rescued" });
      }
      if (rf.animalId && findBy("Animals", "id", rf.animalId)) {
        append("Medical", { id: newId("MR"), animalId: rf.animalId, date: rf.date, type: "Rescue",
          details: "Rescue " + rf.no + ": " + rf.outcome + (rf.details ? " - " + rf.details : ""), by: rf.verifiedBy, reportId: rf.reportId, added: now });
      }
    }
    return { ok: true, rescued: rescueCount() };
  }

  if (op === "deleteRescue") { remove("Rescues", "no", Number(d.no)); return { ok: true, rescued: rescueCount() }; }

  if (op === "updateVolunteer") {
    var before = findBy("Volunteers", "id", d.id);
    if (!before) throw new Error("Volunteer not found");
    var newStatus = clean(d.status, 30);
    update("Volunteers", "id", d.id, { status: newStatus, notes: clean(d.notes, 600) });
    // When a volunteer is approved (for the first time), tell them by email.
    var emailed = false;
    if (newStatus === "Approved" && String(before.status) !== "Approved" && isEmail(String(before.email))) {
      sendApprovalEmail(before);
      emailed = true;
    }
    return { ok: true, emailed: emailed };
  }

  if (op === "saveSegment") {
    var g = d.segment || {};
    var sf = {
      name: clean(g.name, 80), description: clean(g.description, 300), lat: num(g.lat), lng: num(g.lng),
      radius: num(g.radius) || 1500, surveyDate: dateOrBlank(g.surveyDate), surveyStatus: clean(g.surveyStatus, 30) || "Not Surveyed",
      maleDogs: num(g.maleDogs), femaleDogs: num(g.femaleDogs), cats: num(g.cats), others: num(g.others),
      injured: num(g.injured), remarks: clean(g.remarks, 500)
    };
    if (g.area !== undefined && g.area !== "") {
      var pts;
      try { pts = JSON.parse(g.area); } catch (e) { pts = null; }
      if (!Array.isArray(pts) || pts.length < 3 || pts.length > 300) throw new Error("The area needs 3 to 300 pins");
      pts = pts.map(function (p) {
        var la = Number(p && p[0]), ln = Number(p && p[1]);
        if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw new Error("Bad pin in the area");
        return [Math.round(la * 1e6) / 1e6, Math.round(ln * 1e6) / 1e6];
      });
      sf.area = JSON.stringify(pts);
    }
    if (!sf.name) throw new Error("Please give the segment a name");
    if (g.id) update("Segments", "id", g.id, sf);
    else {
      var n = readAll("Segments").length + 1;
      sf.id = "SEG-" + ("0" + n).slice(-2);
      while (findBy("Segments", "id", sf.id)) { n++; sf.id = "SEG-" + ("0" + n).slice(-2); }
      append("Segments", sf);
    }
    return { ok: true };
  }

  if (op === "deleteSegment") { remove("Segments", "id", d.id); return { ok: true }; }

  throw new Error("Unknown admin action");
}

function checkPin(pin) {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get("pinFails") || 0);
  if (fails >= 10) throw new Error("LOCKED");
  var real = PropertiesService.getScriptProperties().getProperty("ADMIN_PIN");
  if (!real || String(pin) !== real) {
    cache.put("pinFails", String(fails + 1), 600);   // 10 wrong PINs = locked for 10 minutes
    Utilities.sleep(1200);
    throw new Error("WRONG_PIN");
  }
}

// ===== Sheet helpers (columns are found by their header, so the order can change) =====
var _books = {};
function book(key) {
  key = key || "SHEET_ID";
  if (_books[key]) return _books[key];
  var id = PropertiesService.getScriptProperties().getProperty(key);
  if (!id) throw new Error("Backend not set up. Run setup() first.");
  return (_books[key] = SpreadsheetApp.openById(id));
}
function sheet(name) {
  var sh = book(fileKeyFor(name)).getSheetByName(name);
  if (!sh) throw new Error("Sheet " + name + " missing. Run setup() again.");
  return sh;
}
function colMap(sh) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  SCHEMA[sh.getName()].forEach(function (f) {
    if (head.indexOf(f[1]) < 0) { sh.getRange(1, head.length + 1).setValue(f[1]).setFontWeight("bold"); head.push(f[1]); }
  });
  var map = {};
  SCHEMA[sh.getName()].forEach(function (f) { map[f[0]] = head.indexOf(f[1]); });
  return map;
}
function readAll(name) {
  var sh = sheet(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var map = colMap(sh);
  var values = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  return values.map(function (row, i) {
    var o = { _row: i + 2 };
    Object.keys(map).forEach(function (k) { o[k] = map[k] >= 0 ? row[map[k]] : ""; });
    return o;
  }).filter(function (o) { return String(o[SCHEMA[name][0][0]]) !== ""; });
}
function findBy(name, key, val) {
  if (val === "" || val == null) return null;
  var all = readAll(name);
  for (var i = 0; i < all.length; i++) if (String(all[i][key]) === String(val)) return all[i];
  return null;
}
function append(name, obj) {
  var sh = sheet(name), map = colMap(sh);
  var row = new Array(sh.getLastColumn()).fill("");
  Object.keys(map).forEach(function (k) { if (map[k] >= 0 && obj[k] !== undefined) row[map[k]] = obj[k]; });
  sh.appendRow(row);
}
function update(name, key, val, patch) {
  var rec = findBy(name, key, val);
  if (!rec) throw new Error(name + " record not found: " + val);
  var sh = sheet(name), map = colMap(sh);
  Object.keys(patch).forEach(function (k) {
    if (map[k] >= 0 && patch[k] !== undefined) sh.getRange(rec._row, map[k] + 1).setValue(patch[k]);
  });
}
function remove(name, key, val) {
  var rec = findBy(name, key, val);
  if (rec) sheet(name).deleteRow(rec._row);
}
function tidy(o) {
  var out = {};
  Object.keys(o).forEach(function (k) {
    if (k === "_row") return;
    var v = o[k];
    out[k] = v instanceof Date ? v.toISOString() : v;
  });
  return out;
}

// ===== Other helpers =====
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function folder() {
  return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("FOLDER_ID"));
}
// Saves a photo (sent by the app as a data URL) to Drive. Photos are re-drawn on the phone first,
// so they carry no GPS/EXIF data. "Anyone with the link" can view them, so the app can show them.
function savePhoto(dataUrl, baseName) {
  var m = String(dataUrl).match(/^data:(image\/[a-z+]+);base64,(.*)$/);
  if (!m) throw new Error("Bad photo");
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], baseName + ".jpg");
  var file = folder().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { console.warn(e); }
  return { id: file.getId(), url: file.getUrl(), blob: blob };
}
function photoUrl(id) { return id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w800" : ""; }
function teamEmail() {
  return TEAM_EMAIL || PropertiesService.getScriptProperties().getProperty("TEAM_EMAIL") || Session.getEffectiveUser().getEmail();
}
function safeMail(opts) {
  try { MailApp.sendEmail(opts); } catch (e) { console.error("Email failed: " + e); }
}
function newId(prefix) {
  var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", rnd = "";
  for (var i = 0; i < 4; i++) rnd += chars.charAt(Math.floor(Math.random() * chars.length));
  return prefix + "-" + Utilities.formatDate(new Date(), TZ, "yyMMdd-HHmm") + "-" + rnd;
}
function nextAnimalId() {
  var max = readAll("Animals").reduce(function (m, a) {
    var n = Number(String(a.id).replace(/^RLA-/, "")); return isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  return "RLA-" + ("000" + (max + 1)).slice(-4);
}
function clean(v, max) {
  // Strip characters that would turn a cell into a formula, and cut to length.
  return String(v == null ? "" : v).trim().replace(/^[=+\-@]+/, "").slice(0, max);
}
function num(v) { var n = Number(v); return v === "" || v == null || !isFinite(n) ? "" : n; }
function dateOrBlank(v) {
  if (!v) return "";
  var d = new Date(v);
  return isNaN(d.getTime()) ? "" : d;
}
function isoDate(v) {
  if (!v) return "";
  var d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? String(v) : Utilities.formatDate(d, TZ, "yyyy-MM-dd");
}
function fmtDateTime(d) { return Utilities.formatDate(d, TZ, "dd MMM yyyy, hh:mm a"); }
function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function table(rows) {
  return "<table cellpadding='6' style='border-collapse:collapse;font-size:15px'>" + rows.map(function (r) {
    return "<tr><td style='border:1px solid #ddd;background:#ecfdf5'><b>" + esc(r[0]) + "</b></td><td style='border:1px solid #ddd'>" + esc(r[1]) + "</td></tr>";
  }).join("") + "</table>";
}
