# Rescue Labs – setup guide

Everything is free: **GitHub Pages** hosts the app, and **Google Apps Script** (on the Rescue Labs Google account) is the backend. It keeps reports in one Google Sheet and volunteer registrations in another, stores photos in Google Drive and sends emails with Gmail.

| Part | Where it runs |
|---|---|
| Public app (`index.html`, `app.js`, `i18n.js`, `styles.css`) | GitHub Pages: https://joelmbenio.github.io/rescue-labs/ |
| Admin dashboard (`admin.html`, `admin.js`, `admin.css`) | https://joelmbenio.github.io/rescue-labs/admin.html (needs the Admin PIN) |
| Backend (`backend/Code.gs`) | Google Apps Script, signed in as **rescuelabs.help@gmail.com** (the sheets, photos and emails live in this account) |
| Settings (`config.js`) | Backend URL, Google sign-in Client ID, phone number, emails, Instagram |

## 1. Backend (Google Apps Script)

1. Sign in to Google as **rescuelabs.help@gmail.com** and open https://script.google.com.
2. Click **New project** and name it **Rescue Labs** (or open it if you already made one in this account).
3. Delete everything in `Code.gs`, then paste the whole of `backend/Code.gs` from this repository. Press **Save**.
4. In the toolbar, choose the function **setup** and press **Run**. Allow the permissions it asks for (Sheets, Drive, Gmail, and connecting to an external service, which checks Google sign-ins).
   *If a screen says "Google hasn't verified this app": click **Advanced → Go to Rescue Labs (unsafe)**. It is your own script.*
5. Open **View → Logs** (or the Execution log). It shows:
   - the link to **Rescue Labs - Reports** (tabs Reports, Rescues, Animals, Medical, Users, Segments),
   - the link to **Rescue Labs - Volunteers** (tab Volunteers), a separate file,
   - who gets the team emails (the account running the script, unless you set `TEAM_EMAIL` at the top of Code.gs),
   - the **Admin PIN**. Change it in **Project Settings → Script properties → ADMIN_PIN**. Use at least 6 characters.
   If you used the first version, its old tabs are kept and renamed, for example "Reports (old 2026-12-20)".
6. Deploy:
   - **First time:** **Deploy → New deployment → ⚙ → Web app**. Set *Execute as: **Me*** and *Who has access: **Anyone***, press **Deploy**, then copy the **Web app URL** (it ends in `/exec`).
   - **Updating:** **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The URL stays the same.

> **"Could not send" in the app?** It almost always means the deployment is not set to **Who has access: Anyone**, or a new version was not deployed after you pasted new code. Fix it in Manage deployments, and make sure `BACKEND_URL` in `config.js` is the `/exec` URL.

## 2. Settings (`config.js`)

- `BACKEND_URL`: the Web app URL from step 1.6. A new deployment in a new account has a new URL, so paste it here.
- `GOOGLE_CLIENT_ID`: from step 2a. Leave `""` and people type their name and email instead.
- `INSTAGRAM_URL`: leave `""` to hide the Instagram link.
- `APP_URL`: where the app lives. **RL Collar QR codes point here, so do not change it after printing tags.**
- `SHOW_DEV_NOTICE`: shows "student project, still in development" on the home page. Set it to `false` when the service is live.

### 2a. Google sign-in (Client ID)

People sign in with Google once. Google gives the app their name, email and photo. Google does not give phone number or date of birth, so the app asks for those once.

1. Signed in as **rescuelabs.help@gmail.com**, open https://console.cloud.google.com and create a project called **Rescue Labs**.
2. Open **Google Auth Platform** (search "OAuth consent screen" if you can't find it) and click **Get started**. App name: Rescue Labs. Support email: rescuelabs.help@gmail.com. Audience: **External**. Finish.
3. Under **Audience**, click **Publish app** so anyone can sign in, not only test users. The app asks only for name, email and photo, so Google does not need to review it.
4. Under **Clients**, click **Create client** → Application type **Web application** → Name: Rescue Labs app → **Authorized JavaScript origins**: `https://joelmbenio.github.io` → **Create**.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`):
   - paste it into `GOOGLE_CLIENT_ID` in `config.js`,
   - and in Apps Script add it under **Project Settings → Script properties** as `GOOGLE_CLIENT_ID`. The backend uses it to check that sign-ins really came from your app.

## 3. Hosting (GitHub Pages)

Repository **Settings → Pages → Deploy from a branch → main / (root)**. The app updates about a minute after a change is merged into `main`.
When you change app files, raise `VERSION` in `sw.js` and the same `?v=` number on the css/js links in the .html files. Phones then pick up the update by themselves (no clearing needed).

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
