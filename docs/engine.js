// Pure re-planning logic. Times are epoch milliseconds.
(function (root) {
  const GRACE = 5 * 60000;
  const open = b => b.flexible && !b.done && !b.didNotFit;
  const byStart = (a, b) => a.start - b.start || String(a.id).localeCompare(String(b.id));

  function firstFreeStart(earliest, duration, walls) {
    let start = earliest;
    for (const w of [...walls].sort(byStart))
      if (start < w.end && start + duration > w.start) start = w.end;
    return start;
  }

  // Returns a new list of the flexible blocks; inputs are not changed.
  function replan(items, now, hardStop) {
    now = Math.floor(now / 60000) * 60000; // whole minutes, like calendar events
    const walls = items.filter(i => !i.flexible);
    const blocks = items.filter(i => i.flexible).sort(byStart).map(b => ({ ...b }));
    const a = blocks.findIndex(b => open(b) && now > b.end);
    if (a < 0) return blocks;
    const overrun = now - blocks[a].end;
    let cursor = now;
    for (const b of blocks.slice(a + 1).filter(open)) {
      const length = b.end - b.start;
      const start = firstFreeStart(Math.max(b.start + overrun, cursor), length, walls);
      if (start + length > hardStop) b.didNotFit = true;
      else { b.start = start; b.end = start + length; cursor = b.end; }
    }
    return blocks;
  }

  const expired = (items, now) => items.filter(b => open(b) && now > b.end).sort(byStart)[0];

  const api = { GRACE, open, byStart, replan, expired };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
