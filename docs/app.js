const { GRACE, open, byStart, replan, expired } = Engine;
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
const fresh = () => ({ day: today(), items: [], hardStop: '19:00', quiet: {}, log: [], backup: null });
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
  save();
}
const REPORT_KEY = 'tempora.dailyReport.v1';
function dateLabel(value) {
  return new Date(value).toLocaleDateString([], { weekday:'long', day:'numeric', month:'long' });
}
function createDailyReport() {
  const dayKey = state.day;
  let plans = [];
  try { plans = JSON.parse(localStorage.getItem('tempora.taskPlans.v1')) || []; } catch {}
  const completedTasks = state.items.filter(item => item.done);
  const outstandingTasks = state.items.filter(item => !item.done && item.flexible && !item.didNotFit);
  const fixedOutstanding = state.items.filter(item => !item.done && !item.flexible);
  const focusIntervals = plans.flatMap(plan => (plan.intervals || []).map(interval => ({...interval, planTitle:plan.title, planId:plan.id})))
    .filter(interval => new Date(interval.start).toDateString() === dayKey && interval.kind === 'work');
  const focusDone = focusIntervals.filter(interval => interval.status === 'done');
  const focusPending = focusIntervals.filter(interval => interval.status !== 'done');
  const report = {
    day: dayKey, createdAt: Date.now(),
    completedTasks: completedTasks.map(item => ({title:item.title,start:item.start,end:item.end})),
    outstandingTasks: outstandingTasks.map(item => ({...item})),
    fixedOutstanding: fixedOutstanding.map(item => ({title:item.title,start:item.start,end:item.end})),
    focusCompletedCount: focusDone.length,
    focusCompletedMinutes: Math.round(focusDone.reduce((sum,item)=>sum+Math.max(0,item.end-item.start),0)/60000),
    focusOutstanding: [...new Set(focusPending.map(item=>item.planId))].map(id => {
      const plan=plans.find(p=>p.id===id); return plan ? {id,title:plan.title} : null;
    }).filter(Boolean)
  };
  try { localStorage.setItem(REPORT_KEY, JSON.stringify(report)); } catch {}
  return report;
}
function showDailyReport() {
  let report;
  try { report = JSON.parse(localStorage.getItem(REPORT_KEY)); } catch {}
  if (!report || !$('dailyReport')) return;
  $('dailyReportDate').textContent = dateLabel(report.day);
  $('dailyReportCongrats').textContent = report.completedTasks.length || report.focusCompletedCount
    ? 'You showed up and made progress. That deserves celebrating.'
    : 'Today is complete. A fresh start is waiting tomorrow.';
  $('dailyReportCompleted').replaceChildren();
  if (report.completedTasks.length) report.completedTasks.forEach(item => $('dailyReportCompleted').append(el('li',{textContent:item.title+' · '+fmt(item.end)})));
  else $('dailyReportCompleted').append(el('li',{textContent:'No tasks marked complete today — and that is okay.'}));
  $('dailyReportFocus').textContent = report.focusCompletedCount
    ? report.focusCompletedCount+' focus interval'+(report.focusCompletedCount===1?'':'s')+' · '+Math.floor(report.focusCompletedMinutes/60)+'h '+(report.focusCompletedMinutes%60)+'m focused'
    : 'No completed focus intervals recorded today.';
  const outstanding = $('dailyReportOutstanding'); outstanding.replaceChildren();
  report.outstandingTasks.forEach(item=>outstanding.append(el('li',{textContent:item.title+' · '+fmt(item.start)+'–'+fmt(item.end)})));
  report.focusOutstanding.forEach(item=>outstanding.append(el('li',{textContent:item.title+' · unfinished Focus Session'})));
  report.fixedOutstanding.forEach(item=>outstanding.append(el('li',{textContent:item.title+' · fixed appointment, not moved automatically'})));
  $('dailyReportOutstandingSection').hidden = !report.outstandingTasks.length && !report.focusOutstanding.length && !report.fixedOutstanding.length;
  $('dailyReportReschedule').hidden = !report.outstandingTasks.length && !report.focusOutstanding.length;
  if (!$('dailyReport').open) $('dailyReport').showModal();
}
function closeDailyReport() {
  try { localStorage.removeItem(REPORT_KEY); } catch {}
  if ($('dailyReport').open) $('dailyReport').close();
}
function rescheduleDailyReport() {
  let report;
  try { report = JSON.parse(localStorage.getItem(REPORT_KEY)); } catch {}
  if (!report) return closeDailyReport();
  const shift = timestamp => {
    const date = new Date(timestamp);
    if (date.toDateString() === report.day) date.setDate(date.getDate()+1);
    return date.getTime();
  };
  const moved = report.outstandingTasks.map(item => ({...item,start:shift(item.start),end:shift(item.end),done:false,didNotFit:false}));
  const plans = (() => { try { return JSON.parse(localStorage.getItem('tempora.taskPlans.v1')) || []; } catch { return []; } })();
  const movingPlans = plans.filter(plan => report.focusOutstanding.some(item=>item.id===plan.id));
  const occupied = [...state.items.filter(item=>!item.flexible), ...plans.filter(plan=>!movingPlans.includes(plan)).flatMap(plan=>plan.intervals||[]).filter(i=>i.status!=='done')];
  const proposed = [...moved, ...movingPlans.flatMap(plan=>(plan.intervals||[]).filter(i=>i.status!=='done').map(i=>({...i,start:shift(i.start),end:shift(i.end)})))];
  const overlap = proposed.some((item,index)=>[...occupied,...proposed.slice(0,index)].some(other=>item.start<other.end&&item.end>other.start));
  if (overlap) {
    alert('Tempora could not move everything automatically because it would create a scheduling conflict. Your unfinished work has been left untouched so you can plan it safely.');
    return closeDailyReport();
  }
  state.items.push(...moved);
  movingPlans.forEach(plan=>{
    plan.intervals.forEach(interval=>{if(interval.status!=='done'){interval.start=shift(interval.start);interval.end=shift(interval.end);}});
    const next=plan.intervals.filter(interval=>interval.status!=='done').sort((x,y)=>x.start-y.start)[0];
    if(next) plan.startAt=next.start;
  });
  try { localStorage.setItem('tempora.taskPlans.v1',JSON.stringify(plans)); window.dispatchEvent(new Event('tempora-task-plans-saved')); } catch {}
  closeDailyReport(); commit();
}
function newDay() {
  if (state.day === today()) return false;
  if (state.backup) exitSample();
  createDailyReport();
  state = { ...state, day: today(), items: [], quiet: {} };
  return true;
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
let recentlyCompletedId = null;
function markDone(id) {
  const b = find(id);
  if (!b || b.done) return;
  b.done = true;
  recentlyCompletedId = id;
  commit();
  recentlyCompletedId = null;
}

function apply(proposal) {
  const now = Date.now();
  const guard = window.TemporaScheduleGuard;
  if (guard) {
    const movingIds = proposal.map(p=>p.id);
    const proposed = proposal.filter(p=>!p.didNotFit).map(p=>{
      const item=find(p.id); return item?{id:p.id,title:item.title,start:p.start,end:p.end,kind:item.flexible?'task':'fixed task'}:null;
    }).filter(Boolean);
    const conflicts = guard.conflicts(proposed,{excludeTaskIds:movingIds});
    if (conflicts.length) {
      alert('Tempora cannot apply this re-plan because it overlaps a Focus Session or planned break. Adjust the Focus Session or task times first.\\n\\n'+guard.describe(conflicts));
      return;
    }
  }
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

function updateLiveCountdown(task, now = Date.now()) {
  const remaining = Math.max(0, Math.ceil((task.end - now) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const countdown = $('liveCountdown');
  const progress = $('liveProgress');
  if (countdown) countdown.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")} left · ends ${fmt(task.end)}`;
  if (progress) {
    progress.style.width = Math.max(0, 100 * (task.end - now) / (task.end - task.start)) + '%';
    progress.style.backgroundColor = taskColour(task.id);
  }
}

function renderNow(now) {
  const box = $('now'); box.replaceChildren();
  const late = expired(state.items, now);
  const current = state.items.filter(b => open(b) && b.start <= now && now < b.end).sort(byStart)[0];
  const next = state.items.filter(b => !b.done && !b.didNotFit && b.start > now).sort(byStart)[0];
  if (current) {
    const bar = el('div', { className: 'bar' }, el('i', { id: 'liveProgress' }));
    bar.firstChild.style.width = (100 * (current.end - now) / (current.end - current.start)) + '%';
    bar.firstChild.style.backgroundColor = taskColour(current.id);
    const heading = el('div', { className: 'now-heading' },
      el('h2', { textContent: current.title }),
      button('Done', () => markDone(current.id), 'compact-done'));
    box.append(el('small', { textContent: 'NOW' }), heading, bar,
      el('p', { id: 'liveCountdown', 'aria-live': 'off' }));
    updateLiveCountdown(current, now);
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

// Distinct earthy hues are spaced so neighbouring blocks are easy to scan.
// Focus plans keep their special deep-green treatment.
const TASK_COLOURS = [
  {family:'sage',value:'#829B83'},
  {family:'clay',value:'#B8755D'},
  {family:'slate',value:'#7893A6'},
  {family:'ochre',value:'#C5A15D'},
  {family:'plum',value:'#A38A9D'},
  {family:'tan',value:'#A78A68'}
];
function taskColourMap() {
  const entries = new Map();
  for (const item of state.items || []) entries.set(item.id,{id:item.id,start:item.start,type:'task'});
  try {
    const plans=JSON.parse(localStorage.getItem('tempora.taskPlans.v1'))||[];
    for(const plan of plans) entries.set(plan.id,{id:plan.id,start:plan.startAt,type:'focus'});
  } catch {}
  const ordered=[...entries.values()].sort((a,b)=>a.start-b.start||String(a.id).localeCompare(String(b.id)));
  const result=new Map();
  let previousFamily='';
  let paletteCursor=0;
  for(const entry of ordered) {
    if(entry.type==='focus') {
      previousFamily='focus-green';
      continue;
    }
    let chosen=null;
    for(let attempt=0;attempt<TASK_COLOURS.length;attempt++) {
      const candidate=TASK_COLOURS[(paletteCursor+attempt)%TASK_COLOURS.length];
      if(candidate.family===previousFamily) continue;
      if(previousFamily==='focus-green' && candidate.family==='sage') continue;
      chosen=candidate;
      paletteCursor=(paletteCursor+attempt+1)%TASK_COLOURS.length;
      break;
    }
    if(!chosen) chosen=TASK_COLOURS[paletteCursor];
    result.set(entry.id,chosen.value);
    previousFamily=chosen.family;
  }
  return result;
}
function taskColour(id) {
  return taskColourMap().get(id) || '#78947B';
}
function renderList() {
  const list = $('list'); list.replaceChildren();
  for (const i of [...state.items].sort(byStart)) {
    const status = i.done ? 'Done' : i.didNotFit ? 'Did not fit' : i.flexible ? `Flexible · ${i.priority}` : 'Fixed';
    const row = el('li', { className: 'swipe' + (i.id === recentlyCompletedId ? ' task-completed-flash' : '') }, el('span', { className: 'back', textContent: 'Delete', ariaHidden: 'true' }),
      button('', () => openEditor(i.id), 'item'));
    list.append(row);
    makeSwipeable(row, i.id);
    const swatch = el('i', { className: 'task-colour-swatch', ariaHidden: 'true' });
    swatch.style.backgroundColor = taskColour(i.id);
    row.lastChild.append(
      swatch,
      el('span', {}, el('b', { textContent: i.title }), el('small', { textContent: `${fmt(i.start)}–${fmt(i.end)}` })),
      el('em', { textContent: status }));
  }
  $('empty').hidden = state.items.length > 0;
  const count = name => state.log.filter(e => e.name === name && new Date(e.time).toDateString() === today()).length;
  const blocks = state.items.filter(i => i.flexible);
  $('summary').textContent = `Done ${blocks.filter(b => b.done).length} · Still open ${blocks.filter(open).length} · ` +
    `Did not fit ${blocks.filter(b => !b.done && b.didNotFit).length}. Re-plans accepted ${count('replanAccepted')}, dismissed ${count('replanDismissed')}.`;
}

let dayDrag = false;
const hm = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// Everything else on the day, so a dragged block can stop at its neighbours instead of overlapping.
function othersFor(ref) {
  const out = state.items.filter(i => !(ref.type === 'item' && i.id === ref.id)).map(i => ({ s: i.start, e: i.end }));
  try {
    for (const plan of JSON.parse(localStorage.getItem('tempora.taskPlans.v1')) || [])
      for (const iv of plan.intervals || []) if (!(ref.type === 'interval' && iv.id === ref.id)) out.push({ s: iv.start, e: iv.end });
  } catch (e) {}
  return out;
}
// Drag a block along the timeline to move it. Snaps to 5 minutes and never moves into the past.
function attachDrag(node, ref, t0, span, track) {
  node.classList.add('draggable');
  node.onpointerdown = ev => {
    if (ev.button > 0) return;
    const x0 = ev.clientX, width = track.getBoundingClientRect().width || 1;
    const label = $('dayViewDate'), saved = label.textContent, left0 = parseFloat(node.style.left);
    let moved = false, delta = 0;
    // Room to move: back to the end of the previous block, forward to the start of the next one.
    let lo = -Infinity, hi = Infinity;
    for (const o of othersFor(ref)) {
      if (o.e <= ref.start) lo = Math.max(lo, o.e - ref.start);
      else if (o.s >= ref.end) hi = Math.min(hi, o.s - ref.end);
    }
    node.setPointerCapture(ev.pointerId);
    node.onpointermove = e => {
      if (!moved && Math.abs(e.clientX - x0) < 5) return;
      moved = dayDrag = true;
      let d = Math.round((e.clientX - x0) / width * span / 300000) * 300000;
      d = Math.max(d, Math.floor(Date.now() / 60000) * 60000 - ref.start);
      d = Math.min(d, new Date(ref.start).setHours(24, 0, 0, 0) - ref.end);
      d = Math.min(Math.max(d, lo), hi);
      delta = d;
      node.classList.add('dragging');
      node.style.left = (left0 + d / span * 100) + '%';
      label.textContent = `${ref.title} ${hm(ref.start + d)}–${hm(ref.end + d)}`;
    };
    const finish = e => {
      node.onpointermove = node.onpointerup = node.onpointercancel = null;
      label.textContent = saved; dayDrag = false;
      if (moved && delta && e.type === 'pointerup') moveBlock(ref, delta); else render();
    };
    node.onpointerup = node.onpointercancel = finish;
  };
}
function moveBlock(ref, d) {
  if (ref.type === 'item') {
    const it = find(ref.id);
    if (it) { it.start += d; it.end += d; }
    return commit();
  }
  try {
    const plans = JSON.parse(localStorage.getItem('tempora.taskPlans.v1')) || [];
    const plan = plans.find(p => p.id === ref.planId), iv = plan && plan.intervals.find(i => i.id === ref.id);
    if (iv) {
      iv.start += d; iv.end += d;
      const next = plan.intervals.filter(i => i.status !== 'done').sort((a, b) => a.start - b.start)[0];
      if (next) plan.startAt = next.start;
      localStorage.setItem('tempora.taskPlans.v1', JSON.stringify(plans));
      window.dispatchEvent(new Event('tempora-task-plans-saved'));
    }
  } catch (e) {}
  render();
}
function renderDayView(now) {
  const track = $('dayViewTrack');
  if (!track || dayDrag) return;
  track.replaceChildren();
  const today = new Date(now);
  $('dayViewDate').textContent = today.toLocaleDateString([], {weekday:'short', day:'numeric', month:'short'});
  // Follow the user's local clock continuously, keeping at most one hour behind.
  // At midnight, roll into the new day and show the first two hours (to 02:00).
  const end = new Date(today);
  if (today.getHours() < 2) end.setHours(2,0,0,0);
  else end.setHours(24,0,0,0);
  const start = new Date(now - 60*60*1000);
  const span = Math.max(1,end - start);
  $('dayViewTimes').replaceChildren(...Array.from({length:6},(_,i)=>{const label=document.createElement('span');const time=new Date(start.getTime()+span*i/5);label.textContent=time.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});return label;}));
  const blocks = [];
  for (const item of state.items) {
    const s = Math.max(start.getTime(), item.start), e = Math.min(end.getTime(), item.end);
    if (e > s) blocks.push({s,e,title:item.title,kind:item.flexible?'flexible':'fixed',done:item.done,lane:0,colour:taskColour(item.id),drag:item.done?null:{type:'item',id:item.id,title:item.title,start:item.start,end:item.end}});
  }
  try {
    const plans = JSON.parse(localStorage.getItem('tempora.taskPlans.v1')) || [];
    for (const plan of plans) for (const interval of (plan.intervals || [])) {
      const s = Math.max(start.getTime(), interval.start), e = Math.min(end.getTime(), interval.end);
      if (e > s) blocks.push({s,e,title:plan.title,kind:interval.kind==='break'?'break':'focus',done:interval.status==='done',lane:1,colour:taskColour(plan.id),drag:interval.status==='done'?null:{type:'interval',planId:plan.id,id:interval.id,title:plan.title,start:interval.start,end:interval.end}});
    }
  } catch (e) {}
  const make = (tag, cls, txt) => { const n=document.createElement(tag); n.className=cls; if(txt)n.textContent=txt; return n; };
  blocks.sort((a,b)=>a.s-b.s);
  for (let i=0;i<blocks.length;i++) for(let j=i+1;j<blocks.length && blocks[j].s<blocks[i].e;j++) {
    if(blocks[i].s<blocks[j].e && blocks[i].e>blocks[j].s) { blocks[i].conflict=true; blocks[j].conflict=true; }
  }
  for (const b of blocks) {
    const node=make('div','day-view-block '+b.kind+(b.done?' done':'')+(b.conflict?' conflict':''));
    node.style.backgroundColor = b.kind==='break' ? '#D8D8CC' : b.kind==='focus' ? '#365844' : b.colour;
    node.style.left=((b.s-start.getTime())/span*100)+'%';
    node.style.width=Math.max(1,(b.e-b.s)/span*100)+'%';
    node.style.top=(b.lane*26+3)+'px';
    node.title=b.title+' · '+new Date(b.s).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})+'–'+new Date(b.e).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    if (b.drag) attachDrag(node, b.drag, start.getTime(), span, track);
    track.append(node);
  }
  const current=now;
  if(current>=start.getTime()&&current<=end.getTime()){
    const line=make('i','day-view-now');
    line.style.left=((current-start.getTime())/span*100)+'%';
    track.append(line);
  }
  $('dayView').hidden = false;
}
window.TemporaTaskColour = taskColour;
function render() {
  newDay();
  const now = Date.now();
  renderNow(now); renderCard(now); renderList(); renderDayView(now);
  $('hardstop').value = state.hardStop;
  $('sampleBar').hidden = !state.backup;
}

let editing = null;
function openEditor(id) {
  editing = id;
  const i = id && find(id);
  const start = i ? i.start : Math.ceil(Date.now() / 300000) * 300000;
  $('editTitle').textContent = i ? 'Edit task' : 'Add task';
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
  const isNew = !old;
  const guard = window.TemporaScheduleGuard;
  const proposed = [{id:item.id,title:item.title,start:item.start,end:item.end,kind:item.flexible?'task':'fixed appointment'}];
  const conflicts = guard ? guard.conflicts(proposed,{excludeTaskId:item.id}) : [];
  if (conflicts.length) {
    const details = guard.describe(conflicts);
    const next = guard.nearestStart(proposed,{excludeTaskId:item.id});
    $('scheduleConflictIntro').textContent = item.flexible
      ? 'This task overlaps something already planned. Here is the next free slot.'
      : 'This fixed appointment overlaps something already planned. Tempora will not move your other commitments.';
    $('scheduleConflictDetails').textContent = details;
    $('scheduleConflictTime').textContent = next ? fmt(next)+' – '+fmt(next+(item.end-item.start)) : 'No free slot found today';
    $('scheduleConflictUse').hidden = !next;
    $('scheduleConflictUse').textContent = item.flexible ? 'Move to suggested time' : 'Set fixed time here';
    $('scheduleConflictNote').textContent = next
      ? 'Only this task will move. Your other tasks and Focus Sessions stay where they are.'
      : 'Try a different time or shorten the task to find a free slot.';
    $('scheduleConflict').showModal();
    return;
  }
  state.items = state.items.filter(i => i.id !== item.id).concat(item);
  $('editor').close(); commit();
  if (isNew && item.flexible && item.alert) window.dispatchEvent(new Event('tempora-notifications-needed'));
};
$('scheduleConflictUse').onclick = () => {
  const guard = window.TemporaScheduleGuard;
  const title = $('title').value.trim();
  const old = editing && find(editing);
  const same = old && hhmm(old.start) === $('start').value &&
    Math.max(1, Math.round((old.end - old.start) / 60000)) === Number($('length').value);
  const start = same ? old.start : at($('start').value);
  const end = same ? old.end : start + Number($('length').value) * 60000;
  const proposed = [{id:editing || 'new-task',title,start,end,kind:$('type').value==='fixed'?'fixed appointment':'task'}];
  const next = guard ? guard.nearestStart(proposed,{excludeTaskId:editing || 'new-task'}) : null;
  if (!next) return;
  $('start').value = hhmm(next);
  $('scheduleConflict').close();
  $('form').requestSubmit();
};
$('scheduleConflictEdit').onclick = () => {
  $('scheduleConflict').close();
  $('start').focus();
};
$('scheduleConflictCancel').onclick = () => {
  $('scheduleConflict').close();
  $('editor').close();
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
  ['What Tempora does', '<p>Tempora helps you plan one thing at a time, see what is happening now and adjust the rest of your day when things run over.</p>'],
  ['1. Your day at a glance', '<p>The compact timeline directly under the header moves with your local time. It shows recent time and what is coming next. Each task has a distinct colour, so you can recognise it without reading every label.</p>'],
  ['2. Add your day', '<p>Tap <b>Add task</b>. Give it a name, start time, length and type:</p><ul><li><b>Flexible</b>: can move later.</li><li><b>Fixed</b>: stays put, like an appointment.</li></ul><p>Tempora warns about overlapping commitments. Set <b>Hard stop</b> for your preferred finish time.</p>'],
  ['3. Follow the countdown', '<p>The bar under <b>NOW</b> shrinks as time runs out and matches the task colour. Tap <b>Done</b> when you finish.</p>'],
  ['4. Focus Sessions', '<p>Use <b>Focus Sessions</b> for planned work intervals with breaks. You can use smart suggestions or customise intervals yourself. Focus Sessions use a darker green so they stand out from ordinary tasks.</p>'],
  ['5. If you run over', '<p>Tempora can suggest a revised plan. Accept it, adjust the times or leave things as they are. Fixed appointments are not automatically moved.</p>'],
  ['Good to know', '<ul><li>Tap a task to edit or delete it.</li><li>Enable sound or iPhone notifications in Settings.</li><li>Use Settings → Try sample day to practise again, or Settings → Tutorial walkthrough to replay this guide.</li><li>Tasks clear each new day. Tempora does not currently sync with your calendar.</li></ul><p>In the sample day, your real schedule is backed up and restored when you exit.</p>']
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
$('help').onclick = () => { $('settingsDialog').close(); openTour(); };
$('settingsTutorial').onclick = () => { $('settingsDialog').close(); openTour(); };
function startSampleDay() {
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
}
function startSampleWithTour() {
  $('welcome').close();
  $('settingsDialog').close();
  startSampleDay();
  openTour();
}

$('settingsSample').onclick = startSampleWithTour;
$('welcomeSample').onclick = startSampleWithTour;
$('welcomeOwn').onclick = () => { $('welcome').close(); openTour(); };
$('welcomeSkip').onclick = () => $('welcome').close();
$('welcome').addEventListener('close', () => { try { localStorage.setItem('tempora.welcomeSeen', '1'); } catch {} });
$('tourNext').onclick = () => step < TOUR.length - 1 ? showStep(step + 1) : $('tour').close();
$('tourBack').onclick = () => showStep(step - 1);
$('tourSkip').onclick = () => $('tour').close();
$('tourSample').onclick = () => { $('tour').close(); startSampleDay(); };
$('tour').addEventListener('close', () => { try { localStorage.setItem(SEEN, '1'); } catch (e) {} });

$('add').onclick = () => openEditor(null);
$('exitSample').onclick = () => { exitSample(); commit(); scrollTo(0, 0); };
$('hardstop').onchange = e => { if (e.target.value) { state.hardStop = e.target.value; commit(); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

// iOS Safari can ignore the viewport zoom settings, so also cancel pinch and double-click zoom.
for (const type of ['gesturestart', 'gesturechange', 'dblclick'])
  document.addEventListener(type, e => e.preventDefault(), { passive: false });
load(); render(); showDailyReport();
setInterval(() => {
  if (state.day !== today() && newDay()) { save(); render(); showDailyReport(); }
}, 30000);
$('dailyReportReschedule').onclick = rescheduleDailyReport;
$('dailyReportPlan').onclick = closeDailyReport;
$('dailyReportClose').onclick = closeDailyReport;

let liveFrame = 0;
function animateCountdown() {
  if (!document.hidden) {
    const now = Date.now();
    const current = state.items.filter(b => open(b) && b.start <= now && now < b.end).sort(byStart)[0];
    if (current) updateLiveCountdown(current, now);
  }
  liveFrame = requestAnimationFrame(animateCountdown);
}
animateCountdown();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelAnimationFrame(liveFrame);
  else { render(); animateCountdown(); }
});



// Sound alert: only possible while the page is open and visible.
const SOUND = 'tempora.sound';
let soundOn = true, audio = null;
try { const savedSound = localStorage.getItem(SOUND); soundOn = savedSound === null ? true : savedSound === '1'; } catch (e) {}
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
let welcomed = false;
try { welcomed = !!localStorage.getItem('tempora.welcomeSeen'); } catch (e) {}
if (!welcomed) $('welcome').showModal();
setInterval(render, 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Open the event named by a tapped push notification.
window.addEventListener('tempora-open-event', event => {
  if (event.detail) openEditor(event.detail);
});
