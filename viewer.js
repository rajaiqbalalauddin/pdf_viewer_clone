pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

// ---- Screens ----
const menuScreen = document.getElementById("menu-screen");
const viewerScreen = document.getElementById("viewer-screen");

// ---- Menu DOM ----
const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const libraryGrid = document.getElementById("library-grid");
const emptyLibrary = document.getElementById("empty-library");
const fileCount = document.getElementById("file-count");

// ---- Viewer DOM ----
const viewerContainer = document.getElementById("viewer-container");
const viewer = document.getElementById("viewer");
const backBtn = document.getElementById("back-btn");
const prevBtn = document.getElementById("prev-btn");
const nextBtn = document.getElementById("next-btn");
const pageInput = document.getElementById("page-input");
const pageCount = document.getElementById("page-count");
const zoomInBtn = document.getElementById("zoom-in-btn");
const zoomOutBtn = document.getElementById("zoom-out-btn");
const fitWidthBtn = document.getElementById("fit-width-btn");
const zoomLevel = document.getElementById("zoom-level");
const downloadBtn = document.getElementById("download-btn");
const deleteBtn = document.getElementById("delete-btn");
const loadingOverlay = document.getElementById("loading-overlay");
const pdfTitle = document.getElementById("pdf-title");

// ---- Viewer state ----
let pdfDoc = null;
let currentPage = 1;
let totalPages = 0;
let scale = 1;
let baseScale = 1;
let activePdfId = null;
let activePdfData = null;
let activePdfName = "";
const renderedPages = new Map();
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const DPR = window.devicePixelRatio || 1;

// ================================================================
//  MENU
// ================================================================

async function renderLibrary() {
  const pdfs = await getAllPdfs();
  libraryGrid.innerHTML = "";

  // Sort newest first
  pdfs.sort((a, b) => b.addedAt - a.addedAt);

  if (pdfs.length === 0) {
    emptyLibrary.style.display = "block";
    fileCount.textContent = "";
  } else {
    emptyLibrary.style.display = "none";
    fileCount.textContent = pdfs.length + (pdfs.length === 1 ? " file" : " files");
  }

  for (const pdf of pdfs) {
    const card = document.createElement("div");
    card.className = "pdf-card";
    card.dataset.id = pdf.id;

    // Thumbnail
    const thumbEl = document.createElement("div");
    thumbEl.className = "pdf-thumb";
    try {
      const { dataUrl } = await generateThumbnail(pdf.data);
      thumbEl.style.backgroundImage = `url(${dataUrl})`;
    } catch {
      thumbEl.classList.add("pdf-thumb-error");
    }

    // Info
    const info = document.createElement("div");
    info.className = "pdf-info";

    const name = document.createElement("p");
    name.className = "pdf-name";
    name.textContent = pdf.name;
    name.title = pdf.name;

    const meta = document.createElement("p");
    meta.className = "pdf-meta";
    meta.textContent = formatSize(pdf.size);

    info.appendChild(name);
    info.appendChild(meta);

    // Delete button on card
    const cardDel = document.createElement("button");
    cardDel.className = "card-delete";
    cardDel.title = "Remove";
    cardDel.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>`;
    cardDel.addEventListener("click", async (e) => {
      e.stopPropagation();
      await deletePdf(pdf.id);
      renderLibrary();
    });

    card.appendChild(thumbEl);
    card.appendChild(info);
    card.appendChild(cardDel);

    card.addEventListener("click", () => openPdf(pdf.id));
    libraryGrid.appendChild(card);
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// ---- File upload ----
dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener("change", async () => {
  await handleFiles(fileInput.files);
  fileInput.value = "";
});

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", async (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  const files = [...e.dataTransfer.files].filter((f) => f.type === "application/pdf");
  if (files.length) await handleFiles(files);
});

async function handleFiles(files) {
  for (const file of files) {
    await savePdf(file);
  }
  renderLibrary();
}

// ================================================================
//  VIEWER
// ================================================================

async function openPdf(id) {
  const record = await getPdf(id);
  if (!record) return;

  activePdfId = id;
  activePdfData = record.data;
  activePdfName = record.name;

  menuScreen.style.display = "none";
  viewerScreen.style.display = "flex";
  loadingOverlay.style.display = "flex";

  pdfTitle.textContent = record.name;

  try {
    pdfDoc = await pdfjsLib.getDocument({
      data: record.data.slice(0),
      cMapUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/",
      cMapPacked: true,
    }).promise;

    totalPages = pdfDoc.numPages;
    currentPage = 1;
    pageCount.textContent = totalPages;
    updatePageControls();

    const firstPage = await pdfDoc.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });
    const availableWidth = viewerContainer.clientWidth - 24;
    baseScale = availableWidth / viewport.width;
    scale = baseScale;
    updateZoomDisplay();

    await renderAllPages();
    loadingOverlay.style.display = "none";
    setupScrollObserver();
  } catch (err) {
    console.error(err);
    loadingOverlay.style.display = "none";
    alert("Failed to open PDF.");
    goBack();
  }
}

function goBack() {
  viewerScreen.style.display = "none";
  menuScreen.style.display = "block";
  viewer.innerHTML = "";
  renderedPages.clear();
  if (pdfDoc) {
    pdfDoc.destroy();
    pdfDoc = null;
  }
  activePdfId = null;
  activePdfData = null;
  activePdfName = "";
  renderLibrary();
}

backBtn.addEventListener("click", goBack);

// ---- Rendering ----
async function renderAllPages() {
  viewer.innerHTML = "";
  renderedPages.clear();

  for (let i = 1; i <= totalPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale: scale * DPR });
    const cssViewport = page.getViewport({ scale });

    const wrapper = document.createElement("div");
    wrapper.className = "page-wrapper";
    wrapper.dataset.page = i;
    wrapper.style.width = cssViewport.width + "px";
    wrapper.style.height = cssViewport.height + "px";

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = cssViewport.width + "px";
    canvas.style.height = cssViewport.height + "px";

    wrapper.appendChild(canvas);
    viewer.appendChild(wrapper);

    const ctx = canvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport }).promise;

    renderedPages.set(i, { canvas, wrapper, scale });
  }
}

async function reRenderAllPages() {
  for (let i = 1; i <= totalPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale: scale * DPR });
    const cssViewport = page.getViewport({ scale });

    const entry = renderedPages.get(i);
    if (!entry) continue;

    entry.wrapper.style.width = cssViewport.width + "px";
    entry.wrapper.style.height = cssViewport.height + "px";
    entry.canvas.width = viewport.width;
    entry.canvas.height = viewport.height;
    entry.canvas.style.width = cssViewport.width + "px";
    entry.canvas.style.height = cssViewport.height + "px";

    const ctx = entry.canvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport }).promise;
    entry.scale = scale;
  }
}

// ---- Scroll observer ----
function setupScrollObserver() {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio > 0.3) {
          const pageNum = parseInt(entry.target.dataset.page, 10);
          if (pageNum && pageNum !== currentPage) {
            currentPage = pageNum;
            updatePageControls();
          }
        }
      }
    },
    { root: viewerContainer, threshold: [0.3, 0.5, 0.8] }
  );

  for (const [, { wrapper }] of renderedPages) {
    observer.observe(wrapper);
  }
}

// ---- Navigation ----
function scrollToPage(num) {
  const entry = renderedPages.get(num);
  if (!entry) return;
  entry.wrapper.scrollIntoView({ behavior: "smooth", block: "start" });
  currentPage = num;
  updatePageControls();
}

function updatePageControls() {
  pageInput.value = currentPage;
  prevBtn.disabled = currentPage <= 1;
  nextBtn.disabled = currentPage >= totalPages;
}

prevBtn.addEventListener("click", () => {
  if (currentPage > 1) scrollToPage(currentPage - 1);
});

nextBtn.addEventListener("click", () => {
  if (currentPage < totalPages) scrollToPage(currentPage + 1);
});

pageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    let val = parseInt(pageInput.value, 10);
    if (isNaN(val) || val < 1) val = 1;
    if (val > totalPages) val = totalPages;
    scrollToPage(val);
    pageInput.blur();
  }
});

pageInput.addEventListener("blur", () => {
  pageInput.value = currentPage;
});

// ---- Zoom ----
function updateZoomDisplay() {
  zoomLevel.textContent = Math.round((scale / baseScale) * 100) + "%";
}

function findNextZoomStep(dir) {
  const ratio = scale / baseScale;
  if (dir > 0) {
    for (const s of ZOOM_STEPS) {
      if (s > ratio + 0.01) return s;
    }
    return ZOOM_STEPS[ZOOM_STEPS.length - 1];
  } else {
    for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
      if (ZOOM_STEPS[i] < ratio - 0.01) return ZOOM_STEPS[i];
    }
    return ZOOM_STEPS[0];
  }
}

async function applyZoom(newRatio) {
  scale = baseScale * newRatio;
  updateZoomDisplay();
  await reRenderAllPages();
  const entry = renderedPages.get(currentPage);
  if (entry) entry.wrapper.scrollIntoView({ block: "start" });
}

zoomInBtn.addEventListener("click", () => applyZoom(findNextZoomStep(1)));
zoomOutBtn.addEventListener("click", () => applyZoom(findNextZoomStep(-1)));
fitWidthBtn.addEventListener("click", () => applyZoom(1));

// ---- Download ----
downloadBtn.addEventListener("click", () => {
  if (!activePdfData) return;
  const blob = new Blob([activePdfData], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = activePdfName || "document.pdf";
  a.click();
  URL.revokeObjectURL(url);
});

// ---- Delete from viewer ----
deleteBtn.addEventListener("click", async () => {
  if (!activePdfId) return;
  if (!confirm("Remove \"" + activePdfName + "\" from your library?")) return;
  await deletePdf(activePdfId);
  goBack();
});

// ---- Keyboard shortcuts ----
document.addEventListener("keydown", (e) => {
  if (viewerScreen.style.display === "none") return;
  if (e.target === pageInput) return;

  switch (e.key) {
    case "ArrowLeft":
    case "ArrowUp":
      e.preventDefault();
      if (currentPage > 1) scrollToPage(currentPage - 1);
      break;
    case "ArrowRight":
    case "ArrowDown":
      e.preventDefault();
      if (currentPage < totalPages) scrollToPage(currentPage + 1);
      break;
    case "+":
    case "=":
      e.preventDefault();
      applyZoom(findNextZoomStep(1));
      break;
    case "-":
      e.preventDefault();
      applyZoom(findNextZoomStep(-1));
      break;
    case "Home":
      e.preventDefault();
      scrollToPage(1);
      break;
    case "End":
      e.preventDefault();
      scrollToPage(totalPages);
      break;
    case "Escape":
      goBack();
      break;
  }
});

// ---- Ctrl+scroll zoom ----
viewerContainer.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (e.deltaY < 0) applyZoom(findNextZoomStep(1));
      else applyZoom(findNextZoomStep(-1));
    }
  },
  { passive: false }
);

// ---- Resize handling ----
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(async () => {
    if (!pdfDoc) return;
    const firstPage = await pdfDoc.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });
    const availableWidth = viewerContainer.clientWidth - 24;
    const currentRatio = scale / baseScale;
    baseScale = availableWidth / viewport.width;
    scale = baseScale * currentRatio;
    updateZoomDisplay();
    await reRenderAllPages();
  }, 200);
});

// ---- Check for ?file= URL param (direct embed mode) ----
function checkUrlParam() {
  const params = new URLSearchParams(window.location.search);
  const fileUrl = params.get("file") || params.get("url");
  if (fileUrl) {
    // Direct URL mode — skip menu, load from URL
    menuScreen.style.display = "none";
    viewerScreen.style.display = "flex";
    loadingOverlay.style.display = "flex";
    backBtn.style.display = "none";
    deleteBtn.style.display = "none";
    pdfTitle.textContent = fileUrl.split("/").pop() || "PDF";

    pdfjsLib.getDocument({
      url: fileUrl,
      cMapUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/",
      cMapPacked: true,
    }).promise.then(async (doc) => {
      pdfDoc = doc;
      totalPages = doc.numPages;
      currentPage = 1;
      pageCount.textContent = totalPages;
      updatePageControls();

      const firstPage = await doc.getPage(1);
      const vp = firstPage.getViewport({ scale: 1 });
      const availableWidth = viewerContainer.clientWidth - 24;
      baseScale = availableWidth / vp.width;
      scale = baseScale;
      updateZoomDisplay();

      await renderAllPages();
      loadingOverlay.style.display = "none";
      setupScrollObserver();
    }).catch((err) => {
      console.error(err);
      loadingOverlay.style.display = "none";
      alert("Failed to load PDF from URL.");
    });
    return true;
  }
  return false;
}

// ---- Start ----
if (!checkUrlParam()) {
  renderLibrary();
}
