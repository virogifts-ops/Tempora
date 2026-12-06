const { GRACE, open, byStart, replan, expired, alertable, buildIcs } = Engine;
const KEY = 'tempora.v1';
const rung = new Set();
const ringKey = b => `${b.id}:${b.end}`;
const $ = id => document.getElementById(id);
const today = () => new Date().toDateString();
const fmt = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const at = s => { const [h, m] = s.split(':').map(Number); return new Date().setHours(h, m, 0, 0); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const SAMPLE = [['Deep work', -55, -10, 'must'], ['Email catch-up', -10, 20, 'must'], ['Team call', 30, 60, 'fixed'],
  ['Write report', 60, 120, 'must'], ['Tidy desk', 120, 140, 'nice']];
// Puts back the real day, including settings and re-plan counts.
function exitSample() {
  if (state.backup) Object.assign(state, state.backup, { backup: null });
}
const fresh = () => ({ day: today(), items: [], hardStop: '19:00', quiet: {}, log: [], backup: null, exported: null });
let state = fresh();
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.items)) state = { ...fresh(), ...saved };
  } catch (e) { /* storage unavailable: keep in memory */ }
  // A sample started before backups existed has nothing to restore: exiting clears it.
  const titles = list => list.map(i => i.title).sort().join('|');
  if (!state.backup && titles(state.items) === titles(SAMPLE.map(([title]) => ({ title }))))
    state.backup = { items: [], hardStop: '19:00', quiet: {}, log: state.log };
  newDay();
}
function newDay() {
  if (state.day === today()) return;
  if (state.backup) exitSample();
  state = { ...state, day: today(), items: [], quiet: {}, exported: null };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); $('storage').hidden = true; }
  catch (e) { $('storage').hidden = false; }
}
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const find = id => state.items.find(i => i.id === id);
function commit() { save(); render(); syncPhone(); }
function markDone(id) { const b = find(id); if (b) b.done = true; commit(); }

function apply(proposal) {
  const now = Date.now();
  const anchor = expired(state.items, now);
  for (const p of proposal) {
    const b = find(p.id);
    if (!b || b.done) continue;
    if (p.didNotFit) b.didNotFit = true; // keeps its original time
    else Object.assign(b, { start: p.start, end: p.end, didNotFit: false });
  }
  // Stretch the overrunning block to now so minutes are never counted twice.
  if (anchor) { find(anchor.id).end = now; rung.add(ringKey(find(anchor.id))); }
  state.log.push({ name: 'replanAccepted', time: now });
  commit();
}

function renderNow(now) {
  const box = $('now'); box.replaceChildren();
  const late = expired(state.items, now);
  const current = state.items.filter(b => open(b) && b.start <= now && now < b.end).sort(byStart)[0];
  const next = state.items.filter(b => !b.done && !b.didNotFit && b.start > now).sort(byStart)[0];
  if (current) {
    const left = Math.ceil((current.end - now) / 60000);
    const bar = el('div', { className: 'bar' }, el('i'));
    bar.firstChild.style.width = (100 * (current.end - now) / (current.end - current.start)) + '%';
    box.append(el('small', { textContent: 'NOW' }), el('h2', { textContent: current.title }), bar,
      el('p', { textContent: `${left} min left · ends ${fmt(current.end)}` }),
      button('Done', () => markDone(current.id), 'primary'));
  } else {
    box.append(el('h2', { textContent: 'No flexible block now' }),
      el('p', { textContent: next ? `Next: ${next.title} at ${fmt(next.start)}` : 'Nothing else coming up.' }));
  }
  // During the grace period there is no card yet, so offer both choices here.
  if (late && now - late.end < GRACE && !(state.quiet[late.id] > now)) {
    box.append(el('p', { className: 'warn', textContent: `Time's up: ${late.title}` }),
      el('div', { className: 'row' }, button('I finished', () => markDone(late.id)),
        button('Re-plan now', () => openAdjust())));
  }
}

let cardKey = '';
function renderCard(now) {
  const card = $('card');
  const late = expired(state.items, now);
  const show = late && now - late.end >= GRACE && !(state.quiet[late.id] > now);
  card.hidden = !show;
  if (!show) { cardKey = ''; return; }
  const minutes = Math.floor((now - late.end) / 60000);
  const proposal = replan(state.items, now, at(state.hardStop));
  const changed = proposal.filter(p => { const b = find(p.id); return p.start !== b.start || p.didNotFit !== !!b.didNotFit; });
  // Rebuild only when what's shown changes, so buttons don't move under a tap.
  const key = JSON.stringify([late.id, minutes, changed.map(c => [c.id, fmt(c.start), c.didNotFit])]);
  if (key === cardKey) return;
  cardKey = key;
  card.replaceChildren(el('h2', { textContent: `You're ${minutes} minutes over. Here's the rest of your day.` }),
    el('ul', {}, ...(changed.length ? changed.map(c => el('li', {},
      el('span', { textContent: c.title }),
      el('b', { textContent: c.didNotFit ? 'Did not fit' : `${fmt(c.start)}–${fmt(c.end)}` })))
      : [el('li', { textContent: 'Nothing else needs to move.' })])),
    el('div', { className: 'row' },
      // Recalculated on tap so the saved times are never in the past.
      button('Accept', () => apply(replan(state.items, Date.now(), at(state.hardStop))), 'primary'),
      button('Adjust', () => openAdjust()),
      button('Not now', () => {
        state.quiet[late.id] = Date.now() + 15 * 60000;
        state.log.push({ name: 'replanDismissed', time: Date.now() });
        commit();
      })),
    button(`I already finished ${late.title}`, () => markDone(late.id), 'link'));
}

// Swipe left to delete; a toast offers Undo.
let toastTimer = 0, lastRemoved = null;
function removeItem(id) {
  const index = state.items.findIndex(i => i.id === id);
  if (index < 0) return;
  lastRemoved = { item: state.items[index], index };
  state.items.splice(index, 1);
  commit();
  $('toastText').textContent = `Deleted ${lastRemoved.item.title}`;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; lastRemoved = null; }, 6000);
}
$('undo').onclick = () => {
  if (lastRemoved) state.items.splice(Math.min(lastRemoved.index, state.items.length), 0, lastRemoved.item);
  lastRemoved = null; $('toast').hidden = true; clearTimeout(toastTimer);
  commit();
};
function makeSwipeable(row, id) {
  const face = row.lastChild;
  let x0 = 0, y0 = 0, dx = 0, mode = ''; // mode: '' undecided, 'x' swiping, 'y' scrolling
  row.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; dx = 0; mode = ''; });
  row.addEventListener('pointermove', e => {
    if (!e.buttons && e.pointerType === 'mouse') return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!mode && Math.hypot(mx, my) > 8) mode = Math.abs(mx) > Math.abs(my) * 1.5 ? 'x' : 'y';
    if (mode !== 'x') return;
    dx = Math.min(0, mx);
    row.classList.add('swiping');
    face.style.transition = 'none';
    face.style.transform = `translateX(${dx}px)`;
    try { row.setPointerCapture(e.pointerId); } catch (err) {}
  });
  const end = () => {
    if (mode !== 'x') return;
    setTimeout(() => row.classList.remove('swiping'), 220);
    face.style.transition = 'transform .2s';
    if (dx < -row.offsetWidth * 0.4) { face.style.transform = 'translateX(-110%)'; setTimeout(() => removeItem(id), 180); }
    else face.style.transform = '';
    mode = 'swiped'; // swallow the click that follows a swipe
    setTimeout(() => { mode = ''; }, 50);
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', () => { face.style.transform = ''; row.classList.remove('swiping'); mode = ''; });
  row.addEventListener('click', e => { if (mode === 'swiped') { e.stopPropagation(); e.preventDefault(); } }, true);
}

function renderList() {
  const list = $('list'); list.replaceChildren();
  for (const i of [...state.items].sort(byStart)) {
    const status = i.done ? 'Done' : i.didNotFit ? 'Did not fit' : i.flexible ? `Flexible · ${i.priority}` : 'Fixed';
    const row = el('li', { className: 'swipe' }, el('span', { className: 'back', textContent: 'Delete', ariaHidden: 'true' }),
      button('', () => openEditor(i.id), 'item'));
    list.append(row);
    makeSwipeable(row, i.id);
    row.lastChild.append(
      el('span', {}, el('b', { textContent: i.title }), el('small', { textContent: `${fmt(i.start)}–${fmt(i.end)}` })),
      el('em', { textContent: status }));
  }
  $('empty').hidden = state.items.length > 0;
  const count = name => state.log.filter(e => e.name === name && new Date(e.time).toDateString() === today()).length;
  const blocks = state.items.filter(i => i.flexible);
  $('summary').textContent = `Done ${blocks.filter(b => b.done).length} · Still open ${blocks.filter(open).length} · ` +
    `Did not fit ${blocks.filter(b => !b.done && b.didNotFit).length}. Re-plans accepted ${count('replanAccepted')}, dismissed ${count('replanDismissed')}.`;
}

function render() {
  newDay();
  const now = Date.now();
  renderNow(now); renderCard(now); renderList();
  $('hardstop').value = state.hardStop;
  $('sampleBar').hidden = !state.backup;
  $('sample').textContent = state.backup ? 'Restart sample' : 'Try sample day';
}

let editing = null;
function openEditor(id) {
  editing = id;
  const i = id && find(id);
  const start = i ? i.start : Math.ceil(Date.now() / 300000) * 300000;
  $('editTitle').textContent = i ? 'Edit event' : 'Add event';
  $('title').value = i ? i.title : '';
  $('start').value = hhmm(start);
  $('length').value = i ? Math.max(1, Math.round((i.end - i.start) / 60000)) : 30;
  $('type').value = i ? (i.flexible ? i.priority : 'fixed') : 'must';
  $('done').checked = !!(i && i.done);
  $('alert').checked = i ? i.alert !== false : true;
  $('remove').hidden = !i;
  $('editor').showModal();
}
$('form').onsubmit = e => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) return $('title').focus();
  const old = editing && find(editing);
  const type = $('type').value;
  // Leave the exact times alone if the time fields weren't touched.
  const same = old && hhmm(old.start) === $('start').value &&
    Math.max(1, Math.round((old.end - old.start) / 60000)) === Number($('length').value);
  const start = same ? old.start : at($('start').value);
  const item = { id: editing || uid(), title, start,
    end: same ? old.end : start + Number($('length').value) * 60000,
    flexible: type !== 'fixed', priority: type === 'fixed' ? 'must' : type,
    done: $('done').checked, didNotFit: !!(same && old.didNotFit), alert: $('alert').checked };
  if (!same) delete state.quiet[item.id];
  state.items = state.items.filter(i => i.id !== item.id).concat(item);
  $('editor').close(); commit();
};
$('cancel').onclick = () => $('editor').close();
$('remove').onclick = () => { state.items = state.items.filter(i => i.id !== editing); $('editor').close(); commit(); };

let draft = [];
function openAdjust() {
  const proposal = replan(state.items, Date.now(), at(state.hardStop));
  const lateId = (expired(state.items, Date.now()) || {}).id;
  draft = proposal.filter(p => !p.done && p.id !== lateId && open(find(p.id)));
  $('rows').replaceChildren(...draft.map(d => {
    const length = d.end - d.start;
    const time = el('input', { type: 'time', value: hhmm(d.start), required: true });
    const keep = el('input', { type: 'checkbox', checked: !d.didNotFit });
    let shown = time.value;
    time.onchange = () => { if (time.value && time.value !== shown) { d.start = at(time.value); d.end = d.start + length; shown = time.value; } };
    keep.onchange = () => { d.didNotFit = !keep.checked; };
    return el('fieldset', {}, el('legend', { textContent: d.title }),
      el('label', {}, 'Start ', time), el('label', {}, keep, ' Keep today'));
  }));
  if (!draft.length) $('rows').append(el('p', { textContent: 'Nothing else needs to move.' }));
  $('problem').textContent = '';
  $('adjust').showModal();
}
function problemWith(list, now) {
  const kept = list.filter(d => !d.didNotFit);
  const ids = new Set(list.map(d => d.id));
  const lateId = (expired(state.items, now) || {}).id;
  const others = state.items.filter(i => !ids.has(i.id) && i.id !== lateId && (!i.flexible || open(i)));
  for (const [n, a] of kept.entries()) {
    if (a.start < now - 60000) return `${a.title} starts in the past.`;
    if (a.end > at(state.hardStop)) return `${a.title} ends after your hard stop.`;
    if (kept.slice(n + 1).concat(others).some(b => a.start < b.end && a.end > b.start)) return `${a.title} overlaps something else.`;
  }
  return '';
}
$('adjustSave').onclick = () => {
  const problem = problemWith(draft, Date.now());
  $('problem').textContent = problem;
  if (!problem) { $('adjust').close(); apply(draft); }
};
$('adjustCancel').onclick = () => $('adjust').close();

// First-run tutorial. Static text only, so innerHTML is safe here.
const TOUR = [
  ['What Tempora does', '<p>It shows how much time is left on what you\'re doing now.</p><p>If you run over, it suggests new times for the rest of your day.</p>'],
  ['1. Add your day', '<p>Tap <b>Add event</b>. Give it a name, start time, length in minutes and type:</p><ul><li><b>Flexible</b>: can move later, like emails or tidying. “Must” and “nice” are labels for you; both move the same way.</li><li><b>Fixed</b>: never moves, like a meeting or appointment.</li></ul><p>Set <b>Hard stop</b> to the time you want to finish by.</p>'],
  ['2. Follow the bar', '<p>The bar under <b>NOW</b> shrinks as your time runs out. It appears for flexible events.</p><p>Tap <b>Done</b> when you finish.</p>'],
  ['3. If you run over', '<p>When time is up, you can tap <b>I finished</b> or <b>Re-plan now</b>. After 5 minutes, a new plan appears:</p><ul><li><b>Accept</b>: use the new times.</li><li><b>Adjust</b>: change them first.</li><li><b>Not now</b>: hide it for 15 minutes.</li><li><b>I already finished</b>: mark it done.</li></ul><p>Anything that can\'t finish by your hard stop shows <b>Did not fit</b>.</p>'],
  ['Good to know', '<ul><li>Tap any event in <b>Today</b> to edit or delete it.</li><li>Turn on <b>Sound alert</b> to hear when time is up. Keep Tempora open with the screen on: the sound can\'t play when locked or closed. For alerts then, set up <b>Phone alerts</b>.</li><li>It doesn\'t connect to your calendar. Events clear each new day.</li><li>To install on iPhone: in Safari, tap Share, then Add to Home Screen.</li></ul><p><b>Try sample day</b> starts with one task already 10 minutes over, so you can practise. Tap <b>Exit sample day</b> to go back to your own.</p>']
];
const SEEN = 'tempora.tourSeen';
let step = 0;
function showStep(n) {
  step = n;
  const last = n === TOUR.length - 1;
  $('tourCount').textContent = `${n + 1} of ${TOUR.length}`;
  $('tourTitle').textContent = TOUR[n][0];
  $('tourBody').innerHTML = TOUR[n][1];
  $('tourNext').textContent = last ? 'Start using Tempora' : 'Next';
  $('tourBack').hidden = n === 0;
  $('tourSample').hidden = !last;
  $('tourSkip').hidden = last;
}
function openTour() { showStep(0); $('tour').showModal(); $('tourTitle').focus(); }
$('help').onclick = openTour;
$('tourNext').onclick = () => step < TOUR.length - 1 ? showStep(step + 1) : $('tour').close();
$('tourBack').onclick = () => showStep(step - 1);
$('tourSkip').onclick = () => $('tour').close();
$('tourSample').onclick = () => { $('tour').close(); $('sample').click(); };
$('tour').addEventListener('close', () => { try { localStorage.setItem(SEEN, '1'); } catch (e) {} });

$('add').onclick = () => openEditor(null);
$('sample').onclick = () => {
  if (!state.backup) {
    const { items, hardStop, quiet, log } = state;
    state.backup = JSON.parse(JSON.stringify({ items, hardStop, quiet, log }));
  }
  const base = Math.floor(Date.now() / 60000) * 60000;
  // The first block ended 10 minutes ago, so the re-plan card shows straight away.
  state.items = SAMPLE.map(([title, a, b, type]) => ({
    id: uid(), title, start: base + a * 60000, end: base + b * 60000, flexible: type !== 'fixed',
    priority: type === 'fixed' ? 'must' : type, done: false, didNotFit: false }));
  state.hardStop = hhmm(Math.min(base + 240 * 60000, new Date().setHours(23, 59, 0, 0)));
  state.quiet = {};
  commit();
  scrollTo(0, 0);
};
$('exitSample').onclick = () => { exitSample(); commit(); scrollTo(0, 0); };
$('hardstop').onchange = e => { if (e.target.value) { state.hardStop = e.target.value; commit(); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

// iOS Safari can ignore the viewport zoom settings, so also cancel pinch and double-click zoom.
for (const type of ['gesturestart', 'gesturechange', 'dblclick'])
  document.addEventListener(type, e => e.preventDefault(), { passive: false });
load(); render();

// Phone alerts: scheduled notifications sent by ntfy (free app), so they arrive when Tempora is closed.
const NTFY = 'https://ntfy.sh', PHONE = 'tempora.phone';
let phone = { on: false, topic: '', names: false, sent: {} };
try { Object.assign(phone, JSON.parse(localStorage.getItem(PHONE)) || {}); } catch (e) {}
const savePhone = () => { try { localStorage.setItem(PHONE, JSON.stringify(phone)); } catch (e) {} };
const phoneSay = text => { $('phoneStatus').textContent = text; };
let syncing = false, syncAgain = false;
async function ntfy(method, id, init = {}) {
  const res = await fetch(`${NTFY}/${phone.topic}${id ? '/' + id : ''}`, { method, ...init });
  if (!res.ok) throw new Error(`ntfy answered ${res.status}`);
}
async function syncPhone() {
  // Not in the sample day: it would cancel your real alerts.
  if (!phone.on || !phone.topic || state.backup) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  const now = Date.now(); let failed = '';
  const want = {};
  for (const b of state.items)
    if (b.alert !== false && !b.done && !b.didNotFit && b.end - now >= 15000 && b.end - now < 2.9 * 864e5) want[b.id] = b;
  for (const [id, b] of Object.entries(want)) {
    const sig = `${b.end}|${phone.names ? b.title : ''}`;
    if (phone.sent[id] && phone.sent[id].sig === sig) continue;
    try {
      await ntfy('POST', id, { headers: { 'X-At': String(Math.floor(b.end / 1000)), 'X-Title': 'Tempora', 'X-Priority': '4' },
        body: phone.names ? `Time's up: ${b.title}` : "Time's up" });
      phone.sent[id] = { sig, end: b.end };
    } catch (e) { failed = e.message; }
  }
  for (const [id, sent] of Object.entries(phone.sent)) {
    if (id in want) continue;
    try { if (sent.end > now + 15000) await ntfy('DELETE', id); delete phone.sent[id]; }
    catch (e) { failed = e.message; }
  }
  savePhone(); syncing = false;
  phoneUI(failed ? `Couldn't reach ntfy (${failed}). It will retry when you next change something or reopen Tempora.` : '');
  if (syncAgain) { syncAgain = false; syncPhone(); }
}
function phoneUI(problem = '') {
  const n = Object.keys(phone.sent).length;
  $('phoneToggle').textContent = phone.on ? 'Phone alerts: On' : 'Phone alerts: Off';
  $('phoneNames').checked = phone.names;
  $('phoneOn').textContent = phone.on ? 'Turn phone alerts off' : 'Turn phone alerts on';
  $('phoneTopic').value = phone.topic;
  $('phoneNote').textContent = problem || (phone.on ? `${n} alert${n === 1 ? '' : 's'} scheduled.` : 'Not set up.');
}
$('phoneToggle').onclick = () => {
  if (!phone.topic) { // random, so only this phone can guess it
    phone.topic = 'tempora-' + [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
    savePhone();
  }
  phoneUI(); phoneSay(''); $('phoneDialog').showModal();
};
$('phoneClose').onclick = () => $('phoneDialog').close();
$('phoneCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(phone.topic); phoneSay('Copied. Paste it into ntfy.'); }
  catch (e) { $('phoneTopic').select(); phoneSay('Select and copy the name above.'); }
};
$('phoneTest').onclick = async () => {
  phoneSay('Sending...');
  try {
    await ntfy('POST', '', { headers: { 'X-Title': 'Tempora', 'X-Priority': '4' }, body: 'Test: phone alerts are working.' });
    phoneSay('Test sent. It should arrive on your phone within a few seconds. If not, check you subscribed to the exact name above in ntfy.');
  } catch (e) { phoneSay(`Test failed: ${e.message}. Check your connection and try again.`); }
};
$('phoneOn').onclick = async () => {
  if (phone.on) {
    const ids = Object.keys(phone.sent);
    phone.on = false;
    for (const id of ids) { try { if (phone.sent[id].end > Date.now() + 15000) await ntfy('DELETE', id); } catch (e) {} }
    phone.sent = {}; savePhone(); phoneUI(); phoneSay('Phone alerts are off. Scheduled alerts were cancelled.');
  } else {
    phone.on = true; savePhone(); phoneUI(); phoneSay('Phone alerts are on.'); await syncPhone(); phoneUI();
  }
};
$('phoneNames').onchange = e => { phone.names = e.target.checked; savePhone(); syncPhone(); };
phoneUI(); syncPhone();
window.addEventListener('online', syncPhone);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPhone(); });

// Sound alert: only possible while the page is open and visible.
const SOUND = 'tempora.sound';
let soundOn = false, audio = null;
try { soundOn = localStorage.getItem(SOUND) === '1'; } catch (e) {}
function unlockAudio() { // iOS only allows audio to start from a tap
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return Promise.reject(new Error('no audio'));
  // "playback" lets the alert be heard with the iPhone on silent (where supported).
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  audio = audio || new Ctx();
  return audio.state === 'running' ? Promise.resolve() : audio.resume();
}
let playing = []; // tones of the chime in progress; empty when quiet
function stopChime() {
  playing.forEach(tone => { tone.onended = null; tone.stop(); tone.disconnect(); });
  playing = [];
  $('soundTest').disabled = false;
}
function chime() {
  if (!audio || audio.state !== 'running') return false;
  if (playing.length) return true; // never layer one chime over another
  $('soundTest').disabled = true;
  [0, 0.3, 0.6, 1.2, 1.5, 1.8].forEach((delay, n) => {
    const tone = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime + delay;
    tone.frequency.value = n % 3 === 2 ? 1175 : 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    tone.connect(gain).connect(audio.destination);
    tone.start(t); tone.stop(t + 0.26);
    playing.push(tone);
    if (n === 5) tone.onended = () => { playing = []; $('soundTest').disabled = false; };
  });
  return true;
}
function soundUI() {
  $('soundToggle').textContent = soundOn ? 'Sound alert: On' : 'Sound alert: Off';
  $('soundToggle').setAttribute('aria-pressed', soundOn);
  $('soundTest').hidden = !soundOn;
  $('soundNote').textContent = !soundOn ? '' : audio && audio.state === 'running'
    ? 'Keep Tempora open with the screen on to hear it.' : 'Tap anywhere to get the sound ready.';
}
$('soundToggle').onclick = () => {
  soundOn = !soundOn;
  try { localStorage.setItem(SOUND, soundOn ? '1' : '0'); } catch (e) {}
  // Checked again once audio is ready: it may have been switched off meanwhile.
  if (soundOn) unlockAudio().then(() => { if (soundOn) chime(); soundUI(); }).catch(soundUI);
  else {
    stopChime();
    if (navigator.audioSession) navigator.audioSession.type = 'auto';
  }
  soundUI();
};
$('soundTest').onclick = () => unlockAudio().then(() => { chime(); soundUI(); }).catch(soundUI);
// After a reload or a trip to another app, the next tap wakes the audio again.
document.addEventListener('click', () => { if (soundOn) unlockAudio().then(soundUI).catch(() => {}); }, true);
function checkAlerts() {
  const now = Date.now();
  // Only recent endings ring, so reopening later doesn't sound for old ones.
  const due = state.items.filter(b => open(b) && now >= b.end && now - b.end < 120000 && !rung.has(ringKey(b)));
  if (due.length && !document.hidden) {
    render();
    if (!soundOn || chime()) {
      due.forEach(b => rung.add(ringKey(b)));
      if (soundOn && navigator.vibrate) navigator.vibrate([300, 150, 300]);
    }
  }
  soundUI();
}
checkAlerts();
setInterval(checkAlerts, 1000);
let seen = false;
try { seen = !!localStorage.getItem(SEEN); } catch (e) {}
if (!seen) openTour();
setInterval(render, 10000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
