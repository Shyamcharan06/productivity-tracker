# Productivity Tracker

A full-stack personal tracker for both productivity and everyday life. It combines a daily plan-vs-actual log, tasks, focus sessions and life tracking (habits, sleep, mood, money, anything you can count or rate) in one place. Custom scoring shows how productive and focused you are and how well you follow through on your plans, and Insights finds links between the parts of your life you track.

🔗 **Live Demo:** [shyam-productivity-tracker.netlify.app](https://shyam-productivity-tracker.netlify.app/) *(hosted on free tier — first load may take ~30s to wake the server)*

---

## Features

- **Today**: one page for the day
  - **Daily log**: plan the day, then mark each item done, partly done or not done. "Actually did" fills itself in from completed tasks, habit check-ins, tracked numbers and ratings, and focus time. You can add anything unplanned and a short reflection
  - **Follow-through score**: the share of your plan you kept (partly done counts as half), with a 14-day history strip. Step back through past days, or plan tomorrow
  - Plan items can be linked to tasks: ticking one completes the task, and completing the task ticks the plan item
  - **Track today**: tick habits, type today's numbers (sleep, water, spending) and tap a 1–5 rating (mood), all without leaving the page
  - Tasks due today that aren't in the plan, and the focus and productivity scores. Click a score to see how it was calculated
- **Task Management**
  - List view grouped into Overdue / Today / Upcoming, or a **Kanban board** with drag-and-drop between To do, In progress and Done
  - Subtasks with progress bars, tags, time estimates, optional due times, and **recurring tasks** (daily / weekly / monthly) that schedule their next occurrence when completed
  - Search, tag and priority filters; quick-add syntax such as `Revise notes #exam !high`
  - Delete with undo
- **Track (life tracking)**: one place for anything in your life you want to keep an eye on
  - Three kinds of tracker:
    - **Yes/no habits**: Exercise, Meditate
    - **Numbers** with an optional daily goal, either "at least" or "at most": Sleep ≥ 7 h, Water ≥ 8 glasses, Spending ≤ ₹500, Screen time ≤ 3 h. A number without a goal is simply recorded, like weight
    - **1–5 ratings**: Mood, Energy
  - Each tracker belongs to a part of life (Health, Mind, Study & work, Money, People, Other), and one-click suggestions cover the common ones
  - Full history: backfill or fix any of the last 7 days, and see a 30-day chart with the goal line
  - Anything with a target gets streaks, daily or weekly (e.g. 3× per week, with streaks counted in weeks), a 30-day hit rate and streak milestones. Yes/no habits also get a 17-week heatmap
- **Focus Timer (Pomodoro)**
  - Link a session to a task with ▶, which builds "time spent per task" against your estimate
  - Real pause/resume, stop-and-save, presets, short/long breaks, and a progress ring
  - Timestamp-based, so it stays accurate in background tabs; countdown shown in the tab title
  - Browser notification and optional sound when a session ends
- **Insights** (weekly review)
  - Week-over-week comparison of focus time, tasks, goals hit and plan follow-through
  - Focus by day and by hour of day, where your time went per task, and top distraction reasons
  - Each tracker's week: hit rate, or average and total
  - Plain-English insights, including **links across your life**: e.g. "On days you hit your Sleep goal, you kept 82% of your plan, against 55% on other days"
  - One-click copyable summary
- **Distraction Tracking**: automatic tab-switch detection during focus sessions, plus manual logging
- **Notes**: Markdown notes with checklists you can tick in place, pinning, editing (write/preview), and search with highlighting
- **Quality of life**
  - Keyboard shortcuts (press `?`): `1`–`6` switch pages (Today, Tasks, Track, Focus, Notes, Insights), `N` new task, `/` search, `Space` start/pause timer, `B` board view, `T` theme
  - Consistent, minimal interface: one set of line icons (no emoji), the Inter typeface, and matching light and dark themes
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

Only trackers with a target count towards `habitScore`: yes/no habits, and numbers that have a goal. Ratings and goal-free numbers are measurements, so they don't count.

**Life links** (Insights): over the last 30 finished days, each tracker splits days into "high" days (habit done, goal met, or value at or above the median) and the rest. It then compares average follow-through and focus minutes between the two groups. A link is reported when both groups have at least 3 days and differ clearly (by 15 or more points of follow-through, or 20 or more focus minutes).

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
    ├── js/              # Feature modules: icons, core, today, tasks, habits, focus, home, review, notes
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
