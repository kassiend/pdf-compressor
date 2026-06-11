import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";

const { jsPDF } = window.jspdf;

const MAX_FILES = 10;

// Профили сжатия: scale — масштаб рендера (DPI ≈ 72*scale), quality — качество JPEG.
const PROFILES = {
  light:  { scale: 2.0, quality: 0.82 },
  medium: { scale: 1.5, quality: 0.68 },
  strong: { scale: 1.1, quality: 0.5 },
};

const dropEl = document.getElementById("drop");
const fileInput = document.getElementById("file");
const pickBtn = document.getElementById("pick");
const runBtn = document.getElementById("run");
const levelEl = document.getElementById("level");
const listEl = document.getElementById("list");

/** @type {{file: File, status: string, el: HTMLElement}[]} */
let queue = [];

// ---- выбор файлов ----
pickBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => addFiles(e.target.files));

dropEl.addEventListener("click", (e) => {
  if (e.target === pickBtn) return;
  fileInput.click();
});
dropEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
});

["dragenter", "dragover"].forEach((ev) =>
  dropEl.addEventListener(ev, (e) => {
    e.preventDefault();
    dropEl.classList.add("drag");
  })
);
["dragleave", "drop"].forEach((ev) =>
  dropEl.addEventListener(ev, (e) => {
    e.preventDefault();
    if (ev === "dragleave" && dropEl.contains(e.relatedTarget)) return;
    dropEl.classList.remove("drag");
  })
);
dropEl.addEventListener("drop", (e) => {
  const files = [...e.dataTransfer.files].filter((f) => f.type === "application/pdf");
  addFiles(files);
});

function addFiles(fileList) {
  const incoming = [...fileList].filter((f) => f.type === "application/pdf");
  for (const file of incoming) {
    if (queue.length >= MAX_FILES) {
      alert(`Можно добавить максимум ${MAX_FILES} файлов.`);
      break;
    }
    if (queue.some((q) => q.file.name === file.name && q.file.size === file.size)) continue;
    addItem(file);
  }
  fileInput.value = "";
  updateRunBtn();
}

function addItem(file) {
  const li = document.createElement("li");
  li.className = "item";
  li.innerHTML = `
    <div class="item-info">
      <div class="item-name"></div>
      <div class="item-meta"></div>
      <div class="item-bar"><span></span></div>
    </div>
    <div class="item-act">
      <button class="remove" title="Убрать">&times;</button>
    </div>`;
  li.querySelector(".item-name").textContent = file.name;
  li.querySelector(".item-meta").textContent = fmtSize(file.size);

  const entry = { file, status: "idle", el: li };
  li.querySelector(".remove").addEventListener("click", () => {
    queue = queue.filter((q) => q !== entry);
    li.remove();
    updateRunBtn();
  });

  queue.push(entry);
  listEl.appendChild(li);
}

function updateRunBtn() {
  runBtn.disabled = queue.filter((q) => q.status === "idle").length === 0;
}

// ---- запуск сжатия ----
runBtn.addEventListener("click", async () => {
  runBtn.disabled = true;
  const profile = PROFILES[levelEl.value];
  for (const entry of queue) {
    if (entry.status !== "idle") continue;
    await compress(entry, profile);
  }
  updateRunBtn();
});

async function compress(entry, profile) {
  const { file, el } = entry;
  const meta = el.querySelector(".item-meta");
  const bar = el.querySelector(".item-bar > span");
  const act = el.querySelector(".item-act");
  entry.status = "working";

  try {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const total = pdf.numPages;

    let out = null;
    for (let i = 1; i <= total; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: profile.scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const img = canvas.toDataURL("image/jpeg", profile.quality);
      const orient = canvas.width >= canvas.height ? "l" : "p";
      const w = canvas.width, h = canvas.height;

      if (!out) {
        out = new jsPDF({ orientation: orient, unit: "px", format: [w, h] });
      } else {
        out.addPage([w, h], orient);
      }
      out.addImage(img, "JPEG", 0, 0, w, h, undefined, "FAST");

      page.cleanup();
      bar.style.width = `${Math.round((i / total) * 100)}%`;
      meta.textContent = `Обработка… ${i}/${total} стр.`;
    }

    const blob = out.output("blob");
    const url = URL.createObjectURL(blob);
    const outName = file.name.replace(/\.pdf$/i, "") + " compressed.pdf";
    const saved = Math.max(0, Math.round((1 - blob.size / file.size) * 100));

    entry.status = "done";
    bar.style.width = "100%";
    meta.innerHTML = `<span class="ok">Готово</span> · ${fmtSize(file.size)} → ${fmtSize(blob.size)} (−${saved}%)`;
    act.innerHTML = "";
    const a = document.createElement("a");
    a.className = "dl";
    a.href = url;
    a.download = outName;
    a.textContent = "Скачать";
    act.appendChild(a);
  } catch (err) {
    console.error("compress error:", err && err.stack ? err.stack : String(err));
    entry.status = "idle";
    meta.innerHTML = `<span class="err">Ошибка обработки</span> · ${fmtSize(file.size)}`;
  }
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}
