(function () {
  "use strict";

  const DEFAULT_DURATIONS = { work: 25 * 60, short: 5 * 60, long: 15 * 60 };
  const MODE_COLORS = { work: "#e8622c", short: "#3f9c7a", long: "#4a72e0" };
  const SESSIONS_BEFORE_LONG_BREAK = 4;
  const CIRCUMFERENCE = 2 * Math.PI * 108;

  const STORAGE_KEY = "focusring.state.v1";
  const SETTINGS_KEY = "focusring.settings.v1";
  const THEME_KEY = "focusring.theme.v1";

  const els = {
    modeSwitch: document.getElementById("modeSwitch"),
    ring: document.getElementById("ringProgress"),
    time: document.getElementById("timeDisplay"),
    activeTaskLabel: document.getElementById("activeTaskLabel"),
    startPause: document.getElementById("startPauseBtn"),
    reset: document.getElementById("resetBtn"),
    skip: document.getElementById("skipBtn"),
    sessionDots: document.getElementById("sessionDots"),
    taskForm: document.getElementById("taskForm"),
    taskInput: document.getElementById("taskInput"),
    taskList: document.getElementById("taskList"),
    streakCount: document.getElementById("streakCount"),
    chime: document.getElementById("chime"),
    timerCard: document.getElementById("timerCard"),
    themeBtn: document.getElementById("themeBtn"),
    fullscreenBtn: document.getElementById("fullscreenBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    settingsBackdrop: document.getElementById("settingsBackdrop"),
    settingsCloseBtn: document.getElementById("settingsCloseBtn"),
    settingsForm: document.getElementById("settingsForm"),
    workMinutes: document.getElementById("workMinutes"),
    shortMinutes: document.getElementById("shortMinutes"),
    longMinutes: document.getElementById("longMinutes"),
  };

  els.ring.style.strokeDasharray = String(CIRCUMFERENCE);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) throw new Error("empty");
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed);
    } catch {
      return defaultState();
    }
  }

  function defaultState() {
    return {
      tasks: [],
      activeTaskId: null,
      completedWorkSessions: 0,
      streak: { count: 0, lastDate: null },
    };
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) throw new Error("empty");
      const parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_DURATIONS, parsed);
    } catch {
      return Object.assign({}, DEFAULT_DURATIONS);
    }
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DURATIONS));
  }

  const state = loadState();
  const DURATIONS = loadSettings();

  let mode = "work";
  let secondsLeft = DURATIONS.work;
  let timerId = null;
  let running = false;

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60).toString().padStart(2, "0");
    const s = Math.floor(sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  function updateRing() {
    const total = DURATIONS[mode];
    const progress = 1 - secondsLeft / total;
    els.ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - progress));
    els.ring.style.stroke = MODE_COLORS[mode];
  }

  function updateDisplay() {
    els.time.textContent = formatTime(secondsLeft);
    updateRing();
    document.title = `${formatTime(secondsLeft)} · Focus Ring`;
    const activeTask = state.tasks.find((t) => t.id === state.activeTaskId);
    els.activeTaskLabel.textContent = activeTask ? activeTask.title : "Без задачи";
  }

  function renderModeSwitch() {
    [...els.modeSwitch.children].forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === mode);
    });
  }

  function renderSessionDots() {
    const doneInCycle = state.completedWorkSessions % SESSIONS_BEFORE_LONG_BREAK;
    els.sessionDots.innerHTML = "";
    for (let i = 0; i < SESSIONS_BEFORE_LONG_BREAK; i++) {
      const dot = document.createElement("div");
      dot.className = "dot" + (i < doneInCycle ? " is-done" : "");
      els.sessionDots.appendChild(dot);
    }
  }

  function renderStreak() {
    els.streakCount.textContent = String(state.streak.count);
  }

  function renderTasks() {
    els.taskList.innerHTML = "";
    state.tasks.forEach((task) => {
      const li = document.createElement("li");
      li.className =
        "task-item" +
        (task.id === state.activeTaskId ? " is-active" : "") +
        (task.done ? " is-done" : "");

      const check = document.createElement("div");
      check.className = "task-item__check";
      check.textContent = task.done ? "✓" : "";
      check.addEventListener("click", (e) => {
        e.stopPropagation();
        task.done = !task.done;
        save();
        renderTasks();
      });

      const title = document.createElement("span");
      title.className = "task-item__title";
      title.textContent = task.title;

      const pomos = document.createElement("span");
      pomos.className = "task-item__pomos";
      pomos.textContent = task.pomodoros > 0 ? `🍅 ${task.pomodoros}` : "";

      const del = document.createElement("button");
      del.className = "task-item__delete";
      del.textContent = "✕";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        state.tasks = state.tasks.filter((t) => t.id !== task.id);
        if (state.activeTaskId === task.id) state.activeTaskId = null;
        save();
        renderTasks();
        updateDisplay();
      });

      li.addEventListener("click", () => {
        state.activeTaskId = task.id === state.activeTaskId ? null : task.id;
        save();
        renderTasks();
        updateDisplay();
      });

      li.append(check, title, pomos, del);
      els.taskList.appendChild(li);
    });
  }

  function switchMode(newMode, opts = {}) {
    mode = newMode;
    secondsLeft = DURATIONS[mode];
    pause();
    renderModeSwitch();
    updateDisplay();
    if (!opts.silent) renderSessionDots();
  }

  function tick() {
    secondsLeft -= 1;
    if (secondsLeft <= 0) {
      handleSessionComplete();
      return;
    }
    updateDisplay();
  }

  function handleSessionComplete() {
    playChime();
    if (mode === "work") {
      state.completedWorkSessions += 1;
      const activeTask = state.tasks.find((t) => t.id === state.activeTaskId);
      if (activeTask) activeTask.pomodoros = (activeTask.pomodoros || 0) + 1;
      bumpStreak();
      save();
      renderTasks();
      const cyclePos = state.completedWorkSessions % SESSIONS_BEFORE_LONG_BREAK;
      switchMode(cyclePos === 0 ? "long" : "short");
    } else {
      switchMode("work");
    }
    renderSessionDots();
    renderStreak();
  }

  function bumpStreak() {
    const today = new Date().toDateString();
    if (state.streak.lastDate === today) return;
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (state.streak.lastDate === yesterday) {
      state.streak.count += 1;
    } else {
      state.streak.count = 1;
    }
    state.streak.lastDate = today;
  }

  function playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = mode === "work" ? 660 : 520;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {
      /* audio not available */
    }
  }

  let wakeLock = null;

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      wakeLock = null;
    }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (running && document.visibilityState === "visible") requestWakeLock();
  });

  function start() {
    if (running) return;
    running = true;
    els.startPause.textContent = "Пауза";
    timerId = setInterval(tick, 1000);
    requestWakeLock();
  }

  function pause() {
    running = false;
    els.startPause.textContent = "Старт";
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    releaseWakeLock();
  }

  function toggleStartPause() {
    if (running) pause();
    else start();
  }

  function resetCurrent() {
    pause();
    secondsLeft = DURATIONS[mode];
    updateDisplay();
  }

  function skipCurrent() {
    handleSessionComplete();
  }

  function openSettings() {
    els.workMinutes.value = DURATIONS.work / 60;
    els.shortMinutes.value = DURATIONS.short / 60;
    els.longMinutes.value = DURATIONS.long / 60;
    els.settingsBackdrop.classList.add("is-open");
  }

  function closeSettings() {
    els.settingsBackdrop.classList.remove("is-open");
  }

  function applySettings(e) {
    e.preventDefault();
    const work = Math.min(180, Math.max(1, Number(els.workMinutes.value) || DEFAULT_DURATIONS.work / 60));
    const short = Math.min(60, Math.max(1, Number(els.shortMinutes.value) || DEFAULT_DURATIONS.short / 60));
    const long = Math.min(120, Math.max(1, Number(els.longMinutes.value) || DEFAULT_DURATIONS.long / 60));
    DURATIONS.work = work * 60;
    DURATIONS.short = short * 60;
    DURATIONS.long = long * 60;
    saveSettings();
    closeSettings();
    resetCurrent();
  }

  function systemPrefersDark() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  function effectiveTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
    return systemPrefersDark() ? "dark" : "light";
  }

  function updateThemeIcon() {
    const theme = effectiveTheme();
    els.themeBtn.textContent = theme === "dark" ? "☀" : "🌙";
    els.themeBtn.title = theme === "dark" ? "Светлая тема" : "Тёмная тема";
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
    }
    updateThemeIcon();
  }

  function toggleTheme() {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    document.documentElement.dataset.theme = next;
    updateThemeIcon();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      els.timerCard.requestFullscreen().catch(() => {});
    }
  }

  els.settingsBtn.addEventListener("click", openSettings);
  els.settingsCloseBtn.addEventListener("click", closeSettings);
  els.settingsBackdrop.addEventListener("click", (e) => {
    if (e.target === els.settingsBackdrop) closeSettings();
  });
  els.settingsForm.addEventListener("submit", applySettings);
  els.fullscreenBtn.addEventListener("click", toggleFullscreen);
  els.themeBtn.addEventListener("click", toggleTheme);
  document.addEventListener("fullscreenchange", () => {
    els.fullscreenBtn.textContent = document.fullscreenElement ? "⤢" : "⛶";
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.settingsBackdrop.classList.contains("is-open")) {
      closeSettings();
      return;
    }
    const typingInField = ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName);
    if (!typingInField && !els.settingsBackdrop.classList.contains("is-open") && e.key.toLowerCase() === "f") {
      e.preventDefault();
      toggleFullscreen();
    }
  });

  els.modeSwitch.addEventListener("click", (e) => {
    const btn = e.target.closest(".mode-btn");
    if (!btn) return;
    switchMode(btn.dataset.mode);
  });

  els.startPause.addEventListener("click", toggleStartPause);
  els.reset.addEventListener("click", resetCurrent);
  els.skip.addEventListener("click", skipCurrent);

  els.taskForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = els.taskInput.value.trim();
    if (!title) return;
    const task = { id: crypto.randomUUID(), title, done: false, pomodoros: 0 };
    state.tasks.push(task);
    if (!state.activeTaskId) state.activeTaskId = task.id;
    save();
    els.taskInput.value = "";
    renderTasks();
    updateDisplay();
  });

  initTheme();
  renderModeSwitch();
  renderSessionDots();
  renderStreak();
  renderTasks();
  updateDisplay();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();
