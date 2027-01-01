import {
  createState,
  azWidth,
  saRange,
  barCount,
  currentBar,
  aging,
  cycleAz,
  cycleBars,
  cycleAging,
  cycleDeclutter,
  rangeUp,
  rangeDown,
  cycleSaScale,
  toggleSaCenter,
  toggleDataPage,
  toggleHits,
  toggleSilent,
  toggleTws,
  toggleTwsCentering,
  startActiveScan,
  eraseContacts,
  resetTws,
  setLtws,
  tickSweep,
  exitSTT,
} from "./model.js";
import { MFD, drawAtkRdr, drawAtkMargin, drawAzEl, drawSa } from "./mfd.js";
import { Scene3D } from "./scene3d.js";
import { setupHotas, setupScs } from "./hotas.js";

const state = createState();

const azel = new MFD(document.getElementById("mfd-azel"), {
  title: "AZ/EL",
  priorityKey: 'azel',
  drawDisplay: drawAzEl,
});

const sa = new MFD(document.getElementById("mfd-sa"), {
  title: "SA",
  priorityKey: 'sa',
  osbs: (s) => [
    { osb: 2,  label: "PLID",              disabled: true, vertical: true },
    { osb: 5,  label: "SENSOR",            disabled: true, vertical: true },
    { osb: 6,  label: "MAP",               disabled: true },
    { osb: 7,  label: "DCLTR",             disabled: true },
    { osb: 8,  label: `SCL/${saRange(s)}`, action: () => change(() => cycleSaScale(s)) },
    { osb: 9,  label: "MK1",               disabled: true },
    { osb: 10, label: "DCNTR",             action: () => change(() => toggleSaCenter(s)), active: s.saCentered === false },
    { osb: 11, label: "WYPT",              disabled: true, vertical: true },
    { osb: 12, label: "↑",                 disabled: true },
    { osb: 13, label: "↓",                 disabled: true },
    { osb: 14, label: "WPDSG",             disabled: true, vertical: true },
    { osb: 15, label: "SEQ1",              disabled: true, vertical: true },
    { osb: 16, label: "AUTO",              disabled: true },
    { osb: 17, label: "TXDSG",             disabled: true },
    { osb: 19, label: "STEP",              disabled: true },
    { osb: 20, label: "EXP",               disabled: true },
  ],
  drawDisplay: drawSa,
});

// ATK RDR pushbuttons. Hidden in STT: bar and azimuth scan, range arrows, MODE.
function atkMainOsbs(s) {
  const { mode, searchMode, silent, hits, twsCentering } = s.radar;
  const stt = mode === 'STT';
  const tws = mode === 'TWS';
  return [
    { osb: 1,  label: "INTL",           disabled: true },
    { osb: 2,  label: "RDR PRI",        disabled: true, vertical: true },
    stt
      ? { osb: 5, label: `RTS\n${searchMode}`, action: () => change(() => exitSTT(s)) }
      : { osb: 5, label: mode, action: () => change(() => toggleTws(s)) },
    { osb: 6,  label: `${barCount(s)}B ${currentBar(s)}`, action: () => change(() => cycleBars(s)), hidden: stt },
    { osb: 7,  label: "SIL",            action: () => change(() => toggleSilent(s)), active: silent },
    tws
      ? { osb: 8, label: "HITS", action: () => change(() => toggleHits(s)), active: hits }
      : { osb: 8, label: "ERASE", action: () => change(() => eraseContacts(s)), disabled: stt, hidden: silent },
    { osb: 10, label: "ACTIVE",         action: () => change(() => startActiveScan(s)), hidden: !silent },
    { osb: 11, label: "↑",              action: () => change(() => rangeUp(s)), hidden: stt },
    { osb: 12, label: "↓",              action: () => change(() => rangeDown(s)), hidden: stt },
    tws
      ? {
          osb: 13,
          label: `${twsCentering === 'BIAS' ? 'BIAS' : 'AUTO'}\nMAN`,
          action: () => change(() => toggleTwsCentering(s)),
          activeLine: twsCentering === 'MAN' ? 1 : 0,
        }
      : { osb: 13, label: "SET", disabled: true, vertical: true },
    { osb: 14, label: "RSET",           action: () => change(() => resetTws(s)), disabled: !tws, vertical: true },
    { osb: 15, label: "NCTR",           disabled: true, vertical: true },
    { osb: 16, label: "DATA",           action: () => change(() => toggleDataPage(s)) },
    { osb: 17, label: "CHAN",           disabled: true },
    { osb: 19, label: `${azWidth(s)}°`, action: () => change(() => cycleAz(s)), hidden: stt },
    { osb: 20, label: "MODE",           disabled: true, hidden: stt },
  ];
}

// DATA sublevel pushbuttons.
function atkDataOsbs(s) {
  const { declutterLevel } = s.radar;
  return [
    { osb: 1,  label: "LDF",            disabled: true },
    { osb: 2,  label: "NORM",           disabled: true, vertical: true },
    { osb: 4,  label: "ECCM",           disabled: true, vertical: true },
    { osb: 10, label: `${aging(s)}`,    action: () => change(() => cycleAging(s)) },
    { osb: 12, label: "1LOOK RAID",     disabled: true, vertical: true },
    { osb: 13, label: "COLOR",          disabled: true, vertical: true },
    { osb: 14, label: "MSI",            disabled: true, vertical: true },
    { osb: 15, label: "LTWS",           action: () => change(() => setLtws(s, !s.assists.ltws)), active: s.assists.ltws, disabled: s.radar.mode === 'TWS', vertical: true },
    { osb: 16, label: "DATA",           action: () => change(() => toggleDataPage(s)), active: true },
    { osb: 17, label: declutterLevel === 0 ? "DCLTR" : `DCLTR ${declutterLevel}`, action: () => change(() => cycleDeclutter(s)), active: declutterLevel > 0 },
    { osb: 19, label: "BRA",            disabled: true },
  ];
}

const atk = new MFD(document.getElementById("mfd-atk"), {
  title: "ATK RDR",
  priorityKey: 'atk',
  osbs: (s) => (s.atkPage === 'data' ? atkDataOsbs(s) : atkMainOsbs(s)).filter((o) => !o.hidden),
  drawDisplay: drawAtkRdr,
  drawMargin: drawAtkMargin,
});

const scene = new Scene3D(document.getElementById("scene3d"));
const ltwsBox = document.getElementById("assist-ltws");

function render() {
  azel.draw(state);
  sa.draw(state);
  atk.draw(state);
  scene.update(state);
  ltwsBox.checked = state.assists.ltws;
}

function change(mutate) {
  mutate();
  render();
}

document.getElementById("assist-3d").addEventListener("change", (e) => {
  state.assists.show3dVolume = e.target.checked;
  render();
});
ltwsBox.addEventListener("change", () => change(() => setLtws(state, ltwsBox.checked)));

// Sync model with browser-restored checkbox state before first render.
state.assists.show3dVolume = document.getElementById("assist-3d").checked;
state.assists.ltws         = ltwsBox.checked;

setupHotas(state, render);
setupScs(state, render);
render(); // initial paint

// Continuous animation loop: advance sweep and re-render every frame.
let lastTs = null;
function loop(ts) {
  const dt = lastTs == null ? 0 : (ts - lastTs) / 1000;
  lastTs = ts;
  tickSweep(state, Math.min(dt, 0.1)); // cap dt so a backgrounded tab doesn't jump
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
