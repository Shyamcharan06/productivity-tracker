const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const noteRoutes = require('./routes/notes');

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/focus', require('./routes/focus'));
app.use('/api/habits', require('./routes/habits'));
app.use('/api/notes', noteRoutes);
app.use('/api/distractions', require('./routes/distractions'));
app.use('/api/analytics', require('./routes/review'));
app.use('/api/analytics', require('./routes/analytics'));


// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Productivity Tracker API is running' });
});

// Error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong' });
});

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/productivity-tracker';

// Mongoose does not retry a failed *initial* connection, so a database that
// is briefly unreachable at startup (cold start, IP allowlist change, Atlas
// maintenance) would leave the server running but unable to query until it
// is restarted. Keep retrying with backoff instead.
async function connectWithRetry(attempt = 1) {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('✅ MongoDB connected successfully');
    console.log('📊 Database:', mongoose.connection.name);
  } catch (err) {
    const delay = Math.min(60000, 2000 * 2 ** (attempt - 1));
    console.error(`❌ MongoDB connection error (attempt ${attempt}): ${err.message}. Retrying in ${delay / 1000}s`);
    setTimeout(() => connectWithRetry(attempt + 1), delay);
  }
}

connectWithRetry();

// Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 API available at http://localhost:${PORT}/api`);
});

module.exports = app;