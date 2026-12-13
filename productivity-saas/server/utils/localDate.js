// The client sends its own calendar date and UTC offset with every request
// (X-Local-Date: YYYY-MM-DD, X-Tz-Offset: minutes as returned by
// Date#getTimezoneOffset). This lets the server reason about "today" in the
// user's timezone instead of the server's (Render runs in UTC).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function localToday(req) {
  const h = req.header('X-Local-Date');
  if (h && DATE_RE.test(h)) return h;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tzOffset(req) {
  const n = parseInt(req.header('X-Tz-Offset'), 10);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? n : 0;
}

// Local 'YYYY-MM-DD' → the UTC instant of that local midnight
function localMidnightUTC(dateStr, offsetMin) {
  return new Date(new Date(dateStr + 'T00:00:00Z').getTime() + offsetMin * 60000);
}

// UTC instant → local 'YYYY-MM-DD'
function toLocalDateStr(date, offsetMin) {
  return new Date(new Date(date).getTime() - offsetMin * 60000).toISOString().slice(0, 10);
}

function toLocalHour(date, offsetMin) {
  return new Date(new Date(date).getTime() - offsetMin * 60000).getUTCHours();
}

module.exports = { DATE_RE, localToday, tzOffset, localMidnightUTC, toLocalDateStr, toLocalHour };
