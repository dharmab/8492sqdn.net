// MFD rendering: a shared bezel/OSB framework plus the three page renderers.

import {
  SCOPE_AZ_DEG,
  ELEV_SCALE_DEG,
  AZEL_VIEW_EL_DEG,
  azBounds,
  elBounds,
  displayRange,
  saRange,
  contactElevation,
  isVisible,
  isRadiating,
  coneAltitudesAt,
  cursorRange,
  lsContact,
  contactUnderCursor,
  sweepBarCenterEl,
  sweepGlow,
  twsTracks,
  closureKt,
  aspectDeg,
} from "./model.js";

export const GREEN = "#33ff66";
const DIM = "#1a6b33";
const FAINT = "rgba(51,255,102,0.10)";
const GREY = "#555";

const RES = 380; // internal canvas resolution (square)
const BEZEL = 42; // margin reserved for OSB labels

// OSB positions by number (1–20, clockwise from bottom of left edge).
function osbAnchor(osb) {
  const inset = BEZEL;
  const span = RES - 2 * inset;
  let side, slot;
  if (osb <= 5)       { side = "left";   slot = osb - 1; }
  else if (osb <= 10) { side = "top";    slot = osb - 6; }
  else if (osb <= 15) { side = "right";  slot = osb - 11; }
  else                { side = "bottom"; slot = osb - 16; }
  const pos = inset + span * ((slot + 0.5) / 5);
  switch (side) {
    case "top":    return { x: pos,              y: inset * 0.5,       align: "center" };
    case "bottom": return { x: RES - pos,        y: RES - inset * 0.5, align: "center" };
    case "right":  return { x: RES - inset * 0.4, y: pos,             align: "right" };
    case "left":   return { x: inset * 0.4,      y: RES - pos,        align: "left" };
  }
}

export class MFD {
  constructor(canvas, config) {
    this.canvas = canvas;
    this.config = config; // { title, priorityKey, osbs(state)->[], drawDisplay(ctx, area, state), drawMargin(ctx, area, state) }
    this.osbRects = [];
    canvas.addEventListener("click", (e) => this.onClick(e));
  }

  get area() {
    return { x: BEZEL, y: BEZEL, w: RES - 2 * BEZEL, h: RES - 2 * BEZEL };
  }

  onClick(e) {
    const r = this.canvas.getBoundingClientRect();
    const sx = RES / r.width;
    const sy = RES / r.height;
    const x = (e.clientX - r.left) * sx;
    const y = (e.clientY - r.top) * sy;
    for (const o of this.osbRects) {
      if (x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h) {
        if (!o.disabled && o.action) o.action();
        return;
      }
    }
  }

  draw(state) {
    const ctx = this.canvas.getContext("2d");
    // Backing store at devicePixelRatio for crispness.
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(1, Math.round(r.width * dpr));
    if (this.canvas.width !== px) {
      this.canvas.width = px;
      this.canvas.height = px;
    }
    ctx.setTransform(this.canvas.width / RES, 0, 0, this.canvas.height / RES, 0, 0);

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, RES, RES);

    const a = this.area;
    // Display border.
    ctx.strokeStyle = DIM;
    ctx.lineWidth = 1;
    ctx.strokeRect(a.x, a.y, a.w, a.h);

    // OSB labels.
    const osbs = this.config.osbs ? this.config.osbs(state) : [];
    this.osbRects = [];
    ctx.font = "13px monospace";
    ctx.textBaseline = "middle";
    for (const o of osbs) {
      const an = osbAnchor(o.osb);
      ctx.fillStyle = o.disabled ? GREY : GREEN;
      let rect;
      if (o.vertical) {
        ctx.font = "11px monospace";
        const lineH = 12;
        const cw = ctx.measureText("M").width;
        ctx.textAlign = "center";
        const words = o.label.split(" ");
        const rows = Math.max(...words.map(w => w.length));
        const totalH = rows * lineH;
        const totalW = words.length * cw + (words.length - 1) * 2;
        words.forEach((word, col) => {
          const cx = an.x - totalW / 2 + col * (cw + 2) + cw / 2;
          [...word].forEach((ch, row) => {
            ctx.fillText(ch, cx, an.y - totalH / 2 + row * lineH + lineH / 2);
          });
        });
        rect = { x: an.x - totalW / 2 - 2, y: an.y - totalH / 2, w: totalW + 4, h: totalH, action: o.action, disabled: o.disabled };
        ctx.font = "13px monospace";
      } else if (o.label.includes("\n")) {
        const lines = o.label.split("\n");
        const lineH = 14;
        const totalH = lines.length * lineH;
        ctx.textAlign = an.align;
        const maxW = Math.max(...lines.map(l => ctx.measureText(l).width));
        lines.forEach((line, i) => {
          ctx.fillText(line, an.x, an.y - totalH / 2 + i * lineH + lineH / 2);
        });
        let rx = an.x;
        if (an.align === "center") rx = an.x - maxW / 2;
        if (an.align === "right") rx = an.x - maxW;
        rect = { x: rx - 4, y: an.y - totalH / 2, w: maxW + 8, h: totalH, action: o.action, disabled: o.disabled };
        if (o.activeLine != null) {
          ctx.strokeStyle = GREEN;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(rect.x, rect.y + o.activeLine * lineH, rect.w, lineH);
        }
      } else {
        ctx.textAlign = an.align;
        ctx.fillText(o.label, an.x, an.y);
        const tw = ctx.measureText(o.label).width;
        let rx = an.x;
        if (an.align === "center") rx = an.x - tw / 2;
        if (an.align === "right") rx = an.x - tw;
        rect = { x: rx - 4, y: an.y - 11, w: tw + 8, h: 22, boxInset: 3, action: o.action, disabled: o.disabled };
      }
      this.osbRects.push(rect);
      if (o.active) {
        ctx.strokeStyle = GREEN;
        ctx.lineWidth = 1.5;
        // Keep the box clear of the heading below the top row.
        const inset = rect.boxInset ?? 0;
        ctx.strokeRect(rect.x, rect.y + inset, rect.w, rect.h - 2 * inset);
      }
    }

    // Title (top-left of display).
    if (this.config.title) {
      ctx.fillStyle = GREEN;
      ctx.font = "12px monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(this.config.title, a.x + 4, a.y + 4);
    }

    // TDC priority indicator: green diamond with center dot in top-right of display area.
    if (this.config.priorityKey && state.tdcPriority === this.config.priorityKey) {
      const dx = a.x + a.w - 10;
      const dy = a.y + 10;
      const r = 6;
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(dx, dy - r);
      ctx.lineTo(dx + r, dy);
      ctx.lineTo(dx, dy + r);
      ctx.lineTo(dx - r, dy);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.arc(dx, dy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.config.drawMargin) this.config.drawMargin(ctx, a, state);

    // Page content, clipped to display area.
    ctx.save();
    ctx.beginPath();
    ctx.rect(a.x, a.y, a.w, a.h);
    ctx.clip();
    this.config.drawDisplay(ctx, a, state);
    ctx.restore();
  }
}

// --- Shared helpers ---

function drawStar(ctx, x, y, r, color) {
  const ri = r * 0.382;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const ao = ((i * 72) - 90) * Math.PI / 180;
    const ai = ao + 36 * Math.PI / 180;
    if (i === 0) ctx.moveTo(x + r * Math.cos(ao), y + r * Math.sin(ao));
    else ctx.lineTo(x + r * Math.cos(ao), y + r * Math.sin(ao));
    ctx.lineTo(x + ri * Math.cos(ai), y + ri * Math.sin(ai));
  }
  ctx.closePath();
  ctx.fill();
}

// Diamond marking the DT2.
function drawDiamond(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

function brick(ctx, x, y, mark, glow = 0) {
  ctx.shadowColor = '#33ff66';
  ctx.shadowBlur = 22 * glow;
  // Brighten the brick toward white-green at peak, and draw twice to
  // accumulate shadow intensity (canvas shadow composites additively).
  const r = Math.round(51  + 200 * glow);
  const b = Math.round(102 + 150 * glow);
  ctx.fillStyle = glow > 0 ? `rgb(${r},255,${b})` : GREEN;
  ctx.fillRect(x - 5, y - 3, 10, 6);
  if (glow > 0) ctx.fillRect(x - 5, y - 3, 10, 6); // second pass doubles glow spread
  ctx.shadowBlur = 0;
  drawMark(ctx, x, y - 11, 5, mark, GREEN);
}

// mark is 'ls' (star), 'dt2' (diamond), or null.
function drawMark(ctx, x, y, r, mark, color) {
  if (mark === 'ls') drawStar(ctx, x, y, r, color);
  if (mark === 'dt2') drawDiamond(ctx, x, y, r, color);
}

function designationMark(state, contact) {
  if (contact.id === state.lsId) return 'ls';
  if (contact.id === state.dt2Id) return 'dt2';
  return null;
}

// HAFU half-shape path builders. Each adds its half to the current path.
// (x, y) is the midline center; shapes extend s px above or below it.
const HAFU_S = 5;
function halfTopSquare(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.lineTo(x - HAFU_S, y - HAFU_S);
  ctx.lineTo(x + HAFU_S, y - HAFU_S);
  ctx.lineTo(x + HAFU_S, y);
}
function halfBottomSquare(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.lineTo(x - HAFU_S, y + HAFU_S);
  ctx.lineTo(x + HAFU_S, y + HAFU_S);
  ctx.lineTo(x + HAFU_S, y);
}
function halfTopDiamond(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.lineTo(x, y - HAFU_S);
  ctx.lineTo(x + HAFU_S, y);
}
function halfBottomDiamond(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.lineTo(x, y + HAFU_S);
  ctx.lineTo(x + HAFU_S, y);
}
function halfTopCircle(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.arc(x, y, HAFU_S, Math.PI, 0, false); // clockwise: left → top → right
}
function halfBottomCircle(ctx, x, y) {
  ctx.moveTo(x - HAFU_S, y);
  ctx.arc(x, y, HAFU_S, Math.PI, 0, true);  // anticlockwise: left → bottom → right
}
const HAFU_TOP    = { square: halfTopSquare,    diamond: halfTopDiamond,    circle: halfTopCircle    };
const HAFU_BOTTOM = { square: halfBottomSquare, diamond: halfBottomDiamond, circle: halfBottomCircle };

const YELLOW = "#ffff00";
const RED    = "#ff4444";

// Draw a HAFU symbol at (x, y). top/bottom are 'square'|'diamond'|'circle'|null.
// color is GREEN, YELLOW, or RED.
function hafu(ctx, x, y, top, bottom, mark, color = GREEN) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (top    && HAFU_TOP[top])       HAFU_TOP[top](ctx, x, y);
  if (bottom && HAFU_BOTTOM[bottom]) HAFU_BOTTOM[bottom](ctx, x, y);
  ctx.stroke();
  drawMark(ctx, x, y, 4, mark, color);
}

// Aspect stem: points up when the contact flies away from ownship, down when it flies at ownship.
function aspectStem(ctx, x, y, aspect, color) {
  const ang = ((aspect - 90) * Math.PI) / 180;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(ang) * HAFU_S, y + Math.sin(ang) * HAFU_S);
  ctx.lineTo(x + Math.cos(ang) * (HAFU_S + 10), y + Math.sin(ang) * (HAFU_S + 10));
  ctx.stroke();
}

// Map azimuth (deg) to display X across the fixed +/- scope.
function azToX(a, azDeg) {
  return a.x + ((azDeg + SCOPE_AZ_DEG) / (2 * SCOPE_AZ_DEG)) * a.w;
}

function k(ft) {
  return Math.round(ft / 1000);
}

// ISA speed of sound in knots at a given altitude (ft).
function speedOfSound(altFt) {
  const T = Math.max(216.65, 288.15 - 0.001981 * altFt);
  return 661.5 * Math.sqrt(T / 288.15);
}

function mach(speedKt, altFt) {
  return speedKt / speedOfSound(altFt);
}

// Calibrated airspeed (kt) from true airspeed and altitude, standard atmosphere.
function calibratedKt(speedKt, altFt) {
  const qc = Math.pow(1 + 0.2 * mach(speedKt, altFt) ** 2, 3.5) - 1;
  const pressureRatio = Math.pow(1 - 6.8756e-6 * altFt, 5.2559);
  return 661.5 * Math.sqrt(5 * (Math.pow(qc * pressureRatio + 1, 2 / 7) - 1));
}

const fmtMach = (m) => m.toFixed(2).replace(/^0/, '');
const fmtHeading = (deg) => String(Math.round(deg) % 360).padStart(3, '0') + '°';

// --- ATK RDR (B-scope: azimuth x range) ---

// Ownship data and elevation scale, drawn around the tactical area.
export function drawAtkMargin(ctx, a, state) {
  const { headingDeg, speedKt, altFt } = state.ownship;
  ctx.fillStyle = GREEN;
  ctx.font = '11px monospace';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'center';
  ctx.fillText(fmtHeading(headingDeg), a.x + a.w / 2, a.y - 1);
  if (state.radar.autoAcquire) {
    ctx.textAlign = 'left';
    ctx.fillText('AACQ', a.x + 9, a.y - 1);
  }
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(String(Math.round(calibratedKt(speedKt, altFt))), a.x, a.y + a.h + 2);
  ctx.fillText(`M ${mach(speedKt, altFt).toFixed(2)}`, a.x + 34, a.y + a.h + 2);
  ctx.textAlign = 'right';
  ctx.fillText(String(altFt), a.x + a.w, a.y + a.h + 2);

  // Long marks at 0° and ±30°, short marks every 10° between them.
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let el = -30; el <= 30; el += 10) {
    const y = elToAtkY(a, el);
    ctx.moveTo(a.x - 1, y);
    ctx.lineTo(a.x - (el % 30 === 0 ? 8 : 4), y);
  }
  ctx.stroke();
}

// Elevation angle to display Y on the ATK RDR elevation scale.
function elToAtkY(a, elDeg) {
  const el = Math.max(-ELEV_SCALE_DEG, Math.min(ELEV_SCALE_DEG, elDeg));
  return a.y + a.h / 2 - (el / ELEV_SCALE_DEG) * (a.h / 2);
}

// Iron cross: four outlined wedges pointing at a center dot, shown while the radar is silent.
function drawIronCross(ctx, a) {
  const inset = a.w * 0.097; // center, from the left and bottom edges
  const outer = a.w * 0.0916; // center to the base of each wedge
  const inner = a.w * 0.0098; // center to the tip of each wedge
  const half = a.w * 0.0085; // half the base width
  ctx.save();
  ctx.translate(a.x + inset, a.y + a.h - inset);
  ctx.strokeStyle = GREEN;
  ctx.fillStyle = GREEN;
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-half, -outer);
    ctx.lineTo(half, -outer);
    ctx.lineTo(0, -inner);
    ctx.closePath();
    ctx.stroke();
    ctx.rotate(Math.PI / 2);
  }
  ctx.fillRect(-0.75, -0.75, 1.5, 1.5);
  ctx.restore();
}

// Velocity vector and horizon line. Ownship is always in level flight.
function drawHorizon(ctx, a) {
  const x = a.x + a.w / 2;
  const y = a.y + a.h / 3;
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.moveTo(x - 4, y);
  ctx.lineTo(x - 11, y);
  ctx.moveTo(x + 4, y);
  ctx.lineTo(x + 11, y);
  ctx.moveTo(x, y - 4);
  ctx.lineTo(x, y - 9);
  for (const side of [-1, 1]) {
    ctx.moveTo(x + side * 20, y);
    ctx.lineTo(x + side * 65, y);
    ctx.lineTo(x + side * 65, y + 5);
  }
  ctx.stroke();
}

export function drawAtkRdr(ctx, a, state) {
  const range = displayRange(state);
  const { lo, hi } = azBounds(state);

  const stt = state.radar.mode === 'STT';
  const { declutterLevel } = state.radar;

  // Scanned azimuth sector band.
  if (!stt) {
    const xl = azToX(a, lo);
    const xr = azToX(a, hi);
    ctx.fillStyle = FAINT;
    ctx.fillRect(xl, a.y, xr - xl, a.h);
    ctx.strokeStyle = DIM;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xl, a.y);
    ctx.lineTo(xl, a.y + a.h);
    ctx.moveTo(xr, a.y);
    ctx.lineTo(xr, a.y + a.h);
    ctx.stroke();
  }

  // Boresight (nose) reference line.
  const xc = azToX(a, 0);
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(xc, a.y);
  ctx.lineTo(xc, a.y + a.h);
  ctx.stroke();
  ctx.setLineDash([]);

  // The sweep line stays where it stopped while the radar is silent.
  drawSweep(ctx, a, state);
  if (state.radar.silent) drawIronCross(ctx, a);
  if (declutterLevel === 0) drawHorizon(ctx, a);

  // Azimuth tick marks at 0°, ±30°, ±60° along top and bottom inner edges.
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  const tickLen = 18;
  ctx.beginPath();
  for (const az of [-60, -30, 0, 30, 60]) {
    const xt = azToX(a, az);
    ctx.moveTo(xt, a.y);
    ctx.lineTo(xt, a.y + tickLen);
    ctx.moveTo(xt, a.y + a.h);
    ctx.lineTo(xt, a.y + a.h - tickLen);
  }
  // Range tick marks along left and right inner edges: fifths at 5 and 10 nm, quarters otherwise.
  const rangeGaps = range <= 10 ? 5 : 4;
  for (let i = 1; i < rangeGaps; i++) {
    const frac = i / rangeGaps;
    const yt = a.y + frac * a.h;
    ctx.moveTo(a.x, yt);
    ctx.lineTo(a.x + tickLen, yt);
    ctx.moveTo(a.x + a.w, yt);
    ctx.lineTo(a.x + a.w - tickLen, yt);
  }
  ctx.stroke();

  // Elevation caret (<): the bar being scanned, or the target in STT.
  const ls = lsContact(state);
  const caretEl = stt ? contactElevation(state, ls) : sweepBarCenterEl(state, state.sweep.barIdx);
  const caretY = elToAtkY(a, caretEl);
  drawCaret(ctx, a.x, caretY, 1);

  ctx.fillStyle = GREEN;
  ctx.font = "12px monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(range + "", a.x + a.w - 4, a.y + 18);

  ctx.textAlign = "left";
  // Target heading. RWS shows it even when the L&S is beyond the display range.
  if (ls && state.radar.mode !== 'TWS') ctx.fillText(fmtHeading(ls.headingDeg), a.x + 40, a.y + 20);
  if (stt) {
    const rangeY = a.y + a.h - (ls.rangeNmi / range) * a.h;
    drawCaret(ctx, a.x + a.w, rangeY, -1);
    if (declutterLevel < 2) {
      ctx.textBaseline = "middle";
      ctx.fillText(((ls.altFt - state.ownship.altFt) / 1000).toFixed(1), a.x + 12, caretY);
      ctx.textAlign = "right";
      ctx.fillText(String(Math.round(closureKt(state, ls))), a.x + a.w - 12, rangeY);
    }
  } else {
    // Elevation readout: cone top/bottom altitude at cursor range.
    const { topFt, bottomFt } = coneAltitudesAt(state, cursorRange(state));
    ctx.fillText(k(topFt) + "↑", a.x + 4, a.y + 20);
    ctx.textBaseline = "bottom";
    ctx.fillText(k(bottomFt) + "↓", a.x + 4, a.y + a.h - 4);
  }

  drawAtkContacts(ctx, a, state);

  // Radar cursor — only visible when ATK has TDC priority.
  if (state.tdcPriority === 'atk') {
    const cx = a.x + state.cursorAtk.x * a.w;
    const cy = a.y + a.h - state.cursorAtk.y * a.h;
    const { topFt, bottomFt } = coneAltitudesAt(state, cursorRange(state));
    drawCursor(ctx, cx, cy, topFt, bottomFt);
  }
}

// Sweep azimuth line: solid vertical line at the current beam position.
function drawSweep(ctx, a, state) {
  const x = azToX(a, state.sweep.azDeg);
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.moveTo(x, a.y);
  ctx.lineTo(x, a.y + a.h);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// Caret with its point at (x, y). side is 1 on the left edge, -1 on the right edge.
function drawCaret(ctx, x, y, side) {
  const s = 7;
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + side * s, y - s);
  ctx.lineTo(x, y);
  ctx.lineTo(x + side * s, y + s);
  ctx.stroke();
}

// Displayed contacts. TWS and STT show tracks as HAFUs with an aspect stem. LTWS
// shows HAFUs for the L&S, DT2, and contact under the cursor. Others are bricks.
function drawAtkContacts(ctx, a, state) {
  const range = displayRange(state);
  const { mode, hits } = state.radar;
  const tuc = contactUnderCursor(state);
  const tracks = mode === 'TWS' ? twsTracks(state) : null;
  for (const c of state.contacts) {
    if (!isVisible(state, c)) continue;
    const mark = designationMark(state, c);
    const isTrack = mode === 'STT' || (tracks !== null && tracks.includes(c));
    // TWS keeps designated tracks beyond the display range at the top edge.
    if (c.rangeNmi > range && !(isTrack && mark)) continue;
    const x = azToX(a, c.azDeg);
    const y = a.y + a.h - Math.min(1, c.rangeNmi / range) * a.h;
    const selected = mark !== null || (tuc && c.id === tuc.id);

    // HITS shows a brick for every contact in TWS, under the symbol if it is a track.
    if (mode === 'TWS' && hits && c.rangeNmi <= range) {
      ctx.globalAlpha = 0.5;
      brick(ctx, x, y, null);
      ctx.globalAlpha = 1;
    }
    if (isTrack || (state.assists.ltws && mode === 'RWS' && selected)) {
      hafu(ctx, x, y, 'square', null, mark, YELLOW);
      if (isTrack) aspectStem(ctx, x, y, aspectDeg(state, c), YELLOW);
      if (!selected) continue;
      ctx.fillStyle = YELLOW;
      ctx.font = '10px monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText(fmtMach(mach(c.speedKt, c.altFt)), x - HAFU_S - 4, y);
      ctx.textAlign = 'left';
      ctx.fillText(String(Math.round(c.altFt / 1000)).padStart(2, '0'), x + HAFU_S + 4, y);
    } else if (mode !== 'TWS') {
      brick(ctx, x, y, null, sweepGlow(state, c.id));
    }
  }
}

function drawSimpleCursor(ctx, cx, cy) {
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1.5;
  const vg = 5;
  const vs = 8;
  ctx.beginPath();
  ctx.moveTo(cx - vg, cy - vs);
  ctx.lineTo(cx - vg, cy + vs);
  ctx.moveTo(cx + vg, cy - vs);
  ctx.lineTo(cx + vg, cy + vs);
  ctx.stroke();
}

function drawCursor(ctx, cx, cy, topFt, bottomFt) {
  drawSimpleCursor(ctx, cx, cy);
  const vg = 5;
  const vs = 8;
  const clamp = ft => Math.max(0, Math.min(99, Math.round(ft / 1000)));
  const fmt = n => String(n).padStart(2, '0');
  ctx.fillStyle = GREEN;
  ctx.font = '11px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(fmt(clamp(topFt)), cx, cy - vs - 2);
  ctx.textBaseline = 'top';
  ctx.fillText(fmt(clamp(bottomFt)), cx, cy + vs + 2);
}

// --- AZ/EL (front view: azimuth x elevation) ---

export function drawAzEl(ctx, a, state) {
  const { lo: azLo, hi: azHi } = azBounds(state);
  const { lo: elLo, hi: elHi } = elBounds(state);
  const elToY = (el) => a.y + a.h - ((el + AZEL_VIEW_EL_DEG) / (2 * AZEL_VIEW_EL_DEG)) * a.h;

  // Scanned volume: azimuth width x elevation band, on a fixed elevation scale.
  const xl = azToX(a, azLo);
  const xr = azToX(a, azHi);
  const yt = elToY(elHi);
  const yb = elToY(elLo);
  ctx.fillStyle = FAINT;
  ctx.fillRect(xl, yt, xr - xl, yb - yt);
  ctx.strokeStyle = DIM;
  ctx.strokeRect(xl, yt, xr - xl, yb - yt);

  // Horizon line (elevation 0) with azimuth tick marks at ±30° and ±60°.
  const yh = elToY(0);
  const tickLen = 8;
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(a.x, yh);
  ctx.lineTo(a.x + a.w, yh);
  for (const az of [-60, -30, 30, 60]) {
    const xt = azToX(a, az);
    ctx.moveTo(xt, yh - tickLen);
    ctx.lineTo(xt, yh + tickLen);
  }
  ctx.stroke();

  // Boresight vertical.
  const xc = azToX(a, 0);
  ctx.beginPath();
  ctx.moveTo(xc, a.y);
  ctx.lineTo(xc, a.y + a.h);
  ctx.stroke();

  if (isRadiating(state)) drawSweep(ctx, a, state);

  for (const c of state.contacts) {
    if (!isVisible(state, c)) continue;
    const x = azToX(a, c.azDeg);
    const y = elToY(contactElevation(state, c));
    brick(ctx, x, y, designationMark(state, c), sweepGlow(state, c.id));
  }

  if (state.tdcPriority === 'azel') {
    const cx = a.x + state.cursorAzel.x * a.w;
    const cy = a.y + state.cursorAzel.y * a.h;
    drawSimpleCursor(ctx, cx, cy);
  }
}

// --- SA (top-down) ---

const COMPASS_LABELS = {
  0: 'N', 30: '3', 60: '6', 90: 'E', 120: '12',
  150: '15', 180: 'S', 210: '21', 240: '24', 270: 'W', 300: '30', 330: '33',
};

function drawCompass(ctx, a) {
  const cx = a.x + a.w / 2;
  const cy = a.y + a.h / 2;
  const R = Math.min(a.w, a.h) / 2 - 32;
  ctx.fillStyle = GREEN;
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let deg = 0; deg < 360; deg += 10) {
    const ang = (deg - 90) * Math.PI / 180;
    const label = COMPASS_LABELS[deg];
    if (label) {
      ctx.fillText(label, cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    } else {
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCompassArc(ctx, cx, oy, compassR) {
  ctx.fillStyle = GREEN;
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let deg = 0; deg < 360; deg += 10) {
    const relativeDeg = deg <= 180 ? deg : deg - 360;
    if (Math.abs(relativeDeg) > 45) continue;
    const ang = (deg - 90) * Math.PI / 180;
    const label = COMPASS_LABELS[deg];
    if (label) {
      ctx.fillText(label, cx + Math.cos(ang) * compassR, oy + Math.sin(ang) * compassR);
    } else {
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * compassR, oy + Math.sin(ang) * compassR, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawSa(ctx, a, state) {
  const cx = a.x + a.w / 2;
  const centered = state.saCentered !== false;
  const oy = centered ? a.y + a.h / 2 : a.y + a.h * 3 / 4;
  const R = centered ? Math.min(a.w, a.h) / 2 - 6 : a.h * 3 / 4;
  const range = saRange(state);

  const compassR = centered ? Math.min(a.w, a.h) / 2 - 32 : a.h * 3 / 4 - 16;

  if (centered) {
    drawCompass(ctx, a);

    // Azimuth scan arc on the compass ring.
    const { lo, hi } = azBounds(state);
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, oy, compassR + 5, (lo - 90) * Math.PI / 180, (hi - 90) * Math.PI / 180);
    ctx.stroke();

    // ±70° radial indicator lines from just outside the compass to the display edge.
    ctx.lineWidth = 1;
    for (const azDeg of [-70, 70]) {
      const ang = (azDeg - 90) * Math.PI / 180;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const ts = [];
      if (Math.abs(cos) > 1e-9) ts.push(cos > 0 ? (a.x + a.w - cx) / cos : (a.x - cx) / cos);
      if (Math.abs(sin) > 1e-9) ts.push(sin > 0 ? (a.y + a.h - oy) / sin : (a.y - oy) / sin);
      const edgeR = Math.min(...ts.filter(t => t > 0));
      ctx.beginPath();
      const startR = compassR + 5;
      const endR = startR + (edgeR - startR) * 0.9;
      ctx.moveTo(cx + cos * startR, oy + sin * startR);
      ctx.lineTo(cx + cos * endR, oy + sin * endR);
      ctx.stroke();
    }
  } else {
    drawCompassArc(ctx, cx, oy, compassR);

    // Two range rings: first touches the display midpoint, second touches the 3/4-up point.
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, oy, a.h / 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, oy, a.h / 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ownship icon: top-down aircraft silhouette. Wings cross at oy; nose up.
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Fuselage: short nose above wings, longer body below
  ctx.moveTo(cx, oy - 5);
  ctx.lineTo(cx, oy + 17);
  // Wings: equal left and right
  ctx.moveTo(cx - 10, oy);
  ctx.lineTo(cx + 10, oy);
  // Tail: stubby horizontal bar near bottom of fuselage
  ctx.moveTo(cx - 4, oy + 12);
  ctx.lineTo(cx + 4, oy + 12);
  ctx.stroke();

  // Contacts the radar is displaying, within range.
  for (const c of state.contacts) {
    if (!isVisible(state, c) || c.rangeNmi > range) continue;
    const ang = ((c.azDeg - 90) * Math.PI) / 180;
    const d = (c.rangeNmi / range) * R;
    const x = cx + Math.cos(ang) * d;
    const y = oy + Math.sin(ang) * d;
    hafu(ctx, x, y, 'square', null, null, YELLOW);
  }

  if (state.tdcPriority === 'sa') {
    const scx = a.x + state.cursorSa.x * a.w;
    const scy = a.y + state.cursorSa.y * a.h;
    drawSimpleCursor(ctx, scx, scy);
  }
}
