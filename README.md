# Rescue Labs 🐾

**Voice for the Voiceless.** A student-led animal welfare initiative from Perambalur, Tamil Nadu.
Rescue Labs is a Progressive Web App (PWA) that connects the public, animal rescuers, veterinary doctors and volunteers, so that injured and sick street animals get help on time.

- **App:** https://joelmbenio.github.io/rescue-labs/
- **Instagram:** [@rescuelabs.help](https://www.instagram.com/rescuelabs.help/)

## Features
- One-time Google sign-in, live rescue counter, Report an Animal (with or without RL Collar), Emergency Call, Volunteer registration, Our Rescues, About Us. English and Tamil.
- Step-by-step report: photo, animal type, injury/condition, GPS location and address, contact details, then a thank-you email.
- **RL Collar:** a unique Animal ID with a QR tag. Scanning it opens the animal's profile and history, and anyone can report its current condition. (Identification only, not GPS tracking.)
- **Your Reports:** follow the status of reports sent from your phone.
- **Admin dashboard:** reports and status, animal register and medical history, QR tag printing, verified rescues, volunteers, and a district survey map.

Plain HTML/CSS/JS with no build step. The backend is Google Apps Script with Google Sheets, Drive and Gmail. See [SETUP.md](SETUP.md).

Libraries: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) and [Leaflet](https://leafletjs.com) (BSD-2). Map data © OpenStreetMap contributors.
