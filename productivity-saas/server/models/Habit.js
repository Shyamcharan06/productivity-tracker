const mongoose = require('mongoose');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Dates are stored as 'YYYY-MM-DD' strings in the *user's* local calendar,
// so a check-in at 11pm in India doesn't land on the wrong day on a UTC server.
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Sunday-based week key, matching the rest of the app (weeks start on Sunday)
function weekStart(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

const habitSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  description: {
    type: String,
    default: '',
    maxlength: 300
  },
  color: {
    type: String,
    default: '#8b5cf6',
    match: /^#[0-9a-fA-F]{6}$/
  },
  // What is being tracked:
  //   check  - a yes/no habit ("Exercise")
  //   number - an amount per day ("Sleep 7.5 h", "Spent ₹420"), optional daily goal
  //   scale  - a 1-5 rating ("Mood", "Energy")
  kind: {
    type: String,
    enum: ['check', 'number', 'scale'],
    default: 'check'
  },
  unit: { type: String, default: '', trim: true, maxlength: 20 },
  // Daily goal for number trackers; null means "just record it"
  goal: { type: Number, default: null, min: -1e7, max: 1e7 },
  goalType: { type: String, enum: ['atLeast', 'atMost'], default: 'atLeast' },
  area: {
    type: String,
    enum: ['health', 'mind', 'growth', 'money', 'people', 'other'],
    default: 'other'
  },
  // Recorded values for number/scale trackers: local date -> value
  values: { type: Map, of: Number, default: {} },
  // How many days per week the user aims for (7 = every day)
  targetPerWeek: {
    type: Number,
    default: 7,
    min: 1,
    max: 7
  },
  // Days that count as "done": check-ins, or days a number tracker met its goal.
  // Local dates, 'YYYY-MM-DD', sorted ascending
  completions: {
    type: [String],
    default: []
  },
  // Derived fields, kept in sync by recompute() so older code paths still work
  streak: { type: Number, default: 0 },
  longestStreak: { type: Number, default: 0 },
  lastCompletedDate: { type: Date, default: null },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

habitSchema.index({ user: 1, createdAt: -1 });

habitSchema.statics.isValidDate = (s) => typeof s === 'string' && DATE_RE.test(s);

/**
 * Whether this tracker has something to hit (and so a streak, a completion
 * rate and a share of the productivity score). Ratings and goal-less numbers
 * are just measurements.
 */
habitSchema.methods.hasTarget = function() {
  return this.kind === 'check' || (this.kind === 'number' && this.goal !== null && this.goal !== undefined);
};

habitSchema.methods.meetsGoal = function(value) {
  if (this.kind !== 'number' || value === null || value === undefined || this.goal === null || this.goal === undefined) return false;
  return this.goalType === 'atMost' ? value <= this.goal : value >= this.goal;
};

// For number trackers, "done" days follow from the recorded values
habitSchema.methods.deriveCompletions = function() {
  if (this.kind === 'check') return;
  if (!this.hasTarget()) { this.completions = []; return; }
  const days = [];
  for (const [date, value] of this.values) if (this.meetsGoal(value)) days.push(date);
  this.completions = days;
};

/**
 * Record (or clear, with null) the value for a day. Scale values are whole
 * numbers 1-5. Returns an error message, or null when it worked.
 */
habitSchema.methods.setValue = function(dateStr, value, today) {
  if (this.kind === 'check') return 'This tracker is a yes/no habit; use toggle';
  if (value === null || value === undefined || value === '') {
    this.values.delete(dateStr);
  } else {
    const n = Number(value);
    if (!Number.isFinite(n)) return 'Value must be a number';
    if (this.kind === 'scale' && !(Number.isInteger(n) && n >= 1 && n <= 5)) return 'Rating must be a whole number from 1 to 5';
    if (Math.abs(n) > 1e7) return 'Value is too large';
    this.values.set(dateStr, Math.round(n * 100) / 100);
  }
  this.recompute(today);
  return null;
};

/**
 * Older habits only stored a streak and a last-completed date. Rebuild the
 * history they imply (streak consecutive days ending on lastCompletedDate).
 */
habitSchema.methods.migrateLegacy = function() {
  if (this.kind !== 'check') return false;
  if (this.completions.length > 0 || !this.lastCompletedDate) return false;
  const last = new Date(this.lastCompletedDate).toISOString().slice(0, 10);
  const n = Math.max(1, this.streak || 1);
  const days = [];
  for (let i = n - 1; i >= 0; i--) days.push(addDays(last, -i));
  this.completions = days;
  return true;
};

/**
 * Recalculate streaks from the completion history.
 * - Daily habits (target 7): streak = consecutive days, alive if the last
 *   completion was today or yesterday.
 * - Weekly-target habits: streak = consecutive weeks that met the target;
 *   the current week counts once the target is reached and never breaks it.
 */
habitSchema.methods.recompute = function(today) {
  this.deriveCompletions();
  const days = [...new Set(this.completions)].filter(d => DATE_RE.test(d)).sort();
  this.completions = days;
  this.lastCompletedDate = days.length ? new Date(days[days.length - 1] + 'T12:00:00Z') : null;

  if (days.length === 0) {
    this.streak = 0;
    this.longestStreak = 0;
    return;
  }

  if (this.targetPerWeek >= 7) {
    let longest = 1, run = 1;
    for (let i = 1; i < days.length; i++) {
      run = addDays(days[i - 1], 1) === days[i] ? run + 1 : 1;
      longest = Math.max(longest, run);
    }
    const last = days[days.length - 1];
    const alive = last === today || last === addDays(today, -1);
    this.streak = alive ? run : 0;
    this.longestStreak = longest;
    return;
  }

  // Weekly target mode
  const perWeek = {};
  days.forEach(d => { const w = weekStart(d); perWeek[w] = (perWeek[w] || 0) + 1; });
  const thisWeek = weekStart(today);
  const met = w => (perWeek[w] || 0) >= this.targetPerWeek;

  let streak = met(thisWeek) ? 1 : 0;
  let w = addDays(thisWeek, -7);
  while (met(w)) { streak++; w = addDays(w, -7); }

  const weeks = Object.keys(perWeek).sort();
  let longest = 0, run = 0, prev = null;
  weeks.forEach(wk => {
    if (met(wk)) {
      run = prev && addDays(prev, 7) === wk ? run + 1 : 1;
      longest = Math.max(longest, run);
      prev = wk;
    } else {
      run = 0; prev = null;
    }
  });

  this.streak = streak;
  this.longestStreak = Math.max(longest, streak);
};

habitSchema.methods.toggleDate = function(dateStr, today) {
  const idx = this.completions.indexOf(dateStr);
  let done;
  if (idx >= 0) {
    this.completions.splice(idx, 1);
    done = false;
  } else {
    this.completions.push(dateStr);
    done = true;
  }
  this.recompute(today);
  return done;
};

module.exports = mongoose.model('Habit', habitSchema);
module.exports.addDays = addDays;
module.exports.weekStart = weekStart;
