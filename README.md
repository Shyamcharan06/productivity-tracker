# Productivity Tracker

A full-stack productivity management app that combines task tracking, habit building, focus sessions, and analytics into one platform — with custom-built scoring algorithms to measure real productivity and focus over time.

🔗 **Live Demo:** [shyam-productivity-tracker.netlify.app](https://shyam-productivity-tracker.netlify.app/) *(hosted on free tier — first load may take ~30s to wake the server)*

---

## Features

- **Dashboard**: a greeting with what's left today, today's tasks and habits at a glance, and the two headline scores. Click a score to see exactly how it was calculated and where the most points are available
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
- **Weekly Review**: week-over-week comparison of focus time, tasks, habits and distractions; focus by day and by hour of day; where your time went per task; top distraction reasons; auto-generated plain-English insights; one-click copyable summary
- **Distraction Tracking**: automatic tab-switch detection during focus sessions, plus manual logging
- **Analytics Dashboard**: daily, weekly and monthly views with Chart.js trend graphs and a GitHub-style consistency heatmap
- **Notes**: Markdown notes with checklists you can tick in place, pinning, editing (write/preview), and search with highlighting
- **Calendar View**: tasks, habit check-ins and focus time by date
- **Quality of life**
  - Keyboard shortcuts (press `?`): `1`–`8` switch pages, `N` new task, `/` search, `Space` start/pause timer, `B` board view, `T` theme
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
- Chart.js for data visualization

**Deployment**
- Backend: [Render](https://render.com)
- Frontend: [Netlify](https://netlify.com)
- Database: [MongoDB Atlas](https://www.mongodb.com/cloud/atlas)

---

## Scoring System

The app calculates two core metrics using normalized, weighted formulas:

**Productivity Score**
```
productivityScore = (0.4 × taskScore + 0.3 × focusTimeScore + 0.2 × habitScore + 0.1 × distractionScore) × 100
```

**Focus Score**
```
focusScore = (0.6 × avgDistractionScore + 0.4 × sessionCompletionRate) × 100
```

Both scores are clamped between 0–100, with proper handling for new users (no data = 0%, not a misleading default value), division-by-zero cases, and NaN propagation.

---

## Project Structure

```
productivity-saas/
├── server/
│   ├── models/        # Mongoose schemas (User, Task, Habit, FocusSession, Distraction, DailyStats, Note)
│   ├── routes/         # Express route handlers
│   ├── middleware/     # JWT auth middleware
│   ├── utils/          # Timezone helpers (the client sends its local date)
│   ├── server.js
│   └── .env
└── client/
    ├── index.html       # App shell, base styles, auth, analytics & calendar
    ├── js/              # Feature modules: core, tasks, habits, focus, home, review, notes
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

---

## AWS Deployment

The app also runs fully on AWS (region ap-south-1), defined as code in `productivity-saas/deploy/`.

```
Browser -> Elastic IP :80 -> EC2 t3.micro (nginx -> Node/Express on :3000) -> MongoDB Atlas
                                   |
                         SSM Parameter Store (secrets) via IAM role
```

What was built and why:

- **CloudFormation** (`deploy/cloudformation-ec2.yaml`): one template creates and updates everything, so the setup is repeatable and changes can be previewed.
- **VPC, subnet, internet gateway, route table**: a dedicated network, since the account had no default VPC.
- **EC2 t3.micro (Amazon Linux 2023)**: the API is a long-running Express server with a persistent database connection, which suits a server better than Lambda. cloud-init installs Node 20, nginx and the app on first boot.
- **nginx**: serves the static client and proxies `/api` to Node on a private port, so the site and API share one origin (no CORS).
- **Elastic IP**: a fixed address, needed because MongoDB Atlas only accepts allowlisted IPs.
- **Security group**: only TCP 80 is open and there is no SSH; admin access is through Session Manager.
- **SSM Parameter Store + IAM role**: the MongoDB URI and JWT secret are encrypted SecureStrings; the instance role can read only those two parameters, so no secrets live in the repo or on disk in plain text.
- **IMDSv2 required** and **systemd** with `Restart=always` for hardening and self-restart.
- **Monitoring**: CloudWatch alarms (auto-recover on host failure, reboot on OS failure, high CPU), an SNS email topic and a CloudWatch dashboard.

Full explanation, design decisions, redeploy steps, security notes and future work: [`productivity-saas/deploy/AWS_DEPLOYMENT.md`](productivity-saas/deploy/AWS_DEPLOYMENT.md). A high level slide deck is in `productivity-saas/deploy/productivity-tracker-aws.pptx`.

Files in `deploy/`: `cloudformation-ec2.yaml` (deployed stack), `cloudformation.yaml` (S3 + CloudFront variant for HTTPS once the account is verified), `deploy.sh` (CLI deploy for that variant).
