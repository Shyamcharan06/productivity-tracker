# Productivity Tracker

A full-stack productivity management app that combines a daily plan-vs-actual log, task tracking, habit building and focus sessions into one platform — with custom-built scoring algorithms to measure real productivity and focus over time.

🔗 **Live Demo:** [shyam-productivity-tracker.netlify.app](https://shyam-productivity-tracker.netlify.app/) *(hosted on free tier — first load may take ~30s to wake the server)*

---

## Features

- **Today**: one page for the day
  - **Daily log**: plan the day, then mark each item done, partly done or not done. "Actually did" fills itself in from completed tasks, habit check-ins and focus time; add anything unplanned and a short reflection
  - **Follow-through score**: the share of your plan you kept (partly done counts as half), with a 14-day history strip. Step back through past days, or plan tomorrow
  - Plan items can be linked to tasks: ticking one completes the task, and completing the task ticks the plan item
  - Tasks due today that aren't in the plan, habit check-ins, and the focus and productivity scores. Click a score to see how it was calculated
- **Task Management**
  - List view grouped into Overdue / Today / Upcoming, or a **Kanban board** with drag-and-drop between To do, In progress and Done
  - Subtasks with progress bars, tags, time estimates, optional due times, and **recurring tasks** (daily / weekly / monthly) that schedule their next occurrence when completed
  - Search, tag and priority filters; quick-add syntax such as `Revise notes #exam !high`
  - Delete with undo
- **Habit Tracking**: full completion history per habit
  - Check in or undo, and backfill any of the last 7 days
  - Daily habits or weekly targets (e.g. 3× per week, with streaks counted in weeks)
  - Per-habit colour, 17-week heatmap, 30-day completion rate, streak milestones
- **Focus Timer (Pomodoro)**
  - Link a session to a task with ▶, which builds "time spent per task" against your estimate
  - Real pause/resume, stop-and-save, presets, short/long breaks, and a progress ring
  - Timestamp-based, so it stays accurate in background tabs; countdown shown in the tab title
  - Browser notification and optional sound when a session ends
- **Insights** (weekly review): week-over-week comparison of focus time, tasks, habit consistency and plan follow-through; focus by day and by hour of day; where your time went per task; top distraction reasons; auto-generated plain-English insights; one-click copyable summary
- **Distraction Tracking**: automatic tab-switch detection during focus sessions, plus manual logging
- **Notes**: Markdown notes with checklists you can tick in place, pinning, editing (write/preview), and search with highlighting
- **Quality of life**
  - Keyboard shortcuts (press `?`): `1`–`6` switch pages, `N` new task, `/` search, `Space` start/pause timer, `B` board view, `T` theme
  - Toast notifications, loading states (including a notice while the free-tier server wakes up), and helpful empty states
  - Responsive layout with a bottom tab bar on mobile
  - Installable as an app (PWA) with an offline-capable shell
- **Authentication**: JWT-based login/signup with hashed passwords
- **Dark/Light Theme**: toggle with persistent preference

---

## Tech Stack

**Backend**
- Node.js + Express.js
- MongoDB with Mongoose ODM
- JWT authentication + bcrypt password hashing

**Frontend**
- Vanilla JavaScript (no framework)
- HTML5 / CSS3

**Deployment**
- Backend: [Render](https://render.com)
- Frontend: [Netlify](https://netlify.com)
- Database: [MongoDB Atlas](https://www.mongodb.com/cloud/atlas)

Both Netlify (serving `productivity-saas/client/`) and Render (running `productivity-saas/server/`) redeploy automatically on every push to `main`.

---

## Scoring System

The app calculates two core metrics using normalized, weighted formulas:

**Productivity Score**
```
productivityScore = (0.4 × taskScore + 0.3 × focusTimeScore + 0.2 × habitScore + 0.1 × distractionScore) × 100
```

**Focus Score** (today)
```
focusScore = 50 + min(30, focusMinutes / 120 × 30) + 10 × finishedSessions / sessions
             − 2 × distractions − 5 × interruptedSessions − 3 × sessionsUnder5Min
```

**Follow-through** (per day)
```
followThrough = (done + 0.5 × partlyDone) / plannedItems × 100
```

All scores are clamped to 0–100 and computed in the user's own timezone. Each score card shows its breakdown.

---

## Project Structure

```
productivity-saas/
├── server/
│   ├── models/        # Mongoose schemas (User, Task, Habit, FocusSession, Distraction, DailyLog, Note)
│   ├── routes/         # Express route handlers
│   ├── middleware/     # JWT auth middleware
│   ├── utils/          # Timezone helpers (the client sends its local date)
│   ├── server.js
│   └── .env
└── client/
    ├── index.html       # App shell, base styles, auth, distractions
    ├── js/              # Feature modules: core, today, tasks, habits, focus, home, review, notes
    ├── css/features.css # Styles for the feature modules and mobile layout
    ├── icons/           # App icons
    ├── manifest.webmanifest
    └── sw.js            # Service worker (installable PWA)
```

---

## Running Locally

**Backend**
```bash
cd productivity-saas/server
npm install
npm run dev
```

Create a `.env` file in `server/`:
```
MONGODB_URI=mongodb://localhost:27017/productivity-tracker
JWT_SECRET=your_secret_key
PORT=5000
```

**Frontend**
```bash
cd productivity-saas/client
python -m http.server 5500
```

Open `http://localhost:5500` in your browser.

---

## Author

**Shyamcharan Bharathi**
