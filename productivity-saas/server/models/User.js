const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  password: {
    type: String,
    required: true,
    minlength: 6
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  settings: {
    theme: {
      type: String,
      enum: ['light', 'dark'],
      default: 'dark'
    },
    defaultFocusDuration: {
      type: Number,
      default: 25
    },
    blacklistedSites: {
      type: [String],
      default: []
    }
  },

  scores: {
    focus: { type: Number, default: 0 },
    productivity: { type: Number, default: 0 },
    lastFocusReset: { type: Date, default: Date.now },
    lastProductivityReset: { type: Date, default: Date.now }
  },

  createdAt: {
    type: Date,
    default: Date.now
  },
  lastLoginAt: {
    type: Date,
    default: Date.now
  }
});

userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.checkAndResetScores = function() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  
  const lastFocus = new Date(this.scores.lastFocusReset);
  lastFocus.setHours(0, 0, 0, 0);
  
  const lastProd = new Date(this.scores.lastProductivityReset);
  lastProd.setHours(0, 0, 0, 0);
  
  if (lastFocus.getTime() !== now.getTime()) {
    this.scores.focus = 0;
    this.scores.lastFocusReset = now;
  }
  
  const lastProdWeek = this.getWeekNumber(lastProd);
  const currentWeek = this.getWeekNumber(now);
  
  if (lastProdWeek !== currentWeek) {
    this.scores.productivity = 0;
    this.scores.lastProductivityReset = now;
  }
};

userSchema.methods.getWeekNumber = function(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const yearStart = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
};

// Each score is returned with the parts that produced it, so the UI can
// explain *why* a score is what it is instead of showing a bare number.

// localToday / offset come from the client (see utils/localDate.js) so that
// "today" and "this week" follow the user's timezone, not the server's.
userSchema.methods.calculateFocusBreakdown = async function(localToday, offset = 0) {
  const { localMidnightUTC } = require('../utils/localDate');
  const dayStart = localToday ? localMidnightUTC(localToday, offset) : new Date(new Date().setHours(0, 0, 0, 0));

  const FocusSession = require('./FocusSession');
  const sessions = await FocusSession.find({
    user: this._id,
    startedAt: { $gte: dayStart }
  });

  if (sessions.length === 0) {
    return {
      score: 50,
      parts: [{ label: 'Baseline', points: 50, detail: 'No focus sessions yet today' }]
    };
  }

  const totalMinutes = sessions.reduce((sum, s) => sum + Math.floor(s.duration / 60), 0);
  const completed = sessions.filter(s => !s.interrupted).length;
  const interrupted = sessions.length - completed;
  const distractions = sessions.reduce((sum, s) => sum + (s.distractions || 0), 0);
  const tiny = sessions.filter(s => s.duration < 300).length;

  const parts = [
    { label: 'Baseline', points: 50, detail: 'Everyone starts at 50' },
    { label: 'Focus time', points: Math.min(30, (totalMinutes / 120) * 30), detail: `${totalMinutes} of 120 min target` },
    { label: 'Consistency', points: (completed / sessions.length) * 10, detail: `${completed}/${sessions.length} sessions finished` },
    { label: 'Distractions', points: -distractions * 2, detail: `${distractions} × −2` },
    { label: 'Interruptions', points: -interrupted * 5, detail: `${interrupted} × −5` },
    { label: 'Very short sessions', points: -tiny * 3, detail: `${tiny} under 5 min × −3` }
  ].map(p => ({ ...p, points: Math.round(p.points * 10) / 10 }));

  const raw = parts.reduce((sum, p) => sum + p.points, 0);
  return { score: Math.max(0, Math.min(100, Math.round(raw))), parts };
};

userSchema.methods.calculateFocusScore = async function(localToday, offset) {
  return (await this.calculateFocusBreakdown(localToday, offset)).score;
};

/**
 * @param {string} [localToday] the user's local date 'YYYY-MM-DD', used to
 *   count habit check-ins in the user's own week
 */
userSchema.methods.calculateProductivityBreakdown = async function(localToday, offset = 0) {
  const Task = require('./Task');
  const Habit = require('./Habit');
  const { localMidnightUTC } = require('../utils/localDate');
  const today = localToday || new Date().toISOString().slice(0, 10);
  const localWeekStart = Habit.weekStart(today);
  const weekStart = localMidnightUTC(localWeekStart, offset);

  const FocusSession = require('./FocusSession');
  const Distraction = require('./Distraction');

  const [tasks, allHabits, sessions, distractions] = await Promise.all([
    Task.find({ user: this._id, createdAt: { $gte: weekStart } }),
    Habit.find({ user: this._id }),
    FocusSession.find({ user: this._id, startedAt: { $gte: weekStart } }),
    Distraction.find({ user: this._id, createdAt: { $gte: weekStart } })
  ]);

  // Only trackers with something to hit count (not mood ratings and the like)
  const habits = allHabits.filter(h => h.hasTarget());

  if (tasks.length === 0 && sessions.length === 0 && habits.length === 0) {
    return { score: 0, parts: [], empty: true };
  }

  const clamp = x => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

  const completedTasks = tasks.filter(t => t.status === 'completed').length;
  const taskScore = clamp(tasks.length ? completedTasks / tasks.length : 0);

  const focusMinutes = sessions.reduce((sum, s) => sum + Math.floor(s.duration / 60), 0);
  const focusScore = clamp(focusMinutes / 300);

  // Each habit contributes its progress toward its own weekly target
  const habitProgress = habits.map(h => {
    const done = (h.completions || []).filter(d => d >= localWeekStart && d <= today).length;
    return Math.min(1, done / (h.targetPerWeek || 7));
  });
  const habitScore = clamp(habits.length ? habitProgress.reduce((a, b) => a + b, 0) / habits.length : 0);
  const habitsOnTrack = habitProgress.filter(p => p >= 1).length;

  const distractionScore = clamp(1 - distractions.length / 20);

  const parts = [
    { label: 'Tasks', weight: 40, ratio: taskScore, detail: `${completedTasks}/${tasks.length} tasks created this week done` },
    { label: 'Focus time', weight: 30, ratio: focusScore, detail: `${focusMinutes} of 300 min weekly target` },
    { label: 'Habits', weight: 20, ratio: habitScore, detail: `${habitsOnTrack}/${habits.length} habits hit their weekly target` },
    { label: 'Low distraction', weight: 10, ratio: distractionScore, detail: `${distractions.length} distractions (20 = zero points)` }
  ].map(p => ({ ...p, points: Math.round(p.weight * p.ratio * 10) / 10 }));

  const raw = parts.reduce((sum, p) => sum + p.weight * p.ratio, 0);
  return { score: Math.round(Math.max(0, Math.min(100, raw))), parts };
};

userSchema.methods.calculateProductivityScore = async function(localToday, offset) {
  return (await this.calculateProductivityBreakdown(localToday, offset)).score;
};

module.exports = mongoose.model('User', userSchema);