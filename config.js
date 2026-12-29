// ============================================================
//  Rescue Labs - settings
//  This is the ONLY file you normally need to change.
// ============================================================
window.RESCUE_LABS_CONFIG = {
  // Your Google Apps Script "Web app URL" (see SETUP.md, step 2).
  // It looks like: https://script.google.com/macros/s/XXXXXXXX/exec
  BACKEND_URL: "https://script.google.com/macros/s/AKfycbzv9IwAe8UVm94KkTtfa7KqQcsnyjXLaAmtx4izcyvmFIPzbTHM9G-Ej_y5nF47t-8AUQ/exec",

  // Where the app lives. RL Collar QR codes point here.
  APP_URL: "https://joelmbenio.github.io/rescue-labs/",

  // Number dialled by the "Emergency Call" button.
  EMERGENCY_PHONE: "+919944359249",
  EMERGENCY_PHONE_DISPLAY: "9944359249",

  // Public contact email shown in the app.
  PUBLIC_EMAIL: "rescuelabs.help@gmail.com",

  // Google sign-in "Client ID" (see SETUP.md, step 2a). It looks like 1234-abcd.apps.googleusercontent.com
  // Leave "" and people type their name and email instead of signing in with Google.
  GOOGLE_CLIENT_ID: "231314399002-csif0lq80am8r8jj9eu5vhlnbpksc88g.apps.googleusercontent.com",

  // Official Instagram page. Leave "" to hide the Instagram link (the account is switched off for now).
  INSTAGRAM_URL: "",
  INSTAGRAM_HANDLE: "@rescuelabs.help",

  // Area the team mainly serves.
  AREA: "Perambalur",

  // Shows a small "student project, still in development" note on the home page.
  // Set to false when Rescue Labs becomes an active rescue service.
  SHOW_DEV_NOTICE: true
};
