const { GRACE, open, byStart, replan, expired } = Engine;
const KEY = 'tempora.v1';
const $ = id => document.getElementById(id);
const today = () => new Date().toDateString();
const fmt = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const at = s => { const [h, m] = s.split(':').map(Number); return new Date().setHours(h, m, 0, 0); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const fresh = () => ({ day: today(), items: [], hardStop: '19:00', quiet: {}, log: [] });
let state = fresh();
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.items)) state = { ...fresh(), ...saved };
  } catch (e) { /* storage unavailable: keep in memory */ }
  newDay();
}
function newDay() {
  if (state.day !== today()) state = { ...state, day: today(), items: [], quiet: {} };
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
function commit() { save(); render(); }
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
  if (anchor) find(anchor.id).end = now;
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

function renderList() {
  const list = $('list'); list.replaceChildren();
  for (const i of [...state.items].sort(byStart)) {
    const status = i.done ? 'Done' : i.didNotFit ? 'Did not fit' : i.flexible ? `Flexible · ${i.priority}` : 'Fixed';
    list.append(el('li', {}, button('', () => openEditor(i.id), 'item')));
    list.lastChild.firstChild.append(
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
    done: $('done').checked, didNotFit: !!(same && old.didNotFit) };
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

$('add').onclick = () => openEditor(null);
$('sample').onclick = () => {
  if (state.items.length && !confirm('Replace today\'s events with a sample day?')) return;
  const base = Math.floor(Date.now() / 60000) * 60000;
  // The first block ended 10 minutes ago, so the re-plan card shows straight away.
  state.items = [['Deep work', -55, -10, 'must'], ['Email catch-up', -10, 20, 'must'], ['Team call', 30, 60, 'fixed'],
    ['Write report', 60, 120, 'must'], ['Tidy desk', 120, 140, 'nice']].map(([title, a, b, type]) => ({
    id: uid(), title, start: base + a * 60000, end: base + b * 60000, flexible: type !== 'fixed',
    priority: type === 'fixed' ? 'must' : type, done: false, didNotFit: false }));
  state.hardStop = hhmm(Math.min(base + 240 * 60000, new Date().setHours(23, 59, 0, 0)));
  state.quiet = {};
  commit();
};
$('hardstop').onchange = e => { if (e.target.value) { state.hardStop = e.target.value; commit(); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

load(); render();
setInterval(render, 10000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
