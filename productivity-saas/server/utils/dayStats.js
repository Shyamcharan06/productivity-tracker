// Per-day statistics computed straight from the user's raw data (tasks,
// focus sessions, habit check-ins, distractions), bucketed by the user's
// own calendar day. Nothing is pre-aggregated, so the numbers can never
// drift out of step with what the user actually did.

const Task = require('../models/Task');
const Habit = require('../models/Habit');
const FocusSession = require('../models/FocusSession');
const Distraction = require('../models/Distraction');
const { localMidnightUTC, toLocalDateStr } = require('./localDate');

const clamp01 = x => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Same formula as the home-page focus score, applied to one day's sessions.
// A day without sessions has no focus score (0) rather than the baseline.
function focusScoreFor(sessions) {
  if (!sessions.length) return 0;
  const minutes = sessions.reduce((s, x) => s + Math.floor(x.duration / 60), 0);
  const completed = sessions.filter(s => !s.interrupted).length;
  const interrupted = sessions.length - completed;
  const distractions = sessions.reduce((s, x) => s + (x.distractions || 0), 0);
  const tiny = sessions.filter(s => s.duration < 300).length;
  const raw = 50 + Math.min(30, (minutes / 120) * 30) + (completed / sessions.length) * 10
    - distractions * 2 - interrupted * 5 - tiny * 3;
  return Math.round(Math.max(0, Math.min(100, raw)));
}

/**
 * Stats for every local day in [start, end] (inclusive, 'YYYY-MM-DD').
 * Days after `today` are left out.
 */
async function computeDays(userId, start, end, offset, today) {
  const last = end > today ? today : end;
  const from = localMidnightUTC(start, offset);
  const to = localMidnightUTC(addDays(end, 1), offset);

  const [tasks, habits, sessions, distractions] = await Promise.all([
    Task.find({ user: userId }).select('status dueDate completedAt createdAt').lean(),
    Habit.find({ user: userId }).select('completions createdAt').lean(),
    FocusSession.find({ user: userId, startedAt: { $gte: from, $lt: to } }).lean(),
    Distraction.find({ user: userId, createdAt: { $gte: from, $lt: to } }).select('createdAt').lean()
  ]);

  const days = [];
  for (let d = start; d <= last; d = addDays(d, 1)) {
    days.push({
      date: d,
      tasksCompleted: 0, tasksDue: 0, habitsCompleted: 0, habitsTracked: 0,
      focusMinutes: 0, sessions: 0, distractions: 0, focusScore: 0, productivityScore: 0,
      _sessions: []
    });
  }
  const byDate = Object.fromEntries(days.map(d => [d.date, d]));

  for (const t of tasks) {
    if (t.status === 'completed' && t.completedAt) {
      const day = byDate[toLocalDateStr(t.completedAt, offset)];
      if (day) day.tasksCompleted++;
    }
    if (t.status !== 'completed' && t.dueDate) {
      const day = byDate[toLocalDateStr(t.dueDate, offset)];
      if (day) day.tasksDue++;
    }
  }
  for (const s of sessions) {
    const day = byDate[toLocalDateStr(s.startedAt, offset)];
    if (!day) continue;
    day._sessions.push(s);
    day.sessions++;
    day.focusMinutes += Math.floor(s.duration / 60);
  }
  for (const x of distractions) {
    const day = byDate[toLocalDateStr(x.createdAt, offset)];
    if (day) day.distractions++;
  }
  for (const h of habits) {
    const created = toLocalDateStr(h.createdAt, offset);
    const done = new Set(h.completions || []);
    for (const day of days) {
      if (done.has(day.date)) day.habitsCompleted++;
      if (day.date >= created || done.has(day.date)) day.habitsTracked++;
    }
  }

  for (const day of days) {
    day.focusScore = focusScoreFor(day._sessions);
    const active = day.tasksCompleted || day.sessions || day.habitsCompleted || day.distractions;
    if (active) {
      const taskRatio = day.tasksCompleted + day.tasksDue
        ? day.tasksCompleted / (day.tasksCompleted + day.tasksDue) : 0;
      const habitRatio = day.habitsTracked ? day.habitsCompleted / day.habitsTracked : 0;
      const raw = 40 * clamp01(taskRatio) + 30 * clamp01(day.focusMinutes / 120)
        + 20 * clamp01(habitRatio) + 10 * clamp01(1 - day.distractions / 10);
      day.productivityScore = Math.round(raw);
    }
    delete day._sessions;
  }

  return { days, sessions };
}

// Totals over a range. Scores are averaged over the days that had activity,
// so one quiet day does not drag down an otherwise productive week.
function summarize(days) {
  const sum = key => days.reduce((s, d) => s + d[key], 0);
  const active = days.filter(d => d.productivityScore > 0 || d.sessions > 0);
  const avg = (list, key) => list.length ? Math.round(list.reduce((s, d) => s + d[key], 0) / list.length) : 0;
  return {
    tasksCompleted: sum('tasksCompleted'),
    habitsCompleted: sum('habitsCompleted'),
    focusMinutes: sum('focusMinutes'),
    sessions: sum('sessions'),
    distractions: sum('distractions'),
    focusScore: avg(days.filter(d => d.sessions > 0), 'focusScore'),
    productivityScore: avg(active, 'productivityScore'),
    activeDays: active.length
  };
}

module.exports = { computeDays, summarize, focusScoreFor, addDays };
