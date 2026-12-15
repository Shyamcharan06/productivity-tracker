/* =========================================================================
   review.js: the Insights page (weekly review). Summarises one week, compares it with
   the week before, and turns the numbers into plain-English insights.
   ========================================================================= */

let reviewWeekStart = null;
let lastReview = null;

function changeReviewWeek(delta) {
    const next = addDaysStr(reviewWeekStart || weekStartStr(), delta * 7);
    if (next > weekStartStr()) return;
    reviewWeekStart = next;
    loadReview();
}

function deltaHtml(change, { lowerIsBetter = false } = {}) {
    if (change === null || change === undefined) return '<span class="delta">new</span>';
    if (change === 0) return '<span class="delta">no change</span>';
    const good = lowerIsBetter ? change < 0 : change > 0;
    return `<span class="delta ${good ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${Math.abs(change)}%</span>`;
}

async function loadReview() {
    reviewWeekStart = reviewWeekStart || weekStartStr();
    const body = document.getElementById('reviewBody');
    const isCurrent = reviewWeekStart === weekStartStr();
    document.getElementById('reviewNextBtn')?.toggleAttribute('disabled', isCurrent);

    const start = new Date(reviewWeekStart + 'T12:00:00');
    const end = new Date(addDaysStr(reviewWeekStart, 6) + 'T12:00:00');
    const fmt = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    document.getElementById('reviewRange').textContent = `${isCurrent ? 'This week' : 'Week of'} · ${fmt(start)} – ${fmt(end)}`;

    body.innerHTML = `<div class="card">${skeleton(6)}</div>`;
    try {
        lastReview = await apiCall(`/analytics/review?start=${reviewWeekStart}`);
        renderReview(lastReview, isCurrent);
    } catch (err) {
        body.innerHTML = `<div class="card empty-state">Couldn't load the review: ${esc(err.message)}</div>`;
    }
}

function renderReview(r, isCurrent) {
    const body = document.getElementById('reviewBody');
    const maxDay = Math.max(30, ...r.days.map(d => d.focusMinutes));
    const maxHour = Math.max(1, ...r.focusByHour);
    const today = todayStr();

    const stat = (label, value, delta, extra = '') => `
        <div class="card stat-card review-stat">
            <div class="stat-value">${value}</div>
            <div class="stat-label">${label}</div>
            ${delta}${extra}
        </div>`;

    const maxTask = Math.max(1, ...r.topTasks.map(t => Math.max(t.minutes, t.estimatedMinutes || 0)));

    body.innerHTML = `
        <div class="grid-4 mb-30">
            ${stat('Focus time', formatMinutes(r.totals.focusMinutes), deltaHtml(r.change.focusMinutes))}
            ${stat('Tasks completed', r.totals.tasksCompleted, deltaHtml(r.change.tasksCompleted))}
            ${stat('Goals hit', r.totals.habitRate === null ? '—' : r.totals.habitRate + '%', '<span class="delta">habits &amp; trackers vs. targets</span>')}
            ${stat('Plan kept', r.totals.followThrough === null ? '—' : r.totals.followThrough + '%',
                `<span class="delta">${r.totals.plannedDays ? `over ${r.totals.plannedDays} planned day${r.totals.plannedDays > 1 ? 's' : ''}` : 'plan your days on Today'}</span>`)}
        </div>

        <div class="card mb-30">
            <div class="review-card-head">
                <h2 class="section-title">Insights</h2>
                <button class="btn btn-secondary btn-small" onclick="copyReviewSummary()">${icon('clipboard')}Copy summary</button>
            </div>
            <div class="insight-list">
                ${r.insights.map(i => `<div class="insight-line"><span class="insight-icon">${icon(i.icon) || icon('lightbulb')}</span><p>${esc(i.text)}</p></div>`).join('')}
            </div>
        </div>

        <div class="grid-2 mb-30">
            <div class="card">
                <h2 class="section-title">Focus by day</h2>
                <div class="day-bars">
                    ${r.days.map(d => {
                        const dt = new Date(d.date + 'T12:00:00');
                        const future = d.date > today;
                        return `
                        <div class="day-bar ${d.date === today ? 'today' : ''} ${future ? 'future' : ''}" title="${dt.toDateString()}: ${d.focusMinutes} min, ${d.sessions} sessions, ${d.tasksCompleted} tasks, ${d.habitsCompleted} habits">
                            <div class="day-bar-value">${d.focusMinutes ? formatMinutes(d.focusMinutes) : ''}</div>
                            <div class="day-bar-track"><span style="height:${d.focusMinutes / maxDay * 100}%"></span></div>
                            <div class="day-bar-label">${dt.toLocaleDateString(undefined, { weekday: 'short' })}</div>
                            <div class="day-bar-sub">${d.tasksCompleted ? `<span title="Tasks completed">${icon('check')}${d.tasksCompleted}</span>` : ''} ${d.habitsCompleted ? `<span title="Goals hit">${icon('target')}${d.habitsCompleted}</span>` : ''}</div>
                        </div>`;
                    }).join('')}
                </div>
            </div>
            <div class="card">
                <h2 class="section-title">When you focus</h2>
                <div class="hour-strip">
                    ${r.focusByHour.map((m, h) => `
                        <div class="hour-cell" style="--a:${m ? 0.2 + 0.8 * m / maxHour : 0}" title="${h}:00: ${m} min focus${r.distractionsByHour[h] ? `, ${r.distractionsByHour[h]} distractions` : ''}">
                            ${r.distractionsByHour[h] ? '<i></i>' : ''}
                        </div>`).join('')}
                </div>
                <div class="hour-labels"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>
                <p class="hint">Darker = more focus minutes. A red dot marks an hour with distractions.</p>

                <h2 class="section-title" style="margin-top:24px">Top distractions</h2>
                ${r.topDistractions.length ? r.topDistractions.map(d => `
                    <div class="stat-row"><span class="stat-row-label">${esc(d.reason)}</span><span class="stat-row-value">${d.count}×</span></div>`).join('')
                    : '<div class="empty-state small">No distractions logged</div>'}
            </div>
        </div>

        <div class="grid-2">
            <div class="card">
                <h2 class="section-title">Where your time went</h2>
                ${r.topTasks.length ? r.topTasks.map(t => `
                    <div class="time-row">
                        <div class="time-row-head"><span>${esc(t.title)}</span><strong>${formatMinutes(t.minutes)}${t.estimatedMinutes ? ` <small>/ ${formatMinutes(t.estimatedMinutes)} est.</small>` : ''}</strong></div>
                        <div class="time-bar ${t.estimatedMinutes && t.minutes > t.estimatedMinutes ? 'over' : ''}">
                            <span style="width:${t.minutes / maxTask * 100}%"></span>
                            ${t.estimatedMinutes ? `<i style="left:${t.estimatedMinutes / maxTask * 100}%" title="Estimate"></i>` : ''}
                        </div>
                    </div>`).join('')
                    : '<div class="empty-state small">No focus time linked to tasks yet. Use the play button on a task to start a session for it.</div>'}
                ${r.untrackedMinutes ? `<p class="hint">+ ${formatMinutes(r.untrackedMinutes)} of focus not linked to a task</p>` : ''}
            </div>
            <div class="card">
                <h2 class="section-title">Tracking</h2>
                ${r.habits.length ? `
                    <div class="review-habits">
                        ${r.habits.map(h => {
                            const kind = h.kind || 'check';
                            const cells = kind === 'check' ? h.days.map(on => `<i class="${on ? 'on' : ''}"></i>`).join('')
                                : h.values.map((v, i) => `<i class="${v === null ? '' : !h.hasTarget || h.days[i] ? 'on' : 'logged'}"
                                    title="${v === null ? 'nothing recorded' : esc(formatTrackerValue(h, v))}"></i>`).join('');
                            const summary = h.hasTarget ? `${Math.round(h.rate * 100)}%`
                                : h.average === null ? '–' : `<span title="Average">${esc(kind === 'scale' ? fmtNum(h.average) + '/5' : formatTrackerValue(h, h.average))}</span>`;
                            return `
                            <div class="review-habit" style="--habit-color:${esc(h.color)}">
                                <span class="review-habit-name">${esc(h.name)}${kind === 'number' && h.total !== null ? ` <small>${esc(formatTrackerValue(h, h.total))} total</small>` : ''}</span>
                                <span class="review-habit-days">${cells}</span>
                                <span class="review-habit-rate">${summary}</span>
                            </div>`;
                        }).join('')}
                    </div>
                    <p class="hint">% = days you hit it against your target. Ratings and goal-free numbers show the week's average.</p>` : '<div class="empty-state small">Nothing tracked yet</div>'}
            </div>
        </div>`;
}

async function copyReviewSummary() {
    const r = lastReview;
    if (!r) return;
    const lines = [
        `Weekly review (${r.start} to ${r.end})`,
        `• Focus: ${formatMinutes(r.totals.focusMinutes)} across ${r.totals.sessions} sessions`,
        `• Tasks completed: ${r.totals.tasksCompleted}`,
        r.totals.habitRate !== null ? `• Goals hit: ${r.totals.habitRate}%` : null,
        ...r.habits.filter(h => !h.hasTarget && h.average !== null)
            .map(h => `• ${h.name}: ${h.kind === 'scale' ? fmtNum(h.average) + '/5' : formatTrackerValue(h, h.average)} average`),
        `• Distractions: ${r.totals.distractions}`,
        '',
        ...r.insights.map(i => `- ${i.text}`)
    ].filter(l => l !== null);
    try {
        await navigator.clipboard.writeText(lines.join('\n'));
        toast('Summary copied to clipboard');
    } catch (_) {
        toast('Could not access the clipboard', 'error');
    }
}
