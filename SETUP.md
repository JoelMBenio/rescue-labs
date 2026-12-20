# Rescue Labs – setup guide

Everything is free: **GitHub Pages** hosts the app, and **Google Apps Script** (on the Rescue Labs Google account) is the backend. It keeps the records in a Google Sheet, stores photos in Google Drive and sends emails with Gmail.

| Part | Where it runs |
|---|---|
| Public app (`index.html`, `app.js`, `i18n.js`, `styles.css`) | GitHub Pages: https://joelmbenio.github.io/rescue-labs/ |
| Admin dashboard (`admin.html`, `admin.js`, `admin.css`) | https://joelmbenio.github.io/rescue-labs/admin.html (needs the Admin PIN) |
| Backend (`backend/Code.gs`) | Google Apps Script, signed in as **joelforrescuelabs@gmail.com** |
| Settings (`config.js`) | Backend URL, phone number, emails, Instagram |

## 1. Backend (Google Apps Script)

1. Sign in to Google as **joelforrescuelabs@gmail.com** and open https://script.google.com.
2. Open the existing **Rescue Labs** project, or click **New project** if there is none.
3. Delete everything in `Code.gs`, then paste the whole of `backend/Code.gs` from this repository. Press **Save**.
4. In the toolbar, choose the function **setup** and press **Run**. Allow the permissions it asks for (Sheets, Drive, Gmail).
   *If a screen says "Google hasn't verified this app": click **Advanced → Go to Rescue Labs (unsafe)**. It is your own script.*
5. Open **View → Logs** (or the Execution log). It shows:
   - the link to the **Rescue Labs Records** Google Sheet, with tabs Reports, Animals, Medical, Rescues, Volunteers and Segments,
   - the **Admin PIN**. Change it in **Project Settings → Script properties → ADMIN_PIN**. Use at least 6 characters.
   If you used the first version, its old tabs are kept and renamed, for example "Reports (old 2026-12-20)".
6. Deploy:
   - **First time:** **Deploy → New deployment → ⚙ → Web app**. Set *Execute as: **Me*** and *Who has access: **Anyone***, press **Deploy**, then copy the **Web app URL** (it ends in `/exec`).
   - **Updating:** **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The URL stays the same.

> **"Could not send" in the app?** It almost always means the deployment is not set to **Who has access: Anyone**, or a new version was not deployed after you pasted new code. Fix it in Manage deployments, and make sure `BACKEND_URL` in `config.js` is the `/exec` URL.

## 2. Settings (`config.js`)

- `BACKEND_URL`: the Web app URL from step 1.6.
- `APP_URL`: where the app lives. **RL Collar QR codes point here, so do not change it after printing tags.**
- `SHOW_DEV_NOTICE`: shows "student project, still in development" on the home page. Set it to `false` when the service is live.

## 3. Hosting (GitHub Pages)

Repository **Settings → Pages → Deploy from a branch → main / (root)**. The app updates about a minute after a change is merged into `main`.
When you change app files, increase `CACHE` in `sw.js` (for example `rescue-labs-v4`), so phones load the new version.

## 4. Using the admin dashboard

Open `admin.html` and log in with the Admin PIN. Ten wrong PINs lock the dashboard for 10 minutes.

- **Overview:** counts, plus a map of reports, the animals' last-seen places and survey areas.
- **Reports:** change the status (Pending → In Progress → Successfully Rescued / Unable to Rescue), assign a volunteer, write remarks, call or WhatsApp the reporter, **share the report to a volunteer on WhatsApp**, register the animal for an RL Collar, or record a rescue.
- **Animals & QR:** register animals and get Animal IDs (RLA-0001, …), edit details and photos, keep **medical history**, and **print RL Collar QR tags** (or download the QR as a PNG).
- **Rescues:** verified rescue records. **The public counter R = rescue records whose outcome is not "Unable to Rescue".** New reports never change the counter.
- **Volunteers:** registrations of volunteers, veterinary doctors and animal rescuers. Each one needs manual approval (New → Contacted → Approved, or Inactive). Only approved people can be assigned to reports.
- **Survey:** district segments on a map, with male/female dog, cat, other-animal and injured counts.

Everything is also in the Google Sheet, so the team can view or fix records there directly. Do not rename the column headers.

## 5. Privacy notes

- Photos are re-drawn on the phone before upload, so GPS/EXIF data inside the photo is removed.
- Photos in the Drive folder are shared as "anyone with the link can view", so the app can show them. Reporter names, phone numbers and emails are only visible in the admin dashboard and the Sheet.
- The public animal profile shows no reporter details.
- "Your Reports" works without login: the phone remembers the report numbers it sent.

## 6. Testing without Google (for developers)

```
node tests/mock-gas.js 8123
```
This runs `backend/Code.gs` against a fake in-memory Google environment and serves the app at http://localhost:8123/. Admin PIN: `1234`. Point `BACKEND_URL` at `http://localhost:8123/exec` while testing, or route it in your test browser.
