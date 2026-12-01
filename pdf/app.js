(() => {
  "use strict";

  const SIGNATURE_KEY = "iklimfide-pdf-transparent-signature";
  const A4 = { w: 595.28, h: 841.89 };
  const MAX_UNDO = 40;
  const LIBS = {
    pdfjs: [
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
      "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
    ],
    pdfjsWorker: [
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
      "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    ],
    pdflib: [
      "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",
      "https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js",
      "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
    ],
    fontkit: [
      "https://unpkg.com/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js",
      "https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js",
      "https://unpkg.com/@pdf-lib/fontkit@0.0.4/dist/fontkit.umd.min.js",
    ],
  };

  const els = {
    open: $("#btn-open"),
    openEmpty: $("#btn-open-empty"),
    merge: $("#btn-merge"),
    photo: $("#btn-photo"),
    rotate: $("#btn-rotate"),
    undo: $("#btn-undo"),
    print: $("#btn-print"),
    save: $("#btn-save"),
    saveAs: $("#btn-save-as"),
    fileOpen: $("#file-open"),
    fileMerge: $("#file-merge"),
    filePhoto: $("#file-photo"),
    fileSig: $("#file-sig"),
    thumbList: $("#thumb-list"),
    thumbsEmpty: $("#thumbs-empty"),
    pageCount: $("#page-count"),
    empty: $("#empty-state"),
    stack: $("#page-stack"),
    canvas: $("#pdf-canvas"),
    overlay: $("#overlay-layer"),
    scroll: $("#canvas-scroll"),
    status: $("#status-text"),
    toast: $("#toast"),
    busy: $("#busy"),
    sigPreview: $("#sig-preview"),
    sigPlaceholder: $("#sig-placeholder"),
    sigImage: $("#sig-image"),
    sigUpload: $("#btn-sig-upload"),
    sigStamp: $("#btn-sig-stamp"),
    sigClear: $("#btn-sig-clear"),
    fontSize: $("#set-font-size"),
    fontSizeVal: $("#set-font-size-val"),
    textColor: $("#set-text-color-select") || $("#set-text-color"),
    textColorHidden: $("#set-text-color"),
    textInput: $("#text-input"),
    redactColor: $("#set-redact-color"),
    mergeSide: $("#btn-merge-side"),
    photoSide: $("#btn-photo-side"),
  };

  const state = {
    sources: {},
    pdfJsCache: {},
    pages: [],
    currentPageId: null,
    selectedOverlayId: null,
    tool: null,
    undoStack: [],
    fileName: "belge.pdf",
    signatureDataUrl: null,
    signatureAspect: 2.4,
    fontBytes: null,
    settings: {
      fontSize: 13,
      textColor: "#000000",
      redactColor: "#ffffff",
    },
    drag: null,
    renderToken: 0,
    busyCount: 0,
    textHits: [],
    saveHandle: null,
    syncingToolbar: false,
    editSession: null,
  };

  let toastTimer = 0;
  let measureCtx = null;

  function $(sel) {
    return document.querySelector(sel);
  }

  function uid() {
    return "id-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return {
      r: parseInt(h.slice(0, 2), 16) / 255,
      g: parseInt(h.slice(2, 4), 16) / 255,
      b: parseInt(h.slice(4, 6), 16) / 255,
    };
  }

  function normalizePdfText(s) {
    return String(s || "")
      .normalize("NFC")
      .replace(/\u00A0/g, " ")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\s+$/g, "");
  }

  function overlayFontFamily(ov) {
    if (ov && ov.replacesPdf) {
      return 'IklimPdfSans, "Segoe UI", Arial, sans-serif';
    }
    if (ov && ov.pdfStd === "Times") return '"Times New Roman", Times, serif';
    if (ov && ov.pdfStd === "Courier") return '"Courier New", Courier, monospace';
    return (ov && ov.cssFamily) || "Arial, Helvetica, sans-serif";
  }

  function measureTextWidth(text, px, ov) {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    const weight = ov && ov.bold ? "700" : "400";
    const style = ov && ov.italic ? "italic" : "normal";
    measureCtx.font = style + " " + weight + " " + px + "px " + overlayFontFamily(ov);
    return measureCtx.measureText(text || "").width;
  }

  function currentPage() {
    return state.pages.find((p) => p.id === state.currentPageId) || null;
  }

  function currentIndex() {
    return state.pages.findIndex((p) => p.id === state.currentPageId);
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 3200);
  }

  function setBusy(on) {
    state.busyCount += on ? 1 : -1;
    if (state.busyCount < 0) state.busyCount = 0;
    els.busy.hidden = state.busyCount === 0;
  }

  async function withBusy(fn) {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve(src);
      s.onerror = () => reject(new Error("Yüklenemedi: " + src));
      document.head.appendChild(s);
    });
  }

  async function loadFirst(urls) {
    let last = null;
    for (const url of urls) {
      try {
        await loadScript(url);
        return url;
      } catch (err) {
        last = err;
      }
    }
    throw last || new Error("Kütüphane yüklenemedi");
  }

  async function ensurePdfJs() {
    if (window.pdfjsLib) return;
    const loaded = await loadFirst(LIBS.pdfjs);
    const idx = LIBS.pdfjs.indexOf(loaded);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdfjsWorker[Math.max(0, idx)];
  }

  async function ensurePdfLib() {
    if (window.PDFLib) return;
    await loadFirst(LIBS.pdflib);
  }

  async function ensureFontkit() {
    if (window.fontkit) return window.fontkit;
    await loadFirst(LIBS.fontkit);
    return window.fontkit;
  }

  async function getFontBytes() {
    if (state.fontBytes) return state.fontBytes;
    const urls = [
      "/pdf/fonts/Roboto-Regular.ttf",
      "fonts/Roboto-Regular.ttf",
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 10000) {
          state.fontBytes = buf;
          return buf;
        }
      } catch (_) {}
    }
    throw new Error("Türkçe font yüklenemedi");
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Görsel okunamadı"));
      img.src = src;
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  function dataUrlToBytes(dataUrl) {
    const b64 = dataUrl.split(",")[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function getPdfJsDoc(sourceId) {
    if (state.pdfJsCache[sourceId]) return state.pdfJsCache[sourceId];
    await ensurePdfJs();
    const data = state.sources[sourceId].slice(0);
    const doc = await window.pdfjsLib.getDocument({ data, verbosity: 0 }).promise;
    state.pdfJsCache[sourceId] = doc;
    return doc;
  }

  function snapshot() {
    return JSON.parse(
      JSON.stringify({
        pages: state.pages,
        currentPageId: state.currentPageId,
        selectedOverlayId: state.selectedOverlayId,
        fileName: state.fileName,
      })
    );
  }

  function pushUndo() {
    state.undoStack.push(snapshot());
    if (state.undoStack.length > MAX_UNDO) state.undoStack.shift();
  }

  function undo() {
    const prev = state.undoStack.pop();
    if (!prev) {
      toast("Geri alınacak işlem yok");
      return;
    }
    state.pages = prev.pages;
    state.currentPageId = prev.currentPageId;
    state.selectedOverlayId = prev.selectedOverlayId;
    state.fileName = prev.fileName;
    renderAll();
  }

  function setTool(tool) {
    if (tool !== "edit") cancelEditSession(true);
    state.tool = tool;
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      const on = btn.dataset.tool === tool;
      btn.classList.toggle("active", on);
      btn.classList.toggle("is-active", on);
    });
    if (els.overlay) {
      els.overlay.classList.remove("is-text", "is-edit", "is-redact", "is-highlight", "is-signature");
      if (tool) els.overlay.classList.add("is-" + tool);
    }
    if (state.pages.length) renderOverlays();
  }

  function updateStatus() {
    const n = state.pages.length;
    const i = currentIndex();
    if (!n) {
      els.status.textContent = "Belge yok · dosyalar tarayıcınızda kalır";
      els.pageCount.textContent = "0";
      return;
    }
    els.pageCount.textContent = String(n);
    const saveHint = state.saveHandle ? " · üzerine kaydedilir" : "";
    els.status.textContent = `Sayfa ${i + 1} / ${n} · ${state.fileName}${saveHint}`;
  }

  function showDocument(has) {
    els.empty.hidden = has;
    els.stack.hidden = !has;
    els.thumbsEmpty.hidden = has;
  }

  async function resetSourcesKeeping(ids) {
    const keep = new Set(ids);
    for (const id of Object.keys(state.pdfJsCache)) {
      if (!keep.has(id)) {
        try {
          state.pdfJsCache[id].destroy();
        } catch (_) {}
        delete state.pdfJsCache[id];
      }
    }
    for (const id of Object.keys(state.sources)) {
      if (!keep.has(id)) delete state.sources[id];
    }
  }

  async function addPdfBytes(bytes, { replace, name }) {
    await ensurePdfJs();
    const sourceId = uid();
    state.sources[sourceId] = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const doc = await getPdfJsDoc(sourceId);
    const newPages = [];
    for (let i = 0; i < doc.numPages; i++) {
      newPages.push({
        id: uid(),
        kind: "pdf",
        sourceId,
        sourcePageIndex: i,
        rotation: 0,
        overlays: [],
      });
    }
    if (replace) {
      await resetSourcesKeeping([sourceId]);
      state.pages = newPages;
      state.undoStack = [];
      if (name) state.fileName = name.replace(/\.[^.]+$/i, "") + ".pdf";
    } else {
      state.pages = state.pages.concat(newPages);
    }
    if (!state.currentPageId || replace) state.currentPageId = state.pages[0].id;
    return newPages.length;
  }

  async function openPdfFiles(files, merge) {
    const list = Array.from(files || []);
    if (!list.length) {
      toast("Lütfen bir PDF dosyası seçin");
      return;
    }
    await withBusy(async () => {
      const replacing = !merge;
      if (merge) pushUndo();
      let added = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = new Uint8Array(await list[i].arrayBuffer());
        added += await addPdfBytes(buf, {
          replace: replacing && i === 0,
          name: list[i].name,
        });
      }
      if (merge) toast(added + " sayfa belgeye eklendi");
      else toast("PDF açıldı");
      await renderAll();
    }).catch((err) => {
      console.error(err);
      toast(err.message || "PDF okunamadı");
    });
  }

  async function addPhotoFiles(files) {
    const list = Array.from(files || []).filter((f) => /^image\/(png|jpeg|jpg)/i.test(f.type) || /\.(png|jpe?g)$/i.test(f.name));
    if (!list.length) {
      toast("JPG veya PNG seçin");
      return;
    }
    await withBusy(async () => {
      pushUndo();
      for (const file of list) {
        const dataUrl = await blobToDataUrl(file);
        const img = await loadImage(dataUrl);
        const page = {
          id: uid(),
          kind: "image",
          imageDataUrl: dataUrl,
          imageWidth: img.naturalWidth,
          imageHeight: img.naturalHeight,
          rotation: 0,
          overlays: [],
        };
        state.pages.push(page);
        state.currentPageId = page.id;
      }
      if (!state.fileName || state.fileName === "belge.pdf") state.fileName = "belge.pdf";
      toast(list.length + " fotoğraf sayfası eklendi");
      await renderAll();
    }).catch((err) => {
      console.error(err);
      toast("Fotoğraf eklenemedi");
    });
  }

  function makeTransparentSignature(img) {
    const maxEdge = 1400;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      const nearGray = maxc - minc < 28;
      if (lum > 236 && nearGray) {
        d[i + 3] = 0;
      } else if (lum > 210 && nearGray) {
        d[i + 3] = Math.round(a * ((236 - lum) / 26));
      } else if (lum > 188 && nearGray) {
        d[i + 3] = Math.round(a * 0.55);
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL("image/png");
  }

  function applySignature(dataUrl, aspect) {
    state.signatureDataUrl = dataUrl;
    state.signatureAspect = aspect || 2.4;
    try {
      localStorage.setItem(SIGNATURE_KEY, JSON.stringify({ dataUrl, aspect: state.signatureAspect }));
    } catch (_) {
      toast("İmza belleğe sığmadı; bu oturumda kullanılacak");
    }
    els.sigImage.src = dataUrl;
    els.sigImage.hidden = false;
    els.sigPlaceholder.hidden = true;
  }

  function clearSignature() {
    state.signatureDataUrl = null;
    try {
      localStorage.removeItem(SIGNATURE_KEY);
    } catch (_) {}
    els.sigImage.removeAttribute("src");
    els.sigImage.hidden = true;
    els.sigPlaceholder.hidden = false;
  }

  function loadStoredSignature() {
    try {
      const raw = localStorage.getItem(SIGNATURE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dataUrl) applySignature(parsed.dataUrl, parsed.aspect);
    } catch (_) {}
  }

  async function handleSignatureFile(file) {
    if (!file) return;
    const img = await loadImage(await blobToDataUrl(file));
    const dataUrl = makeTransparentSignature(img);
    const processed = await loadImage(dataUrl);
    applySignature(dataUrl, processed.naturalWidth / Math.max(1, processed.naturalHeight));
    toast("Şeffaf imza kaydedildi");
  }

  function overlayLayerSize() {
    const r = els.overlay.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  function clientToNorm(clientX, clientY) {
    const r = els.overlay.getBoundingClientRect();
    return {
      x: (clientX - r.left) / Math.max(1, r.width),
      y: (clientY - r.top) / Math.max(1, r.height),
    };
  }

  function stampSignature(at) {
    const page = currentPage();
    if (!page) {
      toast("Önce bir PDF açın");
      return;
    }
    if (!state.signatureDataUrl) {
      els.fileSig.click();
      toast("Önce bir imza görseli yükleyin");
      return;
    }
    pushUndo();
    const layer = overlayLayerSize();
    const w = 0.28;
    const h = clamp((w * layer.w) / state.signatureAspect / Math.max(1, layer.h), 0.04, 0.45);
    const nx = at ? at.x : 0.5;
    const ny = at ? at.y : 0.78;
    const ov = {
      id: uid(),
      type: "signature",
      x: clamp(nx - w / 2, 0, 1 - w),
      y: clamp(ny - h / 2, 0, 1 - h),
      w,
      h,
      rotation: 0,
      imageDataUrl: state.signatureDataUrl,
    };
    page.overlays.push(ov);
    state.selectedOverlayId = ov.id;
    renderOverlays();
  }

  function addTextOverlay(at) {
    const page = currentPage();
    if (!page) return;
    pushUndo();
    const layer = overlayLayerSize();
    const fontPx = state.settings.fontSize;
    const w = clamp((fontPx * 8) / Math.max(1, layer.w), 0.12, 0.6);
    const h = clamp((fontPx * 1.6) / Math.max(1, layer.h), 0.03, 0.2);
    const ov = {
      id: uid(),
      type: "text",
      x: clamp(at.x, 0, 1 - w),
      y: clamp(at.y, 0, 1 - h),
      w,
      h,
      text: (els.textInput && els.textInput.value.trim()) || "Metin",
      fontRatio: fontPx / Math.max(1, layer.h),
      color: state.settings.textColor,
    };
    page.overlays.push(ov);
    state.selectedOverlayId = ov.id;
    renderOverlays();
    focusTextOverlay(ov.id);
  }

  function rgbToHex(r, g, b) {
    const h = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
    return "#" + h(r) + h(g) + h(b);
  }

  function fontMeta(fontName, style) {
    const family = (style && style.fontFamily) || "";
    const raw = family + " " + (fontName || "");
    const lower = raw.toLowerCase();
    const bold = /bold|black|heavy|semibold|demi/i.test(raw);
    const italic = /italic|oblique/i.test(raw);
    let cssFamily = "Arial, Helvetica, sans-serif";
    let pdfStd = "Helvetica";
    if (/courier|consolas|monaco|mono|typewriter/i.test(lower)) {
      cssFamily = '"Courier New", Courier, monospace';
      pdfStd = "Courier";
    } else if ((/times|georgia|cambria|garamond|palatino|serif/i.test(lower) && !/sans/i.test(lower)) || /times-roman|timesnew/i.test(lower)) {
      cssFamily = '"Times New Roman", Times, serif';
      pdfStd = "Times";
    }
    return { bold, italic, cssFamily, pdfStd, fontName: fontName || family || "" };
  }

  function sampleHitColor(hit) {
    try {
      const canvas = els.canvas;
      if (!canvas || canvas.width < 2) return "";
      const ctx = canvas.getContext("2d");
      let sw = Math.max(1, Math.ceil(hit.w * canvas.width * 0.7));
      let sh = Math.max(1, Math.ceil(hit.h * canvas.height * 0.55));
      let sx = Math.floor((hit.x + hit.w * 0.15) * canvas.width);
      let sy = Math.floor((hit.y + hit.h * 0.22) * canvas.height);
      sx = clamp(sx, 0, canvas.width - 1);
      sy = clamp(sy, 0, canvas.height - 1);
      sw = clamp(sw, 1, canvas.width - sx);
      sh = clamp(sh, 1, canvas.height - sy);
      const data = ctx.getImageData(sx, sy, sw, sh).data;
      const pixels = [];
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 90) continue;
        const maxc = Math.max(r, g, b);
        const minc = Math.min(r, g, b);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum > 228 && maxc - minc < 22) continue;
        pixels.push({ r, g, b, lum, sat: maxc - minc });
      }
      if (!pixels.length) return "";
      pixels.sort((a, b) => a.lum - b.lum || b.sat - a.sat);
      const core = pixels.slice(0, Math.max(1, Math.ceil(pixels.length * 0.3)));
      let tr = 0, tg = 0, tb = 0;
      core.forEach((p) => {
        tr += p.r;
        tg += p.g;
        tb += p.b;
      });
      return rgbToHex(tr / core.length, tg / core.length, tb / core.length);
    } catch (_) {
      return "";
    }
  }

  async function extractOpFillColors(pdfPage) {
    const colors = [];
    try {
      const ops = await pdfPage.getOperatorList();
      const OPS = window.pdfjsLib.OPS;
      const unit = (n) => (n > 1 ? n / 255 : n);
      let fill = [0, 0, 0];
      const hex = (c) => rgbToHex(c[0] * 255, c[1] * 255, c[2] * 255);
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i] || [];
        if (fn === OPS.setFillRGBColor && args.length >= 3) fill = [unit(args[0]), unit(args[1]), unit(args[2])];
        else if (fn === OPS.setFillGray && args.length >= 1) {
          const g = unit(args[0]);
          fill = [g, g, g];
        } else if (fn === OPS.setFillCMYKColor && args.length >= 4) {
          const c = unit(args[0]), m = unit(args[1]), y = unit(args[2]), k = unit(args[3]);
          fill = [1 - Math.min(1, c * (1 - k) + k), 1 - Math.min(1, m * (1 - k) + k), 1 - Math.min(1, y * (1 - k) + k)];
        } else if (
          fn === OPS.showText ||
          fn === OPS.showSpacedText ||
          fn === OPS.nextLineShowText ||
          fn === OPS.nextLineSetSpacingShowText
        ) {
          colors.push(hex(fill));
        }
      }
    } catch (_) {}
    return colors;
  }

  function needsUnicodeFont(text) {
    return /[İıŞşĞğÜüÖöÇç]|[^\u0000-\u00FF]/.test(text || "");
  }

  function pickOverlayFont(ov, fonts) {
    if (ov.replacesPdf || needsUnicodeFont(ov.text) || !ov.pdfStd || !fonts[ov.pdfStd]) return fonts.unicode;
    const italic = !!ov.italic;
    const bold = !!ov.bold;
    if (ov.pdfStd === "Times") {
      if (bold && italic) return fonts.TimesBoldItalic;
      if (bold) return fonts.TimesBold;
      if (italic) return fonts.TimesItalic;
      return fonts.Times;
    }
    if (ov.pdfStd === "Courier") {
      if (bold && italic) return fonts.CourierBoldOblique;
      if (bold) return fonts.CourierBold;
      if (italic) return fonts.CourierOblique;
      return fonts.Courier;
    }
    if (bold && italic) return fonts.HelveticaBoldOblique;
    if (bold) return fonts.HelveticaBold;
    if (italic) return fonts.HelveticaOblique;
    return fonts.Helvetica;
  }

  async function embedStandardFonts(pdfDoc) {
    const { StandardFonts } = window.PDFLib;
    const unicode = await embedTurkishFont(pdfDoc);
    return {
      unicode,
      Helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
      HelveticaBold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
      HelveticaOblique: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
      HelveticaBoldOblique: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
      Times: await pdfDoc.embedFont(StandardFonts.TimesRoman),
      TimesBold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      TimesItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
      TimesBoldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
      Courier: await pdfDoc.embedFont(StandardFonts.Courier),
      CourierBold: await pdfDoc.embedFont(StandardFonts.CourierBold),
      CourierOblique: await pdfDoc.embedFont(StandardFonts.CourierOblique),
      CourierBoldOblique: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
    };
  }

  function focusTextOverlay(id, selectAll) {
    requestAnimationFrame(() => {
      const el = els.overlay.querySelector('.ov-text[data-id="' + id + '"] textarea')
        || els.overlay.querySelector('.ov-text[data-id="' + id + '"] .ov-text-body')
        || els.overlay.querySelector('.ov-text[data-id="' + id + '"]');
      if (!el) return;
      el.focus();
      if (selectAll && typeof el.select === "function") el.select();
    });
  }

  async function extractPageText(page) {
    state.textHits = [];
    if (!page || page.kind !== "pdf" || !window.pdfjsLib || !window.pdfjsLib.Util) return;
    try {
      const doc = await getPdfJsDoc(page.sourceId);
      const pdfPage = await doc.getPage(page.sourcePageIndex + 1);
      const rot = ((pdfPage.rotate + page.rotation) % 360 + 360) % 360;
      const vp = pdfPage.getViewport({ scale: 1, rotation: rot });
      const content = await pdfPage.getTextContent();
      const Util = window.pdfjsLib.Util;
      const styles = content.styles || {};
      for (const item of content.items) {
        const str = normalizePdfText(item.str);
        if (!str) continue;
        const style = styles[item.fontName] || {};
        const tx = Util.transform(vp.transform, item.transform);
        const fontH = Math.hypot(tx[2], tx[3]) || item.height || 10;
        const angle = Math.atan2(tx[1], tx[0]);
        const ascentFrac = style.ascent || 0.8;
        const descentFrac = style.descent != null ? Math.abs(style.descent) : Math.max(0.15, 1 - ascentFrac);
        const fontAscent = fontH * ascentFrac;
        const left = angle === 0 ? tx[4] : tx[4] + Math.sin(angle) * fontAscent;
        const top = angle === 0 ? tx[5] - fontAscent : tx[5] - Math.cos(angle) * fontAscent;
        const scaleX = Math.hypot(tx[0], tx[1]) || 1;
        const srcScale = Math.hypot(item.transform[0], item.transform[1]) || fontH || 1;
        let width = (item.width || 0) * (scaleX / srcScale);
        if (!width) width = measureTextWidth(str, fontH, { pdfStd: "Helvetica", replacesPdf: true });
        if (!width) width = str.length * fontH * 0.5;
        const boxH = fontH * (ascentFrac + descentFrac);
        const x = left / vp.width;
        const y = top / vp.height;
        const w = width / vp.width;
        const h = boxH / vp.height;
        if (w < 0.001 || h < 0.002) continue;
        const meta = fontMeta(item.fontName, style);
        const italicSkew = Math.abs(item.transform[1]) > 0.08 || Math.abs(item.transform[2]) > 0.08;
        const hit = {
          str,
          x: clamp(x, -0.05, 1),
          y: clamp(y, -0.05, 1),
          w: clamp(w, 0.002, 1.05),
          h: clamp(h, 0.002, 0.4),
          fontRatio: fontH / vp.height,
          fontName: meta.fontName,
          cssFamily: meta.cssFamily,
          pdfStd: meta.pdfStd,
          bold: meta.bold,
          italic: meta.italic || italicSkew,
          color: "#000000",
        };
        hit.color = sampleHitColor(hit) || "#000000";
        state.textHits.push(hit);
      }
    } catch (err) {
      console.warn(err);
    }
  }

  function hitCovered(hit) {
    const page = currentPage();
    if (!page) return false;
    return page.overlays.some((ov) => {
      if (ov.type !== "text") return false;
      const ox = ov.x + ov.w / 2;
      const oy = ov.y + ov.h / 2;
      return ox >= hit.x && ox <= hit.x + hit.w && oy >= hit.y && oy <= hit.y + hit.h;
    });
  }

  function cancelEditSession(silent) {
    if (!state.editSession) return;
    state.editSession = null;
    if (!silent) renderOverlays();
  }

  function openEditSession(hit, index) {
    if (!hit) return;
    if (state.editSession && state.editSession.index !== index) {
      const prev = state.editSession;
      if ((prev.draft || "") !== (prev.hit.str || "")) commitEditSession();
      else state.editSession = null;
    }
    if (state.editSession && state.editSession.index === index) {
      focusEditPop();
      return;
    }
    state.editSession = { hit, index, draft: hit.str || "" };
    state.selectedOverlayId = null;
    renderOverlays();
    focusEditPop();
  }

  function focusEditPop() {
    requestAnimationFrame(() => {
      const inp = els.overlay && els.overlay.querySelector(".pdf-edit-pop textarea");
      if (!inp) return;
      inp.focus();
      inp.select();
    });
  }

  function commitEditSession() {
    const ses = state.editSession;
    if (!ses) return;
    const next = ses.draft == null ? "" : String(ses.draft);
    const orig = ses.hit.str || "";
    const hit = ses.hit;
    state.editSession = null;
    if (next === orig) {
      renderOverlays();
      return;
    }
    beginEditPdfText(hit, next);
  }

  function beginEditPdfText(hit, newText) {
    const page = currentPage();
    if (!page || !hit) return;
    const text = newText == null ? hit.str : newText;
    pushUndo();
    const ov = {
      id: uid(),
      type: "text",
      replacesPdf: true,
      x: hit.x,
      y: hit.y,
      w: Math.max(hit.w, 0.004),
      h: Math.max(hit.h, 0.006),
      text,
      fontRatio: hit.fontRatio,
      color: hit.color || "#000000",
      cssFamily: hit.cssFamily || "Arial, Helvetica, sans-serif",
      pdfStd: hit.pdfStd || "Helvetica",
      fontName: hit.fontName || "",
      bold: !!hit.bold,
      italic: !!hit.italic,
    };
    page.overlays.push(ov);
    state.selectedOverlayId = ov.id;
    renderOverlays();
    syncToolbarFromOverlay(ov);
    focusTextOverlay(ov.id, true);
  }

  function startDrawBox(type, at) {
    const page = currentPage();
    if (!page) return;
    pushUndo();
    const ov = {
      id: uid(),
      type,
      x: at.x,
      y: at.y,
      w: 0.01,
      h: 0.01,
      fill: type === "redact" ? state.settings.redactColor : "#fde047",
    };
    page.overlays.push(ov);
    state.selectedOverlayId = ov.id;
    state.drag = {
      mode: "draw",
      id: ov.id,
      startX: at.x,
      startY: at.y,
    };
    renderOverlays();
  }

  function deleteOverlay(id) {
    const page = currentPage();
    if (!page) return;
    pushUndo();
    page.overlays = page.overlays.filter((o) => o.id !== id);
    if (state.selectedOverlayId === id) state.selectedOverlayId = null;
    renderOverlays();
  }

  function movePage(id, dir) {
    const i = state.pages.findIndex((p) => p.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= state.pages.length) return;
    pushUndo();
    const tmp = state.pages[i];
    state.pages[i] = state.pages[j];
    state.pages[j] = tmp;
    renderThumbs();
    updateStatus();
  }

  function deletePage(id) {
    if (state.pages.length <= 1) {
      pushUndo();
      state.pages = [];
      state.currentPageId = null;
      state.selectedOverlayId = null;
      showDocument(false);
      renderThumbs();
      updateStatus();
      return;
    }
    pushUndo();
    const i = state.pages.findIndex((p) => p.id === id);
    state.pages.splice(i, 1);
    if (state.currentPageId === id) {
      state.currentPageId = state.pages[Math.max(0, i - 1)].id;
    }
    state.selectedOverlayId = null;
    renderAll();
  }

  function rotateCurrentPage() {
    const page = currentPage();
    if (!page) return;
    pushUndo();
    for (const ov of page.overlays) {
      const x = ov.x;
      const y = ov.y;
      const w = ov.w;
      const h = ov.h;
      ov.x = 1 - y - h;
      ov.y = x;
      ov.w = h;
      ov.h = w;
      if (ov.type === "signature") ov.rotation = (ov.rotation || 0) + 90;
    }
    page.rotation = (page.rotation + 90) % 360;
    state.selectedOverlayId = null;
    renderAll();
  }

  async function renderAll() {
    showDocument(state.pages.length > 0);
    updateStatus();
    renderThumbs();
    await renderMain();
  }

  async function renderThumbs() {
    els.thumbList.innerHTML = "";
    els.thumbsEmpty.hidden = state.pages.length > 0;
    els.pageCount.textContent = String(state.pages.length);
    for (let i = 0; i < state.pages.length; i++) {
      const page = state.pages[i];
      const card = document.createElement("div");
      card.className = "thumb-card" + (page.id === state.currentPageId ? " is-active" : "");
      card.innerHTML =
        '<button type="button" class="thumb-hit" data-id="' +
        page.id +
        '"><canvas width="160" height="220"></canvas></button>' +
        '<div class="thumb-meta"><span>Sayfa ' +
        (i + 1) +
        '</span><span class="thumb-actions">' +
        '<button type="button" class="icon-btn" data-act="up" data-id="' +
        page.id +
        '" title="Yukarı taşı" ' +
        (i === 0 ? "disabled" : "") +
        ">↑</button>" +
        '<button type="button" class="icon-btn" data-act="down" data-id="' +
        page.id +
        '" title="Aşağı taşı" ' +
        (i === state.pages.length - 1 ? "disabled" : "") +
        ">↓</button>" +
        '<button type="button" class="icon-btn danger" data-act="del" data-id="' +
        page.id +
        '" title="Sayfayı sil">✕</button>' +
        "</span></div>";
      els.thumbList.appendChild(card);
      const canvas = card.querySelector("canvas");
      renderThumb(page, canvas).catch(() => {});
    }
  }

  async function renderThumb(page, canvas) {
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (page.kind === "image") {
      const img = await loadImage(page.imageDataUrl);
      drawImagePage(ctx, img, page.rotation, canvas.width, canvas.height);
      return;
    }
    const doc = await getPdfJsDoc(page.sourceId);
    const pdfPage = await doc.getPage(page.sourcePageIndex + 1);
    const rot = ((pdfPage.rotate + page.rotation) % 360 + 360) % 360;
    const base = pdfPage.getViewport({ scale: 1, rotation: rot });
    const scale = Math.min(canvas.width / base.width, canvas.height / base.height);
    const vp = pdfPage.getViewport({ scale, rotation: rot });
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    await pdfPage.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
  }

  function drawImagePage(ctx, img, rotation, cssW, cssH) {
    const rot = ((rotation % 360) + 360) % 360;
    ctx.save();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.translate(cssW / 2, cssH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const unW = rot === 90 || rot === 270 ? cssH : cssW;
    const unH = rot === 90 || rot === 270 ? cssW : cssH;
    ctx.translate(-unW / 2, -unH / 2);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, unW, unH);
    const margin = Math.min(unW, unH) * 0.035;
    const maxW = unW - margin * 2;
    const maxH = unH - margin * 2;
    const s = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    ctx.drawImage(img, (unW - dw) / 2, (unH - dh) / 2, dw, dh);
    ctx.restore();
  }

  async function renderMain() {
    const page = currentPage();
    const token = ++state.renderToken;
    if (!page) {
      showDocument(false);
      return;
    }
    showDocument(true);
    const wrap = els.scroll;
    const availW = Math.max(280, wrap.clientWidth - 56);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = els.canvas;
    const ctx = canvas.getContext("2d");

    if (page.kind === "image") {
      const rot = ((page.rotation % 360) + 360) % 360;
      const visW = rot === 90 || rot === 270 ? A4.h : A4.w;
      const visH = rot === 90 || rot === 270 ? A4.w : A4.h;
      const scale = Math.max(0.45, Math.min(availW / visW, 1.85));
      const cssW = visW * scale;
      const cssH = visH * scale;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = cssW + "px";
      canvas.style.height = cssH + "px";
      els.overlay.style.width = cssW + "px";
      els.overlay.style.height = cssH + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const img = await loadImage(page.imageDataUrl);
      if (token !== state.renderToken) return;
      drawImagePage(ctx, img, page.rotation, cssW, cssH);
      state.textHits = [];
      renderOverlays();
      return;
    }

    const doc = await getPdfJsDoc(page.sourceId);
    if (token !== state.renderToken) return;
    const pdfPage = await doc.getPage(page.sourcePageIndex + 1);
    const rot = ((pdfPage.rotate + page.rotation) % 360 + 360) % 360;
    const base = pdfPage.getViewport({ scale: 1, rotation: rot });
    const scale = Math.max(0.45, Math.min(availW / base.width, 1.85));
    const vp = pdfPage.getViewport({ scale: scale * dpr, rotation: rot });
    canvas.width = vp.width;
    canvas.height = vp.height;
    canvas.style.width = vp.width / dpr + "px";
    canvas.style.height = vp.height / dpr + "px";
    els.overlay.style.width = canvas.style.width;
    els.overlay.style.height = canvas.style.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
    if (token !== state.renderToken) return;
    await extractPageText(page);
    if (token !== state.renderToken) return;
    renderOverlays();
  }

  function fontPxFor(ov) {
    const layer = overlayLayerSize();
    const h = Math.max(1, layer.h);
    const preferred = (ov.fontRatio || 0.02) * h;
    if (!ov.replacesPdf) return Math.max(8, preferred);
    const boxH = Math.max(1, ov.h * h);
    const boxW = Math.max(1, ov.w * layer.w);
    let px = Math.min(preferred, boxH);
    const text = String(ov.text || "").replace(/\n/g, " ");
    const tw = measureTextWidth(text, px, ov);
    if (tw > boxW && tw > 0.1) px *= boxW / tw;
    return Math.max(3, px);
  }

  function syncToolbarFromOverlay(ov) {
    if (!ov || ov.type !== "text") return;
    state.syncingToolbar = true;
    try {
      const px = Math.round(fontPxFor(ov));
      if (els.fontSize) els.fontSize.value = String(clamp(px, 8, 72));
      if (els.fontSizeVal) els.fontSizeVal.textContent = px + " px";
      if (els.textColor && ov.color) {
        const opt = Array.from(els.textColor.options || []).some((o) => o.value.toLowerCase() === ov.color.toLowerCase());
        if (opt) els.textColor.value = ov.color;
      }
      if (els.textColorHidden && ov.color) els.textColorHidden.value = ov.color;
    } finally {
      state.syncingToolbar = false;
    }
  }

  function renderOverlays() {
    const page = currentPage();
    els.overlay.innerHTML = "";
    if (!page) return;
    for (const ov of page.overlays) {
      const el = document.createElement("div");
      el.className = "ov ov-" + ov.type + (ov.id === state.selectedOverlayId ? " is-selected" : "");
      el.dataset.id = ov.id;
      applyOverlayBox(el, ov);
      if (ov.type === "text") {
        const px = fontPxFor(ov);
        el.spellcheck = false;
        el.style.color = ov.color || "#111827";
        el.style.fontSize = px + "px";
        el.style.fontFamily = overlayFontFamily(ov);
        el.style.fontWeight = ov.bold ? "700" : "400";
        el.style.fontStyle = ov.italic ? "italic" : "normal";
        el.style.lineHeight = ov.replacesPdf ? "1" : "1.25";
        if (ov.replacesPdf) el.classList.add("replaces");
        const body = document.createElement("textarea");
        body.className = "ov-text-body";
        body.spellcheck = false;
        body.value = ov.text || "";
        body.rows = 1;
        body.setAttribute("aria-label", "Metin");
        if (ov.replacesPdf) body.setAttribute("wrap", "off");
        body.style.fontFamily = overlayFontFamily(ov);
        body.style.fontSize = px + "px";
        body.style.fontWeight = ov.bold ? "700" : "400";
        body.style.fontStyle = ov.italic ? "italic" : "normal";
        body.style.color = ov.color || "#111827";
        body.style.lineHeight = ov.replacesPdf ? "1" : "1.25";
        el.appendChild(body);
      } else if (ov.type === "redact") {
        el.style.background = ov.fill || "#ffffff";
      } else if (ov.type === "highlight") {
        el.style.background = "rgba(253, 224, 71, 0.45)";
      } else if (ov.type === "signature") {
        const img = document.createElement("img");
        img.alt = "İmza";
        img.draggable = false;
        img.src = ov.imageDataUrl || state.signatureDataUrl || "";
        el.appendChild(img);
      }
      if (ov.id === state.selectedOverlayId) {
        const resize = document.createElement("div");
        resize.className = "handle handle-resize";
        resize.dataset.handle = "resize";
        el.appendChild(resize);
        const del = document.createElement("button");
        del.type = "button";
        del.className = "ov-del";
        del.dataset.handle = "delete";
        del.title = "Sil";
        del.textContent = "✕";
        el.appendChild(del);
        if (ov.type === "signature") {
          const rot = document.createElement("div");
          rot.className = "handle handle-rotate";
          rot.dataset.handle = "rotate";
          rot.title = "Döndür";
          rot.textContent = "↻";
          el.appendChild(rot);
        }
      }
      els.overlay.appendChild(el);
    }
    if (state.tool === "edit") {
      state.textHits.forEach((hit, i) => {
        if (hitCovered(hit)) return;
        const hitEl = document.createElement("div");
        hitEl.className = "pdf-text-hit";
        if (state.editSession && state.editSession.index === i) hitEl.classList.add("is-editing");
        hitEl.dataset.hit = String(i);
        hitEl.title = "Düzenle: " + (hit.str || "");
        hitEl.style.left = hit.x * 100 + "%";
        hitEl.style.top = hit.y * 100 + "%";
        hitEl.style.width = hit.w * 100 + "%";
        hitEl.style.height = hit.h * 100 + "%";
        els.overlay.appendChild(hitEl);
      });
      if (state.editSession && state.editSession.hit) {
        const hit = state.editSession.hit;
        const pop = document.createElement("div");
        pop.className = "pdf-edit-pop";
        if (hit.x > 0.52) {
          pop.style.left = "auto";
          pop.style.right = Math.max(0, (1 - hit.x - hit.w) * 100) + "%";
        } else {
          pop.style.left = Math.max(0, hit.x * 100) + "%";
        }
        if (hit.y + hit.h > 0.78) {
          pop.style.top = "auto";
          pop.style.bottom = Math.max(0, (1 - hit.y) * 100) + "%";
        } else {
          pop.style.top = Math.min(96, (hit.y + hit.h) * 100) + "%";
        }
        pop.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        const lab = document.createElement("div");
        lab.className = "pdf-edit-pop-label";
        lab.textContent = "Yazıyı buradan düzeltin. Tıklamak belgeyi değiştirmez.";
        const ta = document.createElement("textarea");
        ta.rows = 2;
        ta.value = state.editSession.draft || "";
        ta.setAttribute("aria-label", "Düzeltilecek yazı");
        const actions = document.createElement("div");
        actions.className = "pdf-edit-pop-actions";
        const apply = document.createElement("button");
        apply.type = "button";
        apply.textContent = "Uygula";
        apply.addEventListener("click", (ev) => {
          ev.preventDefault();
          commitEditSession();
        });
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "pdf-edit-pop-cancel";
        cancel.textContent = "Vazgeç";
        cancel.addEventListener("click", (ev) => {
          ev.preventDefault();
          cancelEditSession();
        });
        actions.appendChild(apply);
        actions.appendChild(cancel);
        pop.appendChild(lab);
        pop.appendChild(ta);
        pop.appendChild(actions);
        els.overlay.appendChild(pop);
      }
    }
  }

  function applyOverlayBox(el, ov) {
    el.style.left = ov.x * 100 + "%";
    el.style.top = ov.y * 100 + "%";
    el.style.width = ov.w * 100 + "%";
    el.style.height = ov.h * 100 + "%";
    el.style.transform = ov.type === "signature" && ov.rotation ? "rotate(" + ov.rotation + "deg)" : "";
  }

  function findOverlay(id) {
    const page = currentPage();
    return page ? page.overlays.find((o) => o.id === id) : null;
  }

  function onOverlayPointerDown(e) {
    if (e.button != null && e.button !== 0) return;
    const page = currentPage();
    if (!page) return;
    const handle = e.target.closest("[data-handle]");
    const hitEl = e.target.closest(".pdf-text-hit");
    const ovEl = e.target.closest(".ov");
    const at = clientToNorm(e.clientX, e.clientY);

    if (e.target.closest(".pdf-edit-pop")) return;

    if (hitEl) {
      e.preventDefault();
      const idx = Number(hitEl.dataset.hit);
      openEditSession(state.textHits[idx], idx);
      return;
    }

    if (handle && ovEl) {
      const id = ovEl.dataset.id;
      const ov = findOverlay(id);
      if (!ov) return;
      if (handle.dataset.handle === "delete") {
        e.preventDefault();
        deleteOverlay(id);
        return;
      }
      e.preventDefault();
      state.selectedOverlayId = id;
      pushUndo();
      state.drag = {
        mode: handle.dataset.handle,
        id,
        startX: at.x,
        startY: at.y,
        orig: { x: ov.x, y: ov.y, w: ov.w, h: ov.h, rotation: ov.rotation || 0 },
        aspect: ov.w / Math.max(0.0001, ov.h),
      };
      e.target.setPointerCapture?.(e.pointerId);
      renderOverlays();
      return;
    }

    if (ovEl) {
      const id = ovEl.dataset.id;
      const ov = findOverlay(id);
      if (!ov) return;
      const already = state.selectedOverlayId === id;
      state.selectedOverlayId = id;
      if (ov.type === "text") {
        if (!already) renderOverlays();
        syncToolbarFromOverlay(ov);
        state.drag = {
          mode: "maybe-text",
          id,
          startX: at.x,
          startY: at.y,
          clientX: e.clientX,
          clientY: e.clientY,
          orig: { x: ov.x, y: ov.y, w: ov.w, h: ov.h, rotation: ov.rotation || 0 },
        };
        return;
      }
      e.preventDefault();
      pushUndo();
      state.drag = {
        mode: "move",
        id,
        startX: at.x,
        startY: at.y,
        orig: { x: ov.x, y: ov.y, w: ov.w, h: ov.h, rotation: ov.rotation || 0 },
      };
      if (!already) renderOverlays();
      return;
    }

    if (state.editSession) {
      const ses = state.editSession;
      if ((ses.draft || "") !== (ses.hit.str || "")) commitEditSession();
      else cancelEditSession();
      return;
    }

    state.selectedOverlayId = null;
    renderOverlays();
    if (state.tool === "text") {
      addTextOverlay(at);
    } else if (state.tool === "redact" || state.tool === "highlight") {
      startDrawBox(state.tool, at);
    } else if (state.tool === "signature") {
      stampSignature(at);
    }
  }

  function onPointerMove(e) {
    const drag = state.drag;
    if (!drag) return;
    const ov = findOverlay(drag.id);
    const el = els.overlay.querySelector('.ov[data-id="' + drag.id + '"]');
    if (!ov || !el) return;
    if (drag.mode === "maybe-text") {
      const dist = Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY);
      if (dist < 6) return;
      pushUndo();
      drag.mode = "move";
      el.blur();
    }
    const at = clientToNorm(e.clientX, e.clientY);
    if (drag.mode === "draw") {
      const x1 = drag.startX;
      const y1 = drag.startY;
      ov.x = Math.min(x1, at.x);
      ov.y = Math.min(y1, at.y);
      ov.w = Math.abs(at.x - x1);
      ov.h = Math.abs(at.y - y1);
    } else if (drag.mode === "move") {
      const dx = at.x - drag.startX;
      const dy = at.y - drag.startY;
      ov.x = clamp(drag.orig.x + dx, 0, 1 - ov.w);
      ov.y = clamp(drag.orig.y + dy, 0, 1 - ov.h);
    } else if (drag.mode === "resize") {
      const dx = at.x - drag.startX;
      const dy = at.y - drag.startY;
      ov.w = clamp(drag.orig.w + dx, 0.02, 1 - drag.orig.x);
      if (ov.type === "signature") {
        const layer = overlayLayerSize();
        const aspect = state.signatureAspect || drag.aspect * (layer.w / Math.max(1, layer.h));
        ov.h = clamp((ov.w * layer.w) / Math.max(0.01, aspect) / Math.max(1, layer.h), 0.02, 1 - drag.orig.y);
      } else {
        ov.h = clamp(drag.orig.h + dy, 0.015, 1 - drag.orig.y);
      }
    } else if (drag.mode === "rotate") {
      const cx = drag.orig.x + drag.orig.w / 2;
      const cy = drag.orig.y + drag.orig.h / 2;
      const ang = (Math.atan2(at.y - cy, at.x - cx) * 180) / Math.PI;
      ov.rotation = ang + 90;
    }
    applyOverlayBox(el, ov);
    if (ov.type === "text") el.style.fontSize = fontPxFor(ov) + "px";
  }

  function onPointerUp() {
    if (!state.drag) return;
    const drag = state.drag;
    const ov = findOverlay(drag.id);
    state.drag = null;
    if (drag.mode === "maybe-text") {
      const el = els.overlay.querySelector('.ov-text[data-id="' + drag.id + '"] textarea')
        || els.overlay.querySelector('.ov-text[data-id="' + drag.id + '"]');
      if (el) el.focus();
      return;
    }
    if (ov && drag.mode === "draw") {
      if (ov.w < 0.012 || ov.h < 0.01) {
        ov.w = 0.18;
        ov.h = 0.04;
      }
      renderOverlays();
    }
  }

  function drawEmbeddedRotated(page, embedded, origW, origH, rotCW) {
    const { degrees } = window.PDFLib;
    const rot = ((rotCW % 360) + 360) % 360;
    if (rot === 0) {
      page.drawPage(embedded, { x: 0, y: 0, width: origW, height: origH });
    } else if (rot === 90) {
      page.drawPage(embedded, { x: 0, y: origW, width: origW, height: origH, rotate: degrees(270) });
    } else if (rot === 180) {
      page.drawPage(embedded, { x: origW, y: origH, width: origW, height: origH, rotate: degrees(180) });
    } else if (rot === 270) {
      page.drawPage(embedded, { x: origH, y: 0, width: origW, height: origH, rotate: degrees(90) });
    }
  }

  function wrapText(font, text, size, maxWidth) {
    const paragraphs = String(text || "").split("\n");
    const lines = [];
    for (const para of paragraphs) {
      const words = para.split(" ");
      let line = "";
      for (const word of words) {
        const test = line ? line + " " + word : word;
        if (font.widthOfTextAtSize(test, size) <= maxWidth) line = test;
        else {
          if (line) lines.push(line);
          if (font.widthOfTextAtSize(word, size) <= maxWidth) line = word;
          else {
            let chunk = "";
            for (const ch of word) {
              const t2 = chunk + ch;
              if (font.widthOfTextAtSize(t2, size) <= maxWidth) chunk = t2;
              else {
                if (chunk) lines.push(chunk);
                chunk = ch;
              }
            }
            line = chunk;
          }
        }
      }
      lines.push(line);
    }
    return lines.length ? lines : [""];
  }

  function drawImageCentered(page, image, cx, cy, w, h, cssDeg) {
    const { degrees } = window.PDFLib;
    const theta = (-cssDeg * Math.PI) / 180;
    const x = cx - (w / 2) * Math.cos(theta) + (h / 2) * Math.sin(theta);
    const y = cy - (w / 2) * Math.sin(theta) - (h / 2) * Math.cos(theta);
    page.drawImage(image, {
      x,
      y,
      width: w,
      height: h,
      rotate: degrees(-cssDeg),
    });
  }

  async function embedTurkishFont(pdfDoc) {
    const fk = await ensureFontkit();
    const fontkitObj = fk && fk.create ? fk : fk && fk.default ? fk.default : window.fontkit;
    pdfDoc.registerFontkit(fontkitObj);
    const bytes = await getFontBytes();
    return pdfDoc.embedFont(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes, { subset: true });
  }

  async function rasterizeImagePage(page) {
    const rot = ((page.rotation % 360) + 360) % 360;
    const visW = rot === 90 || rot === 270 ? A4.h : A4.w;
    const visH = rot === 90 || rot === 270 ? A4.w : A4.h;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(visW * scale);
    canvas.height = Math.round(visH * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    const img = await loadImage(page.imageDataUrl);
    drawImagePage(ctx, img, page.rotation, visW, visH);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      width: visW,
      height: visH,
    };
  }

  async function drawOverlaysOnPage(pdfPage, pageModel, pdfW, pdfH, font, pdfDoc, rgb) {
    const ordered = pageModel.overlays.slice().sort((a, b) => {
      const rank = { highlight: 0, redact: 1, text: 2, signature: 3 };
      return (rank[a.type] || 0) - (rank[b.type] || 0);
    });
    for (const ov of ordered) {
      const x = ov.x * pdfW;
      const w = ov.w * pdfW;
      const h = ov.h * pdfH;
      const y = (1 - ov.y - ov.h) * pdfH;
      if (ov.type === "highlight") {
        pdfPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: rgb(1, 0.92, 0.23),
          opacity: 0.38,
          borderWidth: 0,
        });
      } else if (ov.type === "redact") {
        const c = hexToRgb(ov.fill || "#ffffff");
        pdfPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: rgb(c.r, c.g, c.b),
          borderWidth: 0,
        });
      } else if (ov.type === "text") {
        if (ov.replacesPdf) {
          pdfPage.drawRectangle({
            x: x - 0.4,
            y: y - 0.4,
            width: w + 0.8,
            height: h + 0.8,
            color: rgb(1, 1, 1),
            borderWidth: 0,
          });
        }
        const usedFont = pickOverlayFont(ov, font);
        const color = hexToRgb(ov.color || "#111827");
        const raw = ov.text || "";
        if (ov.replacesPdf) {
          const line = raw.replace(/\n/g, " ");
          let size = Math.max(4, (ov.fontRatio || 0.02) * pdfH);
          size = Math.min(size, Math.max(4, h * 0.98));
          try {
            const tw = usedFont.widthOfTextAtSize(line, size);
            if (tw > w && tw > 0.1) size *= w / tw;
          } catch (_) {}
          size = Math.max(3.5, size);
          pdfPage.drawText(line, {
            x,
            y: y + h - size * 0.8,
            size,
            font: usedFont,
            color: rgb(color.r, color.g, color.b),
          });
        } else {
          const size = Math.max(5, (ov.fontRatio || 0.02) * pdfH);
          const lines = wrapText(usedFont, raw, size, Math.max(8, w));
          const lineH = size * (ov.italic ? 1.2 : 1.15);
          lines.forEach((line, i) => {
            pdfPage.drawText(line, {
              x: x + 0.4,
              y: y + h - size - i * lineH,
              size,
              font: usedFont,
              color: rgb(color.r, color.g, color.b),
            });
          });
        }
      } else if (ov.type === "signature" && (ov.imageDataUrl || state.signatureDataUrl)) {
        const png = await pdfDoc.embedPng(dataUrlToBytes(ov.imageDataUrl || state.signatureDataUrl));
        const cx = (ov.x + ov.w / 2) * pdfW;
        const cy = (1 - (ov.y + ov.h / 2)) * pdfH;
        drawImageCentered(pdfPage, png, cx, cy, w, h, ov.rotation || 0);
      }
    }
  }

  async function flattenPdf() {
    await ensurePdfLib();
    const { PDFDocument, rgb } = window.PDFLib;
    const out = await PDFDocument.create();
    const font = await embedStandardFonts(out);
    const srcCache = {};

    async function loadSrc(id) {
      if (!srcCache[id]) srcCache[id] = await PDFDocument.load(state.sources[id]);
      return srcCache[id];
    }

    for (const page of state.pages) {
      if (page.kind === "image") {
        const raster = await rasterizeImagePage(page);
        const img = await out.embedPng(raster.bytes);
        const pdfPage = out.addPage([raster.width, raster.height]);
        pdfPage.drawImage(img, { x: 0, y: 0, width: raster.width, height: raster.height });
        await drawOverlaysOnPage(pdfPage, page, raster.width, raster.height, font, out, rgb);
        continue;
      }
      const src = await loadSrc(page.sourceId);
      const srcPage = src.getPages()[page.sourcePageIndex];
      const srcRot = srcPage.getRotation().angle;
      const totalRot = ((srcRot + page.rotation) % 360 + 360) % 360;
      const { width, height } = srcPage.getSize();
      const visW = totalRot === 90 || totalRot === 270 ? height : width;
      const visH = totalRot === 90 || totalRot === 270 ? width : height;
      const pdfPage = out.addPage([visW, visH]);
      const [emb] = await out.embedPages([srcPage]);
      drawEmbeddedRotated(pdfPage, emb, width, height, totalRot);
      await drawOverlaysOnPage(pdfPage, page, visW, visH, font, out, rgb);
    }
    return out.save();
  }

  const PDF_PICKER_OPTS = {
    types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }],
    excludeAcceptAllOption: false,
  };

  async function writeToHandle(handle, bytes) {
    if (!handle) throw new Error("Kayıt konumu yok");
    if (handle.queryPermission) {
      let perm = await handle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted" && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: "readwrite" });
      }
      if (perm !== "granted") throw new Error("Dosyaya yazma izni verilmedi");
    }
    const writable = await handle.createWritable();
    await writable.write(bytes);
    await writable.close();
  }

  async function pickAndOpenPdf(merge) {
    if (window.showOpenFilePicker) {
      try {
        const handles = await window.showOpenFilePicker({
          ...PDF_PICKER_OPTS,
          multiple: !!merge,
        });
        if (!handles || !handles.length) return;
        const files = [];
        for (const handle of handles) {
          files.push(await handle.getFile());
        }
        if (!merge) state.saveHandle = handles[0];
        else if (!state.saveHandle) state.saveHandle = handles[0];
        await openPdfFiles(files, merge);
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    if (merge && state.pages.length) els.fileMerge && els.fileMerge.click();
    else els.fileOpen && els.fileOpen.click();
  }

  function downloadBytes(bytes, name) {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function savePdf(asCopy) {
    if (!state.pages.length) {
      toast("Kaydedilecek belge yok");
      return;
    }
    await withBusy(async () => {
      const bytes = await flattenPdf();
      if (!asCopy) {
        if (state.saveHandle) {
          await writeToHandle(state.saveHandle, bytes);
          toast("Orijinal dosyanın üzerine kaydedildi: " + state.fileName);
          return;
        }
        if (window.showSaveFilePicker) {
          try {
            const handle = await window.showSaveFilePicker({
              ...PDF_PICKER_OPTS,
              suggestedName: state.fileName || "belge.pdf",
            });
            state.saveHandle = handle;
            if (handle.name) state.fileName = handle.name.replace(/\.[^.]+$/i, "") + ".pdf";
            await writeToHandle(handle, bytes);
            updateStatus();
            toast("Kaydedildi: " + state.fileName);
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
      }
      const name = asCopy
        ? (state.fileName || "belge.pdf").replace(/\.pdf$/i, "") + "-duzenlendi.pdf"
        : state.fileName || "belge.pdf";
      downloadBytes(bytes, name);
      toast(asCopy ? "Kopya indirildi" : "PDF indirildi (tarayıcı orijinalin üzerine yazamadı)");
    }).catch((err) => {
      console.error(err);
      toast(err.message || "PDF kaydedilemedi");
    });
  }

  async function printPdf() {
    if (!state.pages.length) {
      toast("Yazdırılacak belge yok");
      return;
    }
    await withBusy(async () => {
      const bytes = await flattenPdf();
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.src = url;
      document.body.appendChild(iframe);
      const cleanup = () => {
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 2000);
      };
      iframe.onload = () => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch (_) {
          window.open(url, "_blank");
        }
        cleanup();
      };
      setTimeout(() => {
        try {
          iframe.contentWindow.print();
        } catch (_) {}
      }, 1200);
    }).catch((err) => {
      console.error(err);
      toast("Yazdırma hazırlanamadı");
    });
  }

  function on(el, ev, fn) {
    if (el) el.addEventListener(ev, fn);
  }

  function bindEvents() {
    const openPdfPicker = () => pickAndOpenPdf(false);
    on(els.open, "click", openPdfPicker);
    on(els.openEmpty, "click", openPdfPicker);
    const mergeClick = () => pickAndOpenPdf(!!state.pages.length);
    on(els.merge, "click", mergeClick);
    on(els.mergeSide, "click", mergeClick);
    on(els.photo, "click", () => els.filePhoto && els.filePhoto.click());
    on(els.photoSide, "click", () => els.filePhoto && els.filePhoto.click());
    on(els.rotate, "click", rotateCurrentPage);
    on(els.undo, "click", undo);
    on(els.print, "click", printPdf);
    on(els.save, "click", () => savePdf(false));
    on(els.saveAs, "click", () => savePdf(true));
    on(els.sigUpload, "click", () => els.fileSig && els.fileSig.click());
    on(els.sigStamp, "click", () => stampSignature());
    on(els.sigClear, "click", () => {
      clearSignature();
      toast("Kayıtlı imza silindi");
    });

    on(els.fileOpen, "change", (e) => {
      state.saveHandle = null;
      openPdfFiles(e.target.files, false);
      e.target.value = "";
    });
    on(els.fileMerge, "change", (e) => {
      openPdfFiles(e.target.files, true);
      e.target.value = "";
    });
    on(els.filePhoto, "change", (e) => {
      addPhotoFiles(e.target.files);
      e.target.value = "";
    });
    on(els.fileSig, "change", (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) handleSignatureFile(file).catch(() => toast("İmza işlenemedi"));
    });

    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tool = btn.dataset.tool;
        setTool(tool);
        if (tool === "signature") {
          if (!state.signatureDataUrl) els.fileSig && els.fileSig.click();
          else stampSignature();
        }
        if (tool === "edit") {
          if (!state.pages.length) toast("Önce bir PDF açın");
          else {
            extractPageText(currentPage()).then(() => {
              renderOverlays();
              if (!state.textHits.length) toast("Bu sayfada düzenlenecek yazı yok");
            });
          }
        }
      });
    });

    const applyFontSize = () => {
      if (state.syncingToolbar) return;
      state.settings.fontSize = Number(els.fontSize.value) || 16;
      if (els.fontSizeVal) els.fontSizeVal.textContent = state.settings.fontSize + " px";
      const ov = findOverlay(state.selectedOverlayId);
      if (ov && ov.type === "text") {
        const h = overlayLayerSize().h;
        ov.fontRatio = state.settings.fontSize / Math.max(1, h);
        renderOverlays();
      }
    };
    on(els.fontSize, "input", applyFontSize);
    on(els.fontSize, "change", applyFontSize);
    const applyTextColor = () => {
      if (state.syncingToolbar) return;
      state.settings.textColor = els.textColor.value;
      if (els.textColorHidden) els.textColorHidden.value = state.settings.textColor;
      const ov = findOverlay(state.selectedOverlayId);
      if (ov && ov.type === "text") {
        ov.color = state.settings.textColor;
        renderOverlays();
      }
    };
    on(els.textColor, "input", applyTextColor);
    on(els.textColor, "change", applyTextColor);
    on(els.redactColor, "change", () => {
      state.settings.redactColor = els.redactColor.value;
      const ov = findOverlay(state.selectedOverlayId);
      if (ov && ov.type === "redact") {
        ov.fill = state.settings.redactColor;
        renderOverlays();
      }
    });

    on(els.thumbList, "click", (e) => {
      const btn = e.target.closest("[data-id]");
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      if (act === "up") movePage(id, -1);
      else if (act === "down") movePage(id, 1);
      else if (act === "del") deletePage(id);
      else if (id !== state.currentPageId) {
        cancelEditSession(true);
        state.currentPageId = id;
        state.selectedOverlayId = null;
        renderAll();
      }
    });

    on(els.overlay, "pointerdown", onOverlayPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    on(els.overlay, "input", (e) => {
      const popTa = e.target.closest(".pdf-edit-pop textarea");
      if (popTa && state.editSession) {
        state.editSession.draft = popTa.value;
        return;
      }
      const body = e.target.closest("textarea.ov-text-body");
      const el = e.target.closest(".ov-text");
      if (!el || !body) return;
      const ov = findOverlay(el.dataset.id);
      if (!ov) return;
      ov.text = body.value;
      if (ov.replacesPdf) {
        const px = fontPxFor(ov);
        el.style.fontSize = px + "px";
        body.style.fontSize = px + "px";
      }
    });
    on(els.overlay, "keydown", (e) => {
      if (e.target.closest(".pdf-edit-pop")) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          commitEditSession();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancelEditSession();
        }
        return;
      }
      const ta = e.target.closest("textarea.ov-text-body");
      if (!ta) return;
      const wrap = ta.closest(".ov-text");
      const ov = wrap ? findOverlay(wrap.dataset.id) : null;
      if (e.key === "Enter" && !e.shiftKey) {
        if (ov && ov.replacesPdf) e.preventDefault();
      }
    });

    window.addEventListener("keydown", (e) => {
      const typing = e.target && (e.target.isContentEditable || /input|textarea|select/i.test(e.target.tagName));
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (!typing) {
          e.preventDefault();
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        savePdf(false);
        return;
      }
      if (!typing && (e.key === "Delete" || e.key === "Backspace") && state.selectedOverlayId) {
        e.preventDefault();
        deleteOverlay(state.selectedOverlayId);
      }
      if (e.key === "Escape" && state.editSession) {
        e.preventDefault();
        cancelEditSession();
        return;
      }
      if (!typing && e.key === "Escape") {
        state.selectedOverlayId = null;
        renderOverlays();
      }
    });

    ["dragenter", "dragover"].forEach((type) => {
      on(els.scroll, type, (e) => {
        e.preventDefault();
        els.scroll.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((type) => {
      on(els.scroll, type, (e) => {
        e.preventDefault();
        if (type === "dragleave") els.scroll.classList.remove("is-dragover");
      });
    });
    on(els.scroll, "drop", (e) => {
      els.scroll.classList.remove("is-dragover");
      const dt = e.dataTransfer;
      const files = dt && dt.files;
      if (!files || !files.length) return;
      const images = Array.from(files).filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g)$/i.test(f.name));
      const others = Array.from(files).filter((f) => !images.includes(f));
      const merge = state.pages.length > 0 && others.length > 0;
      const grabHandles = async () => {
        if (!dt.items || !dt.items[0] || !dt.items[0].getAsFileSystemHandle) return;
        try {
          for (const item of dt.items) {
            if (item.kind !== "file") continue;
            const handle = await item.getAsFileSystemHandle();
            if (handle && handle.kind === "file" && /\.pdf$/i.test(handle.name || "")) {
              if (!merge) state.saveHandle = handle;
              else if (!state.saveHandle) state.saveHandle = handle;
              break;
            }
          }
        } catch (_) {}
      };
      grabHandles().then(() => {
        if (others.length) openPdfFiles(others, merge);
        if (images.length) addPhotoFiles(images);
      });
    });

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.pages.length) renderMain();
      }, 120);
    });
  }

  async function init() {
    try {
      setTool(null);
      loadStoredSignature();
      bindEvents();
      updateStatus();
    } catch (err) {
      console.error(err);
      toast("Araç başlatılamadı");
    }
    ensurePdfJs()
      .then(() => {
        const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
        idle(() => {
          ensurePdfLib().catch(() => {});
          getFontBytes().catch(() => {});
          if (document.fonts && document.fonts.load) {
            document.fonts.load('12px IklimPdfSans').catch(() => {});
          }
        });
      })
      .catch(() => toast("PDF önizleme kütüphanesi yüklenemedi"));
  }

  init();
})();
