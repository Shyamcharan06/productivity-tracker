const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const FocusSession = require('../models/FocusSession');
const auth = require('../middleware/auth');
const DailyLog = require('../models/DailyLog');
const { localToday } = require('../utils/localDate');

const EDITABLE = ['title', 'description', 'status', 'priority', 'dueDate', 'tags', 'subtasks', 'estimatedMinutes', 'recurrence'];

function pick(body) {
  const out = {};
  EDITABLE.forEach(k => { if (body[k] !== undefined) out[k] = body[k]; });
  return out;
}

// Total focus minutes logged against each task
async function focusMinutesByTask(userId) {
  const rows = await FocusSession.aggregate([
    { $match: { user: userId, task: { $ne: null } } },
    { $group: { _id: '$task', seconds: { $sum: '$duration' }, sessions: { $sum: 1 } } }
  ]);
  const map = {};
  rows.forEach(r => { map[String(r._id)] = { minutes: Math.round(r.seconds / 60), sessions: r.sessions }; });
  return map;
}

// Get all tasks (with time logged on each)
router.get('/', auth, async (req, res) => {
  try {
    const { status, priority, tag } = req.query;

    const query = { user: req.user._id };
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (tag) query.tags = String(tag).toLowerCase();

    const [tasks, focus] = await Promise.all([
      Task.find(query).sort({ createdAt: -1 }).lean(),
      focusMinutesByTask(req.user._id)
    ]);

    tasks.forEach(t => {
      const f = focus[String(t._id)];
      t.focusMinutes = f ? f.minutes : 0;
      t.focusSessions = f ? f.sessions : 0;
    });

    res.json({ tasks });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create task
router.post('/', auth, async (req, res) => {
  try {
    const task = new Task({
      ...pick(req.body),
      user: req.user._id
    });

    await task.save();
    res.status(201).json({ task });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Update task
router.patch('/:id', auth, async (req, res) => {
  try {
    const task = await Task.findOne({
      _id: req.params.id,
      user: req.user._id
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const invalid = Object.keys(req.body).filter(k => !EDITABLE.includes(k));
    if (invalid.length) {
      return res.status(400).json({ error: `Invalid updates: ${invalid.join(', ')}` });
    }

    const previousStatus = task.status;
    Object.assign(task, pick(req.body));
    await task.save();

    let nextTask = null;
    const justCompleted = previousStatus !== 'completed' && task.status === 'completed';

    if (justCompleted) {
      // Recurring tasks spawn their next occurrence when completed
      nextTask = task.nextOccurrence();
      if (nextTask) await nextTask.save();
    }

    // A plan item linked to this task follows its status on today's log
    if (previousStatus !== task.status && (previousStatus === 'completed' || task.status === 'completed')) {
      await DailyLog.updateOne(
        { user: req.user._id, date: localToday(req), 'plan.task': task._id },
        { $set: { 'plan.$[i].status': task.status === 'completed' ? 'done' : 'open' } },
        { arrayFilters: [{ 'i.task': task._id }] }
      );
    }

    res.json({ task, nextTask });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Delete task
router.delete('/:id', auth, async (req, res) => {
  try {
    const task = await Task.findOneAndDelete({ _id: req.params.id, user: req.user._id });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Keep the sessions (they're still real focus time) but unlink them
    await FocusSession.updateMany({ user: req.user._id, task: task._id }, { $set: { task: null } });
    await DailyLog.updateMany(
      { user: req.user._id, 'plan.task': task._id },
      { $set: { 'plan.$[i].task': null } },
      { arrayFilters: [{ 'i.task': task._id }] }
    );

    res.json({ message: 'Task deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get task statistics
router.get('/stats', auth, async (req, res) => {
  try {
    const tasks = await Task.find({ user: req.user._id });

    const stats = {
      total: tasks.length,
      completed: tasks.filter(t => t.status === 'completed').length,
      inProgress: tasks.filter(t => t.status === 'in_progress').length,
      todo: tasks.filter(t => t.status === 'todo').length,
      byPriority: {
        low: tasks.filter(t => t.priority === 'low').length,
        medium: tasks.filter(t => t.priority === 'medium').length,
        high: tasks.filter(t => t.priority === 'high').length
      }
    };

    res.json({ stats });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
