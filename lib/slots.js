// Pure appointment-window logic for verticals that book visits. Windows arrive as data (a calendar table); nothing here
// reads a live calendar or reserves anything: a proposed window stays open until a person confirms it.
// Times are the business's own wall clock ("YYYY-MM-DDTHH:MM..."), so callers pass local ISO strings, never UTC.
// ponytail: two leads can be offered the same window. Hold windows in the run log if that ever causes a double offer in practice.

const WALL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;
function wall(iso) {
  const m = String(iso ?? '').match(WALL);
  if (!m || Number.isNaN(Date.parse(`${m[1]}T${m[2]}:00Z`))) throw new Error(`not a local ISO time: "${iso}"`);
  return { date: m[1], time: m[2], ms: Date.parse(`${m[1]}T${m[2]}:00Z`) }; // wall clock read as if UTC: only ever compared with itself
}
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const offsetOf = (iso) => String(iso).match(/(Z|[+-]\d{2}:\d{2})$/)?.[1] ?? 'Z';

// hours: { days: [1..5], open: '08:00', close: '17:00' }. Closing time itself is after hours.
function isOpen(iso, hours) {
  const w = wall(iso);
  return hours.days.includes(weekday(w.date)) && w.time >= hours.open && w.time < hours.close;
}

// The next opening time, strictly after iso, same UTC offset (as lib/draft.js dueAt does).
function nextOpen(iso, hours) {
  if (!hours.days.length) throw new Error('open_days is empty');
  const w = wall(iso);
  const d = new Date(`${w.date}T12:00:00Z`);
  for (;;) {
    const date = d.toISOString().slice(0, 10);
    if (hours.days.includes(d.getUTCDay()) && (date > w.date || w.time < hours.open)) return `${date}T${hours.open}:00${offsetOf(iso)}`;
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

// Earliest open windows for a job type, between minNoticeMin and maxDays away. A stated morning/afternoon preference is filled
// first and topped up with other windows, so the lead always sees something if anything is open.
function proposeSlots(calendar, { nowIso, jobType, preferred = null, count = 2, minNoticeMin = 0, maxDays = 14 }) {
  if (!jobType) return [];
  const from = wall(nowIso).ms + minNoticeMin * 60000;
  const to = wall(nowIso).ms + maxDays * 86400000;
  const key = (s) => `${s.date}T${s.start}`;
  const open = calendar
    .filter((s) => s.status === 'open' && s.job_type === jobType && wall(key(s)).ms >= from && wall(key(s)).ms <= to)
    .sort((a, b) => key(a).localeCompare(key(b)));
  const suits = (s) => !preferred || (s.start < '12:00' ? 'morning' : 'afternoon') === preferred;
  return [...open.filter(suits), ...open.filter((s) => !suits(s))].slice(0, count).sort((a, b) => key(a).localeCompare(key(b)));
}

// Local ISO time `min` minutes before a window starts, in the offset of iso.
function beforeSlot(slot, min, iso) {
  return `${new Date(wall(`${slot.date}T${slot.start}`).ms - min * 60000).toISOString().slice(0, 19)}${offsetOf(iso)}`;
}

function clock(t) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
function slotLabel(s) {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${s.date}T12:00:00Z`));
  return `${day}, ${clock(s.start)} to ${clock(s.end)}`;
}

module.exports = { isOpen, nextOpen, proposeSlots, beforeSlot, slotLabel };
