(() => {
  "use strict";
  const TASK_KEY = "tempora.v1";
  const PLAN_KEY = "tempora.taskPlans.v1";
  const read = key => { try { return JSON.parse(localStorage.getItem(key)) || (key === TASK_KEY ? {} : []); } catch { return key === TASK_KEY ? {} : []; } };
  const reservations = ({excludeTaskId, excludeTaskIds = [], excludePlanId} = {}) => {
    const excluded = new Set([excludeTaskId, ...excludeTaskIds].filter(Boolean));
    const state = read(TASK_KEY), items = Array.isArray(state.items) ? state.items : [];
    const out = items.filter(x => !excluded.has(x.id) && !x.done && !x.didNotFit && Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > Date.now())
      .map(x => ({id:x.id,title:x.title,start:x.start,end:x.end,kind:x.flexible ? "task" : "fixed task"}));
    for (const plan of read(PLAN_KEY)) {
      if (plan.id === excludePlanId) continue;
      for (const interval of plan.intervals || []) {
        if (interval.status === "done" || !Number.isFinite(interval.start) || !Number.isFinite(interval.end) || interval.end <= Date.now()) continue;
        out.push({id:interval.id,planId:plan.id,title:plan.title,start:interval.start,end:interval.end,kind:interval.kind === "break" ? "break" : "focus session"});
      }
    }
    return out;
  };
  const overlaps = (a,b) => a.start < b.end && a.end > b.start;
  function conflicts(intervals, options = {}) {
    const existing = reservations(options), found = [];
    for (const candidate of intervals) {
      if (!candidate || !Number.isFinite(candidate.start) || !Number.isFinite(candidate.end) || candidate.end <= candidate.start) continue;
      for (const booked of existing) if (overlaps(candidate, booked)) {
        if (!found.some(x => x.candidate === candidate && x.booked === booked)) found.push({candidate,booked});
      }
    }
    return found;
  }
  function nearestStart(intervals, options = {}) {
    if (!intervals.length) return null;
    const first = Math.min(...intervals.map(x=>x.start));
    const last = Math.max(...intervals.map(x=>x.end));
    const dayEnd = new Date(first); dayEnd.setHours(24,0,0,0);
    const maxShift = dayEnd.getTime() - last;
    const existing = reservations(options);
    let shift = 0;
    for (let pass=0; pass<100; pass++) {
      const moved = intervals.map(x=>({start:x.start+shift,end:x.end+shift}));
      const hits = conflictsAgainst(moved, existing);
      if (!hits.length) return shift <= maxShift ? first + shift : null;
      // Shift the whole plan just beyond the latest conflicting reservation.
      const next = Math.max(...hits.map(h=>h.booked.end - (h.candidate.start - shift)));
      if (!(next > shift) || next > maxShift) return null;
      shift = next;
    }
    return null;
  }
  function conflictsAgainst(intervals, existing) {
    const found=[];
    for(const candidate of intervals) for(const booked of existing) if(overlaps(candidate,booked)) found.push({candidate,booked});
    return found;
  }
  function describe(found) {
    return found.slice(0,4).map(x => {
      const time = t => new Date(t).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
      return x.booked.title + " (" + x.booked.kind + ", " + time(x.booked.start) + "–" + time(x.booked.end) + ")";
    }).join("\n");
  }
  window.TemporaScheduleGuard = {conflicts,nearestStart,describe};
})();