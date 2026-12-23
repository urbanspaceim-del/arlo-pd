// Paste your Firebase details between the quotes (steps are in "Setup-steps.pdf").
// These values are public by design. They are not passwords.
window.PD_CONFIG = {
  firebase: {
    apiKey: "AIzaSyD65gAy2-hBGRidxyAAnqAEblRaPyvWA_s",
    authDomain: "arlo-pd.firebaseapp.com",
    projectId: "arlo-pd",
    storageBucket: "arlo-pd.firebasestorage.app",
    messagingSenderId: "524225807986",
    appId: "1:524225807986:web:055f2c75b0f7f978b964eb"
  },
  appCheckSiteKey: "6LeW_04uAAAAAAk7o2Judo1bJTaV1deKwGVhd0TR",          // reCAPTCHA Enterprise (Fraud Defense) site key (needed for the quiz marking)
  ai: true,                     // true = AI marks the quiz answers
  model: "gemini-3.5-flash-lite"
};
