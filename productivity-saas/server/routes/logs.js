const express = require('express');
const router = express.Router();
const DailyLog = require('../models/DailyLog');
const Task = require('../models/Task');
const auth = require('../middleware/auth');
const { DATE_RE, localToday } = require('../utils/localDate');

const shape = log => ({ ...log.toObject(), followThrough: DailyLog.followThrough(log) });

// GET /api/logs?from=YYYY-MM-DD&to=YYYY-MM-DD  (summaries for a range)
router.get('/', auth, async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!DATE_RE.test(from || '') || !DATE_RE.test(to || '')) {
      return res.status(400).json({ error: 'from and to must be YYYY-MM-DD' });
    }
    const logs = await DailyLog.find({ user: req.user._id, date: { $gte: from, $lte: to } }).sort({ date: 1 });
    res.json({ logs: logs.map(shape) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/logs/:date  (empty log if none yet)
router.get('/:date', auth, async (req, res) => {
  try {
    if (!DATE_RE.test(req.params.date)) return res.status(400).json({ error: 'Invalid date' });
    const log = await DailyLog.findOne({ user: req.user._id, date: req.params.date });
    res.json({ log: log ? shape(log) : { date: req.params.date, plan: [], extra: [], reflection: '', followThrough: null } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/logs/:date  { plan, extra, reflection }  (creates or replaces)
router.put('/:date', auth, async (req, res) => {
  try {
    const date = req.params.date;
    if (!DATE_RE.test(date)) return res.status(400).json({ error: 'Invalid date' });
    if (date > localToday(req)) {
      // Planning ahead is fine, but you can't mark future items as done
      const marked = (req.body.plan || []).some(i => i.status && i.status !== 'open');
      if (marked || (req.body.extra || []).length) {
        return res.status(400).json({ error: "You can't log results for a future day" });
      }
    }
    const plan = Array.isArray(req.body.plan) ? req.body.plan.map(i => ({
      text: String(i.text || '').trim(),
      status: i.status || 'open',
      task: i.task || null
    })).filter(i => i.text) : [];
    // Only allow links to the user's own tasks
    const taskIds = plan.filter(i => i.task).map(i => i.task);
    if (taskIds.length) {
      const owned = await Task.countDocuments({ _id: { $in: taskIds }, user: req.user._id });
      if (owned !== new Set(taskIds.map(String)).size) return res.status(400).json({ error: 'Unknown task' });
    }
    const extra = Array.isArray(req.body.extra)
      ? req.body.extra.map(i => ({ text: String(i.text || '').trim() })).filter(i => i.text) : [];
    const reflection = typeof req.body.reflection === 'string' ? req.body.reflection : '';

    const log = await DailyLog.findOneAndUpdate(
      { user: req.user._id, date },
      { plan, extra, reflection, updatedAt: new Date() },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    res.json({ log: shape(log) });
  } catch (error) {
    res.status(error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500).json({ error: error.message });
  }
});

module.exports = router;
