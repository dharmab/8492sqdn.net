// Internal model for the radar teaching tool.
// A snapshot in time: contacts do not move. State resets on page reload.

export const OWN_ALT_FT = 20000;
export const OWN_SPEED_KT = 350;
export const FT_PER_NMI = 6076.12;

export const AZ_OPTIONS = [20, 40, 60, 80, 140]; // total cone width, degrees
export const BARS_OPTIONS = [1, 2, 4, 6];
export const RANGE_OPTIONS = [5, 10, 20, 40, 80, 160]; // nmi
export const SA_RANGE_OPTIONS = [5, 10, 20, 40, 80, 160, 320]; // nmi; SA has wider coverage option
export const SA_RANGE_OPTIONS_DCNTR = [7.5, 15, 30, 60, 120, 240, 480]; // nmi; 1.5x centered (ownship 3/4 from top)
export const BEAM_EL_DEG = 3.3; // elevation height of the radar beam
export const ELEV_LIMIT_DEG = 60; // max antenna tilt up/down, for every bar setting
export const ELEV_SCALE_DEG = 60; // ATK RDR elevation caret scale: display top/bottom
export const AZEL_VIEW_EL_DEG = 80; // AZ/EL page elevation scale: display top/bottom
export const SCOPE_AZ_DEG = 70; // B-scope shows +/- this azimuth (fits the 140° max option)
export const MAX_DETECT_NMI = 80; // Hornet radar detection ceiling; contacts beyond this never paint

export const SWEEP_DEG_PER_SEC = 70; // angular rate of the sweep beam
export const SWEEP_BEAM_AZ_DEG = 6;   // total azimuth width of sweep sub-beam (visual + detection)
export const GLOW_DURATION_SEC = 3; // time over which a contact's sweep glow fades to baseline

export const AGING_OPTIONS = [2, 4, 8, 16, 32]; // seconds a contact stays displayed after its last hit
export const MAX_TRACKS = 10; // TWS trackfile limit; other contacts are raw hits
// TWS limits the azimuth width by bar setting. 1B is not available.
const TWS_AZ_BY_BARS = { 2: [20, 40, 60, 80], 4: [20, 40], 6: [20] };

const N_HOSTILE = 2;
const N_FRIENDLY = 2;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function makeContact(id, hostile) {
  const rangeNmi = rand(8, MAX_DETECT_NMI - 2);
  const alt = rand(2000, 35000);
  return {
    id,
    hostile,
    azDeg: rand(-SCOPE_AZ_DEG + 5, SCOPE_AZ_DEG - 5), // bearing from nose, + right
    rangeNmi,
    altFt: alt,
    speedKt: rand(300, 600),
    headingDeg: rand(0, 360),
  };
}

export function createState() {
  const contacts = [];
  let id = 0;
  for (let i = 0; i < N_HOSTILE; i++) contacts.push(makeContact(id++, true));
  for (let i = 0; i < N_FRIENDLY; i++) contacts.push(makeContact(id++, false));

  // Default the SA scale to the smallest step that contains every contact, so
  // the SA page always shows the full picture as an overview/reference.
  const maxRange = Math.max(...contacts.map((c) => c.rangeNmi));
  let saIdx = SA_RANGE_OPTIONS.findIndex((r) => r >= maxRange);
  if (saIdx === -1) saIdx = SA_RANGE_OPTIONS.length - 1;

  return {
    ownship: {
      altFt: OWN_ALT_FT,
      speedKt: OWN_SPEED_KT,
      headingDeg: Math.floor(rand(0, 360)),
    },
    contacts,
    radar: {
      azIndex: AZ_OPTIONS.indexOf(140),
      scanCenterDeg: 0, // cone center azimuth; only slewed on TDC depress
      elevDeg: 0, // antenna tilt center
      barsIndex: BARS_OPTIONS.indexOf(4),
      rangeIndex: RANGE_OPTIONS.indexOf(40),
      declutterLevel: 2, // 0 = off, 1 = DCLTR 1, 2 = DCLTR 2
      mode: 'RWS', // 'RWS' | 'TWS' | 'STT'
      searchMode: 'RWS', // mode to return to from STT
      agingIndex: AGING_OPTIONS.indexOf(16),
      silent: false, // SIL
      activeScan: false, // one ACTIVE frame is running while silent
      autoAcquire: null, // AACQ: { previousId, frameSearched } for the lock that was dropped, or null
      twsCentering: 'MAN', // 'MAN' | 'AUTO' | 'BIAS'
      autoDT2: true, // TWS fills an empty DT2; RSET turns this off until TWS is selected again
      hits: false, // TWS HITS option
    },
    saRangeIndex: saIdx,
    saRangeIndexDcntr: SA_RANGE_OPTIONS_DCNTR.indexOf(60),
    saCentered: true,
    assists: {
      show3dVolume: true,
      ltws: true,
    },
    tdcPriority: 'atk', // 'azel' | 'sa' | 'atk'
    // Per-page TDC cursors in normalized display coords (x 0..1 left..right, y 0..1 top..bottom).
    // cursorAtk uses y 0..1 = near..far (inverted from screen) to match B-scope convention.
    cursorAtk: { x: 0.5, y: 0.5 },
    cursorAzel: { x: 0.5, y: 0.5 },
    cursorSa: { x: 0.5, y: 0.5 },
    azBump: { edge: null, time: 0 }, // azimuth bump gesture state
    rangeBump: { edge: null, time: 0 }, // range bump gesture state
    tdcDepressed: false,
    lsId: null, // Launch & Steer designated contact
    dt2Id: null, // second designated contact
    atkPage: 'main', // ATK RDR page: 'main' | 'data'
    clockSec: 0, // trainer time; only advances while the page is animating
    sweep: {
      azDeg: -70, // starts at left edge of the default 140° cone
      dir: 1,     // +1 = left-to-right, -1 = right-to-left
      barIdx: 5,  // clamps to nBars-1 (top bar) on first tick
    },
    contactGlowTimes: {}, // contact id → clockSec at last sweep illumination
  };
}

// --- Derived radar geometry ---

export function azWidth(state) {
  return AZ_OPTIONS[state.radar.azIndex];
}

export function barCount(state) {
  return BARS_OPTIONS[state.radar.barsIndex];
}

// Elevation between bar centers. TWS spreads its 2-bar scan wider.
export function barSpacing(state) {
  return state.radar.mode === 'TWS' && barCount(state) === 2 ? 2 : 1.3;
}

// Total elevation covered by the bar scan, including the height of the beam.
export function barSpan(state) {
  return (barCount(state) - 1) * barSpacing(state) + BEAM_EL_DEG;
}

// Seconds a contact stays displayed after its last hit.
export function aging(state) {
  return AGING_OPTIONS[state.radar.agingIndex];
}

export function displayRange(state) {
  return RANGE_OPTIONS[state.radar.rangeIndex];
}

export function saRange(state) {
  return state.saCentered !== false
    ? SA_RANGE_OPTIONS[state.saRangeIndex]
    : SA_RANGE_OPTIONS_DCNTR[state.saRangeIndexDcntr];
}

// Explicit cone center, clamped so the cone stays within the gimbal.
export function scanCenter(state) {
  const w = azWidth(state);
  if (w >= 180) return 0;
  const limit = SCOPE_AZ_DEG - w / 2;
  return Math.max(-limit, Math.min(limit, state.radar.scanCenterDeg));
}

export function azBounds(state) {
  const c = scanCenter(state);
  const w = azWidth(state);
  return { lo: c - w / 2, hi: c + w / 2 };
}

export function elBounds(state) {
  const s = barSpan(state);
  return { lo: state.radar.elevDeg - s / 2, hi: state.radar.elevDeg + s / 2 };
}

// Cursor mapped to azimuth degrees across the fixed scope width.
export function cursorAz(state) {
  return -SCOPE_AZ_DEG + state.cursorAtk.x * 2 * SCOPE_AZ_DEG;
}

// Cursor mapped to range in nmi.
export function cursorRange(state) {
  return state.cursorAtk.y * displayRange(state);
}

// Elevation angle (deg) of a contact relative to ownship horizontal.
export function contactElevation(state, contact) {
  const dAlt = contact.altFt - state.ownship.altFt;
  const horiz = contact.rangeNmi * FT_PER_NMI;
  return (Math.atan2(dAlt, horiz) * 180) / Math.PI;
}

export function inAzCone(state, contact) {
  const { lo, hi } = azBounds(state);
  return contact.azDeg >= lo && contact.azDeg <= hi;
}

export function inElCone(state, contact) {
  const { lo, hi } = elBounds(state);
  const el = contactElevation(state, contact);
  return el >= lo && el <= hi;
}

// A contact is within the scanned az x el volume.
export function inScanVolume(state, contact) {
  return inAzCone(state, contact) && inElCone(state, contact);
}

// A contact is displayed from its last radar hit until it ages out, even if the
// scan has moved away. In STT, only the locked contact is displayed.
export function isVisible(state, contact) {
  if (state.radar.mode === 'STT' && contact.id !== state.lsId) return false;
  return state.contactGlowTimes[contact.id] != null;
}

// Contacts shown as trackfiles in TWS: designated targets first, then the
// nearest contacts within the display range.
export function twsTracks(state) {
  const designated = (c) => c.id === state.lsId || c.id === state.dt2Id;
  return state.contacts
    .filter((c) => isVisible(state, c) && (designated(c) || c.rangeNmi <= displayRange(state)))
    .sort((a, b) => designated(b) - designated(a) || a.rangeNmi - b.rangeNmi)
    .slice(0, MAX_TRACKS)
    .sort((a, b) => a.rangeNmi - b.rangeNmi);
}

// Closing speed (kt) between ownship and a contact. Negative when opening.
export function closureKt(state, contact) {
  const rad = Math.PI / 180;
  return state.ownship.speedKt * Math.cos(contact.azDeg * rad)
    - contact.speedKt * Math.cos(aspectDeg(state, contact) * rad);
}

// Contact heading relative to the line of sight: 0 = flying away, 180 = flying at ownship.
export function aspectDeg(state, contact) {
  const bearing = state.ownship.headingDeg + contact.azDeg;
  return (((contact.headingDeg - bearing) % 360) + 360) % 360;
}

// Altitude (ft) of the top/bottom of the scan cone at a given range.
export function coneAltitudesAt(state, rangeNmi) {
  const { lo, hi } = elBounds(state);
  const horiz = rangeNmi * FT_PER_NMI;
  return {
    bottomFt: state.ownship.altFt + Math.tan((lo * Math.PI) / 180) * horiz,
    topFt: state.ownship.altFt + Math.tan((hi * Math.PI) / 180) * horiz,
  };
}

// --- Mutations ---

function azAllowed(state, widthDeg) {
  return state.radar.mode !== 'TWS' || TWS_AZ_BY_BARS[barCount(state)].includes(widthDeg);
}

// Step the azimuth width by +1/-1 option, skipping widths the mode does not allow.
function stepAz(state, step) {
  if (state.radar.mode === 'STT') return;
  const n = AZ_OPTIONS.length;
  do {
    state.radar.azIndex = (state.radar.azIndex + step + n) % n;
  } while (!azAllowed(state, AZ_OPTIONS[state.radar.azIndex]));
}

// Narrow the azimuth to the widest option the mode and bar setting allow.
function limitAz(state) {
  while (!azAllowed(state, azWidth(state))) state.radar.azIndex--;
}

export function cycleAz(state) {
  stepAz(state, 1);
}

export function cycleBars(state) {
  if (state.radar.mode === 'STT') return;
  state.radar.barsIndex = (state.radar.barsIndex + 1) % BARS_OPTIONS.length;
  if (state.radar.mode === 'TWS') {
    if (barCount(state) === 1) state.radar.barsIndex = BARS_OPTIONS.indexOf(2);
    limitAz(state);
  }
}

export function rangeUp(state) {
  if (state.radar.mode === 'STT') return; // STT sets the range scale itself
  state.radar.rangeIndex = (state.radar.rangeIndex + 1) % RANGE_OPTIONS.length;
}

export function rangeDown(state) {
  if (state.radar.mode === 'STT') return;
  state.radar.rangeIndex = (state.radar.rangeIndex - 1 + RANGE_OPTIONS.length) % RANGE_OPTIONS.length;
}

export function cycleAging(state) {
  state.radar.agingIndex = (state.radar.agingIndex + 1) % AGING_OPTIONS.length;
}

export function cycleDeclutter(state) {
  state.radar.declutterLevel = (state.radar.declutterLevel + 1) % 3;
}

export function toggleDataPage(state) {
  state.atkPage = state.atkPage === 'data' ? 'main' : 'data';
}

export function toggleHits(state) {
  state.radar.hits = !state.radar.hits;
}

export function setLtws(state, on) {
  state.assists.ltws = on;
  clearUnsupportedDesignations(state);
}

// SIL stops the radar; displayed contacts keep aging. In STT it only breaks the
// lock: the radar returns to search and keeps transmitting.
export function toggleSilent(state) {
  if (state.radar.mode === 'STT') {
    exitSTT(state);
    return;
  }
  state.radar.silent = !state.radar.silent;
  state.radar.autoAcquire = null;
  state.radar.activeScan = false;
}

// ACTIVE: run one complete frame while silent.
export function startActiveScan(state) {
  if (!state.radar.silent) return;
  state.radar.activeScan = true;
  state.sweep = { azDeg: azBounds(state).lo, dir: 1, barIdx: barCount(state) - 1 };
}

// True while the antenna is scanning or tracking.
export function isRadiating(state) {
  return !state.radar.silent || state.radar.activeScan;
}

// ERASE: remove every displayed contact until it is hit again.
export function eraseContacts(state) {
  if (state.radar.mode === 'STT') return;
  state.contactGlowTimes = {};
  ageContacts(state);
}

export function cycleSaScale(state) {
  if (state.saCentered !== false) {
    state.saRangeIndex = (state.saRangeIndex - 1 + SA_RANGE_OPTIONS.length) % SA_RANGE_OPTIONS.length;
  } else {
    state.saRangeIndexDcntr = (state.saRangeIndexDcntr - 1 + SA_RANGE_OPTIONS_DCNTR.length) % SA_RANGE_OPTIONS_DCNTR.length;
  }
}

export function toggleSaCenter(state) {
  state.saCentered = !state.saCentered;
}

// Slew antenna elevation by a (possibly fractional) delta, clamped to the tilt limit.
export function slewElev(state, deltaDeg) {
  setElev(state, state.radar.elevDeg + deltaDeg);
}

function setElev(state, elevDeg) {
  state.radar.elevDeg = Math.max(-ELEV_LIMIT_DEG, Math.min(ELEV_LIMIT_DEG, elevDeg));
}

// Move the ATK cursor by a normalized delta.
// Azimuth bumping: push TDC into a horizontal edge, then reverse within 1s to
// step the azimuth scan width down (left edge) or up (right edge).
// Range bumping: push TDC into a vertical edge, then reverse within 1s to
// step the display range up (top edge) or down (bottom edge).
export function slewCursor(state, dx, dy) {
  const prevX = state.cursorAtk.x;
  const prevY = state.cursorAtk.y;

  if (prevX > 0 && prevX + dx <= 0) {
    state.azBump = { edge: 'left', time: Date.now() };
  } else if (prevX < 1 && prevX + dx >= 1) {
    state.azBump = { edge: 'right', time: Date.now() };
  }

  if (prevY < 1 && prevY + dy >= 1) {
    state.rangeBump = { edge: 'top', time: Date.now() };
  } else if (prevY > 0 && prevY + dy <= 0) {
    state.rangeBump = { edge: 'bottom', time: Date.now() };
  }

  state.cursorAtk.x = Math.max(0, Math.min(1, prevX + dx));

  const azElapsed = Date.now() - state.azBump.time;
  if (azElapsed > 1000) {
    state.azBump = { edge: null, time: 0 };
  } else if (state.azBump.edge === 'left' && dx > 0) {
    stepAz(state, -1);
    state.azBump = { edge: null, time: 0 };
  } else if (state.azBump.edge === 'right' && dx < 0) {
    stepAz(state, 1);
    state.azBump = { edge: null, time: 0 };
  }

  const rangeElapsed = Date.now() - state.rangeBump.time;
  if (rangeElapsed > 1000) {
    state.rangeBump = { edge: null, time: 0 };
  } else if (state.rangeBump.edge === 'top' && dy < 0) {
    rangeUp(state);
    state.rangeBump = { edge: null, time: 0 };
  } else if (state.rangeBump.edge === 'bottom' && dy > 0) {
    rangeDown(state);
    state.rangeBump = { edge: null, time: 0 };
  }

  state.cursorAtk.y = Math.max(0, Math.min(1, prevY + dy));
}

export function slewCursorAzel(state, dx, dy) {
  state.cursorAzel.x = Math.max(0, Math.min(1, state.cursorAzel.x + dx));
  state.cursorAzel.y = Math.max(0, Math.min(1, state.cursorAzel.y + dy));
}

export function slewCursorSa(state, dx, dy) {
  state.cursorSa.x = Math.max(0, Math.min(1, state.cursorSa.x + dx));
  state.cursorSa.y = Math.max(0, Math.min(1, state.cursorSa.y + dy));
}

// Set TDC priority to target. Returns true if priority changed, false if already set.
export function setTdcPriority(state, target) {
  if (state.tdcPriority === target) return false;
  state.tdcPriority = target;
  return true;
}

// TDC depress. Over a contact, designate or lock it.
// Over empty space on the ATK RDR, move the scan center to the cursor azimuth.
export function tdcDepress(state) {
  if (state.radar.mode === 'STT') return;
  const onAzel = state.tdcPriority === 'azel';
  const target = onAzel ? contactUnderAzelCursor(state) : contactUnderCursor(state);
  if (target) {
    designate(state, target);
    return;
  }
  if (onAzel) return;
  setScanCenter(state, cursorAz(state));
  if (state.radar.mode === 'TWS' && state.radar.twsCentering === 'AUTO' && state.lsId !== null) {
    state.radar.twsCentering = 'BIAS';
  }
}

function setScanCenter(state, azDeg) {
  const limit = SCOPE_AZ_DEG - azWidth(state) / 2;
  state.radar.scanCenterDeg = Math.max(-limit, Math.min(limit, azDeg));
}

function designate(state, target) {
  const { mode } = state.radar;
  state.radar.autoAcquire = null;
  if (mode === 'RWS' && !state.assists.ltws) {
    lockContact(state, target);
  } else if (target.id === state.lsId) {
    enterSTT(state);
  } else if (state.lsId === null) {
    state.lsId = target.id;
    if (state.dt2Id === target.id) state.dt2Id = null;
  } else if (target.id === state.dt2Id) {
    // TWS swaps the L&S and DT2. RWS replaces the L&S and leaves no DT2.
    state.dt2Id = mode === 'TWS' ? state.lsId : null;
    state.lsId = target.id;
  } else {
    state.dt2Id = target.id;
  }
}

// Undesignate: break an STT lock or stop AACQ, otherwise swap the L&S and DT2, or step the
// L&S to the next contact when there is no DT2.
export function undesignate(state) {
  if (state.radar.mode === 'STT') {
    exitSTT(state);
  } else if (state.radar.autoAcquire) {
    state.radar.autoAcquire = null;
  } else if (state.radar.mode === 'RWS' && !state.assists.ltws) {
    return;
  } else if (state.dt2Id !== null) {
    [state.lsId, state.dt2Id] = [state.dt2Id, state.lsId];
  } else {
    stepLS(state);
  }
}

// Sensor Control Switch right with TDC priority already on the ATK RDR: lock the
// contact under the cursor, else the L&S, else the closest contact in the scan
// volume out to the display range. In STT, drop the lock and designations and
// automatically acquire the next contact the sweep hits.
export function acquire(state) {
  if (state.radar.mode === 'STT') {
    state.radar.autoAcquire = { previousId: state.lsId, frameSearched: false };
    exitSTT(state);
    state.lsId = null;
    state.dt2Id = null;
    return;
  }
  const closest = () => state.contacts
    .filter((c) => inScanVolume(state, c) && c.rangeNmi <= Math.min(displayRange(state), MAX_DETECT_NMI))
    .sort((a, b) => a.rangeNmi - b.rangeNmi)[0];
  const target = contactUnderCursor(state) || lsContact(state) || closest();
  if (target) lockContact(state, target);
}

// Step the L&S designation to the next displayed contact, nearest first.
// The display range is raised if the next contact lies beyond it.
function stepLS(state) {
  const candidates = (state.radar.mode === 'TWS'
    ? twsTracks(state)
    : state.contacts.filter((c) => isVisible(state, c))
  ).sort((a, b) => a.rangeNmi - b.rangeNmi);
  if (candidates.length === 0) return;
  const idx = candidates.findIndex((c) => c.id === state.lsId);
  const next = candidates[(idx + 1) % candidates.length];
  state.lsId = next.id;
  while (
    next.rangeNmi > displayRange(state) &&
    state.radar.rangeIndex < RANGE_OPTIONS.length - 1
  ) {
    state.radar.rangeIndex++;
  }
}

// RWS without LTWS has no designations. STT always has an L&S.
function clearUnsupportedDesignations(state) {
  if (state.radar.mode === 'RWS' && !state.assists.ltws) {
    state.lsId = null;
    state.dt2Id = null;
  }
}

// --- TWS ---

// Switch between RWS and TWS. TWS narrows the scan to an allowed size and
// designates the highest-priority tracks if there is no L&S or DT2.
export function toggleTws(state) {
  if (state.radar.mode === 'STT') return;
  state.radar.autoAcquire = null;
  if (state.radar.mode === 'TWS') {
    state.radar.mode = 'RWS';
    state.radar.twsCentering = 'MAN';
    clearUnsupportedDesignations(state);
    return;
  }
  state.radar.mode = 'TWS';
  state.radar.autoDT2 = true;
  if (barCount(state) === 1) state.radar.barsIndex = BARS_OPTIONS.indexOf(2);
  limitAz(state);
  autoDesignate(state);
}

// Fill an empty L&S, then an empty DT2 unless RSET cleared it, with the nearest
// undesignated TWS track.
function autoDesignate(state) {
  if (state.radar.mode !== 'TWS') return;
  for (const slot of state.radar.autoDT2 ? ['lsId', 'dt2Id'] : ['lsId']) {
    if (state[slot] !== null) continue;
    const track = twsTracks(state).find((c) => c.id !== state.lsId && c.id !== state.dt2Id);
    if (track) state[slot] = track.id;
  }
}

export function toggleTwsCentering(state) {
  state.radar.twsCentering = state.radar.twsCentering === 'MAN' ? 'AUTO' : 'MAN';
}

// RSET: drop the L&S, DT2, and BIAS, and designate the highest-priority track as the L&S.
// The DT2 stays empty until one is designated.
export function resetTws(state) {
  state.lsId = null;
  state.dt2Id = null;
  state.radar.autoDT2 = false;
  if (state.radar.twsCentering === 'BIAS') state.radar.twsCentering = 'AUTO';
  autoDesignate(state);
}

// AUTO keeps the scan centered on the L&S. BIAS keeps only the elevation centered.
function centerTwsScan(state) {
  const ls = lsContact(state);
  const { mode, twsCentering } = state.radar;
  if (mode !== 'TWS' || twsCentering === 'MAN') return;
  if (!ls) {
    if (twsCentering === 'BIAS') state.radar.twsCentering = 'AUTO';
    return;
  }
  if (twsCentering === 'AUTO') setScanCenter(state, ls.azDeg);
  setElev(state, contactElevation(state, ls));
}

const PICK_RADIUS = 0.06; // cursor pick distance, normalized display units

function nearestToCursor(state, cursor, position) {
  let best = null;
  let bestD = PICK_RADIUS;
  for (const c of state.contacts) {
    if (!isVisible(state, c)) continue;
    const { x, y } = position(c);
    const d = Math.hypot(x - cursor.x, y - cursor.y);
    if (y <= 1 && d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

const scopeX = (c) => (c.azDeg + SCOPE_AZ_DEG) / (2 * SCOPE_AZ_DEG);

// Displayed contact nearest the ATK RDR cursor, within a small pick radius.
export function contactUnderCursor(state) {
  const range = displayRange(state);
  return nearestToCursor(state, state.cursorAtk, (c) => ({ x: scopeX(c), y: c.rangeNmi / range }));
}

// Displayed contact nearest the AZ/EL cursor, within a small pick radius.
export function contactUnderAzelCursor(state) {
  return nearestToCursor(state, state.cursorAzel, (c) => ({
    x: scopeX(c),
    y: 0.5 - contactElevation(state, c) / (2 * AZEL_VIEW_EL_DEG),
  }));
}

export function lsContact(state) {
  if (state.lsId === null) return null;
  return state.contacts.find((c) => c.id === state.lsId) || null;
}

// Elevation center (degrees) of bar barIdx, counted from the bottom bar.
export function sweepBarCenterEl(state, barIdx) {
  return state.radar.elevDeg + (barIdx - (barCount(state) - 1) / 2) * barSpacing(state);
}

// Number of the bar being scanned, counted from the top bar.
export function currentBar(state) {
  return barCount(state) - Math.min(state.sweep.barIdx, barCount(state) - 1);
}

// Make a contact the L&S and lock it in STT.
function lockContact(state, contact) {
  if (state.radar.silent) return;
  state.lsId = contact.id;
  if (state.dt2Id === contact.id) state.dt2Id = null;
  enterSTT(state);
}

// Enter STT on the current L&S contact.
export function enterSTT(state) {
  const ls = lsContact(state);
  if (!ls || state.radar.mode === 'STT' || state.radar.silent) return;
  state.radar.autoAcquire = null;
  state.radar.searchMode = state.radar.mode;
  state.radar.mode = 'STT';
  // Park the beam on the bar closest to the target.
  const bar = (contactElevation(state, ls) - sweepBarCenterEl(state, 0)) / barSpacing(state);
  state.sweep.barIdx = Math.max(0, Math.min(barCount(state) - 1, Math.round(bar)));
  state.sweep.azDeg = ls.azDeg;
  state.contactGlowTimes[ls.id] = state.clockSec;
  autoRange(state, ls);
}

// STT range scale: show the target at 40-90% of the display range.
function autoRange(state, contact) {
  const r = state.radar;
  while (contact.rangeNmi > 0.9 * displayRange(state) && r.rangeIndex < RANGE_OPTIONS.length - 1) r.rangeIndex++;
  while (contact.rangeNmi < 0.4 * displayRange(state) && r.rangeIndex > 0) r.rangeIndex--;
}

// Exit STT to the mode it was entered from. The L&S and DT2 are kept, except in
// RWS without LTWS. The range scale stays as STT set it.
export function exitSTT(state) {
  state.radar.mode = state.radar.searchMode;
  clearUnsupportedDesignations(state);
}

// Drop contacts that have aged out, and their designations.
function ageContacts(state) {
  for (const id of Object.keys(state.contactGlowTimes)) {
    if (state.clockSec - state.contactGlowTimes[id] > aging(state)) delete state.contactGlowTimes[id];
  }
  if (state.lsId !== null && state.contactGlowTimes[state.lsId] == null) state.lsId = null;
  if (state.dt2Id !== null && state.contactGlowTimes[state.dt2Id] == null) state.dt2Id = null;
}

// AACQ: lock the nearest of the contacts the beam just hit. The contact whose lock
// was dropped is skipped, unless it is the only one in the scan volume after the
// radar has finished a frame.
function autoAcquire(state, hitContacts) {
  const { previousId, frameSearched } = state.radar.autoAcquire;
  const inRange = (c) => c.rangeNmi <= displayRange(state);
  const hasOther = state.contacts.some((c) => c.id !== previousId && inRange(c) && inScanVolume(state, c));
  const target = hitContacts
    .filter((c) => inRange(c) && (c.id !== previousId || (frameSearched && !hasOther)))
    .sort((a, b) => a.rangeNmi - b.rangeNmi)[0];
  if (target) lockContact(state, target);
}

// Advance the sweep beam by dtSec seconds.
// Updates state.sweep and records illumination times in state.contactGlowTimes.
//
// Sweep patterns (top-to-bottom):
//   1B: L→R then R→L, bouncing in bar 0
//   2B: L→R bar1, R→L bar0, reset to bar1
//   4B: L→R bar3, R→L bar2, L→R bar1, R→L bar0, reset to bar3
export function tickSweep(state, dtSec) {
  state.clockSec += dtSec;
  if (state.radar.mode === 'STT') {
    const ls = lsContact(state);
    state.sweep.azDeg = ls.azDeg;
    state.contactGlowTimes[ls.id] = state.clockSec;
  } else if (isRadiating(state)) {
    centerTwsScan(state);
    advanceSweep(state, dtSec);
  }
  ageContacts(state);
}

function advanceSweep(state, dtSec) {
  const nBars = barCount(state);
  const { lo, hi } = azBounds(state);

  let { azDeg, dir, barIdx } = state.sweep;
  // Clamp to current cone if radar config changed since last tick.
  azDeg = Math.max(lo, Math.min(hi, azDeg));
  barIdx = Math.min(barIdx, nBars - 1);
  let frameDone = false;

  azDeg += dir * SWEEP_DEG_PER_SEC * dtSec;

  if ((dir > 0 && azDeg >= hi) || (dir < 0 && azDeg <= lo)) {
    azDeg = dir > 0 ? hi : lo;
    dir = -dir;
    frameDone = barIdx === 0;
    barIdx = frameDone ? nBars - 1 : barIdx - 1;
  }

  state.sweep.azDeg = azDeg;
  state.sweep.dir = dir;
  state.sweep.barIdx = barIdx;

  // Illuminate contacts within the sweep beam footprint.
  const barEl = sweepBarCenterEl(state, barIdx);
  const hitContacts = [];
  for (const c of state.contacts) {
    if (
      inAzCone(state, c) &&
      c.rangeNmi <= MAX_DETECT_NMI &&
      Math.abs(c.azDeg - azDeg) <= SWEEP_BEAM_AZ_DEG / 2 &&
      Math.abs(contactElevation(state, c) - barEl) <= BEAM_EL_DEG / 2
    ) {
      state.contactGlowTimes[c.id] = state.clockSec;
      hitContacts.push(c);
    }
  }

  if (state.radar.autoAcquire) {
    if (frameDone) state.radar.autoAcquire.frameSearched = true;
    autoAcquire(state, hitContacts);
    return;
  }
  if (frameDone) {
    state.radar.activeScan = false;
    autoDesignate(state);
  }
}

// Glow factor (0..1) for a contact: 1.0 just after sweep, fading to 0 over GLOW_DURATION_SEC.
export function sweepGlow(state, contactId) {
  const t = state.contactGlowTimes[contactId];
  if (t == null) return 0;
  return Math.max(0, 1 - (state.clockSec - t) / GLOW_DURATION_SEC);
}
