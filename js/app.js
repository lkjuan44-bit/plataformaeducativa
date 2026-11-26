import { db } from "./firebase-config.js";
import {
  doc,
  getDoc,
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
let unsubscribers = []; // Para limpiar escuchas en tiempo real al cerrar sesión

// Función principal que arranca cuando auth.js detecta un usuario logueado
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

// --- 1. NAVEGACIÓN ENTRE PESTAÑAS ---
function setupNavigation() {
  const buttons = document.querySelectorAll(".tab-btn");
  buttons.forEach(btn => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-content").forEach(sec => sec.classList.add("hidden"));
      document.getElementById(`tab-${target}`).classList.remove("hidden");

      buttons.forEach(b => {
        b.classList.remove("border-indigo-500", "text-indigo-400");
        b.classList.add("border-transparent", "text-slate-400");
      });
      btn.classList.add("border-indigo-500", "text-indigo-400");
      btn.classList.remove("border-transparent", "text-slate-400");
    };
  });
}

// --- 2. CONFIGURACIÓN DEL SEMESTRE Y LÍNEA DE TIEMPO ---
function listenSemesterData() {
  const userDocRef = doc(db, "usuarios", currentUser.uid);
  const unsub = onSnapshot(userDocRef, (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    const { name, start, end } = data.semester || {};

    if (!start || !end) return;

    document.getElementById("sem-name").value = name || "";
    document.getElementById("sem-start").value = start;
    document.getElementById("sem-end").value = end;

    const startDate = new Date(start + "T00:00:00");
    const endDate = new Date(end + "T23:59:59");
    const today = new Date();

    const total = endDate - startDate;
    const elapsed = today - startDate;
    let percent = Math.round((elapsed / total) * 100);
    percent = Math.max(0, Math.min(100, percent));

    const labelText = name ? `Semestre ${name} (${start} → ${end})` : `${start} → ${end}`;
    document.getElementById("semester-dates-label").textContent = labelText;
    document.getElementById("semester-percent").textContent = `${percent}% completado`;
    document.getElementById("semester-progress-bar").style.width = `${percent}%`;
  });
  unsubscribers.push(unsub);
}

// --- 3. AGENDA DE RECORDATORIOS Y TAREAS ---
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

      // Calcular alerta de urgencia (menos de 48 horas)
      const due = new Date(task.date + "T23:59:59");
      const diffHours = (due - new Date()) / (1000 * 60 * 60);
      const urgentBadge = (!task.done && diffHours > 0 && diffHours <= 48)
        ? `<span class="text-[10px] bg-rose-600 text-white px-2 py-0.5 rounded-full font-semibold animate-pulse">¡Pronto!</span>`
        : "";

      const badgeColor = task.priority === "alta" ? "bg-rose-500/20 text-rose-300" :
                         task.priority === "media" ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300";

      const item = document.createElement("div");
      item.className = `flex items-center justify-between bg-slate-950/90 p-3.5 rounded-xl border border-slate-800 ${task.done ? "opacity-50" : ""}`;
      item.innerHTML = `
        <div class="flex items-center gap-3">
          <input type="checkbox" ${task.done ? "checked" : ""} class="w-4 h-4 accent-indigo-500 cursor-pointer">
          <div>
            <div class="flex items-center gap-2">
              <p class="font-medium text-sm ${task.done ? "line-through text-slate-400" : "text-white"}">${task.title}</p>
              ${urgentBadge}
            </div>
            <p class="text-xs text-slate-400">${task.subject} • Entrega: ${task.date}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs px-2.5 py-0.5 rounded-full ${badgeColor}">${task.priority}</span>
          <button class="delete-btn text-slate-500 hover:text-rose-400 text-sm px-1" title="Eliminar">✕</button>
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

// --- 4. MATERIAS, CORTES Y PROMEDIO PONDERADO ---
function listenSubjects() {
  const subjectsRef = collection(db, "usuarios", currentUser.uid, "materias");

  const unsub = onSnapshot(subjectsRef, (snapshot) => {
    const container = document.getElementById("subjects-container");
    container.innerHTML = "";

    let totalWeightedSum = 0;
    let totalCredits = 0;

    if (snapshot.empty) {
      container.innerHTML = `<p class="text-sm text-slate-500 col-span-full text-center py-8">Haz clic en "+ Nueva Materia" para comenzar a registrar tus notas.</p>`;
    }

    snapshot.forEach((docSnap) => {
      const sub = docSnap.data();
      const id = docSnap.id;
      const grades = sub.grades || [];

      let accumulatedScore = 0;
      let evaluatedWeight = 0;

      grades.forEach(g => {
        accumulatedScore += g.score * (g.weight / 100);
        evaluatedWeight += g.weight;
      });

      totalWeightedSum += accumulatedScore * sub.credits;
      totalCredits += sub.credits;

      // Cálculo de nota necesaria en el porcentaje restante para aprobar con 3.0
      const remainingWeight = 100 - evaluatedWeight;
      let targetHint = "";
      if (remainingWeight > 0 && accumulatedScore < 3.0) {
        const needed = ((3.0 - accumulatedScore) / (remainingWeight / 100)).toFixed(2);
        targetHint = `<p class="text-[11px] text-amber-300/90 bg-amber-500/10 px-2.5 py-1 rounded-lg">Necesitas <strong>${needed}</strong> en el ${remainingWeight}% restante para aprobar con 3.0</p>`;
      } else if (accumulatedScore >= 3.0) {
        targetHint = `<p class="text-[11px] text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-lg">¡Materia aprobada en acumulado!</p>`;
      }

      const gradesHtml = grades.map((g, idx) => `
        <div class="flex justify-between items-center text-xs py-1.5 border-b border-slate-800">
          <span class="text-slate-300">${g.label} <span class="text-slate-500">(${g.weight}%)</span></span>
          <div class="flex items-center gap-3">
            <span class="font-semibold text-white">${g.score.toFixed(2)}</span>
            <button data-idx="${idx}" class="del-grade-btn text-slate-600 hover:text-rose-400">✕</button>
          </div>
        </div>
      `).join("");

      const card = document.createElement("div");
      card.className = "bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-3 flex flex-col justify-between";
      card.innerHTML = `
        <div class="space-y-3">
          <div class="flex justify-between items-start">
            <div>
              <h3 class="font-bold text-white text-base">${sub.name}</h3>
              <p class="text-xs text-slate-400">${sub.credits} créditos • Evaluado: ${evaluatedWeight}%</p>
            </div>
            <div class="flex items-center gap-3">
              <span class="text-xl font-bold ${accumulatedScore >= 3.0 ? "text-emerald-400" : "text-indigo-400"}">${accumulatedScore.toFixed(2)}</span>
              <button class="del-sub-btn text-slate-600 hover:text-rose-400 text-xs" title="Eliminar materia">🗑️</button>
            </div>
          </div>
          ${targetHint}
          <div class="space-y-1">${gradesHtml || '<p class="text-xs text-slate-500 py-2">Sin cortes registrados</p>'}</div>
        </div>
        <button class="add-grade-btn w-full bg-slate-800 hover:bg-slate-700 text-xs py-2 rounded-xl font-medium transition">+ Registrar Corte / Nota</button>
      `;

      // Agregar corte
      card.querySelector(".add-grade-btn").onclick = async () => {
        const label = prompt("Nombre de la evaluación (ej. Primer Corte, Parcial, Taller):");
        if (!label) return;
        const score = parseFloat(prompt("Nota obtenida (0.0 a 5.0):"));
        const weight = parseFloat(prompt("Porcentaje de esta nota (ej. 30 para 30%):"));
        if (isNaN(score) || isNaN(weight) || weight <= 0) return alert("Valores inválidos.");

        const updatedGrades = [...grades, { label: label.trim(), score, weight }];
        await updateDoc(doc(db, "usuarios", currentUser.uid, "materias", id), { grades: updatedGrades });
      };

      // Eliminar una nota específica
      card.querySelectorAll(".del-grade-btn").forEach(btn => {
        btn.onclick = async () => {
          const index = parseInt(btn.dataset.idx);
          const updatedGrades = grades.filter((_, i) => i !== index);
          await updateDoc(doc(db, "usuarios", currentUser.uid, "materias", id), { grades: updatedGrades });
        };
      });

      // Eliminar materia completa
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
      tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-slate-500 text-xs">No has agregado bloques a tu horario semanal.</td></tr>`;
      return;
    }

    const hours = [...new Set(blocks.map(b => b.hour))].sort();
    const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

    hours.forEach(hour => {
      const tr = document.createElement("tr");
      let rowHtml = `<td class="p-3 font-medium text-indigo-300 whitespace-nowrap">${hour}</td>`;

      days.forEach(day => {
        const match = blocks.find(b => b.hour === hour && b.day.toLowerCase() === day.toLowerCase());
        if (match) {
          rowHtml += `
            <td class="p-2">
              <div class="bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 px-2.5 py-1.5 rounded-lg text-xs flex justify-between items-center gap-2">
                <span>${match.subject}</span>
                <button data-id="${match.id}" class="del-sched-btn text-indigo-400 hover:text-rose-400">✕</button>
              </div>
            </td>`;
        } else {
          rowHtml += `<td class="p-3 text-slate-600">-</td>`;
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

// --- 6. EVENTOS DE FORMULARIOS Y MODALES ---
function setupModalsAndForms() {
  // Modal Semestre
  const modal = document.getElementById("semester-modal");
  document.getElementById("btn-open-semester").onclick = () => modal.classList.replace("hidden", "flex");
  document.getElementById("btn-close-semester").onclick = () => modal.classList.replace("flex", "hidden");

  document.getElementById("btn-save-semester").onclick = async () => {
    const name = document.getElementById("sem-name").value.trim();
    const start = document.getElementById("sem-start").value;
    const end = document.getElementById("sem-end").value;
    if (!start || !end) return alert("Selecciona ambas fechas.");

    await setDoc(doc(db, "usuarios", currentUser.uid), {
      semester: { name, start, end }
    }, { merge: true });

    modal.classList.replace("flex", "hidden");
  };

  // Formulario Nueva Tarea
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

  // Botón Nueva Materia
  document.getElementById("btn-add-subject").onclick = async () => {
    const name = prompt("Nombre de la materia:");
    if (!name) return;
    const credits = parseInt(prompt("Número de créditos:", "3")) || 3;

    await addDoc(collection(db, "usuarios", currentUser.uid, "materias"), {
      name: name.trim(),
      credits,
      grades: []
    });
  };

  // Botón Nuevo Bloque Horario
  document.getElementById("btn-add-schedule").onclick = async () => {
    const hour = prompt("Franja horaria (ej. 07:00 - 09:00):");
    const day = prompt("Día (Lunes, Martes, Miércoles, Jueves, Viernes, Sábado):");
    const subject = prompt("Materia y Salón (ej. Cálculo II - Bloque B 204):");
    if (!hour || !day || !subject) return;

    await addDoc(collection(db, "usuarios", currentUser.uid, "horario"), {
      hour: hour.trim(),
      day: day.trim(),
      subject: subject.trim()
    });
  };
}