const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const Habit = require('../models/Habit');
const FocusSession = require('../models/FocusSession');
const Distraction = require('../models/Distraction');
const DailyLog = require('../models/DailyLog');
const auth = require('../middleware/auth');
const {
  DATE_RE, localToday, tzOffset, localMidnightUTC, toLocalDateStr, toLocalHour
} = require('../utils/localDate');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function hourLabel(h) {
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 === 0 ? 12 : h % 12}${suffix}`;
}

function minutes(n) {
  return `${n} minute${n === 1 ? '' : 's'}`;
}

function pctChange(now, before) {
  if (!before) return now ? null : 0;
  return Math.round(((now - before) / before) * 100);
}

// GET /api/analytics/score-breakdown
// The two headline scores, each with the parts that produced it
router.get('/score-breakdown', auth, async (req, res) => {
  try {
    const [focus, productivity] = await Promise.all([
      req.user.calculateFocusBreakdown(localToday(req), tzOffset(req)),
      req.user.calculateProductivityBreakdown(localToday(req), tzOffset(req))
    ]);
    res.json({ focus, productivity });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/review?start=YYYY-MM-DD
// A weekly review: what happened in the 7 local days starting at `start`,
// compared with the 7 days before, plus plain-English insights.
router.get('/review', auth, async (req, res) => {
  try {
    const offset = tzOffset(req);
    const today = localToday(req);
    const start = DATE_RE.test(req.query.start || '') ? req.query.start : Habit.weekStart(today);

    const days = [];
    for (let i = 0; i < 7; i++) days.push(Habit.addDays(start, i));
    const prevStart = Habit.addDays(start, -7);

    const from = localMidnightUTC(start, offset);
    const to = localMidnightUTC(Habit.addDays(start, 7), offset);
    const prevFrom = localMidnightUTC(prevStart, offset);

    const uid = req.user._id;
    const [sessions, prevSessions, completedTasks, prevCompletedTasks, distractions, prevDistractions, habits, logs] = await Promise.all([
      FocusSession.find({ user: uid, startedAt: { $gte: from, $lt: to } }).populate('task', 'title tags estimatedMinutes'),
      FocusSession.find({ user: uid, startedAt: { $gte: prevFrom, $lt: from } }),
      Task.find({ user: uid, completedAt: { $gte: from, $lt: to } }),
      Task.countDocuments({ user: uid, completedAt: { $gte: prevFrom, $lt: from } }),
      Distraction.find({ user: uid, createdAt: { $gte: from, $lt: to } }),
      Distraction.countDocuments({ user: uid, createdAt: { $gte: prevFrom, $lt: from } }),
      Habit.find({ user: uid }),
      DailyLog.find({ user: uid, date: { $gte: start, $lte: Habit.addDays(start, 6) } })
    ]);

    // ---- Per-day buckets ----
    const byDay = {};
    days.forEach(d => {
      byDay[d] = { date: d, focusMinutes: 0, sessions: 0, tasksCompleted: 0, habitsCompleted: 0, distractions: 0, followThrough: null };
    });
    logs.forEach(l => { if (byDay[l.date]) byDay[l.date].followThrough = DailyLog.followThrough(l); });
    sessions.forEach(s => {
      const d = byDay[toLocalDateStr(s.startedAt, offset)];
      if (d) { d.focusMinutes += Math.floor(s.duration / 60); d.sessions++; }
    });
    completedTasks.forEach(t => {
      const d = byDay[toLocalDateStr(t.completedAt, offset)];
      if (d) d.tasksCompleted++;
    });
    distractions.forEach(x => {
      const d = byDay[toLocalDateStr(x.createdAt, offset)];
      if (d) d.distractions++;
    });
    habits.forEach(h => {
      (h.completions || []).forEach(c => { if (byDay[c]) byDay[c].habitsCompleted++; });
    });

    // ---- Hour-of-day patterns ----
    const focusByHour = Array(24).fill(0);
    const distractionsByHour = Array(24).fill(0);
    sessions.forEach(s => { focusByHour[toLocalHour(s.startedAt, offset)] += Math.floor(s.duration / 60); });
    distractions.forEach(x => { distractionsByHour[toLocalHour(x.createdAt, offset)]++; });

    // ---- Time per task ----
    const taskTime = {};
    sessions.forEach(s => {
      if (!s.task) return;
      const id = String(s.task._id);
      taskTime[id] = taskTime[id] || { id, title: s.task.title, estimatedMinutes: s.task.estimatedMinutes, minutes: 0, sessions: 0 };
      taskTime[id].minutes += Math.floor(s.duration / 60);
      taskTime[id].sessions++;
    });
    const topTasks = Object.values(taskTime).sort((a, b) => b.minutes - a.minutes).slice(0, 5);
    const untrackedMinutes = sessions.filter(s => !s.task).reduce((sum, s) => sum + Math.floor(s.duration / 60), 0);

    // ---- Habits ----
    const daysElapsed = days.filter(d => d <= today).length || 7;
    const habitRows = habits.map(h => {
      const done = days.filter(d => (h.completions || []).includes(d));
      const target = h.targetPerWeek >= 7 ? daysElapsed : h.targetPerWeek;
      return {
        id: h._id,
        name: h.name,
        color: h.color,
        targetPerWeek: h.targetPerWeek,
        days: days.map(d => (h.completions || []).includes(d)),
        done: done.length,
        rate: target ? Math.min(1, done.length / target) : 0
      };
    });

    // ---- Distraction reasons ----
    const reasonCounts = {};
    distractions.forEach(x => {
      const r = (x.reason || (x.type === 'auto' ? 'Tab switched' : 'Unspecified')).trim().toLowerCase();
      reasonCounts[r] = (reasonCounts[r] || 0) + 1;
    });
    const topDistractions = Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([reason, count]) => ({ reason, count }));

    // ---- Totals and comparison ----
    const totals = {
      focusMinutes: sessions.reduce((sum, s) => sum + Math.floor(s.duration / 60), 0),
      sessions: sessions.length,
      tasksCompleted: completedTasks.length,
      distractions: distractions.length,
      habitRate: habitRows.length ? Math.round(habitRows.reduce((s, h) => s + h.rate, 0) / habitRows.length * 100) : null,
      followThrough: null,
      plannedDays: 0
    };
    const planned = Object.values(byDay).filter(d => d.followThrough !== null);
    if (planned.length) {
      totals.plannedDays = planned.length;
      totals.followThrough = Math.round(planned.reduce((s, d) => s + d.followThrough, 0) / planned.length);
    }
    const previous = {
      focusMinutes: prevSessions.reduce((sum, s) => sum + Math.floor(s.duration / 60), 0),
      sessions: prevSessions.length,
      tasksCompleted: prevCompletedTasks,
      distractions: prevDistractions
    };
    const change = {
      focusMinutes: pctChange(totals.focusMinutes, previous.focusMinutes),
      sessions: pctChange(totals.sessions, previous.sessions),
      tasksCompleted: pctChange(totals.tasksCompleted, previous.tasksCompleted),
      distractions: pctChange(totals.distractions, previous.distractions)
    };

    // ---- Insights ----
    const insights = [];
    const dayList = Object.values(byDay);
    const best = dayList.reduce((a, b) => (b.focusMinutes > a.focusMinutes ? b : a), dayList[0]);
    if (best.focusMinutes > 0) {
      const dow = DAY_NAMES[new Date(best.date + 'T00:00:00Z').getUTCDay()];
      insights.push({ icon: '🏆', text: `Your best day was ${dow}, with ${minutes(best.focusMinutes)} of focus.` });
    }
    if (change.focusMinutes !== null && previous.focusMinutes > 0 && Math.abs(change.focusMinutes) >= 10) {
      insights.push(change.focusMinutes > 0
        ? { icon: '📈', text: `Focus time is up ${change.focusMinutes}% on the week before.` }
        : { icon: '📉', text: `Focus time is down ${Math.abs(change.focusMinutes)}% on the week before.` });
    }
    const peakHour = focusByHour.indexOf(Math.max(...focusByHour));
    if (focusByHour[peakHour] > 0) {
      insights.push({ icon: '⏰', text: `You focus most around ${hourLabel(peakHour)}. Consider protecting that slot for your hardest task.` });
    }
    const worstHour = distractionsByHour.indexOf(Math.max(...distractionsByHour));
    if (distractionsByHour[worstHour] >= 3) {
      insights.push({ icon: '⚠️', text: `Distractions peak around ${hourLabel(worstHour)} (${distractionsByHour[worstHour]} logged).` });
    }
    if (topDistractions[0] && topDistractions[0].count >= 3) {
      insights.push({ icon: '🎯', text: `Most common distraction: "${topDistractions[0].reason}" (${topDistractions[0].count}×).` });
    }
    const overEstimate = topTasks.filter(t => t.estimatedMinutes && t.minutes > t.estimatedMinutes * 1.25);
    if (overEstimate.length) {
      const t = overEstimate[0];
      insights.push({ icon: '⏳', text: `"${t.title}" took ${minutes(t.minutes)} against a ${t.estimatedMinutes}-minute estimate.` });
    }
    if (totals.followThrough !== null) {
      insights.push(totals.followThrough >= 80
        ? { icon: '🤝', text: `You kept ${totals.followThrough}% of what you planned across ${totals.plannedDays} day${totals.plannedDays > 1 ? 's' : ''}. You're doing what you say you'll do.` }
        : { icon: '🧭', text: `You kept ${totals.followThrough}% of what you planned across ${totals.plannedDays} day${totals.plannedDays > 1 ? 's' : ''}. Try planning fewer, more realistic items.` });
    }
    const strongHabit = habitRows.filter(h => h.rate >= 1);
    if (strongHabit.length) {
      insights.push({ icon: '🔥', text: `On track with ${strongHabit.length} habit${strongHabit.length > 1 ? 's' : ''}: ${strongHabit.map(h => h.name).join(', ')}.` });
    }
    const weakHabit = habitRows.filter(h => h.rate < 0.5 && daysElapsed >= 3);
    if (weakHabit.length) {
      insights.push({ icon: '💡', text: `${weakHabit.map(h => h.name).join(', ')} slipped this week. Try pairing ${weakHabit.length > 1 ? 'them' : 'it'} with something you already do daily.` });
    }
    if (totals.focusMinutes > 0 && untrackedMinutes / totals.focusMinutes > 0.5) {
      insights.push({ icon: '🔗', text: `${minutes(untrackedMinutes)} of focus wasn't linked to a task. Pick a task before starting the timer to see where your time goes.` });
    }
    if (!insights.length) {
      insights.push({ icon: '🌱', text: 'Not much data for this week yet. Complete a few focus sessions and habits to get insights.' });
    }

    res.json({
      start,
      end: Habit.addDays(start, 6),
      days: dayList,
      focusByHour,
      distractionsByHour,
      topTasks,
      untrackedMinutes,
      habits: habitRows,
      topDistractions,
      totals,
      previous,
      change,
      insights
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
