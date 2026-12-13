/* =========================================================================
   core.js: shared helpers used by every page.
   Loaded before the main inline script; only defines functions and wires up
   global listeners, so it can safely reference globals (tasks, habits, ...)
   that the inline script declares later.
   ========================================================================= */

// ---------- Escaping & dates ----------

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function todayStr() {
    return getLocalDateStr(new Date());
}

function addDaysStr(dateStr, n) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return getLocalDateStr(d);
}

function weekStartStr(dateStr = todayStr()) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() - d.getDay());
    return getLocalDateStr(d);
}

// A date input + optional time input → ISO instant in the user's timezone.
// Without a time, the task is due at the end of that local day.
function localDueISO(dateStr, timeStr) {
    return new Date(`${dateStr}T${timeStr || '23:59'}`).toISOString();
}

// Tasks created before this update stored the date as UTC midnight.
function isLegacyDateOnly(iso) {
    return typeof iso === 'string' && iso.endsWith('T00:00:00.000Z');
}

function taskDateStr(task) {
    if (!task.dueDate) return null;
    return isLegacyDateOnly(task.dueDate)
        ? task.dueDate.slice(0, 10)
        : getLocalDateStr(new Date(task.dueDate));
}

function isOverdue(task) {
    if (!task.dueDate || task.status === 'completed') return false;
    if (isLegacyDateOnly(task.dueDate)) return taskDateStr(task) < todayStr();
    return new Date(task.dueDate) < new Date();
}

function formatDue(task) {
    const ds = taskDateStr(task);
    if (!ds) return '';
    const today = todayStr();
    let label;
    if (ds === today) label = 'Today';
    else if (ds === addDaysStr(today, 1)) label = 'Tomorrow';
    else if (ds === addDaysStr(today, -1)) label = 'Yesterday';
    else label = new Date(ds + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

    if (!isLegacyDateOnly(task.dueDate)) {
        const d = new Date(task.dueDate);
        if (!(d.getHours() === 23 && d.getMinutes() === 59)) {
            label += ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }
    }
    return label;
}

function formatMinutes(min) {
    min = Math.round(min || 0);
    if (min < 60) return `${min}m`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}

// ---------- API ----------

async function apiCall(url, options = {}) {
    options.headers = {
        ...options.headers,
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        // Lets the server reason about "today" in the user's timezone
        'X-Local-Date': todayStr(),
        'X-Tz-Offset': String(new Date().getTimezoneOffset())
    };
    const res = await fetch(API_URL + url, options);
    if (res.status === 401 && token) {
        logout();
        toast('Your session expired. Please sign in again.', 'error');
        throw new Error('Session expired');
    }
    if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try { message = (await res.json()).error || message; } catch (_) { /* non-JSON body */ }
        throw new Error(message);
    }
    return res.json();
}

// ---------- Toasts ----------

function toast(message, type) {
    if (!type) type = /fail|error|could not|please|invalid/i.test(message) ? 'error' : 'success';
    let stack = document.getElementById('toastStack');
    if (!stack) {
        stack = document.createElement('div');
        stack.id = 'toastStack';
        stack.className = 'toast-stack';
        stack.setAttribute('role', 'status');
        stack.setAttribute('aria-live', 'polite');
        document.body.appendChild(stack);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    stack.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => el.remove(), 300);
    }, type === 'error' ? 4500 : 2500);
}

// Toast with an action button (e.g. Undo)
function toastAction(message, actionLabel, onAction) {
    toast(message, 'info');
    const el = document.querySelector('#toastStack .toast:last-child');
    if (!el) return;
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.onclick = () => { el.remove(); onAction(); };
    el.appendChild(btn);
}

// ---------- Modals ----------

function openModal(innerHtml, { wide = false } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">
            <button class="modal-close" aria-label="Close" onclick="closeModal()">×</button>
            ${innerHtml}
        </div>`;
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeModal(); });
    document.body.appendChild(overlay);
    const first = overlay.querySelector('input, textarea, select');
    if (first) setTimeout(() => first.focus(), 50);
    return overlay;
}

// Closes the topmost modal
function closeModal() {
    const all = document.querySelectorAll('.modal-overlay');
    if (all.length) all[all.length - 1].remove();
}

// ---------- Markdown (small, safe subset) ----------
// Input is escaped first, so only the markup produced here becomes HTML.

function renderMarkdown(src, { checkboxHandler } = {}) {
    const lines = esc(src).split('\n');
    const out = [];
    let list = null; // 'ul' | 'ol'
    let inCode = false;
    let lineNo = -1;

    const inline = s => s
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/~~([^~]+)~~/g, '<del>$1</del>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };

    for (const raw of lines) {
        lineNo++;
        if (raw.trim().startsWith('```')) {
            closeList();
            out.push(inCode ? '</code></pre>' : '<pre><code>');
            inCode = !inCode;
            continue;
        }
        if (inCode) { out.push(raw + '\n'); continue; }

        let m;
        if ((m = raw.match(/^(#{1,3})\s+(.*)/))) {
            closeList();
            const level = m[1].length + 2; // # → h3, ## → h4, ### → h5
            out.push(`<h${level}>${inline(m[2])}</h${level}>`);
        } else if ((m = raw.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)/))) {
            if (list !== 'ul') { closeList(); out.push('<ul class="md-checklist">'); list = 'ul'; }
            const checked = m[1].toLowerCase() === 'x';
            const attr = checkboxHandler ? `onclick="${checkboxHandler}(${lineNo})"` : 'disabled';
            out.push(`<li class="${checked ? 'done' : ''}"><input type="checkbox" ${checked ? 'checked' : ''} ${attr}> ${inline(m[2])}</li>`);
        } else if ((m = raw.match(/^\s*[-*]\s+(.*)/))) {
            if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
            out.push(`<li>${inline(m[1])}</li>`);
        } else if ((m = raw.match(/^\s*\d+\.\s+(.*)/))) {
            if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
            out.push(`<li>${inline(m[1])}</li>`);
        } else if ((m = raw.match(/^&gt;\s?(.*)/))) {
            closeList();
            out.push(`<blockquote>${inline(m[1])}</blockquote>`);
        } else if (raw.trim() === '') {
            closeList();
        } else {
            closeList();
            out.push(`<p>${inline(raw)}</p>`);
        }
    }
    closeList();
    if (inCode) out.push('</code></pre>');
    return out.join('');
}

// ---------- Loading state ----------
// The API is on a free hosting tier that sleeps; the first request after a
// while can take ~30s. Show that instead of a blank, frozen-looking app.

let loadingTimer = null;

function showLoading(message = 'Loading your workspace…') {
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
        let el = document.getElementById('loadingOverlay');
        if (!el) {
            el = document.createElement('div');
            el.id = 'loadingOverlay';
            el.className = 'loading-overlay';
            document.body.appendChild(el);
        }
        el.innerHTML = `<div class="spinner"></div><p>${esc(message)}</p>`;
        // After a few seconds, explain the cold start
        loadingTimer = setTimeout(() => {
            const p = el.querySelector('p');
            if (p) p.innerHTML = `${esc(message)}<br><small>The server is waking up, which can take up to 30 seconds.</small>`;
        }, 4000);
    }, 400);
}

function hideLoading() {
    clearTimeout(loadingTimer);
    document.getElementById('loadingOverlay')?.remove();
}

function skeleton(rows = 3) {
    return Array.from({ length: rows }, () => '<div class="skeleton-row"></div>').join('');
}

// ---------- Keyboard shortcuts ----------

const PAGE_KEYS = { '1': 'home', '2': 'tasks', '3': 'habits', '4': 'review', '5': 'analytics', '6': 'calendar', '7': 'pomodoro', '8': 'notes' };

function showShortcutHelp() {
    const rows = [
        ['1 – 8', 'Switch page (Home, Tasks, Habits, Review, Analytics, Calendar, Focus, Notes)'],
        ['N', 'New task'],
        ['/', 'Search tasks / notes'],
        ['B', 'Toggle list / board view on Tasks'],
        ['Space', 'Start / pause the focus timer (on the Focus page)'],
        ['T', 'Toggle light / dark theme'],
        ['Esc', 'Close dialog'],
        ['?', 'Show this help']
    ];
    openModal(`
        <div class="modal-header">Keyboard shortcuts</div>
        <div class="shortcut-list">
            ${rows.map(([k, d]) => `<div class="shortcut-row"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}
        </div>`);
}

function currentPage() {
    const visible = document.querySelector('.page-content:not(.hidden)');
    return visible ? visible.id.replace('page-', '') : null;
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        if (document.querySelector('.modal-overlay')) { closeModal(); e.preventDefault(); }
        else if (document.querySelector('.completion-modal')) closeCompletionModal();
        return;
    }
    if (!token || document.getElementById('appSection').classList.contains('hidden')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.modal-overlay')) return;

    const key = e.key;
    if (PAGE_KEYS[key]) { navigateTo(PAGE_KEYS[key]); e.preventDefault(); }
    else if (key === 'n' || key === 'N') { openTaskModal(); e.preventDefault(); }
    else if (key === '/') {
        const page = currentPage() === 'notes' ? 'notes' : 'tasks';
        if (currentPage() !== page) navigateTo(page);
        document.getElementById(page === 'notes' ? 'noteSearch' : 'taskSearch')?.focus();
        e.preventDefault();
    }
    else if (key === 'b' || key === 'B') { if (currentPage() === 'tasks') { toggleTaskView(); e.preventDefault(); } }
    else if (key === ' ' && currentPage() === 'pomodoro') { togglePomodoro(); e.preventDefault(); }
    else if (key === 't' || key === 'T') { document.getElementById('themeToggle')?.click(); }
    else if (key === '?') { showShortcutHelp(); e.preventDefault(); }
});

// ---------- Notifications & PWA ----------

async function ensureNotificationPermission() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    try { await Notification.requestPermission(); } catch (_) { /* ignored */ }
}

async function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'focus-timer' });
        else new Notification(title, { body, icon: 'icons/icon-192.png' });
    } catch (_) { /* notifications are best-effort */ }
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(err => console.log('Service worker not registered:', err));
    });
}
