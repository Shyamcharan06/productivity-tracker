/* =========================================================================
   focus.js: Pomodoro timer.
   - Timestamp-based, so it stays accurate when the tab is in the background
     (browsers throttle setInterval in hidden tabs).
   - Real pause/resume; Stop ends a session early and offers to save it.
   - Sessions can be linked to a task, which builds "time spent per task".
   - Short / long breaks after each session, plus a browser notification.
   ========================================================================= */

let timerMode = 'focus';           // 'focus' | 'break'
let timerEndAt = null;             // ms timestamp while running
let timerPlannedSeconds = 25 * 60;
let timerPaused = false;
let focusTaskId = null;

function focusTask() {
    return focusTaskId ? tasks.find(t => t._id === focusTaskId) : null;
}

function todaysSessions() {
    const today = todayStr();
    return focusSessions.filter(s => getLocalDateStr(new Date(s.startedAt)) === today);
}

// ---------- Task picker ----------

function refreshFocusTaskOptions() {
    const select = document.getElementById('focusTaskSelect');
    if (!select) return;
    const active = sortTasks(tasks.filter(t => t.status !== 'completed'));
    if (focusTaskId && !active.some(t => t._id === focusTaskId)) focusTaskId = null;
    select.innerHTML = `<option value="">No specific task</option>` + active.map(t =>
        `<option value="${t._id}" ${t._id === focusTaskId ? 'selected' : ''}>${esc(t.title)}${t.focusMinutes ? ` (${formatMinutes(t.focusMinutes)} so far)` : ''}</option>`
    ).join('');
    select.disabled = !!pomodoroInterval || timerPaused;
    updateFocusTaskLabel();
}

function selectFocusTask(id) {
    focusTaskId = id || null;
    updateFocusTaskLabel();
}

function updateFocusTaskLabel() {
    const t = focusTask();
    const label = t ? `Working on: ${t.title}` : '';
    const home = document.getElementById('homeFocusTask');
    if (home) home.textContent = label;
    const circleLabel = document.getElementById('pomodoroTaskLabel');
    if (circleLabel) circleLabel.textContent = t ? t.title : '';
}

function startFocusOnTask(id) {
    if (pomodoroInterval || timerPaused) {
        toast('A session is already running. Stop it first to switch tasks.', 'error');
        navigateTo('pomodoro');
        return;
    }
    focusTaskId = id;
    navigateTo('pomodoro');
    const task = focusTask();
    if (task && task.status === 'todo') {
        updateTask(id, { status: 'in_progress' }).catch(() => {});
    }
    startPomodoro();
}

function setPomodoroPreset(min) {
    if (pomodoroInterval || timerPaused) return;
    document.getElementById('pomodoroMinutes').value = min;
    resetPomodoro();
}

// ---------- Timer engine ----------

function startTimer(seconds, mode) {
    timerMode = mode;
    timerPlannedSeconds = seconds;
    pomodoroSeconds = seconds;
    sessionElapsedSeconds = 0;
    timerPaused = false;
    timerEndAt = Date.now() + seconds * 1000;
    runTicker();
}

function runTicker() {
    if (pomodoroInterval) clearInterval(pomodoroInterval);
    pomodoroInterval = setInterval(tick, 250);
    tick();
    syncTimerUI();
}

function tick() {
    const remaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
    pomodoroSeconds = remaining;
    sessionElapsedSeconds = timerPlannedSeconds - remaining;
    updatePomodoroDisplay();
    if (remaining <= 0) finishTimer();
}

function finishTimer() {
    clearInterval(pomodoroInterval);
    pomodoroInterval = null;
    timerEndAt = null;
    playAlarm();

    if (timerMode === 'focus') {
        const task = focusTask();
        savePomodoroSession(false);
        notify('Focus session complete 🎉', task ? `Nice work on “${task.title}”. Time for a break.` : 'Time for a break.');
        showCompletionModal();
        resetPomodoro();
        return;
    } else {
        notify('Break over', 'Ready for another focus session?');
        toast('Break over: ready when you are ▶', 'info');
        timerMode = 'focus';
        resetPomodoro();
    }
    syncTimerUI();
}

// Start / Resume
async function startPomodoro() {
    if (timerPaused) {
        timerPaused = false;
        timerEndAt = Date.now() + pomodoroSeconds * 1000;
        runTicker();
        return;
    }
    if (pomodoroInterval) return;

    ensureNotificationPermission();
    const minutes = Math.min(180, Math.max(1, parseInt(document.getElementById('pomodoroMinutes').value) || 25));
    document.getElementById('pomodoroMinutes').value = minutes;

    focusTaskId = document.getElementById('focusTaskSelect')?.value || focusTaskId || null;
    currentSessionId = null;
    currentSessionDistractions = [];
    updateDistractionCount();
    renderDistractionList();
    sessionStartTime = new Date();
    startTimer(minutes * 60, 'focus');
}

function pausePomodoro() {
    if (!pomodoroInterval) return;
    clearInterval(pomodoroInterval);
    pomodoroInterval = null;
    timerPaused = true;
    tick();
    syncTimerUI();
}

function togglePomodoro() {
    if (pomodoroInterval) pausePomodoro();
    else startPomodoro();
}

// End a focus session early
function stopPomodoro() {
    if (!pomodoroInterval && !timerPaused) return;
    if (timerMode === 'break') { resetPomodoro(); return; }

    clearInterval(pomodoroInterval);
    pomodoroInterval = null;
    const elapsed = sessionElapsedSeconds;
    if (elapsed >= 60 && confirm(`Save this ${Math.floor(elapsed / 60)}-minute session? It will be marked as interrupted.`)) {
        savePomodoroSession(true);
    }
    resetPomodoro();
}

function resetPomodoro() {
    if (pomodoroInterval) clearInterval(pomodoroInterval);
    pomodoroInterval = null;
    timerPaused = false;
    timerEndAt = null;
    timerMode = 'focus';
    const minutes = parseInt(document.getElementById('pomodoroMinutes').value) || 25;
    timerPlannedSeconds = minutes * 60;
    pomodoroSeconds = timerPlannedSeconds;
    sessionElapsedSeconds = 0;
    currentSessionDistractions = [];
    updateDistractionCount();
    renderDistractionList();
    updatePomodoroDisplay();
    syncTimerUI();
}

function startBreak(minutes) {
    closeCompletionModal();
    startTimer(minutes * 60, 'break');
}

// ---------- UI ----------

function syncTimerUI() {
    const running = !!pomodoroInterval;
    const active = running || timerPaused;
    const main = document.getElementById('pomoMainBtn');
    if (main) main.textContent = running ? 'Pause' : timerPaused ? 'Resume' : 'Start';
    document.getElementById('pomoStopBtn')?.toggleAttribute('disabled', !active);

    const circle = document.getElementById('pomodoroCircle');
    if (circle) {
        circle.classList.toggle('active', running);
        circle.classList.toggle('paused', timerPaused);
        circle.classList.toggle('break', timerMode === 'break');
    }
    const label = document.getElementById('pomodoroModeLabel');
    if (label) label.textContent = timerMode === 'break' ? 'Break' : timerPaused ? 'Paused' : 'Focus Session';

    document.getElementById('pomodoroMinutes')?.toggleAttribute('disabled', active);
    document.querySelectorAll('.preset-chip').forEach(b => b.toggleAttribute('disabled', active));
    const select = document.getElementById('focusTaskSelect');
    if (select) select.disabled = active;

    const homeBtn = document.getElementById('homeTimerBtn');
    if (homeBtn) homeBtn.textContent = running ? 'Open timer' : timerPaused ? 'Resume session' : 'Start Focus Session';

    updateMonitorStatus();
    updateFocusTaskLabel();
}

function updatePomodoroDisplay() {
    const mins = Math.floor(pomodoroSeconds / 60);
    const secs = pomodoroSeconds % 60;
    const display = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    document.getElementById('pomodoroDisplay').textContent = display;
    document.getElementById('homeTimerDisplay').textContent = display;

    const progress = timerPlannedSeconds ? (timerPlannedSeconds - pomodoroSeconds) / timerPlannedSeconds : 0;
    document.getElementById('pomodoroCircle')?.style.setProperty('--progress', (progress * 100).toFixed(2));

    const active = pomodoroInterval || timerPaused;
    document.title = active ? `${display} · ${timerMode === 'break' ? 'Break' : 'Focus'}` : 'Productivity Tracker';
}

function playAlarm() {
    if (!document.getElementById('soundToggle')?.checked) return;
    const alarm = document.getElementById('pomodoroAlarm');
    if (alarm) {
        alarm.currentTime = 0;
        alarm.play().catch(err => console.log('Autoplay blocked:', err));
    }
}

function showCompletionModal() {
    const messages = [
        'Great work! Take a well-deserved break.',
        "Session complete! You're on fire today! 🔥",
        'Awesome focus! Keep up the momentum.',
        'Well done! Time to recharge.',
        "Session crushed! You're making progress."
    ];
    const done = todaysSessions().length + 1;
    const longBreak = done % 4 === 0;
    const task = focusTask();

    closeCompletionModal();
    document.body.insertAdjacentHTML('beforeend', `
        <div class="completion-overlay" onclick="closeCompletionModal()"></div>
        <div class="completion-modal" role="dialog" aria-modal="true">
            <h2>Session Complete!</h2>
            <p>${messages[Math.floor(Math.random() * messages.length)]}</p>
            <p class="completion-sub">That's session #${done} today.${longBreak ? ' You\'ve earned a longer break.' : ''}</p>
            <div class="completion-actions">
                <button class="btn" onclick="startBreak(${longBreak ? 15 : 5})">Start ${longBreak ? 15 : 5}-min break</button>
                ${task ? `<button class="btn btn-secondary" onclick="closeCompletionModal(); toggleTask('${task._id}')">Mark task done</button>` : ''}
                <button class="btn btn-secondary" onclick="closeCompletionModal()">Skip</button>
            </div>
        </div>`);
}

function closeCompletionModal() {
    document.querySelector('.completion-overlay')?.remove();
    document.querySelector('.completion-modal')?.remove();
}

// ---------- Persistence ----------

async function savePomodoroSession(interrupted) {
    // Snapshot state now: the timer may be reset while this request is in flight
    const sessionDistractions = currentSessionDistractions;
    const taskId = focusTaskId;
    try {
        const sessionData = await apiCall('/focus', {
            method: 'POST',
            body: JSON.stringify({
                startedAt: sessionStartTime,
                completedAt: new Date(),
                duration: sessionElapsedSeconds,
                plannedDuration: timerPlannedSeconds,
                interrupted,
                distractions: sessionDistractions.length,
                task: taskId
            })
        });

        currentSessionId = sessionData.session._id;
        await Promise.all(sessionDistractions.map(d => apiCall(`/distractions/${d._id}`, {
            method: 'PATCH',
            body: JSON.stringify({ sessionId: currentSessionId })
        })));

        focusSessions.unshift(sessionData.session);
        updateFocusMinutes();
        renderCompletedSessions();
        if (taskId) reloadTasks().catch(() => {});
        if (currentPage() === 'home') renderHome();
    } catch (err) {
        toast('Failed to save session: ' + err.message, 'error');
    }
}

function renderCompletedSessions() {
    const list = document.getElementById('completedSessionsList');
    if (!list) return;
    const todayList = todaysSessions();

    if (!todayList.length) {
        list.innerHTML = '<div class="empty-state">No sessions yet today. Your first one is the hardest. ▶</div>';
        return;
    }

    list.innerHTML = todayList.map(session => {
        const duration = Math.floor(session.duration / 60);
        const distractionCount = session.distractions || 0;
        const focusScorePercent = Math.round(Math.max(0, 1 - distractionCount * 0.2) * 100);
        const time = new Date(session.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const task = session.task ? tasks.find(t => t._id === session.task) : null;

        return `
            <div class="session-item">
                <div class="session-duration">${duration} min</div>
                <div class="session-details">
                    <span>${time}</span>
                    ${task ? `<span class="session-task">📌 ${esc(task.title)}</span>` : ''}
                    <span>${session.interrupted ? '⚠️ Interrupted' : '✅ Completed'}</span>
                    <span>🎯 ${distractionCount} distractions</span>
                    <span class="session-score">Score: ${focusScorePercent}%</span>
                </div>
            </div>`;
    }).join('');
}

window.addEventListener('beforeunload', e => {
    if (pomodoroInterval && timerMode === 'focus') {
        e.preventDefault();
        e.returnValue = '';
    }
});
