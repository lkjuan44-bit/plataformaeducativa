import { db } from "./firebase-config.js";
import {
  doc,
  setDoc,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let currentUser = null;
let unsubscribers = [];
let cachedSubjects = [];
let notifiedTaskIds = new Set();

const COLOR_MAP = {
  indigo: { border: "border-indigo-500/40", bg: "bg-indigo-500/15", text: "text-indigo-700 dark:text-indigo-300", dot: "bg-indigo-500" },
  emerald: { border: "border-emerald-500/40", bg: "bg-emerald-500/15", text: "text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
  sky: { border: "border-sky-500/40", bg: "bg-sky-500/15", text: "text-sky-700 dark:text-sky-300", dot: "bg-sky-500" },
  amber: { border: "border-amber-500/40", bg: "bg-amber-500/15", text: "text-amber-700 dark:text-amber-300", dot: "bg-amber-500" },
  rose: { border: "border-rose-500/40", bg: "bg-rose-500/15", text: "text-rose-700 dark:text-rose-300", dot: "bg-rose-500" },
  purple: { border: "border-purple-500/40", bg: "bg-purple-500/15", text: "text-purple-700 dark:text-purple-300", dot: "bg-purple-500" }
};

// --- INICIALIZACIÓN GLOBAL (TEMA Y PWA) ---
initTheme();
initPWA();

function initTheme() {
  const saved = localStorage.getItem("unitrack_theme") || "dark";
  document.documentElement.classList.toggle("dark", saved === "dark");
  const btn = document.getElementById("btn-theme-toggle");
  if (btn) {
    btn.textContent = saved === "dark" ? "☀️" : "🌙";
    btn.onclick = () => {
      const isDark = document.documentElement.classList.toggle("dark");
      localStorage.setItem("unitrack_theme", isDark ? "dark" : "light");
      btn.textContent = isDark ? "☀️" : "🌙";
    };
  }
}

function initPWA() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  let deferredPrompt;
  const installBtn = document.getElementById("btn-install-pwa");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn) installBtn.classList.remove("hidden");
  });
  if (installBtn) {
    installBtn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.classList.add("hidden");
    };
  }
}

export function initAppForUser(user) {
  currentUser = user;
  clearListeners();
  setupNavigation();
  setupModalsAndForms();
  listenSemesterData();
  listenTasks();
  listenSubjects();
  listenSchedule();
}

function clearListeners() {
  unsubscribers.forEach(unsub => unsub());
  unsubscribers = [];
}

// --- 1. NAVEGACIÓN ---
function setupNavigation() {
  const buttons = document.querySelectorAll(".tab-btn");
  buttons.forEach(btn => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-content").forEach(sec => sec.classList.add("hidden"));
      document.getElementById(`tab-${target}`).classList.remove("hidden");

      buttons.forEach(b => {
        b.classList.remove("border-indigo-600", "dark:border-indigo-500", "text-indigo-600", "dark:text-indigo-400");
        b.classList.add("border-transparent", "text-slate-500", "dark:text-slate-400");
      });
      btn.classList.add("border-indigo-600", "dark:border-indigo-500", "text-indigo-600", "dark:text-indigo-400");
      btn.classList.remove("border-transparent", "text-slate-500", "dark:text-slate-400");
    };
  });
}

// --- 2. SEMESTRE ---
function listenSemesterData() {
  const userDocRef = doc(db, "usuarios", currentUser.uid);
  const unsub = onSnapshot(userDocRef, (snap) => {
    if (!snap.exists()) return;
    const { name, start, end } = snap.data().semester || {};
    if (!start || !end) return;

    document.getElementById("sem-name").value = name || "";
    document.getElementById("sem-start").value = start;
    document.getElementById("sem-end").value = end;

    const startDate = new Date(start + "T00:00:00");
    const endDate = new Date(end + "T23:59:59");
    const today = new Date();

    let percent = Math.round(((today - startDate) / (endDate - startDate)) * 100);
    percent = Math.max(0, Math.min(100, percent));

    document.getElementById("semester-dates-label").textContent = name ? `Semestre ${name} (${start} → ${end})` : `${start} → ${end}`;
    document.getElementById("semester-percent").textContent = `${percent}% completado`;
    document.getElementById("semester-progress-bar").style.width = `${percent}%`;
  });
  unsubscribers.push(unsub);
}

// --- 3. RECORDATORIOS Y NOTIFICACIONES ---
function listenTasks() {
  const tasksRef = collection(db, "usuarios", currentUser.uid, "recordatorios");
  const q = query(tasksRef, orderBy("date", "asc"));

  const unsub = onSnapshot(q, (snapshot) => {
    const list = document.getElementById("tasks-list");
    list.innerHTML = "";
    let pendingCount = 0;

    if (snapshot.empty) {
      list.innerHTML = `<p class="text-sm text-slate-500 text-center py-6">No tienes actividades registradas aún.</p>`;
    }

    snapshot.forEach((docSnap) => {
      const task = docSnap.data();
      const id = docSnap.id;
      if (!task.done) pendingCount++;

      const due = new Date(task.date + "T23:59:59");
      const diffHours = (due - new Date()) / (1000 * 60 * 60);
      const isUrgent = !task.done && diffHours > 0 && diffHours <= 48;

      if (isUrgent && !notifiedTaskIds.has(id) && "Notification" in window && Notification.permission === "granted") {
        notifiedTaskIds.add(id);
        new Notification(`Entrega próxima: ${task.title}`, {
          body: `${task.subject} • Vence el ${task.date}`,
          icon: "./icon.svg"
        });
      }

      const urgentBadge = isUrgent
        ? `<span class="text-[10px] bg-rose-600 text-white px-2 py-0.5 rounded-full font-semibold animate-pulse">¡Menos de 48h!</span>`
        : "";

      const badgeColor = task.priority === "alta" ? "bg-rose-500/15 text-rose-600 dark:text-rose-300" :
                         task.priority === "media" ? "bg-amber-500/15 text-amber-600 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300";

      const item = document.createElement("div");
      item.className = `flex items-center justify-between bg-slate-50 dark:bg-slate-950/90 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 ${task.done ? "opacity-50" : ""}`;
      item.innerHTML = `
        <div class="flex items-center gap-3">
          <input type="checkbox" ${task.done ? "checked" : ""} class="w-4 h-4 accent-indigo-600 cursor-pointer">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <p class="font-medium text-sm ${task.done ? "line-through text-slate-400" : ""}">${task.title}</p>
              ${urgentBadge}
            </div>
            <p class="text-xs text-slate-500 dark:text-slate-400">${task.subject} • Entrega: ${task.date}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs px-2.5 py-0.5 rounded-full ${badgeColor}">${task.priority}</span>
          <button class="delete-btn text-slate-400 hover:text-rose-500 text-sm px-1" title="Eliminar">✕</button>
        </div>
      `;

      item.querySelector("input[type='checkbox']").onchange = async () => {
        await updateDoc(doc(db, "usuarios", currentUser.uid, "recordatorios", id), { done: !task.done });
      };
      item.querySelector(".delete-btn").onclick = async () => {
        await deleteDoc(doc(db, "usuarios", currentUser.uid, "recordatorios", id));
      };

      list.appendChild(item);
    });

    document.getElementById("tasks-counter").textContent = `${pendingCount} pendientes`;
  });
  unsubscribers.push(unsub);
}

// --- 4. MATERIAS Y NOTAS ---
function listenSubjects() {
  const subjectsRef = collection(db, "usuarios", currentUser.uid, "materias");

  const unsub = onSnapshot(subjectsRef, (snapshot) => {
    const container = document.getElementById("subjects-container");
    const datalist = document.getElementById("subjects-datalist");
    container.innerHTML = "";
    datalist.innerHTML = "";
    cachedSubjects = [];

    let totalWeightedSum = 0;
    let totalCredits = 0;

    if (snapshot.empty) {
      container.innerHTML = `<p class="text-sm text-slate-500 col-span-full text-center py-8">Haz clic en "+ Nueva Materia" para comenzar a registrar tus notas.</p>`;
    }

    snapshot.forEach((docSnap) => {
      const sub = docSnap.data();
      const id = docSnap.id;
      cachedSubjects.push({ id, ...sub });

      const opt = document.createElement("option");
      opt.value = sub.name;
      datalist.appendChild(opt);

      const grades = sub.grades || [];
      const palette = COLOR_MAP[sub.color] || COLOR_MAP.indigo;

      let accumulatedScore = 0;
      let evaluatedWeight = 0;
      grades.forEach(g => {
        accumulatedScore += g.score * (g.weight / 100);
        evaluatedWeight += g.weight;
      });

      totalWeightedSum += accumulatedScore * sub.credits;
      totalCredits += sub.credits;

      const remainingWeight = 100 - evaluatedWeight;
      let targetHint = "";
      if (remainingWeight > 0 && accumulatedScore < 3.0) {
        const needed = ((3.0 - accumulatedScore) / (remainingWeight / 100)).toFixed(2);
        targetHint = `<p class="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 px-2.5 py-1 rounded-lg">Necesitas <strong>${needed}</strong> en el ${remainingWeight}% restante para aprobar con 3.0</p>`;
      } else if (accumulatedScore >= 3.0) {
        targetHint = `<p class="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-lg">¡Materia aprobada en acumulado!</p>`;
      }

      const gradesHtml = grades.map((g, idx) => `
        <div class="flex justify-between items-center text-xs py-1.5 border-b border-slate-200 dark:border-slate-800">
          <span class="text-slate-600 dark:text-slate-300">${g.label} <span class="text-slate-400">(${g.weight}%)</span></span>
          <div class="flex items-center gap-3">
            <span class="font-semibold">${g.score.toFixed(2)}</span>
            <button data-idx="${idx}" class="del-grade-btn text-slate-400 hover:text-rose-500">✕</button>
          </div>
        </div>
      `).join("");

      const card = document.createElement("div");
      card.className = `bg-white dark:bg-slate-900 p-5 rounded-2xl border ${palette.border} space-y-3 flex flex-col justify-between shadow-sm`;
      card.innerHTML = `
        <div class="space-y-3">
          <div class="flex justify-between items-start">
            <div class="flex items-center gap-2.5">
              <span class="w-3 h-3 rounded-full ${palette.dot}"></span>
              <div>
                <h3 class="font-bold text-base">${sub.name}</h3>
                <p class="text-xs text-slate-500 dark:text-slate-400">${sub.credits} créditos • Evaluado: ${evaluatedWeight}%</p>
              </div>
            </div>
            <div class="flex items-center gap-3">
              <span class="text-xl font-bold ${accumulatedScore >= 3.0 ? "text-emerald-600 dark:text-emerald-400" : "text-indigo-600 dark:text-indigo-400"}">${accumulatedScore.toFixed(2)}</span>
              <button class="del-sub-btn text-slate-400 hover:text-rose-500 text-xs" title="Eliminar materia">🗑️</button>
            </div>
          </div>
          ${targetHint}
          <div class="space-y-1">${gradesHtml || '<p class="text-xs text-slate-400 py-2">Sin cortes registrados</p>'}</div>
        </div>
        <button class="add-grade-btn w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs py-2 rounded-xl font-medium transition">+ Registrar Corte / Nota</button>
      `;

      card.querySelector(".add-grade-btn").onclick = () => {
        document.getElementById("grade-subject-id").value = id;
        document.getElementById("grade-form").reset();
        openModal("grade-modal");
      };

      card.querySelectorAll(".del-grade-btn").forEach(btn => {
        btn.onclick = async () => {
          const index = parseInt(btn.dataset.idx);
          const updatedGrades = grades.filter((_, i) => i !== index);
          await updateDoc(doc(db, "usuarios", currentUser.uid, "materias", id), { grades: updatedGrades });
        };
      });

      card.querySelector(".del-sub-btn").onclick = async () => {
        if (confirm(`¿Eliminar la materia "${sub.name}"?`)) {
          await deleteDoc(doc(db, "usuarios", currentUser.uid, "materias", id));
        }
      };

      container.appendChild(card);
    });

    document.getElementById("total-subjects").textContent = snapshot.size;
    document.getElementById("overall-gpa").textContent = totalCredits > 0
      ? (totalWeightedSum / totalCredits).toFixed(2)
      : "0.00";
  });
  unsubscribers.push(unsub);
}

// --- 5. HORARIO SEMANAL ---
function listenSchedule() {
  const schedRef = collection(db, "usuarios", currentUser.uid, "horario");

  const unsub = onSnapshot(schedRef, (snapshot) => {
    const tbody = document.getElementById("schedule-body");
    tbody.innerHTML = "";

    const blocks = [];
    snapshot.forEach(d => blocks.push({ id: d.id, ...d.data() }));

    if (blocks.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-slate-400 text-xs">No has agregado bloques a tu horario semanal.</td></tr>`;
      return;
    }

    const hours = [...new Set(blocks.map(b => b.hour))].sort();
    const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

    hours.forEach(hour => {
      const tr = document.createElement("tr");
      let rowHtml = `<td class="p-3 font-medium text-indigo-600 dark:text-indigo-300 whitespace-nowrap">${hour}</td>`;

      days.forEach(day => {
        const match = blocks.find(b => b.hour === hour && b.day.toLowerCase() === day.toLowerCase());
        if (match) {
          const palette = COLOR_MAP[match.color] || COLOR_MAP.indigo;
          const roomLabel = match.room ? `<span class="block text-[10px] opacity-80">${match.room}</span>` : "";
          rowHtml += `
            <td class="p-2">
              <div class="${palette.bg} border ${palette.border} ${palette.text} px-2.5 py-1.5 rounded-lg text-xs flex justify-between items-start gap-2">
                <div>
                  <span class="font-semibold">${match.subject}</span>
                  ${roomLabel}
                </div>
                <button data-id="${match.id}" class="del-sched-btn opacity-60 hover:opacity-100 hover:text-rose-500">✕</button>
              </div>
            </td>`;
        } else {
          rowHtml += `<td class="p-3 text-slate-400 dark:text-slate-700">-</td>`;
        }
      });

      tr.innerHTML = rowHtml;
      tr.querySelectorAll(".del-sched-btn").forEach(btn => {
        btn.onclick = async () => {
          await deleteDoc(doc(db, "usuarios", currentUser.uid, "horario", btn.dataset.id));
        };
      });
      tbody.appendChild(tr);
    });
  });
  unsubscribers.push(unsub);
}

// --- 6. MANEJO DE MODALES Y FORMULARIOS ---
function openModal(id) {
  document.getElementById(id).classList.replace("hidden", "flex");
}
function closeModal(id) {
  document.getElementById(id).classList.replace("flex", "hidden");
}

function setupModalsAndForms() {
  document.querySelectorAll("[data-close]").forEach(btn => {
    btn.onclick = () => closeModal(btn.dataset.close);
  });

  // Permiso de notificaciones del navegador / Zorin OS
  document.getElementById("btn-notify-perm").onclick = async () => {
    if (!("Notification" in window)) return alert("Tu navegador no soporta notificaciones.");
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      new Notification("Notificaciones activadas", { body: "UniTrack te avisará cuando tengas entregas próximas.", icon: "./icon.svg" });
    }
  };

  // Semestre
  document.getElementById("btn-open-semester").onclick = () => openModal("semester-modal");
  document.getElementById("btn-save-semester").onclick = async () => {
    const name = document.getElementById("sem-name").value.trim();
    const start = document.getElementById("sem-start").value;
    const end = document.getElementById("sem-end").value;
    if (!start || !end) return alert("Selecciona ambas fechas.");

    await setDoc(doc(db, "usuarios", currentUser.uid), { semester: { name, start, end } }, { merge: true });
    closeModal("semester-modal");
  };

  // Nueva Tarea
  document.getElementById("task-form").onsubmit = async (e) => {
    e.preventDefault();
    await addDoc(collection(db, "usuarios", currentUser.uid, "recordatorios"), {
      title: document.getElementById("task-title").value.trim(),
      subject: document.getElementById("task-subject").value.trim(),
      date: document.getElementById("task-date").value,
      priority: document.getElementById("task-priority").value,
      done: false
    });
    e.target.reset();
  };

  // Nueva Materia
  document.getElementById("btn-open-subject-modal").onclick = () => {
    document.getElementById("subject-form").reset();
    openModal("subject-modal");
  };
  document.getElementById("subject-form").onsubmit = async (e) => {
    e.preventDefault();
    await addDoc(collection(db, "usuarios", currentUser.uid, "materias"), {
      name: document.getElementById("sub-name").value.trim(),
      credits: parseInt(document.getElementById("sub-credits").value) || 3,
      color: document.getElementById("sub-color").value,
      grades: []
    });
    closeModal("subject-modal");
  };

  // Nueva Nota en Materia
  document.getElementById("grade-form").onsubmit = async (e) => {
    e.preventDefault();
    const subId = document.getElementById("grade-subject-id").value;
    const label = document.getElementById("grade-label").value.trim();
    const score = parseFloat(document.getElementById("grade-score").value);
    const weight = parseFloat(document.getElementById("grade-weight").value);

    const subject = cachedSubjects.find(s => s.id === subId);
    if (!subject) return;

    const updatedGrades = [...(subject.grades || []), { label, score, weight }];
    await updateDoc(doc(db, "usuarios", currentUser.uid, "materias", subId), { grades: updatedGrades });
    closeModal("grade-modal");
  };

  // Nuevo Bloque Horario
  document.getElementById("btn-open-schedule-modal").onclick = () => {
    document.getElementById("schedule-form").reset();
    openModal("schedule-modal");
  };
  document.getElementById("schedule-form").onsubmit = async (e) => {
    e.preventDefault();
    const start = document.getElementById("sched-start").value;
    const end = document.getElementById("sched-end").value;
    await addDoc(collection(db, "usuarios", currentUser.uid, "horario"), {
      day: document.getElementById("sched-day").value,
      hour: `${start} - ${end}`,
      subject: document.getElementById("sched-subject").value.trim(),
      room: document.getElementById("sched-room").value.trim(),
      color: document.getElementById("sched-color").value
    });
    closeModal("schedule-modal");
  };
}