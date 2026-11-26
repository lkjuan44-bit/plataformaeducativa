import { db } from "./firebase-config.js";
import {
  doc,
  setDoc,
  onSnapshot,
  collection,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let userUid = null;
let pensumList = [];
let unsubPensum = null;

function getPdfLib() {
  const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
  if (lib) {
    lib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }
  return lib;
}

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

// Extraer bloques de texto por cercanía espacial (ideal para mallas en columnas)
async function parsePensumPDF(file) {
  const pdfjsLib = getPdfLib();
  if (!pdfjsLib) {
    throw new Error("La librería PDF.js no terminó de cargar. Recarga la página e intenta de nuevo.");
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let blocks = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();

    content.items.forEach(item => {
      const str = item.str.replace(/\s+/g, " ").trim();
      if (str.length >= 3) {
        blocks.push(str);
      }
    });
  }

  return extractSubjectsFromBlocks(blocks);
}

function extractSubjectsFromBlocks(blocks) {
  const detected = [];
  const seenNames = new Set();

  // Palabras administrativas de encabezados de pensum que se deben ignorar
  const ignorePattern = /^(semestre|nivel|cr[eé]ditos?|c[oó]digo|asignaturas?|materias?|total|pensum|plan de estudios|facultad|programa|ingenier[ií]a|licenciatura|tecnolog[ií]a|prerrequisitos?|correquisitos?|requisitos?|ht|hp|th|ti|horas|modalidad|presencial|virtual|universidad|electiva|optativa|componente|b[aá]sico|profesional|flexible|p[aá]gina|page|\d+)$/i;

  for (let i = 0; i < blocks.length; i++) {
    let raw = blocks[i];

    // Ignorar códigos puros solos (ej. "MAT101" o "10234") y palabras de encabezado
    if (/^[A-Z]{2,5}[- ]?\d{2,6}$/i.test(raw)) continue;
    if (ignorePattern.test(raw)) continue;
    if (raw.length < 4 || raw.length > 75) continue;

    // Debe contener al menos 3 letras seguidas (descarta símbolos, fechas o números sueltos)
    if (!/[a-zA-ZÁÉÍÓÚáéíóúÑñ]{3,}/.test(raw)) continue;

    // Limpiar posible código al inicio y número de créditos al final
    let code = "";
    const codeMatch = raw.match(/^([A-Z]{2,5}[- ]?\d{2,5})\s+(.+)$/);
    if (codeMatch) {
      code = codeMatch[1];
      raw = codeMatch[2];
    }

    let credits = 3;
    const credMatch = raw.match(/^(.+?)\s+([1-8])$/);
    if (credMatch) {
      raw = credMatch[1];
      credits = parseInt(credMatch[2]);
    } else if (i + 1 < blocks.length && /^[1-8]$/.test(blocks[i + 1])) {
      // Si el bloque inmediatamente siguiente es un número del 1 al 8, suelen ser los créditos
      credits = parseInt(blocks[i + 1]);
    }

    const cleanName = raw.replace(/^[-:•.]+\s*|\s*[-:•.]+$/g, "").trim();
    if (cleanName.length < 4 || ignorePattern.test(cleanName)) continue;

    const key = cleanName.toLowerCase();
    if (!seenNames.has(key)) {
      seenNames.add(key);
      detected.push({
        id: "sub_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        code,
        name: cleanName,
        credits,
        status: "pendiente"
      });
    }
  }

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
            ${isEnrolled ? "Cursando • Inscribir Otra" : "+ Inscribir Semestre"}
          </button>
          <button class="approve-btn bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-600 dark:text-emerald-400 text-xs py-1.5 px-2.5 rounded-lg font-medium transition" title="Marcar como ya vista/aprobada">
            ✓ Vista
          </button>
        </div>
      `;

      card.querySelector(".enroll-btn").onclick = () => {
        document.getElementById("enroll-pensum-id").value = item.id;
        document.getElementById("enroll-sub-name").value = item.name;
        document.getElementById("enroll-sub-credits").value = item.credits;
        document.getElementById("enroll-modal").classList.replace("hidden", "flex");
      };

      card.querySelector(".approve-btn").onclick = async () => {
        item.status = "aprobada";
        await savePensumList();
      };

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

      statusMsg.textContent = `Leyendo "${file.name}"...`;
      statusMsg.classList.remove("hidden");

      try {
        const extracted = await parsePensumPDF(file);
        if (extracted.length === 0) {
          statusMsg.textContent = "El PDF parece ser una imagen escaneada sin texto seleccionable. Puedes usar '+ Agregar Manual' para añadir tus materias.";
        } else {
          pensumList = extracted;
          await savePensumList();
          statusMsg.textContent = `¡Listo! Se detectaron ${extracted.length} materias del pensum. Puedes quitar con '✕' cualquier línea que no sea una materia.`;
        }
      } catch (err) {
        statusMsg.textContent = "Error al procesar el PDF: " + err.message;
      } finally {
        fileInput.value = "";
      }
    };
  }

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

      await addDoc(collection(db, "usuarios", userUid, "materias"), {
        name: fullName,
        credits,
        color,
        grades: []
      });

      for (const day of selectedDays) {
        await addDoc(collection(db, "usuarios", userUid, "horario"), {
          day,
          hour: `${start} - ${end}`,
          subject: fullName,
          room,
          color
        });
      }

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