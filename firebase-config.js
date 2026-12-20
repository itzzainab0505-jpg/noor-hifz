// Optional Firebase Web Config for real Google Sign-In, Cloud Firestore sync, and Admin Dashboard.
// Paste your project's config from Firebase Console -> Project Settings -> Your Apps (Web),
// OR configure it directly inside the app via the "Sign in with Google" button in the sidebar.
window.NOOR_HIFZ_FIREBASE_CONFIG = null;

// Add your verified Google account email(s) below to unlock the Admin Dashboard UI.
// IMPORTANT: Always enforce the exact same admin email in firestore.rules (server-side!).
window.NOOR_HIFZ_ADMIN_EMAILS = [];

/* Example:
window.NOOR_HIFZ_FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:xxxxxxxx"
};
window.NOOR_HIFZ_ADMIN_EMAILS = ["your-email@gmail.com"];
*/
