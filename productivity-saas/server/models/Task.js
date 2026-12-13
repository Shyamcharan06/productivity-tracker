const mongoose = require('mongoose');

const subtaskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  done: { type: Boolean, default: false }
});

const taskSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    default: '',
    maxlength: 5000
  },
  status: {
    type: String,
    enum: ['todo', 'in_progress', 'completed'],
    default: 'todo'
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high'],
    default: 'medium'
  },
  dueDate: {
    type: Date,
    required: true
  },
  tags: {
    type: [String],
    default: [],
    // Normalised to lowercase letters, digits, '-' and '_' (no spaces or quotes)
    set: tags => [...new Set((tags || [])
      .map(t => String(t).trim().toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30))
      .filter(Boolean))].slice(0, 10)
  },
  subtasks: {
    type: [subtaskSchema],
    default: []
  },
  // Planned effort, compared against time logged in focus sessions
  estimatedMinutes: {
    type: Number,
    min: 0,
    max: 10000,
    default: null
  },
  recurrence: {
    type: String,
    enum: ['none', 'daily', 'weekly', 'monthly'],
    default: 'none'
  },
  completedAt: {
    type: Date
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

taskSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  if (this.status === 'completed' && !this.completedAt) {
    this.completedAt = Date.now();
  }
  if (this.status !== 'completed') {
    this.completedAt = null;
  }
  next();
});

// Next occurrence of a recurring task: same fields, fresh subtasks, next due date
taskSchema.methods.nextOccurrence = function() {
  if (!this.recurrence || this.recurrence === 'none') return null;
  const due = new Date(this.dueDate);
  if (this.recurrence === 'daily') due.setDate(due.getDate() + 1);
  if (this.recurrence === 'weekly') due.setDate(due.getDate() + 7);
  if (this.recurrence === 'monthly') due.setMonth(due.getMonth() + 1);

  const Task = this.constructor;
  return new Task({
    user: this.user,
    title: this.title,
    description: this.description,
    priority: this.priority,
    dueDate: due,
    tags: this.tags,
    estimatedMinutes: this.estimatedMinutes,
    recurrence: this.recurrence,
    subtasks: this.subtasks.map(s => ({ title: s.title, done: false }))
  });
};

taskSchema.index({ user: 1, createdAt: -1 });
taskSchema.index({ user: 1, status: 1 });

module.exports = mongoose.model('Task', taskSchema);
