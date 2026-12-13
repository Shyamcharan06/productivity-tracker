const express = require('express');
const router = express.Router();
const Habit = require('../models/Habit');
const auth = require('../middleware/auth');
const { localToday } = require('../utils/localDate');

// Keep the per-day stats counter in step when today's check-in changes
async function bumpTodayStats(req, delta) {
  try {
    const DailyStats = require('../models/DailyStats');
    const stats = await DailyStats.getTodayStats(req.user._id);
    stats.habitsCompleted = Math.max(0, stats.habitsCompleted + delta);
    stats.focusScore = await req.user.calculateFocusScore();
    stats.productivityScore = await req.user.calculateProductivityScore(localToday(req));
    await stats.save();
  } catch (err) {
    console.log('DailyStats update skipped:', err.message);
  }
}

// Get all habits for logged-in user
router.get('/', auth, async (req, res) => {
  try {
    const today = localToday(req);
    const habits = await Habit.find({ user: req.user._id }).sort({ createdAt: -1 });

    // Upgrade legacy habits and refresh streaks (a streak can lapse overnight)
    await Promise.all(habits.map(async h => {
      const before = `${h.streak}/${h.longestStreak}/${h.completions.length}`;
      h.migrateLegacy();
      h.recompute(today);
      if (`${h.streak}/${h.longestStreak}/${h.completions.length}` !== before) await h.save();
    }));

    res.json({ habits });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create new habit
router.post('/', auth, async (req, res) => {
  try {
    const { name, description, color, targetPerWeek } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Habit name is required' });
    }

    const habit = new Habit({
      user: req.user._id,
      name: name.trim(),
      description: description || '',
      color: color || undefined,
      targetPerWeek: targetPerWeek || 7
    });

    await habit.save();
    res.status(201).json({ habit });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Edit habit details
router.patch('/:id', auth, async (req, res) => {
  try {
    const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    ['name', 'description', 'color', 'targetPerWeek'].forEach(key => {
      if (req.body[key] !== undefined) habit[key] = req.body[key];
    });
    habit.recompute(localToday(req));
    await habit.save();
    res.json({ habit });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Toggle completion for a given local date (defaults to today).
// Allows backfilling past days and undoing a mistaken check-in.
router.post('/:id/toggle', auth, async (req, res) => {
  try {
    const today = localToday(req);
    const date = req.body.date || today;

    if (!Habit.isValidDate(date)) {
      return res.status(400).json({ error: 'Invalid date, expected YYYY-MM-DD' });
    }
    if (date > today) {
      return res.status(400).json({ error: "Can't complete a habit in the future" });
    }

    const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    habit.migrateLegacy();
    const done = habit.toggleDate(date, today);
    await habit.save();

    if (date === today) await bumpTodayStats(req, done ? 1 : -1);

    res.json({ habit, done });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Legacy endpoint: mark complete for today (no-op if already done)
router.patch('/:id/complete', auth, async (req, res) => {
  try {
    const today = localToday(req);
    const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    habit.migrateLegacy();
    if (habit.completions.includes(today)) {
      return res.status(400).json({ error: 'Habit already completed today', habit });
    }
    habit.toggleDate(today, today);
    await habit.save();
    await bumpTodayStats(req, 1);

    res.json({ habit });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete habit
router.delete('/:id', auth, async (req, res) => {
  try {
    const habit = await Habit.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id
    });

    if (!habit) {
      return res.status(404).json({ error: 'Habit not found' });
    }

    res.json({ message: 'Habit deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
