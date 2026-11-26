// Importar las funciones necesarias desde el SDK modular de Firebase (v10)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// REEMPLAZA ESTO CON TUS PROPIAS CREDENCIALES DE FIREBASE
const firebaseConfig = {
  apiKey: "AIzaSyCj15hm0r22SLNCW6QWBwITXk15kbdOtdE",
  authDomain: "unitrack-app-c665a.firebaseapp.com",
  projectId: "unitrack-app-c665a",
  storageBucket: "unitrack-app-c665a.firebasestorage.app",
  messagingSenderId: "293333847005",
  appId: "1:293333847005:web:30cccb2bc361dd36298434"
};

// Inicializar Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);