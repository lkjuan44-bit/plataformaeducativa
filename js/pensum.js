import { db } from "./firebase-config.js";
import {
  doc,
  setDoc,
  onSnapshot,
  collection,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Configurar worker de PDF.js
const pdfjsLib = window["pdfjs-dist/build/pdf"];
pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

let userUid = null;
let pensumList = []; // [{ id, code, name, credits, status: 'pendiente' | 'cursando' | 'aprobada' }]
let unsubPensum = null;

export function initPensumModule(uid) {
  userUid = uid;
  if (unsubPensum) unsubPensum();

  setupPensumEvents();

  const pensumDocRef = doc(db, "usuarios", userUid, "config", "pensum");
  unsubPensum = onSnapshot(pensumDocRef, (snap) => {
    pensumList = snap.exists() ? (snap.data().items || []) : [];
    renderPensum();
  });
}

async function savePensumList() {
  if (!userUid) return;
  await setDoc(doc(db, "usuarios", userUid, "config", "pensum"), { items: pensumList });
}

// Extraer texto del PDF y detectar materias + créditos
async function parsePensumPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = "";

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // Reconstruir líneas aproximadas usando coordenada Y
    let lastY = null;
    let pageLines = [];
    let currentLine = [];

    content.items.forEach(item => {
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 6) {
        pageLines.push(currentLine.join(" "));
        currentLine = [];
      }
      currentLine.push(item.str.trim());
      lastY = y;
    });
    if (currentLine.length) pageLines.push(currentLine.join(" "));
    fullText += pageLines.join("\n") + "\n";
  }

  return extractSubjectsFromText(fullText);
}

function extractSubjectsFromText(text) {
  const lines = text.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const detected = [];
  const seenNames = new Set();

  // Palabras comunes de encabezados de PDF que no son materias
  const ignoreWords = /^(semestre|nivel|créditos|creditos|código|codigo|asignatura|materia|total|pensum|plan de estudios|facultad|programa|requisitos|prerrequisito|ht|hp|th)$/i;

  lines.forEach(line => {
    if (line.length < 5 || line.length > 95) return;
    if (ignoreWords.test(line)) return;

    // Buscar patrones típicos: [Código opcional] Nombre de Materia [Créditos 1-6]
    // Ejemplo: "MAT101 CÁLCULO DIFERENCIAL 4" o "PROGRAMACIÓN I 3"
    const match = line.match(/^(?:([A-Z]{2,5}[- ]?\d{2,5})\s+)?([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚáéíóúÑñ0-9\s:().,-]{3,65}?)(?:\s+(\d{1,2}))?$/);
    if (match) {
      const code = (match[1] || "").trim();
      let name = (match[2] || "").trim();
      const credits = match[3] && parseInt(match[3]) >= 1 && parseInt(match[3]) <= 10 ? parseInt(match[3]) : 3;

      // Limpiar números sueltos al final y filtrar líneas puramente numéricas
      name = name.replace(/\s+\d+$/, "").trim();
      if (name.length < 4 || /^\d+$/.test(name) || ignoreWords.test(name)) return;

      const key = name.toLowerCase();
      if (!seenNames.has(key)) {
        seenNames.add(key);
        detected.push({
          id: "sub_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          code,
          name,
          credits,
          status: "pendiente"
        });
      }
    }
  });

  return detected;
}

function renderPensum() {
  const pendingContainer = document.getElementById("pensum-pending-list");
  const approvedContainer = document.getElementById("pensum-approved-list");
  const statsLabel = document.getElementById("pensum-career-progress");
  const statsBar = document.getElementById("pensum-career-bar");

  if (!pendingContainer) return;

  pendingContainer.innerHTML = "";
  approvedContainer.innerHTML = "";

  const total = pensumList.length;
  const approvedCount = pensumList.filter(s => s.status === "aprobada").length;
  const percent = total > 0 ? Math.round((approvedCount / total) * 100) : 0;

  statsLabel.textContent = `${approvedCount} de ${total} materias aprobadas (${percent}% de la carrera)`;
  statsBar.style.width = `${percent}%`;

  if (total === 0) {
    pendingContainer.innerHTML = `<p class="text-sm text-slate-400 text-center py-8 col-span-full">Sube el PDF de tu pensum arriba para detectar tus materias automáticamente.</p>`;
    return;
  }

  pensumList.forEach((item) => {
    if (item.status === "aprobada") {
      const tag = document.createElement("div");
      tag.className = "flex items-center justify-between bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-xl text-xs";
      tag.innerHTML = `
        <span class="text-emerald-700 dark:text-emerald-300 font-medium truncate">✓ ${item.name} (${item.credits} cr.)</span>
        <button class="undo-btn text-slate-400 hover:text-amber-500 ml-2" title="Devolver a pendientes">↺</button>
      `;
      tag.querySelector(".undo-btn").onclick = async () => {
        item.status = "pendiente";
        await savePensumList();
      };
      approvedContainer.appendChild(tag);
    } else {
      const isEnrolled = item.status === "cursando";
      const card = document.createElement("div");
      card.className = "bg-slate-50 dark:bg-slate-950/90 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3";
      card.innerHTML = `
        <div class="flex justify-between items-start gap-2">
          <div>
            ${item.code ? `<span class="text-[10px] font-mono text-indigo-500 uppercase">${item.code}</span>` : ""}
            <h4 class="font-semibold text-sm leading-snug">${item.name}</h4>
            <p class="text-xs text-slate-500">${item.credits} créditos</p>
          </div>
          <button class="del-item-btn text-slate-400 hover:text-rose-500 text-xs" title="Quitar del pensum">✕</button>
        </div>
        <div class="flex gap-2">
          <button class="enroll-btn flex-1 ${isEnrolled ? "bg-amber-500/20 text-amber-600 dark:text-amber-300" : "bg-indigo-600 hover:bg-indigo-500 text-white"} text-xs py-1.5 px-2.5 rounded-lg font-medium transition">
            ${isEnrolled ? "Cursando • Editar Horario" : "+ Inscribir Semestre"}
          </button>
          <button class="approve-btn bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-600 dark:text-emerald-400 text-xs py-1.5 px-2.5 rounded-lg font-medium transition" title="Marcar como ya vista/aprobada">
            ✓ Vista
          </button>
        </div>
      `;

      // Abrir modal para elegir grupo, días y hora
      card.querySelector(".enroll-btn").onclick = () => {
        document.getElementById("enroll-pensum-id").value = item.id;
        document.getElementById("enroll-sub-name").value = item.name;
        document.getElementById("enroll-sub-credits").value = item.credits;
        document.getElementById("enroll-modal").classList.replace("hidden", "flex");
      };

      // Marcar como ya aprobada
      card.querySelector(".approve-btn").onclick = async () => {
        item.status = "aprobada";
        await savePensumList();
      };

      // Eliminar si el PDF leyó alguna línea basura
      card.querySelector(".del-item-btn").onclick = async () => {
        pensumList = pensumList.filter(x => x.id !== item.id);
        await savePensumList();
      };

      pendingContainer.appendChild(card);
    }
  });
}

function setupPensumEvents() {
  const fileInput = document.getElementById("pensum-pdf-input");
  const statusMsg = document.getElementById("pensum-upload-status");

  if (fileInput) {
    fileInput.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      statusMsg.textContent = "Analizando PDF del pensum...";
      statusMsg.classList.remove("hidden");

      try {
        const extracted = await parsePensumPDF(file);
        if (extracted.length === 0) {
          statusMsg.textContent = "No se detectaron materias automáticamente (el PDF puede ser una imagen escaneada). Puedes agregarlas manualmente.";
          return;
        }
        pensumList = extracted;
        await savePensumList();
        statusMsg.textContent = `¡Listo! Se detectaron ${extracted.length} materias del pensum.`;
      } catch (err) {
        statusMsg.textContent = "Error al leer el PDF: " + err.message;
      }
    };
  }

  // Agregar materia manualmente al pensum por si faltó alguna
  const btnManual = document.getElementById("btn-add-pensum-manual");
  if (btnManual) {
    btnManual.onclick = async () => {
      const name = prompt("Nombre de la materia del pensum:");
      if (!name) return;
      const credits = parseInt(prompt("Créditos:", "3")) || 3;
      pensumList.push({
        id: "sub_" + Date.now(),
        code: "",
        name: name.trim(),
        credits,
        status: "pendiente"
      });
      await savePensumList();
    };
  }

  // Guardar inscripción (Crea materia en Notas + Bloques en Horario)
  const enrollForm = document.getElementById("enroll-form");
  if (enrollForm) {
    enrollForm.onsubmit = async (e) => {
      e.preventDefault();
      const pensumId = document.getElementById("enroll-pensum-id").value;
      const name = document.getElementById("enroll-sub-name").value.trim();
      const credits = parseInt(document.getElementById("enroll-sub-credits").value) || 3;
      const group = document.getElementById("enroll-group").value.trim();
      const start = document.getElementById("enroll-start").value;
      const end = document.getElementById("enroll-end").value;
      const room = document.getElementById("enroll-room").value.trim();
      const color = document.getElementById("enroll-color").value;

      const selectedDays = Array.from(document.querySelectorAll("input[name='enroll-days']:checked")).map(cb => cb.value);
      if (selectedDays.length === 0) return alert("Selecciona al menos un día de clase.");

      const fullName = group ? `${name} (Grupo ${group})` : name;

      // 1. Crear materia en la pestaña Materias y Notas
      await addDoc(collection(db, "usuarios", userUid, "materias"), {
        name: fullName,
        credits,
        color,
        grades: []
      });

      // 2. Crear cada bloque en el Horario Semanal
      for (const day of selectedDays) {
        await addDoc(collection(db, "usuarios", userUid, "horario"), {
          day,
          hour: `${start} - ${end}`,
          subject: fullName,
          room,
          color
        });
      }

      // 3. Marcar como "cursando" en el Pensum
      const target = pensumList.find(p => p.id === pensumId);
      if (target) {
        target.status = "cursando";
        await savePensumList();
      }

      document.getElementById("enroll-modal").classList.replace("flex", "hidden");
      enrollForm.reset();
    };
  }
}