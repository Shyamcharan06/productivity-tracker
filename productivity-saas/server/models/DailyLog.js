const mongoose = require('mongoose');

// One entry per user per local day: what they planned, how each planned
// item went, what they did that was not planned, and a short reflection.
const planItemSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 200 },
  status: { type: String, enum: ['open', 'done', 'partial', 'skipped'], default: 'open' },
  task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null }
});

const dailyLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  plan: { type: [planItemSchema], validate: v => v.length <= 30 },
  extra: { type: [{ text: { type: String, required: true, trim: true, maxlength: 200 } }], validate: v => v.length <= 30 },
  reflection: { type: String, default: '', maxlength: 2000 },
  updatedAt: { type: Date, default: Date.now }
});

dailyLogSchema.index({ user: 1, date: -1 }, { unique: true });

// Share of the plan that was kept: done = 1, partial = ½. Null if no plan.
dailyLogSchema.statics.followThrough = function(log) {
  const plan = (log && log.plan) || [];
  if (!plan.length) return null;
  const pts = plan.reduce((s, i) => s + (i.status === 'done' ? 1 : i.status === 'partial' ? 0.5 : 0), 0);
  return Math.round((pts / plan.length) * 100);
};

module.exports = mongoose.model('DailyLog', dailyLogSchema);
