/**
 * studio.js — Interactive Full-Model Map Controller (Page 32 / slide-31)
 * Features:
 *  - Smooth cinematic Auto-Zoom & Spotlight when hovering bottom Area ribbon (zero flicker!)
 *  - Guided 7-Area Camera Tour (▶ Tour button or Key T) + Keyboard Area Focus (Keys 1–7, 0/Esc)
 *  - System Layers Filter (All / Power 1–4 / Control 5–6 / Scopes 7)
 *  - Cursor-anchored Mouse-Wheel Zoom, Double-Click Zoom & Drag-to-Pan
 */
(function () {
  "use strict";

  const FULL_MODEL_ZONES = [
    { goto: 31, left: "4.70%",  top: "21.98%", width: "25.31%", height: "15.39%", clr: "#0284C7", layer: "power",   label: "Area 1 — 11 kV Utility Grid & 1 MVA Transformer" },
    { goto: 32, left: "36.78%", top: "18.87%", width: "62.01%", height: "15.57%", clr: "#EA580C", layer: "power",   label: "Area 2 — Static RL Load & 20 HP Induction Motor" },
    { goto: 33, left: "33.21%", top: "37.61%", width: "21.14%", height: "33.47%", clr: "#0EA5E9", layer: "power",   label: "Area 3 — Delta Fixed Capacitor Bank (3×111 µF)" },
    { goto: 34, left: "55.67%", top: "37.61%", width: "27.87%", height: "42.27%", clr: "#E11D48", layer: "power",   label: "Area 4 — Delta TCR Unit (3×91.28 mH + 6 SCRs)" },
    { goto: 35, left: "21.51%", top: "0.21%",  width: "36.60%", height: "18.53%", clr: "#10B981", layer: "control", label: "Area 5 — Power Measurement, 300 Hz LPF & Feedback" },
    { goto: 36, left: "0.14%",  top: "37.61%", width: "32.53%", height: "30.84%", clr: "#D97706", layer: "control", label: "Area 6 — Anti-Windup PI & TRIAC Control Circuit" },
    { goto: 38, left: "2.71%",  top: "76.56%", width: "40.13%", height: "23.19%", clr: "#06B6D4", layer: "scopes",  label: "Area 7 — Dual Scopes & Phase-A Signal Conditioning (×10)" },
  ];

  const LAYER_INDICES = {
    all: null,
    power: [0, 1, 2, 3],
    control: [4, 5],
    scopes: [6],
  };

  const LAYER_LABELS = {
    all: "",
    power: "Power Circuit (Areas 1–4) · Grid, Loads, Δ Cap Bank & Δ TCR",
    control: "Closed-Loop Control (Areas 5–6) · Akagi P/Q, 20 ms LPF, PI & 6 SCR Pulses",
    scopes: "Monitoring & Diagnostics (Area 7) · Dual Scopes & Phase-A (×10)",
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const TOUR_STEP_MS = 3500;
  const HOVER_INTENT_MS = 55;
  const RIBBON_LEAVE_MS = 180;

  function parsePct(v) {
    return parseFloat(v) / 100;
  }

  function initFullModelMap() {
    const layer = document.getElementById("fm-hotspot-layer");
    const hint = document.getElementById("fm-hover-hint");
    const wrap = document.getElementById("fm-img-wrap");
    const box = document.getElementById("fm-canvas-box");
    const ribbon = document.getElementById("fm-flow-ribbon");
    const spotSvg = document.getElementById("fm-spotlight-svg");
    const spotCutouts = document.getElementById("fm-spot-cutouts");

    const zIn = document.getElementById("fm-zoom-in");
    const zOut = document.getElementById("fm-zoom-out");
    const zReset = document.getElementById("fm-zoom-reset");
    const zPct = document.getElementById("fm-zoom-pct");

    const layerGroup = document.getElementById("fm-layer-group");
    const autoZoomBtn = document.getElementById("fm-autozoom-btn");
    const tourBtn = document.getElementById("fm-tour-btn");

    if (!layer || !wrap || !box) return;

    const slide = wrap.closest(".slide");
    const defaultHint =
      "Hover bottom bar to Auto-Zoom · Keys 1–7 / Esc · Click any Area to open";

    const chips = Array.from(document.querySelectorAll(".fm-step-chip[data-area-idx]"));
    const layerBtns = layerGroup
      ? Array.from(layerGroup.querySelectorAll(".fm-tbtn[data-layer]"))
      : [];
    const zoneEls = [];

    let scale = 1;
    let panX = 0;
    let panY = 0;
    let dragging = false;
    let dragMoved = false;
    let startX = 0;
    let startY = 0;
    let startPanX = 0;
    let startPanY = 0;

    let autoZoomEnabled = true;
    let activeLayer = "all";
    let lockedAreaIdx = null;
    let hoveredChipIdx = null;
    let hoverIntentTimer = null;
    let ribbonLeaveTimer = null;
    let tourTimer = null;
    let tourIdx = -1;
    let spotSingleRect = null;
    let spotMode = "none";

    function clampPan() {
      if (scale <= 1.001) {
        panX = 0;
        panY = 0;
        return;
      }
      const scaledW = box.offsetWidth * scale;
      const scaledH = box.offsetHeight * scale;
      const maxPanX = Math.max(0, (scaledW - wrap.clientWidth) / 2) + 28;
      const maxPanY = Math.max(0, (scaledH - wrap.clientHeight) / 2) + 28;
      panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
      panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
    }

    function applyTransform(mode) {
      // mode: "instant" | "cinematic" | "normal"
      clampPan();
      box.classList.toggle("is-cinematic", mode === "cinematic");
      box.style.transition = mode === "instant" ? "none" : "";
      box.style.transform = `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${scale.toFixed(3)})`;
      wrap.classList.toggle("is-zoomed", scale > 1.01);
      if (zPct) zPct.textContent = Math.round(scale * 100) + "%";
    }

    function setZoom(nextScale, focalClientX, focalClientY, mode) {
      const prevScale = scale;
      const clamped = Math.max(1, Math.min(3.5, nextScale));
      if (clamped <= 1.001) {
        scale = 1;
        panX = 0;
        panY = 0;
        applyTransform(mode || "cinematic");
        return;
      }

      const ratio = clamped / prevScale;
      if (typeof focalClientX === "number" && typeof focalClientY === "number") {
        const rect = wrap.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const mx = focalClientX - cx;
        const my = focalClientY - cy;
        panX = mx - (mx - panX) * ratio;
        panY = my - (my - panY) * ratio;
      } else {
        panX *= ratio;
        panY *= ratio;
      }

      scale = clamped;
      applyTransform(mode || "normal");
    }

    function getZoneBox(idx) {
      const z = FULL_MODEL_ZONES[idx];
      if (!z) return null;
      const pad = 7;
      const x = Math.max(0, parsePct(z.left) * 1000 - pad);
      const y = Math.max(0, parsePct(z.top) * 1000 - pad);
      const w = Math.min(1000 - x, parsePct(z.width) * 1000 + pad * 2);
      const h = Math.min(1000 - y, parsePct(z.height) * 1000 + pad * 2);
      return { x, y, w, h };
    }

    function applyRectAttrs(rect, b) {
      rect.setAttribute("x", b.x.toFixed(1));
      rect.setAttribute("y", b.y.toFixed(1));
      rect.setAttribute("width", b.w.toFixed(1));
      rect.setAttribute("height", b.h.toFixed(1));
    }

    function setSpotlight(indices) {
      if (!spotSvg || !spotCutouts) return;
      if (!indices || indices.length === 0) {
        spotSvg.classList.remove("is-active");
        spotMode = "none";
        return;
      }

      // Single-area focus: reuse one persistent <rect> so the cutout glides smoothly!
      if (indices.length === 1) {
        const b = getZoneBox(indices[0]);
        if (!b) return;
        const wasSingleActive = spotMode === "single" && spotSingleRect && spotSvg.classList.contains("is-active");
        if (!wasSingleActive) {
          spotCutouts.innerHTML = "";
          const rect = document.createElementNS(SVG_NS, "rect");
          rect.setAttribute("class", "fm-spot-rect");
          rect.setAttribute("rx", "7");
          rect.setAttribute("ry", "10");
          rect.setAttribute("fill", "black");
          rect.style.transition = "none";
          applyRectAttrs(rect, b);
          spotCutouts.appendChild(rect);
          spotSingleRect = rect;
          // Force layout then re-enable smooth gliding for subsequent hops
          void rect.getBoundingClientRect();
          rect.style.transition = "";
        } else {
          applyRectAttrs(spotSingleRect, b);
        }
        spotMode = "single";
        spotSvg.classList.add("is-active");
        return;
      }

      // Multi-area layer filter
      spotSingleRect = null;
      spotMode = "multi";
      spotCutouts.innerHTML = "";
      indices.forEach((idx) => {
        const b = getZoneBox(idx);
        if (!b) return;
        const rect = document.createElementNS(SVG_NS, "rect");
        applyRectAttrs(rect, b);
        rect.setAttribute("rx", "7");
        rect.setAttribute("ry", "10");
        rect.setAttribute("fill", "black");
        spotCutouts.appendChild(rect);
      });
      spotSvg.classList.add("is-active");
    }

    function clearFocusClasses() {
      zoneEls.forEach((el) => el.classList.remove("is-focused", "synced-hover"));
      chips.forEach((c) => c.classList.remove("is-focused", "synced-hover", "is-touring"));
    }

    function syncLayerVisuals() {
      const idxs = LAYER_INDICES[activeLayer];
      layerBtns.forEach((b) =>
        b.classList.toggle("active", b.getAttribute("data-layer") === activeLayer)
      );
      zoneEls.forEach((el, i) => {
        el.classList.toggle("is-layer-match", Boolean(idxs && idxs.includes(i)));
      });
      chips.forEach((c, i) => {
        c.classList.toggle("is-dimmed", Boolean(idxs && !idxs.includes(i)));
      });
    }

    /**
     * Compute cinematic camera transform to smoothly center & fit a bounding box of zone indices.
     */
    function zoomToIndices(indices, maxScaleCap) {
      const bw = box.offsetWidth;
      const bh = box.offsetHeight;
      const ww = wrap.clientWidth;
      const wh = wrap.clientHeight;
      if (!bw || !bh || !ww || !wh || !indices || !indices.length) return;

      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      indices.forEach((idx) => {
        const z = FULL_MODEL_ZONES[idx];
        if (!z) return;
        const l = parsePct(z.left);
        const t = parsePct(z.top);
        const r = l + parsePct(z.width);
        const b = t + parsePct(z.height);
        if (l < minX) minX = l;
        if (t < minY) minY = t;
        if (r > maxX) maxX = r;
        if (b > maxY) maxY = b;
      });

      const boxW = Math.max(0.08, maxX - minX);
      const boxH = Math.max(0.08, maxY - minY);
      const cxFrac = (minX + maxX) / 2;
      const cyFrac = (minY + maxY) / 2;

      const zx = (cxFrac - 0.5) * bw;
      const zy = (cyFrac - 0.5) * bh;

      const sx = (ww * 0.74) / (boxW * bw);
      const sy = (wh * 0.76) / (boxH * bh);
      const cap = typeof maxScaleCap === "number" ? maxScaleCap : 2.05;
      const nextScale = Math.max(1.22, Math.min(cap, Math.min(sx, sy)));

      scale = nextScale;
      panX = -zx * scale;
      panY = -zy * scale;
      applyTransform("cinematic");
    }

    function focusArea(idx, opts) {
      const o = opts || {};
      const z = FULL_MODEL_ZONES[idx];
      if (!z) return;

      clearFocusClasses();
      if (zoneEls[idx]) zoneEls[idx].classList.add("is-focused");
      if (chips[idx]) {
        chips[idx].classList.add("is-focused");
        if (o.touring) {
          chips[idx].style.setProperty("--tour-dur", TOUR_STEP_MS / 1000 + "s");
          // Restart tour progress bar animation cleanly
          void chips[idx].offsetWidth;
          chips[idx].classList.add("is-touring");
        }
      }

      setSpotlight([idx]);

      if (o.zoom !== false) {
        zoomToIndices([idx], 2.05);
      }

      if (hint) {
        if (o.touring) {
          hint.textContent = `Tour ${idx + 1} / 7 · ${z.label}`;
        } else if (o.locked) {
          hint.textContent = `Focused [${idx + 1}] · ${z.label} (Esc to Fit · Click to Open)`;
        } else {
          hint.textContent = `Click to Open → ${z.label}`;
        }
      }
    }

    function restoreRestingState() {
      clearFocusClasses();
      const layerIdxs = LAYER_INDICES[activeLayer];
      syncLayerVisuals();
      if (layerIdxs && layerIdxs.length) {
        setSpotlight(layerIdxs);
        zoomToIndices(layerIdxs, activeLayer === "scopes" ? 2.15 : 1.55);
        if (hint) hint.textContent = LAYER_LABELS[activeLayer];
      } else {
        setSpotlight(null);
        setZoom(1, undefined, undefined, "cinematic");
        if (hint) hint.textContent = defaultHint;
      }
    }

    function stopTour(resetView) {
      if (tourTimer) {
        clearTimeout(tourTimer);
        tourTimer = null;
      }
      const wasRunning = tourIdx !== -1;
      tourIdx = -1;
      if (tourBtn) {
        tourBtn.classList.remove("is-running");
        tourBtn.textContent = "▶ Tour";
      }
      chips.forEach((c) => c.classList.remove("is-touring"));
      if (wasRunning && resetView) {
        restoreRestingState();
      }
    }

    function runTourStep(idx) {
      if (idx >= FULL_MODEL_ZONES.length) {
        stopTour(true);
        return;
      }
      tourIdx = idx;
      focusArea(idx, { zoom: true, touring: true });
      tourTimer = setTimeout(() => runTourStep(idx + 1), TOUR_STEP_MS);
    }

    function toggleTour() {
      if (tourIdx !== -1) {
        stopTour(true);
        return;
      }
      lockedAreaIdx = null;
      activeLayer = "all";
      syncLayerVisuals();
      if (tourBtn) {
        tourBtn.classList.add("is-running");
        tourBtn.textContent = "⏹ Stop";
      }
      runTourStep(0);
    }

    function setLayerFilter(nextLayer) {
      stopTour(false);
      lockedAreaIdx = null;
      activeLayer = activeLayer === nextLayer && nextLayer !== "all" ? "all" : nextLayer;
      restoreRestingState();
    }

    // --- Toolbar Controls ---
    layerBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        setLayerFilter(btn.getAttribute("data-layer") || "all");
      });
    });

    if (autoZoomBtn) {
      autoZoomBtn.addEventListener("click", () => {
        autoZoomEnabled = !autoZoomEnabled;
        autoZoomBtn.classList.toggle("active", autoZoomEnabled);
        if (!autoZoomEnabled && hoveredChipIdx !== null && lockedAreaIdx === null && tourIdx === -1) {
          restoreRestingState();
        }
      });
    }

    if (tourBtn) {
      tourBtn.addEventListener("click", toggleTour);
    }

    if (zIn) {
      zIn.addEventListener("click", () => {
        stopTour(false);
        setZoom(scale + 0.4, undefined, undefined, "normal");
      });
    }
    if (zOut) {
      zOut.addEventListener("click", () => {
        stopTour(false);
        setZoom(scale - 0.4, undefined, undefined, "normal");
      });
    }
    if (zReset) {
      zReset.addEventListener("click", () => {
        stopTour(false);
        lockedAreaIdx = null;
        activeLayer = "all";
        restoreRestingState();
      });
    }

    // Cursor-anchored mouse-wheel zoom over ANY area
    wrap.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        stopTour(false);
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        setZoom(scale * factor, e.clientX, e.clientY, "instant");
      },
      { passive: false }
    );

    // Double-click anywhere on stage to quickly reset zoom or zoom into that spot
    wrap.addEventListener("dblclick", (e) => {
      e.preventDefault();
      stopTour(false);
      if (scale > 1.05) {
        lockedAreaIdx = null;
        activeLayer = "all";
        restoreRestingState();
      } else {
        setZoom(2.1, e.clientX, e.clientY, "cinematic");
      }
    });

    // Drag-to-pan from anywhere on the diagram
    wrap.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || scale <= 1.01) return;
      e.preventDefault();
      stopTour(false);
      dragging = true;
      dragMoved = false;
      startX = e.clientX;
      startY = e.clientY;
      startPanX = panX;
      startPanY = panY;
      wrap.classList.add("is-dragging");
    });

    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragMoved = true;
      }
      panX = startPanX + dx;
      panY = startPanY + dy;
      applyTransform("instant");
    });

    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove("is-dragging");
      setTimeout(() => {
        dragMoved = false;
      }, 60);
    });

    // Build clickable hotspots on the schematic
    FULL_MODEL_ZONES.forEach((z, idx) => {
      const btn = document.createElement("button");
      btn.className = "st-hs-zone";
      btn.style.cssText = `left:${z.left};top:${z.top};width:${z.width};height:${z.height};--hs-clr:${z.clr};`;
      btn.setAttribute("aria-label", z.label);

      btn.addEventListener("mouseenter", () => {
        if (tourIdx !== -1) return;
        if (hint) hint.textContent = "Click to Open → " + z.label;
        if (chips[idx]) chips[idx].classList.add("synced-hover");
      });
      btn.addEventListener("mouseleave", () => {
        if (tourIdx !== -1) return;
        if (chips[idx]) chips[idx].classList.remove("synced-hover");
        if (hint) {
          if (lockedAreaIdx !== null) {
            hint.textContent = `Focused [${lockedAreaIdx + 1}] · ${FULL_MODEL_ZONES[lockedAreaIdx].label} (Esc to Fit)`;
          } else if (activeLayer !== "all") {
            hint.textContent = LAYER_LABELS[activeLayer];
          } else {
            hint.textContent = defaultHint;
          }
        }
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (dragMoved) return;
        stopTour(false);
        if (window.slideEngine && typeof window.slideEngine.goTo === "function") {
          window.slideEngine.goTo(z.goto);
        }
      });

      layer.appendChild(btn);
      zoneEls.push(btn);
    });

    // Hovering bottom pills: smooth cinematic Auto-Zoom + Spotlight (with gentle hover-intent debounce!)
    chips.forEach((chip, idx) => {
      chip.addEventListener("mouseenter", () => {
        if (ribbonLeaveTimer) {
          clearTimeout(ribbonLeaveTimer);
          ribbonLeaveTimer = null;
        }
        if (hoverIntentTimer) {
          clearTimeout(hoverIntentTimer);
          hoverIntentTimer = null;
        }
        hoveredChipIdx = idx;
        stopTour(false);

        hoverIntentTimer = setTimeout(() => {
          hoverIntentTimer = null;
          if (hoveredChipIdx !== idx) return;
          if (autoZoomEnabled) {
            focusArea(idx, { zoom: true });
          } else {
            clearFocusClasses();
            if (zoneEls[idx]) zoneEls[idx].classList.add("synced-hover");
            chip.classList.add("synced-hover");
            setSpotlight([idx]);
            if (hint && FULL_MODEL_ZONES[idx]) {
              hint.textContent = "Click to Open → " + FULL_MODEL_ZONES[idx].label;
            }
          }
        }, HOVER_INTENT_MS);
      });

      chip.addEventListener("click", () => {
        if (hoverIntentTimer) {
          clearTimeout(hoverIntentTimer);
          hoverIntentTimer = null;
        }
        stopTour(false);
      });
    });

    if (ribbon) {
      ribbon.addEventListener("mouseleave", () => {
        hoveredChipIdx = null;
        if (hoverIntentTimer) {
          clearTimeout(hoverIntentTimer);
          hoverIntentTimer = null;
        }
        if (ribbonLeaveTimer) clearTimeout(ribbonLeaveTimer);
        ribbonLeaveTimer = setTimeout(() => {
          ribbonLeaveTimer = null;
          if (hoveredChipIdx !== null || tourIdx !== -1) return;
          if (lockedAreaIdx !== null) {
            focusArea(lockedAreaIdx, { zoom: true, locked: true });
          } else {
            restoreRestingState();
          }
        }, RIBBON_LEAVE_MS);
      });
    }

    // Keyboard shortcuts active ONLY when Page 32 (slide-31) is active
    document.addEventListener("keydown", (e) => {
      if (!slide || !slide.classList.contains("active")) return;
      if (e.target && e.target.matches && e.target.matches("input, textarea, select")) return;
      const overviewEl = document.getElementById("overview");
      const lightboxEl = document.getElementById("lightbox");
      if (overviewEl && overviewEl.classList.contains("open")) return;
      if (lightboxEl && lightboxEl.classList.contains("open")) return;

      if (e.key >= "1" && e.key <= "7" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const idx = parseInt(e.key, 10) - 1;
        stopTour(false);
        if (lockedAreaIdx === idx) {
          lockedAreaIdx = null;
          restoreRestingState();
        } else {
          lockedAreaIdx = idx;
          focusArea(idx, { zoom: true, locked: true });
        }
        return;
      }

      if (e.key === "0" || e.key === "Escape") {
        if (tourIdx !== -1 || lockedAreaIdx !== null || activeLayer !== "all" || scale > 1.01) {
          e.preventDefault();
          stopTour(false);
          lockedAreaIdx = null;
          activeLayer = "all";
          restoreRestingState();
        }
        return;
      }

      if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleTour();
      }
    });

    // Clean reset whenever leaving slide-31
    if (slide) {
      slide.addEventListener("slide:leave", () => {
        if (hoverIntentTimer) {
          clearTimeout(hoverIntentTimer);
          hoverIntentTimer = null;
        }
        if (ribbonLeaveTimer) {
          clearTimeout(ribbonLeaveTimer);
          ribbonLeaveTimer = null;
        }
        hoveredChipIdx = null;
        stopTour(false);
        lockedAreaIdx = null;
        activeLayer = "all";
        restoreRestingState();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFullModelMap);
  } else {
    initFullModelMap();
  }
})();
