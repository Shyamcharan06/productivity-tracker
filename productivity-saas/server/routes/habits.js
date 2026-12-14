const express = require('express');
const router = express.Router();
const Habit = require('../models/Habit');
const auth = require('../middleware/auth');
const { localToday } = require('../utils/localDate');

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

// Tracker settings a client may set. `kind` is fixed once created, because
// its history (check-ins vs. recorded values) can't be converted.
const EDITABLE = ['name', 'description', 'color', 'targetPerWeek', 'unit', 'goal', 'goalType', 'area'];

function applySettings(habit, body) {
  EDITABLE.forEach(key => {
    if (body[key] === undefined || (key === 'color' && !body.color)) return;
    if (key === 'goal') {
      habit.goal = body.goal === null || body.goal === '' ? null : Number(body.goal);
    } else {
      habit[key] = body[key];
    }
  });
  if (habit.kind !== 'number') { habit.goal = null; habit.unit = habit.kind === 'scale' ? '' : habit.unit; }
  if (habit.goal !== null && !Number.isFinite(habit.goal)) return 'Goal must be a number';
  if (typeof habit.name !== 'string' || !habit.name.trim()) return 'Name is required';
  return null;
}

function sendError(res, error) {
  const status = error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500;
  res.status(status).json({ error: error.message });
}

// Create a tracker
router.post('/', auth, async (req, res) => {
  try {
    const kind = req.body.kind || 'check';
    if (!['check', 'number', 'scale'].includes(kind)) {
      return res.status(400).json({ error: 'Unknown tracker type' });
    }
    const habit = new Habit({ user: req.user._id, kind });
    const bad = applySettings(habit, { targetPerWeek: 7, ...req.body, name: (req.body.name || '').trim() });
    if (bad) return res.status(400).json({ error: bad });

    habit.recompute(localToday(req));
    await habit.save();
    res.status(201).json({ habit });
  } catch (error) {
    sendError(res, error);
  }
});

// Edit tracker settings
router.patch('/:id', auth, async (req, res) => {
  try {
    const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    const bad = applySettings(habit, req.body);
    if (bad) return res.status(400).json({ error: bad });
    habit.recompute(localToday(req));   // a new goal changes which days count
    await habit.save();
    res.json({ habit });
  } catch (error) {
    sendError(res, error);
  }
});

// Record a value for a number or rating tracker. `value: null` clears the day.
router.put('/:id/value', auth, async (req, res) => {
  try {
    const today = localToday(req);
    const date = req.body.date || today;
    if (!Habit.isValidDate(date)) {
      return res.status(400).json({ error: 'Invalid date, expected YYYY-MM-DD' });
    }
    if (date > today) {
      return res.status(400).json({ error: "Can't record a value for a future day" });
    }

    const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    const bad = habit.setValue(date, req.body.value, today);
    if (bad) return res.status(400).json({ error: bad });
    await habit.save();
    res.json({ habit, met: habit.completions.includes(date) });
  } catch (error) {
    sendError(res, error);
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
    if (habit.kind !== 'check') {
      return res.status(400).json({ error: 'This tracker records a value; use PUT /value' });
    }

    habit.migrateLegacy();
    const done = habit.toggleDate(date, today);
    await habit.save();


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
    if (habit.kind !== 'check') {
      return res.status(400).json({ error: 'This tracker records a value; use PUT /value' });
    }

    habit.migrateLegacy();
    if (habit.completions.includes(today)) {
      return res.status(400).json({ error: 'Habit already completed today', habit });
    }
    habit.toggleDate(today, today);
    await habit.save();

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
