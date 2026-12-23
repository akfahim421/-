(() => {
  const CARD_W = 1080;
  const CARD_H = 1350;
  const DEFAULT_MSG = "আমার এলাকা, আমার গর্ব—আমি আছি এই পথচলায়।";

  const BRAND_COLORS = {
    emerald: "#0B5D3B",
    forest: "#073B27",
    mintBg: "#F4F8F5",
    gold: "#D99B26",
    goldLight: "#F0C96D",
    white: "#FFFFFF",
    darkText: "#12261C",
    mutedText: "#4F6358",
  };

  // DOM Elements
  const cardCanvas = document.getElementById("cardCanvas");
  const cardCtx = cardCanvas.getContext("2d");
  const canvasWrapper = document.getElementById("canvasWrapper");
  const photoInput = document.getElementById("photoInput");
  const uploadBtn = document.getElementById("uploadBtn");
  const uploadBtnText = document.getElementById("uploadBtnText");
  const reeditBtn = document.getElementById("reeditBtn");
  const nameInput = document.getElementById("nameInput");
  const messageInput = document.getElementById("messageInput");
  const charCount = document.getElementById("charCount");
  const frameGrid = document.getElementById("frameGrid");
  const downloadBtn = document.getElementById("downloadBtn");
  const toastEl = document.getElementById("toast");

  // Modal Elements
  const cropModal = document.getElementById("cropModal");
  const cropCanvas = document.getElementById("cropCanvas");
  const cropCtx = cropCanvas.getContext("2d");
  const cropStage = document.getElementById("cropStage");
  const zoomSlider = document.getElementById("zoomSlider");
  const modalPreviewCanvas = document.getElementById("modalPreviewCanvas");
  const modalPreviewCtx = modalPreviewCanvas.getContext("2d");
  const cropCloseBtn = document.getElementById("cropCloseBtn");
  const cropCancelBtn = document.getElementById("cropCancelBtn");
  const cropResetBtn = document.getElementById("cropResetBtn");
  const cropConfirmBtn = document.getElementById("cropConfirmBtn");

  // App State
  const state = {
    frame: "classic",
    name: "",
    message: DEFAULT_MSG,
    photoImg: null,
    // Committed crop transform (normalized offset relative to crop box size)
    crop: { zoom: 1, ox: 0, oy: 0 },
  };

  // Temp crop state while modal is open
  let tempCrop = { zoom: 1, ox: 0, oy: 0 };
  let tempPhotoImg = null;
  let isDragging = false;
  let lastPointer = { x: 0, y: 0 };
  let pinchStartDist = null;
  let pinchStartZoom = 1;

  // Load Brand Logo (CORS-safe embedded data URI first, fallback to logo.png)
  const logoImg = new Image();
  let logoReady = false;
  logoImg.onload = () => {
    logoReady = true;
    renderAll();
  };
  if (window.EMBEDDED_LOGO_DATA_URL) {
    logoImg.src = window.EMBEDDED_LOGO_DATA_URL;
  } else {
    logoImg.crossOrigin = "anonymous";
    logoImg.src = "logo.png";
  }

  // Helpers
  function toBanglaDigits(str) {
    const map = { 0: "০", 1: "১", 2: "২", 3: "৩", 4: "৪", 5: "৫", 6: "৬", 7: "৭", 8: "৮", 9: "৯" };
    return String(str).replace(/[0-9]/g, (d) => map[d]);
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawDotGrid(ctx, w, h, step = 36, color = "rgba(11, 93, 59, 0.055)", radius = 2.6) {
    ctx.save();
    ctx.fillStyle = color;
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function wrapTextLines(ctx, text, maxWidth) {
    const clean = (text || "").trim();
    if (!clean) return [];
    const words = clean.split(/\s+/);
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = current + " " + words[i];
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  }

  function drawLogo(ctx, cx, cy, size) {
    if (!logoReady) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = BRAND_COLORS.white;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = BRAND_COLORS.gold;
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
  }

  // Draws user photo cropped with cover-fit + normalized crop transform
  function drawCroppedPhoto(ctx, img, dx, dy, dw, dh, crop) {
    if (!img) return;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const boxSize = Math.min(dw, dh);

    // Base cover scale relative to target box
    const baseScale = Math.max(dw / iw, dh / ih);
    const scale = baseScale * crop.zoom;
    const drawW = iw * scale;
    const drawH = ih * scale;

    // Offset scaled proportionally to box size
    const ox = crop.ox * dw;
    const oy = crop.oy * dh;

    // Clamp so no empty background gaps appear inside frame
    const maxShiftX = Math.max(0, (drawW - dw) / 2);
    const maxShiftY = Math.max(0, (drawH - dh) / 2);
    const clampedX = Math.max(-maxShiftX, Math.min(maxShiftX, ox));
    const clampedY = Math.max(-maxShiftY, Math.min(maxShiftY, oy));

    const drawX = dx + (dw - drawW) / 2 + clampedX;
    const drawY = dy + (dh - drawH) / 2 + clampedY;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  }

  function drawPlaceholder(ctx, cx, cy, isDark = false) {
    ctx.save();
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.14)" : "#E7EFEA";
    ctx.fillRect(cx - 400, cy - 400, 800, 800);

    // Simple camera icon
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.75)" : "#0B5D3B";
    ctx.lineWidth = 10;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    roundRectPath(ctx, cx - 58, cy - 72, 116, 84, 16);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 30, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy - 72);
    ctx.lineTo(cx - 14, cy - 92);
    ctx.lineTo(cx + 14, cy - 92);
    ctx.lineTo(cx + 26, cy - 72);
    ctx.stroke();

    ctx.fillStyle = isDark ? "#FFFFFF" : BRAND_COLORS.forest;
    ctx.font = "700 40px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ছবি আপলোড করুন", cx, cy + 56);
    ctx.restore();
  }

  // ==================== FRAME 1: CLASSIC RING ====================
  function drawFrameClassic(ctx, opts) {
    const { photoImg, crop, name, message, isThumb } = opts;

    // Soft mint-off-white background
    const bgGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    bgGrad.addColorStop(0, "#F8FBF9");
    bgGrad.addColorStop(1, "#EAF3EE");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    drawDotGrid(ctx, CARD_W, CARD_H, 40, "rgba(11, 93, 59, 0.055)", 2.8);

    // Top-right layered emerald/gold corner ribbon
    ctx.save();
    ctx.fillStyle = BRAND_COLORS.forest;
    ctx.beginPath();
    ctx.moveTo(CARD_W - 290, 0);
    ctx.lineTo(CARD_W, 0);
    ctx.lineTo(CARD_W, 250);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(CARD_W - 318, 0);
    ctx.lineTo(CARD_W - 290, 0);
    ctx.lineTo(CARD_W, 250);
    ctx.lineTo(CARD_W, 276);
    ctx.closePath();
    ctx.fill();

    // Bottom-left layered corner ribbon
    ctx.fillStyle = BRAND_COLORS.emerald;
    ctx.beginPath();
    ctx.moveTo(0, CARD_H - 360);
    ctx.lineTo(250, CARD_H - 120);
    ctx.lineTo(0, CARD_H - 120);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(0, CARD_H - 386);
    ctx.lineTo(278, CARD_H - 120);
    ctx.lineTo(250, CARD_H - 120);
    ctx.lineTo(0, CARD_H - 360);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Top branding
    drawLogo(ctx, 130, 128, 152);
    ctx.save();
    ctx.fillStyle = BRAND_COLORS.forest;
    ctx.font = "700 44px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("পার্বতীনগর–বঙ্গাখাঁ", 228, 108);

    // Sub pill
    roundRectPath(ctx, 228, 138, 250, 44, 22);
    ctx.fillStyle = BRAND_COLORS.emerald;
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "600 24px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("কমিউনিটি গ্রুপ", 353, 161);
    ctx.restore();

    // Circular Photo Ring
    const cx = CARD_W / 2;
    const cy = 535;
    const r = 285;

    // Subtle shadow
    ctx.save();
    ctx.shadowColor = "rgba(7, 59, 39, 0.2)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 26, 0, Math.PI * 2);
    ctx.fillStyle = BRAND_COLORS.white;
    ctx.fill();
    ctx.restore();

    // Outer dashed ring
    ctx.save();
    ctx.setLineDash([12, 12]);
    ctx.strokeStyle = "rgba(11, 93, 59, 0.35)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Gold ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 22, 0, Math.PI * 2);
    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.fill();

    // Emerald ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
    ctx.fillStyle = BRAND_COLORS.emerald;
    ctx.fill();

    // Clipped photo area
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (photoImg) {
      drawCroppedPhoto(ctx, photoImg, cx - r, cy - r, r * 2, r * 2, crop);
    } else if (!isThumb) {
      drawPlaceholder(ctx, cx, cy, false);
    } else {
      ctx.fillStyle = BRAND_COLORS.emerald;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();

    if (!isThumb) {
      // Name Plate
      const displayName = (name || "").trim();
      let msgStartY = 925;
      if (displayName) {
        ctx.save();
        ctx.font = "700 48px 'Hind Siliguri', sans-serif";
        const nameW = Math.min(CARD_W - 140, Math.max(360, ctx.measureText(displayName).width + 90));
        roundRectPath(ctx, (CARD_W - nameW) / 2, 872, nameW, 84, 42);
        ctx.fillStyle = BRAND_COLORS.forest;
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = BRAND_COLORS.gold;
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(displayName, CARD_W / 2, 916, nameW - 50);
        ctx.restore();
        msgStartY = 1020;
      }

      // Message text
      ctx.save();
      ctx.fillStyle = BRAND_COLORS.forest;
      ctx.font = "700 46px 'Hind Siliguri', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapTextLines(ctx, message, CARD_W - 160);
      const lineH = 62;
      const totalH = (lines.length - 1) * lineH;
      const baseY = displayName ? msgStartY + 18 : 980;
      lines.slice(0, 3).forEach((line, idx) => {
        ctx.fillText(line, CARD_W / 2, baseY - totalH / 2 + idx * lineH);
      });
      ctx.restore();
    }

    // Bottom footer ribbon
    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.fillRect(0, CARD_H - 128, CARD_W, 8);
    ctx.fillStyle = BRAND_COLORS.forest;
    ctx.fillRect(0, CARD_H - 120, CARD_W, 120);

    ctx.save();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "600 32px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("যোগাযোগ • সহযোগিতা • উন্নয়ন", CARD_W / 2, CARD_H - 72);

    ctx.fillStyle = BRAND_COLORS.goldLight;
    ctx.font = "500 24px 'Hind Siliguri', sans-serif";
    ctx.fillText("৫ নং পার্বতীনগর  |  ৬ নং বঙ্গাখাঁ", CARD_W / 2, CARD_H - 30);
    ctx.restore();
  }

  // ==================== FRAME 2: ROYAL WAVE ====================
  function drawFrameWave(ctx, opts) {
    const { photoImg, crop, name, message, isThumb } = opts;

    // Deep emerald/forest gradient background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
    bgGrad.addColorStop(0, "#073B27");
    bgGrad.addColorStop(0.55, "#0B5D3B");
    bgGrad.addColorStop(1, "#062F1F");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Subtle decorative geometric arcs
    ctx.save();
    ctx.strokeStyle = "rgba(217, 155, 38, 0.14)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(CARD_W * 0.9, 120, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(CARD_W * 0.1, 460, 210, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    drawDotGrid(ctx, CARD_W, 920, 44, "rgba(255,255,255,0.045)", 2.5);

    // Top badge pill
    ctx.save();
    roundRectPath(ctx, (CARD_W - 470) / 2, 54, 470, 56, 28);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = BRAND_COLORS.gold;
    ctx.stroke();
    ctx.fillStyle = BRAND_COLORS.goldLight;
    ctx.font = "600 26px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("৫ নং পার্বতীনগর  •  ৬ নং বঙ্গাখাঁ", CARD_W / 2, 83);
    ctx.restore();

    // Rounded square photo container
    const px = 165;
    const py = 152;
    const ps = 750;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    roundRectPath(ctx, px - 14, py - 14, ps + 28, ps + 28, 46);
    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, px - 6, py - 6, ps + 12, ps + 12, 40);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, px, py, ps, ps, 34);
    ctx.clip();
    if (photoImg) {
      drawCroppedPhoto(ctx, photoImg, px, py, ps, ps, crop);
    } else if (!isThumb) {
      drawPlaceholder(ctx, px + ps / 2, py + ps / 2, false);
    } else {
      ctx.fillStyle = "#0F7349";
      ctx.fillRect(px, py, ps, ps);
    }
    ctx.restore();

    // Gold curved wave into white bottom section
    ctx.save();
    ctx.fillStyle = BRAND_COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(0, 995);
    ctx.bezierCurveTo(280, 920, 760, 1085, CARD_W, 965);
    ctx.lineTo(CARD_W, CARD_H);
    ctx.lineTo(0, CARD_H);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#FBFDFB";
    ctx.beginPath();
    ctx.moveTo(0, 1018);
    ctx.bezierCurveTo(280, 945, 760, 1105, CARD_W, 988);
    ctx.lineTo(CARD_W, CARD_H);
    ctx.lineTo(0, CARD_H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (!isThumb) {
      // Name pill straddling wave
      const displayName = (name || "").trim();
      if (displayName) {
        ctx.save();
        ctx.font = "700 44px 'Hind Siliguri', sans-serif";
        const nameW = Math.min(CARD_W - 140, Math.max(360, ctx.measureText(displayName).width + 86));
        roundRectPath(ctx, (CARD_W - nameW) / 2, 912, nameW, 78, 39);
        ctx.fillStyle = BRAND_COLORS.forest;
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#FFFFFF";
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(displayName, CARD_W / 2, 953, nameW - 44);
        ctx.restore();
      }

      // Message text in bottom cream area
      ctx.save();
      ctx.fillStyle = BRAND_COLORS.forest;
      ctx.font = "700 42px 'Hind Siliguri', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapTextLines(ctx, message, CARD_W - 150);
      const lineH = 54;
      lines.slice(0, 2).forEach((line, idx) => {
        ctx.fillText(line, CARD_W / 2, 1085 + idx * lineH - (lines.length > 1 ? 18 : 0));
      });
      ctx.restore();
    }

    // Bottom logo + group identity
    drawLogo(ctx, 130, 1246, 124);
    ctx.save();
    ctx.fillStyle = BRAND_COLORS.forest;
    ctx.font = "700 38px 'Hind Siliguri', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("পার্বতীনগর–বঙ্গাখাঁ কমিউনিটি গ্রুপ", 214, 1228);

    ctx.fillStyle = BRAND_COLORS.mutedText;
    ctx.font = "600 26px 'Hind Siliguri', sans-serif";
    ctx.fillText("যোগাযোগ • সহযোগিতা • উন্নয়ন", 214, 1272);
    ctx.restore();
  }

  // ==================== FRAME 3: MODERN POSTER ====================
  function drawFramePoster(ctx, opts) {
    const { photoImg, crop, name, message, isThumb } = opts;

    // Clean white background with emerald frame border
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Subtle outer border
    ctx.strokeStyle = BRAND_COLORS.emerald;
    ctx.lineWidth = 24;
    ctx.strokeRect(12, 12, CARD_W - 24, CARD_H - 24);

    // Thin inner gold border
    ctx.strokeStyle = BRAND_COLORS.gold;
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, CARD_W - 72, CARD_H - 72);

    // Photo window (large editorial rectangle)
    const px = 78;
    const py = 78;
    const pw = CARD_W - 156;
    const ph = 780;

    ctx.save();
    roundRectPath(ctx, px, py, pw, ph, 26);
    ctx.clip();
    if (photoImg) {
      drawCroppedPhoto(ctx, photoImg, px, py, pw, ph, crop);
    } else if (!isThumb) {
      drawPlaceholder(ctx, px + pw / 2, py + ph / 2, false);
    } else {
      ctx.fillStyle = BRAND_COLORS.emerald;
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.restore();

    // Subtle gold frame around photo
    roundRectPath(ctx, px, py, pw, ph, 26);
    ctx.lineWidth = 5;
    ctx.strokeStyle = BRAND_COLORS.gold;
    ctx.stroke();

    // Overlapping logo badge at bottom-left of photo
    drawLogo(ctx, 165, 845, 166);

    if (!isThumb) {
      // Name next to logo
      const displayName = (name || "").trim();
      if (displayName) {
        ctx.save();
        ctx.fillStyle = BRAND_COLORS.forest;
        ctx.font = "700 48px 'Hind Siliguri', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(displayName, 272, 916, CARD_W - 350);
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = BRAND_COLORS.forest;
        ctx.font = "700 38px 'Hind Siliguri', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("পার্বতীনগর–বঙ্গাখাঁ", 272, 916);
        ctx.restore();
      }

      // Gold accent line under name
      ctx.fillStyle = BRAND_COLORS.gold;
      ctx.fillRect(272, 954, 190, 5);
    }

    // Bottom deep emerald message panel
    roundRectPath(ctx, 64, 998, CARD_W - 128, 282, 24);
    ctx.fillStyle = BRAND_COLORS.forest;
    ctx.fill();

    if (!isThumb) {
      ctx.save();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "700 44px 'Hind Siliguri', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapTextLines(ctx, message, CARD_W - 220);
      const lineH = 60;
      const startY = 1106 - ((lines.length - 1) * lineH) / 2;
      lines.slice(0, 2).forEach((line, idx) => {
        ctx.fillText(line, CARD_W / 2, startY + idx * lineH);
      });

      // Divider inside dark card
      ctx.fillStyle = "rgba(217, 155, 38, 0.55)";
      ctx.fillRect(190, 1188, CARD_W - 380, 2);

      // Brand footer inside dark card
      ctx.fillStyle = BRAND_COLORS.goldLight;
      ctx.font = "600 28px 'Hind Siliguri', sans-serif";
      ctx.fillText("পার্বতীনগর–বঙ্গাখাঁ কমিউনিটি গ্রুপ  •  যোগাযোগ • সহযোগিতা • উন্নয়ন", CARD_W / 2, 1232, CARD_W - 180);
      ctx.restore();
    }
  }

  function renderFrameToCanvas(ctx, width, height, frameKey, opts) {
    ctx.save();
    ctx.clearRect(0, 0, width, height);
    const scaleX = width / CARD_W;
    const scaleY = height / CARD_H;
    ctx.scale(scaleX, scaleY);

    if (frameKey === "wave") {
      drawFrameWave(ctx, opts);
    } else if (frameKey === "poster") {
      drawFramePoster(ctx, opts);
    } else {
      drawFrameClassic(ctx, opts);
    }
    ctx.restore();
  }

  function renderMainCard() {
    renderFrameToCanvas(cardCtx, CARD_W, CARD_H, state.frame, {
      photoImg: state.photoImg,
      crop: state.crop,
      name: state.name,
      message: state.message,
      isThumb: false,
    });
  }

  function renderThumbnails() {
    const thumbs = frameGrid.querySelectorAll("canvas[data-thumb]");
    thumbs.forEach((cv) => {
      const key = cv.getAttribute("data-thumb");
      const tCtx = cv.getContext("2d");
      renderFrameToCanvas(tCtx, cv.width, cv.height, key, {
        photoImg: state.photoImg,
        crop: state.crop,
        name: "",
        message: "",
        isThumb: true,
      });
    });
  }

  function renderAll() {
    renderMainCard();
    renderThumbnails();
  }

  function updateCharCounter() {
    const len = messageInput.value.length;
    charCount.textContent = `${toBanglaDigits(len)}/৫০`;
  }

  // ==================== CROP MODAL LOGIC ====================
  function renderCropStage() {
    const size = cropCanvas.width;
    cropCtx.clearRect(0, 0, size, size);
    cropCtx.fillStyle = "#16241D";
    cropCtx.fillRect(0, 0, size, size);

    if (tempPhotoImg) {
      drawCroppedPhoto(cropCtx, tempPhotoImg, 0, 0, size, size, tempCrop);
    }

    // Subtle rule-of-thirds overlay guide
    cropCtx.save();
    cropCtx.strokeStyle = "rgba(255,255,255,0.28)";
    cropCtx.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const pos = (size / 3) * i;
      cropCtx.beginPath();
      cropCtx.moveTo(pos, 0);
      cropCtx.lineTo(pos, size);
      cropCtx.stroke();
      cropCtx.beginPath();
      cropCtx.moveTo(0, pos);
      cropCtx.lineTo(size, pos);
      cropCtx.stroke();
    }
    cropCtx.restore();

    // Update mini preview inside modal
    renderFrameToCanvas(
      modalPreviewCtx,
      modalPreviewCanvas.width,
      modalPreviewCanvas.height,
      state.frame,
      {
        photoImg: tempPhotoImg,
        crop: tempCrop,
        name: state.name,
        message: state.message,
        isThumb: false,
      }
    );
  }

  function clampTempCrop() {
    if (!tempPhotoImg) return;
    const iw = tempPhotoImg.naturalWidth || tempPhotoImg.width;
    const ih = tempPhotoImg.naturalHeight || tempPhotoImg.height;
    const baseScale = Math.max(1 / iw, 1 / ih);
    const drawW = iw * baseScale * tempCrop.zoom;
    const drawH = ih * baseScale * tempCrop.zoom;
    const maxOx = Math.max(0, (drawW - 1) / 2);
    const maxOy = Math.max(0, (drawH - 1) / 2);
    tempCrop.ox = Math.max(-maxOx, Math.min(maxOx, tempCrop.ox));
    tempCrop.oy = Math.max(-maxOy, Math.min(maxOy, tempCrop.oy));
  }

  function openCropModal(img, initialCrop) {
    tempPhotoImg = img;
    tempCrop = { ...initialCrop };
    zoomSlider.value = String(tempCrop.zoom);
    cropModal.hidden = false;
    document.body.style.overflow = "hidden";
    renderCropStage();
  }

  function closeCropModal() {
    cropModal.hidden = true;
    document.body.style.overflow = "";
    tempPhotoImg = null;
  }

  // Drag & Pinch handlers on crop stage
  cropStage.addEventListener("mousedown", (e) => {
    isDragging = true;
    lastPointer = { x: e.clientX, y: e.clientY };
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDragging || cropModal.hidden) return;
    const rect = cropStage.getBoundingClientRect();
    const dx = (e.clientX - lastPointer.x) / rect.width;
    const dy = (e.clientY - lastPointer.y) / rect.height;
    lastPointer = { x: e.clientX, y: e.clientY };
    tempCrop.ox += dx;
    tempCrop.oy += dy;
    clampTempCrop();
    renderCropStage();
  });

  window.addEventListener("mouseup", () => {
    isDragging = false;
  });

  cropStage.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) {
      isDragging = true;
      pinchStartDist = null;
      lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if (e.touches.length === 2) {
      isDragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDist = Math.hypot(dx, dy);
      pinchStartZoom = tempCrop.zoom;
    }
  }, { passive: false });

  cropStage.addEventListener("touchmove", (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && isDragging) {
      const rect = cropStage.getBoundingClientRect();
      const dx = (e.touches[0].clientX - lastPointer.x) / rect.width;
      const dy = (e.touches[0].clientY - lastPointer.y) / rect.height;
      lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      tempCrop.ox += dx;
      tempCrop.oy += dy;
      clampTempCrop();
      renderCropStage();
    } else if (e.touches.length === 2 && pinchStartDist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextZoom = Math.max(1, Math.min(3.5, pinchStartZoom * (dist / pinchStartDist)));
      tempCrop.zoom = nextZoom;
      zoomSlider.value = String(nextZoom);
      clampTempCrop();
      renderCropStage();
    }
  }, { passive: false });

  cropStage.addEventListener("touchend", () => {
    isDragging = false;
    pinchStartDist = null;
  });

  zoomSlider.addEventListener("input", () => {
    tempCrop.zoom = parseFloat(zoomSlider.value);
    clampTempCrop();
    renderCropStage();
  });

  cropCloseBtn.addEventListener("click", closeCropModal);
  cropCancelBtn.addEventListener("click", closeCropModal);
  cropResetBtn.addEventListener("click", () => {
    tempCrop = { zoom: 1, ox: 0, oy: 0 };
    zoomSlider.value = "1";
    renderCropStage();
  });
  cropConfirmBtn.addEventListener("click", () => {
    if (tempPhotoImg) {
      state.photoImg = tempPhotoImg;
      state.crop = { ...tempCrop };
      uploadBtnText.textContent = "ছবি পরিবর্তন করুন";
      reeditBtn.hidden = false;
      renderAll();
      showToast("ছবি সুন্দরভাবে বসানো হয়েছে!");
    }
    closeCropModal();
  });

  // ==================== EVENT LISTENERS ====================
  function triggerUpload() {
    photoInput.value = "";
    photoInput.click();
  }

  uploadBtn.addEventListener("click", triggerUpload);
  canvasWrapper.addEventListener("click", () => {
    if (state.photoImg) {
      openCropModal(state.photoImg, state.crop);
    } else {
      triggerUpload();
    }
  });

  reeditBtn.addEventListener("click", () => {
    if (state.photoImg) {
      openCropModal(state.photoImg, state.crop);
    }
  });

  photoInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("অনুগ্রহ করে একটি সঠিক ছবি সিলেক্ট করুন।");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        openCropModal(img, { zoom: 1, ox: 0, oy: 0 });
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });

  nameInput.addEventListener("input", () => {
    state.name = nameInput.value;
    renderMainCard();
  });

  messageInput.addEventListener("input", () => {
    state.message = messageInput.value;
    updateCharCounter();
    renderMainCard();
  });

  frameGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".frame-option");
    if (!btn) return;
    frameGrid.querySelectorAll(".frame-option").forEach((el) => el.classList.remove("active"));
    btn.classList.add("active");
    state.frame = btn.getAttribute("data-frame");
    renderMainCard();
  });

  // Download HD 1080x1350 PNG
  downloadBtn.addEventListener("click", () => {
    renderMainCard();
    try {
      const dataUrl = cardCanvas.toDataURL("image/png", 1.0);
      const link = document.createElement("a");
      link.download = "parbatinagar-bongakha-poster.png";
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast("HD পোস্টার (১০৮০×১৩৫০) ডাউনলোড হয়েছে!");
    } catch (err) {
      showToast("ডাউনলোডে সমস্যা হয়েছে, আবার চেষ্টা করুন।");
    }
  });

  // Initial draw
  updateCharCounter();
  renderAll();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      renderAll();
    });
  }
})();
