import { auth, googleProvider } from "./firebase-config.js";
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initAppForUser } from "./app.js";

const authScreen = document.getElementById("auth-screen");
const appScreen = document.getElementById("app-screen");
const authError = document.getElementById("auth-error");

function showError(msg) {
  authError.textContent = msg;
  authError.classList.remove("hidden");
}

// Login con Google
document.getElementById("btn-google-login").addEventListener("click", async () => {
  try {
    authError.classList.add("hidden");
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    showError("Error al iniciar con Google: " + error.message);
  }
});

// Login o Registro con Correo y Contraseña
document.getElementById("email-auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.classList.add("hidden");
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  const action = e.submitter.dataset.action;

  try {
    if (action === "register") {
      await createUserWithEmailAndPassword(auth, email, password);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    showError("Verifica tus datos: " + error.message);
  }
});

// Cerrar Sesión
document.getElementById("btn-logout").addEventListener("click", () => signOut(auth));

// Observador de estado de sesión
onAuthStateChanged(auth, (user) => {
  if (user) {
    authScreen.classList.add("hidden");
    appScreen.classList.remove("hidden");
    document.getElementById("user-display-name").textContent = user.displayName || user.email;
    initAppForUser(user);
  } else {
    appScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
  }
});