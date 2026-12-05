const e = import.meta.env || {}

export const firebaseConfig = {
  apiKey: e.VITE_FIREBASE_API_KEY || 'REMPLACER',
  authDomain: e.VITE_FIREBASE_AUTH_DOMAIN || 'REMPLACER',
  projectId: e.VITE_FIREBASE_PROJECT_ID || 'REMPLACER',
  storageBucket: e.VITE_FIREBASE_STORAGE_BUCKET || 'REMPLACER',
  messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID || 'REMPLACER',
  appId: e.VITE_FIREBASE_APP_ID || 'REMPLACER'
}
