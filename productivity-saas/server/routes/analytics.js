const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { DATE_RE, localToday, tzOffset } = require('../utils/localDate');
const { computeDays, summarize, addDays } = require('../utils/dayStats');

// GET /api/analytics/daily/:date  (date = user's local 'YYYY-MM-DD')
router.get('/daily/:date', auth, async (req, res) => {
  try {
    const date = req.params.date;
    if (!DATE_RE.test(date)) return res.status(400).json({ error: 'Invalid date' });
    const { days } = await computeDays(req.user._id, date, date, tzOffset(req), localToday(req));
    const stats = days[0] || {
      date, tasksCompleted: 0, tasksDue: 0, habitsCompleted: 0, habitsTracked: 0,
      focusMinutes: 0, sessions: 0, distractions: 0, focusScore: 0, productivityScore: 0
    };
    res.json({ stats, future: !days.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/weekly?offset=0  (weeks start on Sunday, user's local time)
router.get('/weekly', auth, async (req, res) => {
  try {
    const offsetWeeks = parseInt(req.query.offset, 10) || 0;
    const today = localToday(req);
    const dow = new Date(today + 'T00:00:00Z').getUTCDay();
    const start = addDays(today, -dow + offsetWeeks * 7);
    const end = addDays(start, 6);
    const { days } = await computeDays(req.user._id, start, end, tzOffset(req), today);
    res.json({ daily: days, totals: summarize(days), start, end });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/monthly?year=2026&month=12
router.get('/monthly', auth, async (req, res) => {
  try {
    const today = localToday(req);
    const year = parseInt(req.query.year, 10) || Number(today.slice(0, 4));
    const month = parseInt(req.query.month, 10) || Number(today.slice(5, 7));
    if (month < 1 || month > 12) return res.status(400).json({ error: 'Invalid month' });
    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const { days } = await computeDays(req.user._id, start, end, tzOffset(req), today);
    res.json({ daily: days, totals: summarize(days), start, end });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
