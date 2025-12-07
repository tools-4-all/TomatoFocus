// Deep Focus Pomodoro
// - Phases: focus → short_break → ... → long_break
// - Settings + keyboard shortcuts + local stats

let audioCtx = null;

function ensureAudioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  if (!audioCtx) {
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}


(function () {
    const PHASES = {
      FOCUS: "focus",
      SHORT_BREAK: "short_break",
      LONG_BREAK: "long_break",
      IDLE: "idle",
    };
  
    const DOM = {
      phaseLabel: document.getElementById("phase-label"),
      timeDisplay: document.getElementById("time-display"),
      cycleIndicator: document.getElementById("cycle-indicator"),
      ring: document.getElementById("progress-ring"),
  
      btnStart: document.getElementById("btn-start"),
      btnPause: document.getElementById("btn-pause"),
      btnReset: document.getElementById("btn-reset"),
      btnSkip: document.getElementById("btn-skip"),
      btnApplySettings: document.getElementById("btn-apply-settings"),
      presetButtons: document.querySelectorAll(".chip[data-preset]"),
  
      focusMinutes: document.getElementById("focus-minutes"),
      shortBreakMinutes: document.getElementById("short-break-minutes"),
      longBreakMinutes: document.getElementById("long-break-minutes"),
      cyclesBeforeLong: document.getElementById("cycles-before-long"),
  
      autoStartNext: document.getElementById("auto-start-next"),
      soundEnabled: document.getElementById("sound-enabled"),
  
      statSessions: document.getElementById("stat-sessions"),
      statMinutes: document.getElementById("stat-minutes"),
      statStreak: document.getElementById("stat-streak"),
    };
  
    const RING_CIRCUMFERENCE = 2 * Math.PI * 52;
  
    let timerId = null;
    let state = {
      phase: PHASES.IDLE,
      totalSecondsCurrentPhase: 25 * 60,
      remainingSeconds: 25 * 60,
      cycle: 1,
      isRunning: false,
    };
  
    const STORAGE_KEY_STATS = "deep_focus_pomodoro_stats_v1";
  
    // ----- TIME / FORMAT HELPERS -----
  
    function formatTime(seconds) {
      seconds = Math.max(0, Math.round(seconds));
      const m = Math.floor(seconds / 60);
      const s = seconds % 60;
      return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    }
  
    function todayKey() {
      const d = new Date();
      return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
    }
  
    function playBeep() {
        if (!DOM.soundEnabled.checked) return;
      
        ensureAudioContext();
        if (!audioCtx) return;
      
        try {
          const duration = 0.35; // secondi
          const now = audioCtx.currentTime;
      
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
      
          osc.type = "sine";
          osc.frequency.setValueAtTime(880, now); // A5
      
          osc.connect(gain);
          gain.connect(audioCtx.destination);
      
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.4, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      
          osc.start(now);
          osc.stop(now + duration + 0.05);
        } catch (e) {
          // se qualcosa va storto, non bloccare l'app
          console.error("Audio error:", e);
        }
      }
      
  
    // ----- SETTINGS -----
  
    function clampMinutes(value, min, max, fallback) {
      const n = parseInt(value, 10);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    }
  
    function getSettings() {
      const focus = clampMinutes(DOM.focusMinutes.value, 1, 120, 25);
      const shortB = clampMinutes(DOM.shortBreakMinutes.value, 1, 60, 5);
      const longB = clampMinutes(DOM.longBreakMinutes.value, 1, 60, 15);
  
      let cyclesBeforeLong = parseInt(DOM.cyclesBeforeLong.value, 10);
      if (!Number.isFinite(cyclesBeforeLong) || cyclesBeforeLong < 1) {
        cyclesBeforeLong = 4;
        DOM.cyclesBeforeLong.value = String(cyclesBeforeLong);
      }
  
      DOM.focusMinutes.value = focus;
      DOM.shortBreakMinutes.value = shortB;
      DOM.longBreakMinutes.value = longB;
  
      return { focus, shortB, longB, cyclesBeforeLong };
    }
  
    function applySettings() {
      const { focus } = getSettings();
      if (state.phase === PHASES.IDLE || !state.isRunning) {
        state.totalSecondsCurrentPhase = focus * 60;
        state.remainingSeconds = state.totalSecondsCurrentPhase;
        state.phase = PHASES.FOCUS;
        state.cycle = 1;
        updateTimerUI();
      }
    }
  
    // ----- TIMER LOGIC -----
  
    function startTimer() {
      if (state.isRunning) return;
  
      if (state.phase === PHASES.IDLE) {
        const { focus } = getSettings();
        state.phase = PHASES.FOCUS;
        state.totalSecondsCurrentPhase = focus * 60;
        state.remainingSeconds = state.totalSecondsCurrentPhase;
        state.cycle = 1;
      }
  
      state.isRunning = true;
      updateTimerUI();
  
      timerId = setInterval(() => {
        state.remainingSeconds -= 1;
        if (state.remainingSeconds <= 0) {
          state.remainingSeconds = 0;
          updateTimerUI();
          handlePhaseEnd();
        } else {
          updateTimerUI();
        }
      }, 1000);
    }
  
    function pauseTimer() {
      state.isRunning = false;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      updateTimerUI();
    }
  
    function resetTimer() {
      pauseTimer();
      const { focus } = getSettings();
      state.phase = PHASES.IDLE;
      state.totalSecondsCurrentPhase = focus * 60;
      state.remainingSeconds = state.totalSecondsCurrentPhase;
      state.cycle = 1;
      updateTimerUI();
    }
  
    function skipPhase() {
      pauseTimer();
      handlePhaseEnd(true);
    }
  
    function handlePhaseEnd(skipAutoStart = false) {
      const previousPhase = state.phase;
  
      if (previousPhase === PHASES.FOCUS) {
        const { focus } = getSettings();
        updateStatsOnFocusComplete(focus);
      }
  
      playBeep();
  
      const { shortB, longB, cyclesBeforeLong } = getSettings();
  
      if (previousPhase === PHASES.FOCUS) {
        const isLong = state.cycle % cyclesBeforeLong === 0;
        state.phase = isLong ? PHASES.LONG_BREAK : PHASES.SHORT_BREAK;
        state.totalSecondsCurrentPhase = (isLong ? longB : shortB) * 60;
        state.remainingSeconds = state.totalSecondsCurrentPhase;
      } else if (
        previousPhase === PHASES.SHORT_BREAK ||
        previousPhase === PHASES.LONG_BREAK
      ) {
        const { focus } = getSettings();
        state.phase = PHASES.FOCUS;
        state.totalSecondsCurrentPhase = focus * 60;
        state.remainingSeconds = state.totalSecondsCurrentPhase;
  
        if (previousPhase !== PHASES.LONG_BREAK) {
          state.cycle += 1;
        } else {
          state.cycle = 1;
        }
      } else if (previousPhase === PHASES.IDLE) {
        const { focus } = getSettings();
        state.phase = PHASES.FOCUS;
        state.totalSecondsCurrentPhase = focus * 60;
        state.remainingSeconds = state.totalSecondsCurrentPhase;
        state.cycle = 1;
      }
  
      const shouldAutoStart = DOM.autoStartNext.checked && !skipAutoStart;
      if (shouldAutoStart) {
        if (timerId !== null) clearInterval(timerId);
        state.isRunning = false;
        updateTimerUI();
        startTimer();
      } else {
        pauseTimer();
        updateTimerUI();
      }
    }
  
    // ----- UI -----
  
    function updateTimerUI() {
      DOM.timeDisplay.textContent = formatTime(state.remainingSeconds);
  
      let phaseText = "Ready";
      if (state.phase === PHASES.FOCUS) phaseText = "Focus";
      else if (state.phase === PHASES.SHORT_BREAK) phaseText = "Short break";
      else if (state.phase === PHASES.LONG_BREAK) phaseText = "Long break";
  
      DOM.phaseLabel.textContent = phaseText;
  
      if (state.phase === PHASES.IDLE) {
        DOM.cycleIndicator.textContent = "Cycle 1 • Focus";
      } else {
        DOM.cycleIndicator.textContent =
          "Cycle " + state.cycle + " • " + phaseText;
      }
  
      const fraction =
        state.totalSecondsCurrentPhase > 0
          ? 1 - state.remainingSeconds / state.totalSecondsCurrentPhase
          : 0;
      const offset = RING_CIRCUMFERENCE * (1 - fraction);
      DOM.ring.style.strokeDasharray = RING_CIRCUMFERENCE;
      DOM.ring.style.strokeDashoffset = offset;
  
      DOM.btnStart.textContent = state.isRunning ? "Running" : "Start";
    }
  
    // ----- STATS (localStorage) -----
  
    function parseDateKey(key) {
      const [y, m, d] = key.split("-").map((x) => parseInt(x, 10));
      return new Date(y, m - 1, d);
    }
  
    function updateStreakOnNewDay(prev) {
      const today = todayKey();
      const prevDate = prev.lastActiveDate || prev.dateKey;
      const prevDateObj = parseDateKey(prevDate);
      const todayObj = parseDateKey(today);
  
      const diffDays = Math.round(
        (todayObj - prevDateObj) / (1000 * 60 * 60 * 24)
      );
  
      let streak = prev.streakDays || 0;
      if (prev.focusSessions > 0) {
        if (diffDays === 1) streak += 1;
        else streak = 1;
      } else {
        streak = diffDays === 1 ? streak : 0;
      }
  
      return {
        dateKey: today,
        focusSessions: 0,
        focusMinutes: 0,
        streakDays: streak,
        lastActiveDate: prevDate,
      };
    }
  
    function loadStats() {
      let stats = {
        dateKey: todayKey(),
        focusSessions: 0,
        focusMinutes: 0,
        streakDays: 0,
        lastActiveDate: null,
      };
  
      try {
        const raw = localStorage.getItem(STORAGE_KEY_STATS);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.dateKey === todayKey()) {
            stats = parsed;
          } else {
            stats = updateStreakOnNewDay(parsed);
          }
        }
      } catch {
        // ignore
      }
      return stats;
    }
  
    let stats = loadStats();
    updateStatsUI();
  
    function updateStatsOnFocusComplete(focusMinutes) {
      const today = todayKey();
      if (stats.dateKey !== today) {
        stats = updateStreakOnNewDay(stats);
        stats.dateKey = today;
        stats.focusSessions = 0;
        stats.focusMinutes = 0;
      }
      stats.focusSessions += 1;
      stats.focusMinutes += focusMinutes;
      stats.lastActiveDate = today;
      if (!stats.streakDays || stats.streakDays < 1) stats.streakDays = 1;
      saveStats();
      updateStatsUI();
    }
  
    function saveStats() {
      try {
        localStorage.setItem(STORAGE_KEY_STATS, JSON.stringify(stats));
      } catch {
        // ignore
      }
    }
  
    function updateStatsUI() {
      DOM.statSessions.textContent = stats.focusSessions || 0;
      DOM.statMinutes.textContent = (stats.focusMinutes || 0) + " min";
      DOM.statStreak.textContent =
        (stats.streakDays || 0) + (stats.streakDays === 1 ? " day" : " days");
    }
  
    // ----- PRESETS -----
  
    function applyPreset(name) {
      if (name === "classic") {
        DOM.focusMinutes.value = 25;
        DOM.shortBreakMinutes.value = 5;
        DOM.longBreakMinutes.value = 15;
        DOM.cyclesBeforeLong.value = 4;
      } else if (name === "long") {
        DOM.focusMinutes.value = 50;
        DOM.shortBreakMinutes.value = 10;
        DOM.longBreakMinutes.value = 20;
        DOM.cyclesBeforeLong.value = 2;
      } else if (name === "micro") {
        DOM.focusMinutes.value = 15;
        DOM.shortBreakMinutes.value = 3;
        DOM.longBreakMinutes.value = 10;
        DOM.cyclesBeforeLong.value = 4;
      }
      applySettings();
    }
  
    // ----- EVENTS -----
  
    DOM.btnStart.addEventListener("click", startTimer);
    DOM.btnPause.addEventListener("click", pauseTimer);
    DOM.btnReset.addEventListener("click", resetTimer);
    DOM.btnSkip.addEventListener("click", skipPhase);
    DOM.btnApplySettings.addEventListener("click", applySettings);
  
    DOM.presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-preset");
        applyPreset(name);
      });
    });
  
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.code === "Space") {
        e.preventDefault();
        if (state.isRunning) pauseTimer();
        else startTimer();
      } else if (e.key === "r" || e.key === "R") {
        resetTimer();
      }
    });
  
    // ----- INIT -----
  
    function init() {
      state.phase = PHASES.IDLE;
      const { focus } = getSettings();
      state.totalSecondsCurrentPhase = focus * 60;
      state.remainingSeconds = state.totalSecondsCurrentPhase;
      state.cycle = 1;
      updateTimerUI();
    }
  
    init();
  })();
  