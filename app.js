(() => {
  'use strict';

  const DATA = window.NOOR_HIFZ_DATA;
  const STORAGE_KEY = 'noor_hifz_state_v1';
  const API_BASE = 'https://api.alquran.cloud/v1';

  // Feature flags — flip SHOW_MEMORIZE_TAB to true to re-enable the full Memorize Studio tab
  const FEATURE_FLAGS = {
    SHOW_MEMORIZE_TAB: false
  };

  // Popular quick-access Hifz Surahs
  const QUICK_SURAHS = [
    { n: 1, label: 'Al-Fatiha' },
    { n: 67, label: 'Al-Mulk' },
    { n: 36, label: 'Ya-Sin' },
    { n: 18, label: 'Al-Kahf' },
    { n: 55, label: 'Ar-Rahman' },
    { n: 78, label: 'An-Naba' },
    { n: 112, label: 'Al-Ikhlas' },
    { n: 113, label: 'Al-Falaq' },
    { n: 114, label: 'An-Nas' }
  ];

  const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

  // Precompute global ayah start index for each surah (1-based)
  const SURAH_START = {};
  let running = 1;
  DATA.SURAHS.forEach(s => {
    SURAH_START[s.n] = running;
    running += s.ayahs;
  });

  function globalAyahNum(surahNum, ayahNum) {
    return SURAH_START[surahNum] + ayahNum - 1;
  }

  // Precompute Juz global boundaries
  const JUZ_BOUNDS = DATA.JUZS.map(j => ({
    juz: j.juz,
    startG: globalAyahNum(j.start.surah, j.start.ayah),
    endG: globalAyahNum(j.end.surah, j.end.ayah),
    startSurah: j.start.surah,
    startAyah: j.start.ayah,
    endSurah: j.end.surah,
    endAyah: j.end.ayah,
    total: globalAyahNum(j.end.surah, j.end.ayah) - globalAyahNum(j.start.surah, j.start.ayah) + 1
  }));

  // ============================================================
  // Helpers
  // ============================================================
  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toArabicNum(n) {
    return String(n).replace(/\d/g, d => ARABIC_DIGITS[Number(d)]);
  }

  function getSurah(n) {
    return DATA.SURAHS.find(s => s.n === Number(n)) || DATA.SURAHS[0];
  }

  function ayahKey(surah, ayah) {
    return `${surah}:${ayah}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHttpsUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''));
      return u.protocol === 'https:' ? u.href : '';
    } catch {
      return '';
    }
  }

  function stripDangerousKeys(value, depth = 0) {
    if (depth > 8 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(item => stripDangerousKeys(item, depth + 1));
    const clean = {};
    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      clean[key] = stripDangerousKeys(value[key], depth + 1);
    }
    return clean;
  }

  function csvCell(val) {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function stripArabicDiacritics(s) {
    return s
      .replace(/^\uFEFF/, '')
      .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '')
      .replace(/\u0671/g, '\u0627')
      .trim();
  }

  function stripBismillah(text, surahNum, ayahNum) {
    const cleaned = String(text || '').replace(/^\uFEFF/, '').trim();
    if (surahNum === 1 || surahNum === 9 || ayahNum !== 1) return cleaned;

    const words = cleaned.split(/\s+/);
    if (words.length >= 4) {
      const firstFour = stripArabicDiacritics(words.slice(0, 4).join(' '));
      if (firstFour === 'بسم الله الرحمن الرحيم') {
        return words.slice(4).join(' ').trim();
      }
    }
    return cleaned;
  }

  function getJuzRangeForSurah(surah) {
    const sStart = globalAyahNum(surah.n, 1);
    const sEnd = globalAyahNum(surah.n, surah.ayahs);
    const matching = JUZ_BOUNDS.filter(j => j.endG >= sStart && j.startG <= sEnd);
    if (!matching.length) return '';
    if (matching.length === 1) return `Juz ${matching[0].juz}`;
    return `Juz ${matching[0].juz}–${matching[matching.length - 1].juz}`;
  }

  // ============================================================
  // Default State & Persistence
  // ============================================================
  function createDefaultState() {
    const today = todayKey();
    return {
      theme: 'light',
      onboardingComplete: false,
      direction: 'asc', // 'asc' = 1 -> 114 (front), 'desc' = 114 -> 1 (back)
      currentSurah: 1,
      rangeFrom: 1,
      rangeTo: 7,
      mode: 'full', // full | first | blanks | hidden
      settings: {
        arabicSize: 34,
        repTarget: 7,
        showTranslation: true,
        showTransliteration: false,
        arabicNumerals: true,
        reciter: 'ar.husary',
        ayahRepeat: 1,
        rangeRepeat: 1,
        pauseSec: 0,
        speed: 1,
        dailyGoal: 5,
        deadlineDate: '',
        deadlineScope: 'remaining',
        deadlineDaysPerWeek: 7
      },
      memorized: {}, // { '1:1': true }
      reps: {},      // { '1:1': 4 }
      bookmarks: {}, // { '1:1': { surah, ayah, tag, note, arabic, updatedAt } }
      dailyLog: {},  // { '2026-12-20': { ayahs: 0, minutes: 0, sessions: 0 } }
      planItems: [
        {
          id: 'seed-1',
          tier: 'sabaq',
          surah: 1,
          from: 1,
          to: 7,
          note: 'Recite each ayah 7× aloud before hiding text',
          doneDate: null,
          confidence: 'good'
        },
        {
          id: 'seed-2',
          tier: 'sabqi',
          surah: 112,
          from: 1,
          to: 4,
          note: 'Check recall in Hide All mode',
          doneDate: null,
          confidence: 'solid'
        },
        {
          id: 'seed-3',
          tier: 'manzil',
          surah: 113,
          from: 1,
          to: 5,
          note: 'Slow murattal revision focusing on makharij',
          doneDate: null,
          confidence: 'good'
        }
      ],
      sabaqCoach: {
        surah: 1,
        startAyah: 1,
        repTarget: 7
      },
      lastActiveDate: today
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      return {
        ...def,
        ...parsed,
        settings: { ...def.settings, ...(parsed.settings || {}) },
        sabaqCoach: { ...def.sabaqCoach, ...(parsed.sabaqCoach || {}) }
      };
    } catch {
      return createDefaultState();
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota exceeded — fail gracefully
    }
    scheduleCloudSync();
  }

  function ensureTodayLog() {
    const t = todayKey();
    if (!state.dailyLog[t]) {
      state.dailyLog[t] = { ayahs: 0, minutes: 0, sessions: 0 };
    }
    return state.dailyLog[t];
  }

  function computeStreak() {
    let streak = 0;
    const d = new Date();
    const tKey = todayKey();
    const todayEntry = state.dailyLog[tKey];
    const hasToday = todayEntry && (todayEntry.ayahs > 0 || todayEntry.minutes > 0 || todayEntry.sessions > 0);
    if (!hasToday) {
      d.setDate(d.getDate() - 1);
    }
    for (let i = 0; i < 365; i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const entry = state.dailyLog[key];
      if (entry && (entry.ayahs > 0 || entry.minutes > 0 || entry.sessions > 0)) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function totalMemorizedCount() {
    return Object.keys(state.memorized).filter(k => state.memorized[k]).length;
  }

  function surahMemorizedCount(surahNum) {
    let count = 0;
    const s = getSurah(surahNum);
    for (let i = 1; i <= s.ayahs; i++) {
      if (state.memorized[ayahKey(surahNum, i)]) count++;
    }
    return count;
  }

  // Runtime caches
  const surahTextCache = { ...DATA.FALLBACK_AYAHS };
  const surahAudioCache = {}; // key `${surah}:${reciter}` => array of mp3 urls indexed by ayah-1
  const revealedAyahs = new Set();
  let activeAyah = state.rangeFrom;
  let activeView = FEATURE_FLAGS.SHOW_MEMORIZE_TAB ? 'memorize' : 'home';
  let currentEditingNote = null;

  // Audio playback runtime
  const audioEl = document.getElementById('quranAudio');
  let isPlaying = false;
  let playingAyah = null;
  let currentAyahRep = 1;
  let currentRangeRep = 1;
  let gapTimer = null;

  // Timer runtime
  let timerDurationSec = 25 * 60;
  let timerRemainingSec = 25 * 60;
  let timerInterval = null;
  let timerRunning = false;

  // ============================================================
  // Toast Helper
  // ============================================================
  function showToast(msg) {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  // ============================================================
  // API Fetching
  // ============================================================
  async function loadSurahText(surahNum) {
    const key = String(surahNum);
    if (surahTextCache[key]) return surahTextCache[key];

    const url = `${API_BASE}/surah/${surahNum}/editions/quran-uthmani,en.sahih,en.transliteration`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Network error');
    const json = await res.json();
    if (json.status !== 'OK' || !Array.isArray(json.data)) {
      throw new Error('Invalid API response');
    }
    const [arEd, enEd, trEd] = json.data;
    const ayahs = arEd.ayahs.map((a, idx) => ({
      n: a.numberInSurah,
      global: a.number,
      juz: a.juz,
      page: a.page,
      ar: a.text,
      en: enEd?.ayahs?.[idx]?.text || '',
      tr: trEd?.ayahs?.[idx]?.text || ''
    }));
    surahTextCache[key] = ayahs;
    return ayahs;
  }

  async function loadSurahAudio(surahNum, reciter) {
    const cacheKey = `${surahNum}:${reciter}`;
    if (surahAudioCache[cacheKey]) return surahAudioCache[cacheKey];

    const res = await fetch(`${API_BASE}/surah/${surahNum}/${reciter}`);
    if (!res.ok) throw new Error('Audio unavailable');
    const json = await res.json();
    if (json.status !== 'OK' || !json.data?.ayahs) throw new Error('Invalid audio data');
    const urls = json.data.ayahs.map(a => a.audio || a.audioSecondary?.[0] || '');
    surahAudioCache[cacheKey] = urls;
    return urls;
  }

  // ============================================================
  // Theme & Sidebar Chrome
  // ============================================================
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    document.querySelectorAll('.theme-label').forEach(el => {
      el.textContent = state.theme === 'dark' ? 'Day Mode' : 'Night Mode';
    });
  }

  function applyArabicSize() {
    document.documentElement.style.setProperty('--arabic-size', `${state.settings.arabicSize}px`);
  }

  function updateSidebarStats() {
    const log = state.dailyLog[todayKey()] || { ayahs: 0, minutes: 0, sessions: 0 };
    const goal = Math.max(1, state.settings.dailyGoal || 5);
    const pct = Math.min(100, Math.round((log.ayahs / goal) * 100));
    const streak = computeStreak();

    document.getElementById('sidebarTodayCount').textContent = log.ayahs;
    document.getElementById('sidebarGoalTarget').textContent = goal;
    document.getElementById('sidebarGoalFill').style.width = `${pct}%`;
    document.getElementById('sidebarStreak').textContent = `🔥 ${streak}d`;

    const today = todayKey();
    const pending = state.planItems.filter(p => p.doneDate !== today).length;
    const pendingBadge = document.getElementById('planPendingBadge');
    pendingBadge.textContent = pending;
    pendingBadge.hidden = pending === 0;

    const bmCount = Object.keys(state.bookmarks).length;
    const bmBadge = document.getElementById('bookmarkCountBadge');
    bmBadge.textContent = bmCount;
    bmBadge.hidden = bmCount === 0;
  }

  // ============================================================
  // Navigation
  // ============================================================
  function applyFeatureFlags() {
    const showMem = !!FEATURE_FLAGS.SHOW_MEMORIZE_TAB;
    const memNav = document.getElementById('memorizeNavBtn');
    const heroBtn = document.getElementById('homeMemorizeHeroBtn');
    const hubMem = document.getElementById('homeMemorizeHubCard');
    const hubPlanner = document.getElementById('homePlannerHubCard');
    const coachStudioBtn = document.getElementById('sabaqOpenStudioBtn');
    if (memNav) memNav.hidden = !showMem;
    if (heroBtn) heroBtn.hidden = !showMem;
    if (hubMem) hubMem.hidden = !showMem;
    if (hubPlanner) hubPlanner.hidden = showMem;
    if (coachStudioBtn) coachStudioBtn.hidden = !showMem;
  }

  function switchView(viewName) {
    if (viewName === 'memorize' && !FEATURE_FLAGS.SHOW_MEMORIZE_TAB) {
      viewName = 'home';
    }
    activeView = viewName;
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view').forEach(sec => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });
    closeMobileSidebar();

    if (viewName === 'home') renderHome();
    if (viewName === 'sabaq') renderSabaqCoach();
    if (viewName === 'plan') renderDailyPlan();
    if (viewName === 'progress') renderProgress();
    if (viewName === 'planner') renderPlanner();
    if (viewName === 'deadline') renderDeadline();
    if (viewName === 'bookmarks') renderBookmarks();
    if (viewName === 'admin') {
      if (!isCurrentUserAdmin()) {
        showToast('Admin access requires a verified owner Google account.');
        switchView('memorize');
        return;
      }
      loadAdminUsers();
    }
  }

  function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.add('open');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
  }

  // ============================================================
  // Home Dashboard
  // ============================================================
  function renderHome() {
    const today = todayKey();
    const dateStr = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    document.getElementById('homeDateLabel').textContent = `Assalamu alaikum · ${dateStr}`;

    const log = state.dailyLog[today] || { ayahs: 0, minutes: 0, sessions: 0 };
    const goal = Math.max(1, state.settings.dailyGoal || 5);
    const remainingToday = Math.max(0, goal - log.ayahs);
    const todayPct = Math.min(100, Math.round((log.ayahs / goal) * 100));

    const totalMem = totalMemorizedCount();
    const totalPct = ((totalMem / DATA.TOTAL_AYAHS) * 100).toFixed(1);
    const completedSurahs = DATA.SURAHS.filter(s => surahMemorizedCount(s.n) === s.ayahs).length;
    const streak = computeStreak();
    const dir = state.direction === 'desc' ? 'desc' : 'asc';
    const curSurah = getSurah(state.sabaqCoach?.surah || state.currentSurah || 1);

    document.getElementById('homeResumeText').textContent =
      `Memorizing from the ${dir === 'desc' ? 'back (114 → 1)' : 'front (1 → 114)'} · Current surah: ${curSurah.n}. ${curSurah.en} · ${remainingToday === 0 ? "today's goal is complete!" : `${remainingToday} ayah${remainingToday === 1 ? '' : 's'} left today.`}`;

    document.getElementById('homeTodayValue').textContent = `${log.ayahs} / ${goal}`;
    document.getElementById('homeTodaySub').textContent = remainingToday === 0 ? 'Daily goal complete!' : `${remainingToday} ayah${remainingToday === 1 ? '' : 's'} left today`;
    document.getElementById('homeTodayBar').style.width = `${todayPct}%`;

    document.getElementById('homeStreakValue').textContent = `${streak}d`;
    document.getElementById('homeMinutesSub').textContent = `${log.minutes} min logged today`;

    document.getElementById('homeTotalPct').textContent = `${totalPct}%`;
    document.getElementById('homeTotalSub').textContent = `${totalMem.toLocaleString()} / 6,236 · ${completedSurahs} / 114 surahs`;
    document.getElementById('homeTotalBar').style.width = `${Math.min(100, Number(totalPct))}%`;

    document.getElementById('homeDirectionBadge').textContent = `Order: ${dir === 'desc' ? 'Back (114 → 1)' : 'Front (1 → 114)'}`;

    // Due Date snapshot
    const dueEl = document.getElementById('homeDueValue');
    const dueSubEl = document.getElementById('homeDueSub');
    const hubDueEl = document.getElementById('hubDeadlineMeta');
    if (state.settings.deadlineDate) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const [y, m, d] = state.settings.deadlineDate.split('-').map(Number);
      const target = new Date(y, m - 1, d);
      const daysLeft = Math.round((target - now) / (1000 * 60 * 60 * 24));
      const scopeLeft = state.settings.deadlineScope === 'juz30'
        ? countRemainingInJuzSlice(29)
        : state.settings.deadlineScope === 'last3'
          ? countRemainingInJuzSlice(27)
          : state.settings.deadlineScope === 'full'
            ? DATA.TOTAL_AYAHS
            : Math.max(0, DATA.TOTAL_AYAHS - totalMem);
      if (daysLeft > 0) {
        const studyDays = Math.max(1, Math.floor((daysLeft * (state.settings.deadlineDaysPerWeek || 7)) / 7));
        const perDay = Math.ceil(scopeLeft / studyDays);
        dueEl.textContent = `${perDay}/day`;
        dueSubEl.textContent = `${daysLeft}d left · ${target.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
        hubDueEl.textContent = `${perDay}/day`;
      } else {
        dueEl.textContent = 'Past due';
        dueSubEl.textContent = 'Click to pick a new date →';
        hubDueEl.textContent = 'Update';
      }
    } else {
      dueEl.textContent = 'Not set';
      dueSubEl.textContent = 'Click to set your Khatam date →';
      hubDueEl.textContent = 'Set date';
    }

    // Hub card live badges
    document.getElementById('hubMemorizeMeta').textContent = `Surah ${curSurah.n}`;
    document.getElementById('hubSabaqMeta').textContent = remainingToday === 0 ? 'Done!' : `${remainingToday} left`;
    const pendingTasks = state.planItems.filter(p => p.doneDate !== today).length;
    document.getElementById('hubPlanMeta').textContent = pendingTasks === 0 ? 'All done' : `${pendingTasks} left`;
    document.getElementById('hubProgressMeta').textContent = `${completedSurahs} / 114`;
    const bmCount = Object.keys(state.bookmarks).length;
    document.getElementById('hubBookmarksMeta').textContent = `${bmCount} saved`;
  }

  // ============================================================
  // Memorize Studio
  // ============================================================
  function renderQuickStrip() {
    const strip = document.getElementById('quickSurahStrip');
    strip.innerHTML = QUICK_SURAHS.map(q =>
      `<button class="quick-chip ${state.currentSurah === q.n ? 'active' : ''}" data-surah="${q.n}">${escapeHtml(q.label)}</button>`
    ).join('');
  }

  function updateBannerProgress(surah) {
    const mem = surahMemorizedCount(surah.n);
    const pct = Math.round((mem / surah.ayahs) * 100);
    document.getElementById('bannerProgressFill').style.width = `${pct}%`;
    document.getElementById('bannerProgressText').textContent = `${mem} / ${surah.ayahs} memorized (${pct}%)`;
  }

  function formatMaskedArabic(cleanText, ayahNum) {
    const mode = state.mode;
    const endMark = state.settings.arabicNumerals
      ? `<span class="ayah-end-mark">﴿${toArabicNum(ayahNum)}﴾</span>`
      : `<span class="ayah-end-mark">(${ayahNum})</span>`;

    if (mode === 'full') {
      return `${escapeHtml(cleanText)} ${endMark}`;
    }

    const words = cleanText.split(/\s+/).filter(Boolean);
    if (mode === 'first') {
      return words.map((w, idx) =>
        idx === 0
          ? `<span class="arabic-word">${escapeHtml(w)}</span>`
          : `<span class="arabic-word masked">${escapeHtml(w)}</span>`
      ).join(' ') + ' ' + endMark;
    }

    if (mode === 'blanks') {
      return words.map((w, idx) =>
        idx % 2 === 1
          ? `<span class="arabic-word masked">${escapeHtml(w)}</span>`
          : `<span class="arabic-word">${escapeHtml(w)}</span>`
      ).join(' ') + ' ' + endMark;
    }

    return `${escapeHtml(cleanText)} ${endMark}`;
  }

  function renderAyahCards(surah, ayahs) {
    const list = document.getElementById('ayahList');
    const from = Math.max(1, Math.min(state.rangeFrom, surah.ayahs));
    const to = Math.max(from, Math.min(state.rangeTo, surah.ayahs));
    state.rangeFrom = from;
    state.rangeTo = to;

    const hintEl = document.getElementById('modeHint');
    if (state.mode === 'full') {
      hintEl.hidden = true;
    } else {
      const messages = {
        first: 'First Word mode — recite the rest of each ayah from memory, then tap the text to peek.',
        blanks: 'Blank Words mode — fill in the hidden words aloud, then tap to verify.',
        hidden: 'Hide All mode — test full recall! Tap an ayah card or press R to reveal.'
      };
      hintEl.textContent = messages[state.mode];
      hintEl.hidden = false;
    }

    const visible = ayahs.filter(a => a.n >= from && a.n <= to);
    const repTarget = state.settings.repTarget || 7;

    list.innerHTML = visible.map(a => {
      const key = ayahKey(surah.n, a.n);
      const isMem = !!state.memorized[key];
      const reps = state.reps[key] || 0;
      const bm = state.bookmarks[key];
      const isRev = revealedAyahs.has(key);
      const isNowPlaying = playingAyah === a.n && isPlaying;
      const isFocused = activeAyah === a.n;
      const cleanAr = stripBismillah(a.ar, surah.n, a.n);
      const displayNum = state.settings.arabicNumerals ? toArabicNum(a.n) : a.n;

      const arabicContent = (state.mode === 'hidden' && !isRev)
        ? `<div class="ayah-hidden-overlay" data-action="reveal" data-ayah="${a.n}">
            <span>Ayah ${a.n} hidden · Tap to reveal & check recall</span>
          </div>`
        : `<div class="ayah-arabic" lang="ar" data-action="reveal" data-ayah="${a.n}" title="${state.mode !== 'full' ? 'Tap to toggle peek' : ''}">${formatMaskedArabic(cleanAr, a.n)}</div>`;

      const showTranslit = state.settings.showTransliteration && a.tr && (state.mode === 'full' || isRev);
      const showTrans = state.settings.showTranslation && a.en && (state.mode === 'full' || isRev);

      const tagLabels = {
        tricky: 'Hard Ayah',
        mutashabihat: 'Mutashabihat',
        tajweed: 'Tajweed',
        reflection: 'Reflection'
      };

      return `
        <article class="ayah-card ${isMem ? 'memorized' : ''} ${isRev ? 'revealed' : ''} ${isNowPlaying ? 'playing' : ''} ${isFocused ? 'active-focus' : ''}" id="ayah-card-${a.n}" data-ayah="${a.n}">
          <div class="ayah-top-row">
            <div class="ayah-meta-left">
              <span class="ayah-rosette" title="Ayah ${a.n}">${displayNum}</span>
              <span class="ayah-page-tag">Juz ${a.juz} · p.${a.page}</span>
              ${bm ? `<span class="ayah-note-pill">${escapeHtml(tagLabels[bm.tag] || 'Note')}</span>` : ''}
            </div>
            <div class="ayah-controls">
              <button class="ayah-action-btn" data-action="play" data-ayah="${a.n}" title="Play from ayah ${a.n}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                <span>${isNowPlaying ? 'Playing' : 'Listen'}</span>
              </button>
              <button class="ayah-action-btn rep-btn ${reps >= repTarget ? 'target-met' : ''}" data-action="rep" data-ayah="${a.n}" title="Click to count repetition (+1). Right-click to reset.">
                <span>${reps}/${repTarget}</span>
              </button>
              ${state.mode !== 'full' ? `
                <button class="ayah-action-btn" data-action="reveal" data-ayah="${a.n}" title="Toggle reveal (R)">
                  <span>${isRev ? 'Hide' : 'Peek'}</span>
                </button>` : ''}
              <button class="ayah-action-btn ${bm ? 'bookmarked' : ''}" data-action="note" data-ayah="${a.n}" title="Bookmark or add note">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="${bm ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
              </button>
              <button class="ayah-action-btn check-btn ${isMem ? 'checked' : ''}" data-action="memorize" data-ayah="${a.n}" title="Mark memorized (M)">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                <span>${isMem ? 'Saved' : 'Memorized'}</span>
              </button>
            </div>
          </div>
          ${arabicContent}
          ${showTranslit ? `<div class="ayah-transliteration">${escapeHtml(a.tr)}</div>` : ''}
          ${showTrans ? `<div class="ayah-translation">${escapeHtml(a.en)}</div>` : ''}
          ${bm?.note ? `<div class="ayah-note-inline"><strong>${escapeHtml(tagLabels[bm.tag] || 'Note')}:</strong> ${escapeHtml(bm.note)}</div>` : ''}
        </article>
      `;
    }).join('');
  }

  async function renderMemorizeStudio(preserveRange = false) {
    const surah = getSurah(state.currentSurah);
    if (!preserveRange) {
      state.rangeFrom = 1;
      state.rangeTo = surah.ayahs;
    } else {
      state.rangeFrom = Math.max(1, Math.min(state.rangeFrom, surah.ayahs));
      state.rangeTo = Math.max(state.rangeFrom, Math.min(state.rangeTo, surah.ayahs));
    }
    activeAyah = Math.max(state.rangeFrom, Math.min(activeAyah, state.rangeTo));

    document.getElementById('toolbarSurahNum').textContent = surah.n;
    document.getElementById('toolbarSurahEn').textContent = surah.en;
    document.getElementById('toolbarSurahMeta').textContent = `${surah.meaning} · ${surah.ayahs} Ayahs`;

    const fromInput = document.getElementById('rangeFrom');
    const toInput = document.getElementById('rangeTo');
    fromInput.max = surah.ayahs;
    toInput.max = surah.ayahs;
    fromInput.value = state.rangeFrom;
    toInput.value = state.rangeTo;

    document.getElementById('bannerType').textContent = surah.type;
    document.getElementById('bannerAyahCount').textContent = `${surah.ayahs} Ayahs`;
    document.getElementById('bannerJuzInfo').textContent = getJuzRangeForSurah(surah);
    document.getElementById('bannerArabic').textContent = surah.ar;
    document.getElementById('bannerEnglish').textContent = surah.en;
    document.getElementById('bannerMeaning').textContent = surah.meaning;
    updateBannerProgress(surah);

    document.getElementById('bismillahBlock').hidden = (surah.n === 1 || surah.n === 9);
    document.getElementById('prevSurahBtn').disabled = surah.n === 1;
    document.getElementById('nextSurahBtn').disabled = surah.n === 114;

    document.querySelectorAll('.studio-toolbar .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });

    renderQuickStrip();
    updatePlayerLabels();

    const listEl = document.getElementById('ayahList');
    if (!surahTextCache[String(surah.n)]) {
      listEl.innerHTML = `<div class="loading-state">Loading Surah ${escapeHtml(surah.en)}…</div>`;
    }

    try {
      const ayahs = await loadSurahText(surah.n);
      if (state.currentSurah !== surah.n) return;
      renderAyahCards(surah, ayahs);
    } catch {
      listEl.innerHTML = `
        <div class="empty-state">
          <p>Could not load Surah ${escapeHtml(surah.en)} right now. Check your internet connection or practice an offline starter surah (Al-Fatiha, Al-Asr, Al-Kawthar, Al-Ikhlas, Al-Falaq, An-Nas).</p>
          <button class="btn-outline-sm" id="retryLoadSurahBtn" style="margin-top:10px">Try Again</button>
        </div>
      `;
      document.getElementById('retryLoadSurahBtn')?.addEventListener('click', () => renderMemorizeStudio(true));
    }
  }

  function selectSurah(surahNum, from = null, to = null) {
    stopAudio();
    const s = getSurah(surahNum);
    const startAyah = from ? Math.max(1, Math.min(from, s.ayahs)) : 1;
    state.currentSurah = s.n;
    state.rangeFrom = startAyah;
    state.rangeTo = to ? Math.max(state.rangeFrom, Math.min(to, s.ayahs)) : s.ayahs;
    activeAyah = state.rangeFrom;
    revealedAyahs.clear();

    if (!FEATURE_FLAGS.SHOW_MEMORIZE_TAB) {
      state.sabaqCoach = { ...state.sabaqCoach, surah: s.n, startAyah };
      coachCurrentAyah = startAyah;
      coachStep = 1;
      coachRecallRevealed = false;
      coachHintVisible = false;
      saveState();
      switchView('sabaq');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    saveState();
    switchView('memorize');
    renderMemorizeStudio(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleMemorized(surahNum, ayahNum) {
    const key = ayahKey(surahNum, ayahNum);
    const prevVal = state.memorized[key];
    const tKey = todayKey();
    if (prevVal) {
      delete state.memorized[key];
      if (typeof prevVal === 'string' && state.dailyLog[prevVal]) {
        state.dailyLog[prevVal].ayahs = Math.max(0, state.dailyLog[prevVal].ayahs - 1);
      }
    } else {
      state.memorized[key] = tKey;
      const log = ensureTodayLog();
      log.ayahs += 1;
    }
    saveState();
    updateSidebarStats();
    const s = getSurah(surahNum);
    updateBannerProgress(s);
    const ayahs = surahTextCache[String(surahNum)];
    if (ayahs) renderAyahCards(s, ayahs);
  }

  function incrementRep(surahNum, ayahNum, reset = false) {
    const key = ayahKey(surahNum, ayahNum);
    if (reset) {
      state.reps[key] = 0;
    } else {
      state.reps[key] = (state.reps[key] || 0) + 1;
      if (state.reps[key] === state.settings.repTarget) {
        showToast(`MashaAllah — ${state.settings.repTarget}× target reached for Ayah ${ayahNum}!`);
      }
    }
    saveState();
    const s = getSurah(surahNum);
    const ayahs = surahTextCache[String(surahNum)];
    if (ayahs) renderAyahCards(s, ayahs);
  }

  // ============================================================
  // Audio Recitation & Hifz Loop Engine
  // ============================================================
  function updatePlayerLabels(customStatus = null) {
    const s = getSurah(state.currentSurah);
    document.getElementById('playerSurahLabel').textContent = s.en;
    const shownAyah = playingAyah || activeAyah || state.rangeFrom;
    document.getElementById('playerAyahLabel').textContent = `Ayah ${shownAyah}`;

    const playIcon = document.querySelector('#playerPlayBtn .icon-play');
    const pauseIcon = document.querySelector('#playerPlayBtn .icon-pause');
    playIcon.style.display = isPlaying ? 'none' : 'block';
    pauseIcon.style.display = isPlaying ? 'block' : 'none';

    const statusEl = document.getElementById('playerStatus');
    if (customStatus) {
      statusEl.textContent = customStatus;
      return;
    }
    if (isPlaying) {
      const rec = DATA.RECITERS.find(r => r.id === state.settings.reciter);
      const aRep = state.settings.ayahRepeat;
      const repLabel = aRep === 0 ? `Rep ${currentAyahRep} (∞)` : aRep > 1 ? `Rep ${currentAyahRep}/${aRep}` : '';
      statusEl.textContent = [repLabel, rec ? rec.name : 'Reciting'].filter(Boolean).join(' · ');
    } else {
      statusEl.textContent = `Range ${state.rangeFrom}–${state.rangeTo} ready`;
    }
  }

  function stopAudio() {
    clearTimeout(gapTimer);
    audioEl.pause();
    isPlaying = false;
    playingAyah = null;
    document.getElementById('playerProgressFill').style.width = '0%';
    document.querySelectorAll('.ayah-card.playing').forEach(el => el.classList.remove('playing'));
    updatePlayerLabels();
  }

  async function playAyah(ayahNum, resetLoopCounters = false) {
    clearTimeout(gapTimer);
    const s = getSurah(state.currentSurah);
    const clamped = Math.max(1, Math.min(ayahNum, s.ayahs));
    if (resetLoopCounters) {
      currentAyahRep = 1;
      currentRangeRep = 1;
    }
    playingAyah = clamped;
    activeAyah = clamped;
    isPlaying = true;
    updatePlayerLabels('Loading recitation…');

    // Highlight card
    document.querySelectorAll('.ayah-card').forEach(el => {
      el.classList.toggle('playing', Number(el.dataset.ayah) === clamped);
      el.classList.toggle('active-focus', Number(el.dataset.ayah) === clamped);
    });
    const card = document.getElementById(`ayah-card-${clamped}`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });

    try {
      const urls = await loadSurahAudio(s.n, state.settings.reciter);
      const url = urls[clamped - 1];
      if (!url) throw new Error('Missing audio URL');
      audioEl.src = url;
      audioEl.playbackRate = state.settings.speed || 1;
      await audioEl.play();
      updatePlayerLabels();
    } catch {
      isPlaying = false;
      updatePlayerLabels('Audio unavailable offline');
      showToast('Could not stream audio. Check your internet connection.');
    }
  }

  function handleAudioEnded() {
    if (!isPlaying) return;
    const aRepTarget = Number(state.settings.ayahRepeat);
    const rRepTarget = Number(state.settings.rangeRepeat);
    const pauseMs = Number(state.settings.pauseSec) * 1000;

    // Count repetition on current ayah automatically when looping
    const advance = () => {
      if (!isPlaying) return;
      if (aRepTarget === 0 || currentAyahRep < aRepTarget) {
        currentAyahRep++;
        playAyah(playingAyah, false);
        return;
      }

      // Move to next ayah in range
      currentAyahRep = 1;
      if (playingAyah < state.rangeTo) {
        playAyah(playingAyah + 1, false);
        return;
      }

      // End of range reached
      if (rRepTarget === 0 || currentRangeRep < rRepTarget) {
        currentRangeRep++;
        playAyah(state.rangeFrom, false);
      } else {
        stopAudio();
        showToast('Recitation range complete.');
      }
    };

    if (pauseMs > 0) {
      updatePlayerLabels(`Recite back · ${state.settings.pauseSec}s pause…`);
      gapTimer = setTimeout(advance, pauseMs);
    } else {
      advance();
    }
  }

  audioEl.addEventListener('ended', handleAudioEnded);
  audioEl.addEventListener('timeupdate', () => {
    if (audioEl.duration) {
      const pct = Math.min(100, (audioEl.currentTime / audioEl.duration) * 100);
      document.getElementById('playerProgressFill').style.width = `${pct}%`;
    }
  });

  // ============================================================
  // Daily Plan (Sabaq · Sabqi · Manzil)
  // ============================================================
  function renderDailyPlan() {
    const today = todayKey();
    const dateFmt = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    document.getElementById('todayDateLabel').textContent = dateFmt;

    const log = state.dailyLog[today] || { ayahs: 0, minutes: 0, sessions: 0 };
    const goal = state.settings.dailyGoal || 5;
    document.getElementById('todayMinutesLabel').textContent = `${log.minutes} min`;
    document.getElementById('planTodayAyahs').textContent = `${log.ayahs} / ${goal}`;

    const doneCount = state.planItems.filter(p => p.doneDate === today).length;
    document.getElementById('planTodayDone').textContent = `${doneCount} / ${state.planItems.length}`;
    document.getElementById('planStreakValue').textContent = `${computeStreak()} days`;

    const pct = Math.min(100, Math.round((log.ayahs / goal) * 100));
    document.getElementById('planDailyBar').style.width = `${pct}%`;

    const renderTier = (tier, elId) => {
      let items = state.planItems.filter(p => p.tier === tier);
      if (tier === 'manzil') {
        const order = { weak: 0, good: 1, solid: 2 };
        items = items.slice().sort((a, b) => (order[a.confidence] ?? 1) - (order[b.confidence] ?? 1));
      }
      const el = document.getElementById(elId);
      if (!items.length) {
        el.innerHTML = `<div class="ssm-empty">No ${tier} items yet. Click "+ Add Revision" to schedule one.</div>`;
        return;
      }
      el.innerHTML = items.map(item => {
        const s = getSurah(item.surah);
        const done = item.doneDate === today;
        const rangeText = `Ayah ${item.from}–${item.to} (${item.to - item.from + 1} ayahs)`;
        return `
          <div class="plan-item ${done ? 'done' : ''}" data-id="${escapeHtml(item.id)}">
            <div class="plan-item-top">
              <button class="plan-checkbox ${done ? 'checked' : ''}" data-plan-action="toggle" data-id="${escapeHtml(item.id)}" aria-label="Mark complete">
                ${done ? '✓' : ''}
              </button>
              <div style="flex:1; min-width:0">
                <div class="plan-item-title">${escapeHtml(s.en)} <span class="muted-text" style="font-weight:400">· ${escapeHtml(s.ar)}</span></div>
                <div class="plan-item-meta">${rangeText}</div>
              </div>
              <button class="icon-btn" style="width:26px;height:26px" data-plan-action="delete" data-id="${escapeHtml(item.id)}" title="Remove">✕</button>
            </div>
            ${item.note ? `<div class="plan-item-note">${escapeHtml(item.note)}</div>` : ''}
            <div class="plan-item-foot">
              <div class="conf-chips">
                <button class="conf-chip ${item.confidence === 'weak' ? 'active weak' : ''}" data-plan-action="conf" data-conf="weak" data-id="${escapeHtml(item.id)}">Needs Work</button>
                <button class="conf-chip ${item.confidence === 'good' ? 'active good' : ''}" data-plan-action="conf" data-conf="good" data-id="${escapeHtml(item.id)}">Good</button>
                <button class="conf-chip ${item.confidence === 'solid' ? 'active solid' : ''}" data-plan-action="conf" data-conf="solid" data-id="${escapeHtml(item.id)}">Solid</button>
              </div>
              <button class="btn-outline-sm" data-plan-action="open" data-id="${escapeHtml(item.id)}">Open →</button>
            </div>
          </div>
        `;
      }).join('');
    };

    renderTier('sabaq', 'sabaqList');
    renderTier('sabqi', 'sabqiList');
    renderTier('manzil', 'manzilList');
  }

  // Focus Timer
  function formatTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateTimerUI() {
    document.getElementById('timerDisplay').textContent = formatTimer(timerRemainingSec);
    document.getElementById('timerStartBtn').textContent = timerRunning ? 'Pause' : 'Start Session';
  }

  function startPauseTimer() {
    if (timerRunning) {
      clearInterval(timerInterval);
      timerRunning = false;
      updateTimerUI();
      return;
    }
    if (timerRemainingSec <= 0) {
      timerRemainingSec = timerDurationSec;
    }
    timerRunning = true;
    updateTimerUI();
    timerInterval = setInterval(() => {
      if (timerRemainingSec > 0) {
        timerRemainingSec--;
        // Log 1 minute every full minute elapsed
        if (timerRemainingSec % 60 === 0 && timerRemainingSec !== timerDurationSec) {
          const log = ensureTodayLog();
          log.minutes += 1;
          saveState();
          const minsLabel = document.getElementById('todayMinutesLabel');
          if (minsLabel) minsLabel.textContent = `${log.minutes} min`;
        }
        updateTimerUI();
      } else {
        clearInterval(timerInterval);
        timerRunning = false;
        timerRemainingSec = timerDurationSec;
        const log = ensureTodayLog();
        log.sessions += 1;
        saveState();
        updateTimerUI();
        showToast('Session complete! May Allah put barakah in your Hifz.');
      }
    }, 1000);
  }

  // ============================================================
  // Progress & 30-Juz Map
  // ============================================================
  let progressFilterState = 'all';
  let progressSearchTerm = '';

  function renderProgress() {
    const memTotal = totalMemorizedCount();
    const pct = ((memTotal / DATA.TOTAL_AYAHS) * 100).toFixed(1);
    const completedSurahs = DATA.SURAHS.filter(s => surahMemorizedCount(s.n) === s.ayahs).length;
    const streak = computeStreak();
    const totalMins = Object.values(state.dailyLog).reduce((acc, d) => acc + (d.minutes || 0), 0);
    const totalSessions = Object.values(state.dailyLog).reduce((acc, d) => acc + (d.sessions || 0), 0);

    document.getElementById('kpiAyahs').textContent = memTotal.toLocaleString();
    document.getElementById('kpiPercent').textContent = `${pct}%`;
    document.getElementById('kpiBar').style.width = `${Math.min(100, Number(pct))}%`;
    document.getElementById('kpiSurahs').textContent = completedSurahs;
    document.getElementById('kpiStreak').textContent = streak;
    document.getElementById('kpiMinutes').textContent = `${totalMins}m`;
    document.getElementById('kpiSessions').textContent = totalSessions;

    // 7-day Activity Chart
    const days = [];
    let maxVal = state.settings.dailyGoal || 5;
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const val = state.dailyLog[key]?.ayahs || 0;
      if (val > maxVal) maxVal = val;
      days.push({
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        val
      });
    }
    document.getElementById('activityChart').innerHTML = days.map(day => {
      const h = Math.round((day.val / maxVal) * 100);
      return `
        <div class="chart-col">
          <div class="chart-val">${day.val}</div>
          <div class="chart-bar-wrap"><div class="chart-bar" style="height:${h}%"></div></div>
          <div class="chart-label">${escapeHtml(day.label)}</div>
        </div>
      `;
    }).join('');

    // Precompute memorized globals for exact Juz calculation
    const memGlobals = new Set();
    Object.keys(state.memorized).forEach(k => {
      if (!state.memorized[k]) return;
      const [sn, an] = k.split(':').map(Number);
      memGlobals.add(globalAyahNum(sn, an));
    });

    document.getElementById('juzGrid').innerHTML = JUZ_BOUNDS.map(j => {
      let count = 0;
      memGlobals.forEach(g => {
        if (g >= j.startG && g <= j.endG) count++;
      });
      const jPct = Math.round((count / j.total) * 100);
      const startS = getSurah(j.startSurah);
      return `
        <button class="juz-card ${jPct === 100 ? 'complete' : ''}" data-open-surah="${j.startSurah}" data-open-ayah="${j.startAyah}">
          <div class="juz-top">
            <span>Juz ${j.juz}</span>
            <span class="juz-pct">${jPct}%</span>
          </div>
          <div class="juz-range">${escapeHtml(startS.en)} ${j.startAyah}</div>
          <div class="progress-track"><div class="progress-fill" style="width:${jPct}%"></div></div>
        </button>
      `;
    }).join('');

    // 114 Surah Grid
    const q = progressSearchTerm.trim().toLowerCase();
    const filtered = DATA.SURAHS.filter(s => {
      const mem = surahMemorizedCount(s.n);
      if (progressFilterState === 'completed' && mem !== s.ayahs) return false;
      if (progressFilterState === 'in_progress' && (mem === 0 || mem === s.ayahs)) return false;
      if (progressFilterState === 'not_started' && mem > 0) return false;
      if (q && !`${s.n} ${s.en} ${s.meaning} ${s.ar}`.toLowerCase().includes(q)) return false;
      return true;
    });

    document.getElementById('surahProgressGrid').innerHTML = filtered.map(s => {
      const mem = surahMemorizedCount(s.n);
      const sPct = Math.round((mem / s.ayahs) * 100);
      return `
        <button class="sp-card" data-open-surah="${s.n}">
          <div class="sp-top">
            <div class="sp-name-group">
              <span class="surah-num-pill">${s.n}</span>
              <div style="min-width:0">
                <div class="sp-name">${escapeHtml(s.en)}</div>
                <div class="sp-sub">${mem} / ${s.ayahs} ayahs (${sPct}%)</div>
              </div>
            </div>
            <span class="sp-ar" lang="ar">${escapeHtml(s.ar.replace('سُورَةُ ', ''))}</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${sPct}%"></div></div>
        </button>
      `;
    }).join('') || `<div class="empty-state" style="grid-column:1/-1">No surahs match that filter.</div>`;
  }

  // ============================================================
  // Hifz Planner Calculator
  // ============================================================
  function renderPlanner() {
    const scope = document.getElementById('plannerGoalSelect').value;
    const pace = Number(document.getElementById('plannerPaceRange').value);
    const daysPerWeek = Number(document.getElementById('plannerDaysRange').value);
    const minsPerAyah = Number(document.getElementById('plannerMinsRange').value);

    document.getElementById('plannerPaceVal').textContent = `${pace} ayah${pace === 1 ? '' : 's'}/day`;
    document.getElementById('plannerDaysVal').textContent = `${daysPerWeek} days/week`;
    document.getElementById('plannerMinsVal').textContent = `${minsPerAyah} min`;

    const scopeCounts = {
      juz30: 564,
      last3: JUZ_BOUNDS.slice(27).reduce((a, j) => a + j.total, 0),
      remaining: Math.max(0, DATA.TOTAL_AYAHS - totalMemorizedCount()),
      full: DATA.TOTAL_AYAHS,
      mulk: 30,
      kahf: 110,
      yasin: 83,
      baqarah: 286
    };

    const ayahs = scopeCounts[scope] ?? 564;
    const sessions = Math.ceil(ayahs / pace);
    const calendarDays = Math.ceil((sessions / daysPerWeek) * 7);
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + calendarDays);

    const sabaqMin = pace * minsPerAyah;
    const sabqiMin = Math.max(10, Math.round(sabaqMin * 0.75));
    const manzilMin = Math.max(15, Math.round(sabaqMin * 1.1));
    const totalDailyMin = sabaqMin + sabqiMin + manzilMin;

    let durText = `${calendarDays} days`;
    if (calendarDays >= 365) {
      const yrs = (calendarDays / 365).toFixed(1);
      durText = `≈ ${yrs} years (${calendarDays} days)`;
    } else if (calendarDays >= 60) {
      const mos = (calendarDays / 30.4).toFixed(1);
      durText = `≈ ${mos} months (${calendarDays} days)`;
    }

    document.getElementById('plannerDate').textContent = ayahs === 0
      ? 'Already Completed!'
      : targetDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    document.getElementById('plannerDuration').textContent = ayahs === 0 ? 'Keep strengthening your Manzil.' : durText;
    document.getElementById('plannerAyahsCount').textContent = ayahs.toLocaleString();
    document.getElementById('plannerSessionsCount').textContent = sessions.toLocaleString();
    document.getElementById('plannerDailyTime').textContent = `${totalDailyMin} min / day`;
    document.getElementById('splitSabaq').textContent = `${sabaqMin} min`;
    document.getElementById('splitSabqi').textContent = `${sabqiMin} min`;
    document.getElementById('splitManzil').textContent = `${manzilMin} min`;
  }

  // ============================================================
  // Due Date Reverse Calculator
  // ============================================================
  let lastDeadlineAyahsPerDay = 0;

  function countRemainingInJuzSlice(startJuzIndex) {
    const startG = JUZ_BOUNDS[startJuzIndex].startG;
    const endG = JUZ_BOUNDS[JUZ_BOUNDS.length - 1].endG;
    const totalInSlice = endG - startG + 1;
    let memInSlice = 0;
    Object.keys(state.memorized).forEach(k => {
      if (!state.memorized[k]) return;
      const [sn, an] = k.split(':').map(Number);
      const g = globalAyahNum(sn, an);
      if (g >= startG && g <= endG) memInSlice++;
    });
    return Math.max(0, totalInSlice - memInSlice);
  }

  function getOrderedRemainingQueue(scope, dir, startSurahNum) {
    let pool = DATA.SURAHS.slice();
    if (scope === 'juz30') {
      pool = pool.filter(s => s.n >= 78);
    } else if (scope === 'last3') {
      pool = pool.filter(s => s.n >= 58);
    }
    if (dir === 'desc') pool.reverse();

    // Rotate pool so it starts at startSurahNum if present
    const startIdx = pool.findIndex(s => s.n === startSurahNum);
    if (startIdx > 0) {
      pool = pool.slice(startIdx).concat(pool.slice(0, startIdx));
    }

    const segments = [];
    for (const s of pool) {
      const rem = scope === 'full' ? s.ayahs : Math.max(0, s.ayahs - surahMemorizedCount(s.n));
      if (rem > 0) segments.push({ surah: s, ayahs: rem });
    }
    return segments;
  }

  function findMilestoneSurah(segments, targetAyahOffset) {
    let acc = 0;
    for (const seg of segments) {
      acc += seg.ayahs;
      if (acc >= targetAyahOffset) return seg.surah;
    }
    return segments[segments.length - 1]?.surah || null;
  }

  function renderDeadline() {
    const dateInput = document.getElementById('deadlineDateInput');
    const scopeSel = document.getElementById('deadlineScopeSelect');
    const daysRange = document.getElementById('deadlineDaysRange');
    const emptyEl = document.getElementById('deadlineEmptyState');
    const outEl = document.getElementById('deadlineOutput');
    const msCard = document.getElementById('deadlineMilestonesCard');
    const applyBtn = document.getElementById('applyDeadlineGoalBtn');
    const warnEl = document.getElementById('deadlineWarning');

    // Update top setup summary synced with onboarding info
    const completedSurahs = DATA.SURAHS.filter(s => surahMemorizedCount(s.n) === s.ayahs).length;
    const totalMem = totalMemorizedCount();
    const totalQuranLeft = Math.max(0, DATA.TOTAL_AYAHS - totalMem);
    const dir = state.direction === 'desc' ? 'desc' : 'asc';
    const startSurah = getSurah(state.sabaqCoach?.surah || state.currentSurah || (dir === 'desc' ? 114 : 1));

    document.getElementById('deadlineFinishedSurahs').textContent = `${completedSurahs} surah${completedSurahs === 1 ? '' : 's'} · ${totalMem.toLocaleString()} ayahs`;
    document.getElementById('deadlineDirectionLabel').textContent = dir === 'desc' ? 'Back (114 → 1)' : 'Front (1 → 114)';
    document.getElementById('deadlineStartSurahLabel').textContent = `${startSurah.n}. ${startSurah.en}`;
    document.getElementById('deadlineQuranLeftLabel').textContent = `${totalQuranLeft.toLocaleString()} ayahs`;

    const minDate = new Date();
    minDate.setDate(minDate.getDate() + 1);
    dateInput.min = `${minDate.getFullYear()}-${String(minDate.getMonth() + 1).padStart(2, '0')}-${String(minDate.getDate()).padStart(2, '0')}`;

    const rawDate = dateInput.value;
    const scope = scopeSel.value;
    const daysPerWeek = Number(daysRange.value);
    document.getElementById('deadlineDaysVal').textContent = `${daysPerWeek} days/week`;

    if (!rawDate) {
      emptyEl.hidden = false;
      outEl.hidden = true;
      msCard.hidden = true;
      applyBtn.disabled = true;
      lastDeadlineAyahsPerDay = 0;
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [y, m, d] = rawDate.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    target.setHours(0, 0, 0, 0);

    const daysLeft = Math.round((target - today) / (1000 * 60 * 60 * 24));
    const scopeTotals = {
      remaining: totalQuranLeft,
      full: DATA.TOTAL_AYAHS,
      juz30: countRemainingInJuzSlice(29),
      last3: countRemainingInJuzSlice(27)
    };
    const ayahsLeft = scopeTotals[scope] ?? totalQuranLeft;

    emptyEl.hidden = true;
    outEl.hidden = false;

    if (daysLeft <= 0) {
      lastDeadlineAyahsPerDay = 0;
      applyBtn.disabled = true;
      msCard.hidden = true;
      document.getElementById('deadlineAyahsPerDay').textContent = '—';
      document.getElementById('deadlineExactNote').textContent = 'Pick a date in the future to calculate your daily target.';
      document.getElementById('deadlineDaysLeft').textContent = '0';
      document.getElementById('deadlineStudyDays').textContent = '0';
      document.getElementById('deadlineAyahsLeft').textContent = ayahsLeft.toLocaleString();
      document.getElementById('deadlinePagesPerDay').textContent = '—';
      document.getElementById('deadlineLinesPerDay').textContent = '—';
      document.getElementById('deadlineDailyMins').textContent = '—';
      const badge = document.getElementById('deadlinePaceBadge');
      badge.textContent = 'Past Due';
      badge.className = 'pace-badge intense';
      warnEl.hidden = false;
      warnEl.textContent = 'That due date is today or has already passed. Choose a future date to plan comfortably.';
      return;
    }

    if (ayahsLeft === 0) {
      lastDeadlineAyahsPerDay = 0;
      applyBtn.disabled = true;
      msCard.hidden = true;
      document.getElementById('deadlineAyahsPerDay').textContent = '0';
      document.getElementById('deadlineExactNote').textContent = 'MashaAllah — you have already completed this scope!';
      document.getElementById('deadlineDaysLeft').textContent = daysLeft.toLocaleString();
      document.getElementById('deadlineStudyDays').textContent = Math.max(1, Math.floor((daysLeft * daysPerWeek) / 7)).toLocaleString();
      document.getElementById('deadlineAyahsLeft').textContent = '0';
      document.getElementById('deadlinePagesPerDay').textContent = '0';
      document.getElementById('deadlineLinesPerDay').textContent = '0';
      document.getElementById('deadlineDailyMins').textContent = '0m';
      const badge = document.getElementById('deadlinePaceBadge');
      badge.textContent = 'Completed';
      badge.className = 'pace-badge';
      warnEl.hidden = true;
      return;
    }

    const studyDays = Math.max(1, Math.floor((daysLeft * daysPerWeek) / 7));
    const exactPerStudyDay = ayahsLeft / studyDays;
    const perStudyDay = Math.ceil(exactPerStudyDay);
    const exactPerCalendar = ayahsLeft / daysLeft;
    const pagesPerDay = (exactPerStudyDay * (604 / DATA.TOTAL_AYAHS));
    const linesPerDay = pagesPerDay * 15;
    const estMins = Math.round(perStudyDay * 3.5);

    lastDeadlineAyahsPerDay = perStudyDay;
    applyBtn.disabled = false;

    document.getElementById('deadlineAyahsPerDay').textContent = perStudyDay.toLocaleString();
    document.getElementById('deadlineExactNote').textContent = daysPerWeek < 7
      ? `Exact pace: ${exactPerStudyDay.toFixed(1)} ayahs/study day (${exactPerCalendar.toFixed(1)}/calendar day including rest days)`
      : `Exact average: ${exactPerStudyDay.toFixed(1)} ayahs/day — rounded up to ${perStudyDay} so you finish on time.`;

    document.getElementById('deadlineDaysLeft').textContent = daysLeft.toLocaleString();
    document.getElementById('deadlineStudyDays').textContent = studyDays.toLocaleString();
    document.getElementById('deadlineAyahsLeft').textContent = ayahsLeft.toLocaleString();
    document.getElementById('deadlinePagesPerDay').textContent = pagesPerDay < 1 ? pagesPerDay.toFixed(2) : pagesPerDay.toFixed(1);
    document.getElementById('deadlineLinesPerDay').textContent = linesPerDay < 1 ? linesPerDay.toFixed(1) : Math.round(linesPerDay).toString();
    document.getElementById('deadlineDailyMins').textContent = estMins >= 60 ? `${(estMins / 60).toFixed(1)}h` : `${estMins}m`;

    const badge = document.getElementById('deadlinePaceBadge');
    if (perStudyDay <= 10) {
      badge.textContent = 'Comfortable Pace';
      badge.className = 'pace-badge';
      warnEl.hidden = true;
    } else if (perStudyDay <= 25) {
      badge.textContent = 'Dedicated Pace';
      badge.className = 'pace-badge moderate';
      warnEl.hidden = true;
    } else {
      badge.textContent = 'Intensive Pace';
      badge.className = 'pace-badge intense';
      warnEl.hidden = false;
      warnEl.textContent = `${perStudyDay} ayahs/day is a heavy memorization load — remember to protect daily Sabqi & Manzil revision, or extend your due date slightly.`;
    }

    // Milestones (25%, 50%, 75%, 100%) following your actual direction & start surah
    const segments = getOrderedRemainingQueue(scope, dir, startSurah.n);
    const fmt = { month: 'short', day: 'numeric', year: 'numeric' };
    msCard.hidden = false;
    document.getElementById('deadlineMilestoneSub').textContent = `${dir === 'desc' ? 'Backwards from' : 'Forward from'} ${startSurah.n}. ${startSurah.en} · Target: ${target.toLocaleDateString(undefined, fmt)}`;
    document.getElementById('deadlineMilestones').innerHTML = [0.25, 0.5, 0.75, 1].map(frac => {
      const mDate = new Date(today);
      mDate.setDate(mDate.getDate() + Math.round(daysLeft * frac));
      const mAyahs = Math.round(ayahsLeft * frac);
      const reachedSurah = findMilestoneSurah(segments, mAyahs);
      const isFinal = frac === 1;
      return `
        <div class="milestone-card ${isFinal ? 'final' : ''}">
          <span class="milestone-pct">${isFinal ? 'Khatam · 100%' : `${Math.round(frac * 100)}% Milestone`}</span>
          <span class="milestone-date">${mDate.toLocaleDateString(undefined, fmt)}</span>
          ${reachedSurah ? `<span class="milestone-surah">${isFinal ? 'Finish at' : 'Reach'} ${reachedSurah.n}. ${escapeHtml(reachedSurah.en)}</span>` : ''}
          <span class="milestone-sub">${mAyahs.toLocaleString()} new ayahs completed</span>
        </div>
      `;
    }).join('');
  }

  // ============================================================
  // Google Sign-In & Cloud Firestore Sync (Firebase Web SDK)
  // ============================================================
  const FB_CONFIG_KEY = 'noor_hifz_firebase_config_v1';
  const FB_SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.2';
  let fbAuth = null;
  let fbDb = null;
  let fbUser = null;
  let fbReadyPromise = null;
  let cloudSyncTimer = null;
  let isApplyingCloudState = false;

  function getSavedFirebaseConfig() {
    if (window.NOOR_HIFZ_FIREBASE_CONFIG && window.NOOR_HIFZ_FIREBASE_CONFIG.apiKey) {
      return window.NOOR_HIFZ_FIREBASE_CONFIG;
    }
    try {
      const raw = localStorage.getItem(FB_CONFIG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.apiKey && parsed.projectId ? parsed : null;
    } catch {
      return null;
    }
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve();
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => {
        s.dataset.loaded = '1';
        resolve();
      };
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  function setAuthMessage(msg, isOk = false) {
    const el = document.getElementById('authErrorMsg');
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = msg;
    el.classList.toggle('ok', isOk);
  }

  function isCurrentUserAdmin() {
    if (!fbUser || !fbUser.email || fbUser.emailVerified !== true) return false;
    const admins = Array.isArray(window.NOOR_HIFZ_ADMIN_EMAILS) ? window.NOOR_HIFZ_ADMIN_EMAILS : [];
    const email = String(fbUser.email).trim().toLowerCase();
    return admins.some(a => String(a || '').trim().toLowerCase() === email);
  }

  function buildUserSummary() {
    const completedSurahs = DATA.SURAHS.filter(s => surahMemorizedCount(s.n) === s.ayahs).length;
    const memorizedAyahs = Math.min(DATA.TOTAL_AYAHS, totalMemorizedCount());
    const totalMinutes = Math.min(1000000, Object.values(state.dailyLog).reduce((acc, d) => acc + Math.max(0, Math.floor(Number(d.minutes || 0))), 0));
    const currentSurah = Math.max(1, Math.min(114, Math.floor(Number(state.sabaqCoach?.surah || state.currentSurah || 1))));
    const summary = {
      displayName: String(fbUser.displayName || 'Learner').slice(0, 120),
      email: String(fbUser.email || '').slice(0, 200),
      memorizedAyahs,
      completedSurahs,
      currentSurah,
      direction: state.direction === 'desc' ? 'desc' : 'asc',
      streak: Math.min(10000, Math.max(0, Math.floor(computeStreak()))),
      totalMinutes,
      dailyGoal: Math.min(DATA.TOTAL_AYAHS, Math.max(1, Math.floor(Number(state.settings.dailyGoal || 5)))),
      deadlineDate: String(state.settings.deadlineDate || '').slice(0, 20),
      onboardingComplete: !!state.onboardingComplete,
      lastActiveAt: Date.now(),
      joinedAt: Number(state.joinedAt || Date.now())
    };
    return summary;
  }

  function updateAuthUI(syncStatusText = null) {
    const labelEl = document.getElementById('sidebarAuthLabel');
    const statusEl = document.getElementById('sidebarSyncStatus');
    const avatarEl = document.getElementById('sidebarAvatar');
    const gIcon = document.getElementById('sidebarGoogleIcon');
    const signedInBox = document.getElementById('authSignedInView');
    const signedOutBox = document.getElementById('authSignedOutView');
    const adminNavBtn = document.getElementById('adminNavBtn');

    if (adminNavBtn) {
      adminNavBtn.hidden = !isCurrentUserAdmin();
    }

    if (fbUser) {
      const displayName = fbUser.displayName || 'Google Account';
      const safePhoto = safeHttpsUrl(fbUser.photoURL);
      labelEl.textContent = displayName;
      statusEl.textContent = syncStatusText || 'Cloud sync active';
      if (safePhoto) {
        avatarEl.style.backgroundImage = `url("${safePhoto.replace(/"/g, '%22')}")`;
        avatarEl.hidden = false;
        gIcon.style.display = 'none';
      } else {
        avatarEl.hidden = true;
        gIcon.style.display = 'block';
      }
      signedInBox.hidden = false;
      signedOutBox.hidden = true;
      document.getElementById('authProfileAvatar').src = safePhoto;
      document.getElementById('authProfileName').textContent = displayName;
      document.getElementById('authProfileEmail').textContent = fbUser.email || '';
      document.getElementById('authSyncDetail').textContent = syncStatusText || 'Synced with Google Cloud';
    } else {
      const cfg = getSavedFirebaseConfig();
      labelEl.textContent = 'Sign in with Google';
      statusEl.textContent = syncStatusText || (cfg ? 'Ready to sign in' : 'Saved locally');
      avatarEl.hidden = true;
      gIcon.style.display = 'block';
      signedInBox.hidden = true;
      signedOutBox.hidden = false;
      if (activeView === 'admin') switchView('memorize');
    }
  }

  function mergeStates(local, remote) {
    if (!remote) return local;
    const def = createDefaultState();
    const mergedMemorized = { ...(remote.memorized || {}), ...(local.memorized || {}) };
    const mergedReps = { ...(remote.reps || {}) };
    Object.entries(local.reps || {}).forEach(([k, v]) => {
      mergedReps[k] = Math.max(Number(mergedReps[k] || 0), Number(v || 0));
    });
    const mergedLog = { ...(remote.dailyLog || {}) };
    Object.entries(local.dailyLog || {}).forEach(([day, entry]) => {
      const r = mergedLog[day] || { ayahs: 0, minutes: 0, sessions: 0 };
      mergedLog[day] = {
        ayahs: Math.max(Number(r.ayahs || 0), Number(entry.ayahs || 0)),
        minutes: Math.max(Number(r.minutes || 0), Number(entry.minutes || 0)),
        sessions: Math.max(Number(r.sessions || 0), Number(entry.sessions || 0))
      };
    });
    const mergedBookmarks = { ...(remote.bookmarks || {}), ...(local.bookmarks || {}) };
    const localTime = Number(local.updatedAt || 0);
    const remoteTime = Number(remote.updatedAt || 0);
    const newer = remoteTime > localTime ? remote : local;
    return {
      ...def,
      ...newer,
      onboardingComplete: !!(local.onboardingComplete || remote.onboardingComplete),
      settings: { ...def.settings, ...(remote.settings || {}), ...(newer.settings || {}) },
      sabaqCoach: { ...def.sabaqCoach, ...(newer.sabaqCoach || {}) },
      memorized: mergedMemorized,
      reps: mergedReps,
      dailyLog: mergedLog,
      bookmarks: mergedBookmarks,
      updatedAt: Math.max(localTime, remoteTime, Date.now())
    };
  }

  async function initFirebaseIfConfigured() {
    const cfg = getSavedFirebaseConfig();
    if (!cfg) return false;
    if (fbReadyPromise) return fbReadyPromise;

    fbReadyPromise = (async () => {
      await loadScriptOnce(`${FB_SDK_BASE}/firebase-app-compat.js`);
      await loadScriptOnce(`${FB_SDK_BASE}/firebase-auth-compat.js`);
      await loadScriptOnce(`${FB_SDK_BASE}/firebase-firestore-compat.js`);

      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(cfg);
      }
      fbAuth = window.firebase.auth();
      fbDb = window.firebase.firestore();

      fbAuth.onAuthStateChanged(async user => {
        fbUser = user || null;
        updateAuthUI(fbUser ? 'Syncing…' : null);
        if (fbUser) {
          await syncWithCloud(true);
        }
      });
      return true;
    })().catch(err => {
      fbReadyPromise = null;
      throw err;
    });

    return fbReadyPromise;
  }

  async function syncWithCloud(isInitialMerge = false) {
    if (!fbUser || !fbDb) return;
    const docRef = fbDb.collection('users').doc(fbUser.uid).collection('hifz').doc('state');
    try {
      updateAuthUI('Syncing…');
      if (isInitialMerge) {
        const snap = await docRef.get();
        if (snap.exists) {
          const remoteState = stripDangerousKeys(snap.data());
          const merged = mergeStates(state, remoteState);
          isApplyingCloudState = true;
          state = merged;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          isApplyingCloudState = false;
          applyTheme();
          applyArabicSize();
          initSelectors();
          updateSidebarStats();
          renderMemorizeStudio(true);
          if (activeView === 'home') renderHome();
          if (activeView === 'sabaq') renderSabaqCoach();
          if (activeView === 'plan') renderDailyPlan();
          if (activeView === 'progress') renderProgress();
          if (activeView === 'deadline') renderDeadline();
          if (activeView === 'bookmarks') renderBookmarks();
        }
      }
      if (!state.joinedAt) state.joinedAt = Date.now();
      const payload = { ...state, updatedAt: Date.now() };
      await docRef.set(payload, { merge: false });
      // Also write validated per-user summary document for owner & verified admin dashboard
      const summaryRef = fbDb.collection('users').doc(fbUser.uid);
      await summaryRef.set(buildUserSummary(), { merge: true });
      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      updateAuthUI(`Synced at ${timeLabel}`);
    } catch (err) {
      updateAuthUI('Sync paused (check rules/network)');
      setAuthMessage(`Cloud sync error: ${err?.message || 'Unable to reach Firestore'}`);
    }
  }

  function scheduleCloudSync() {
    if (isApplyingCloudState || !fbUser || !fbDb) return;
    state.updatedAt = Date.now();
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      syncWithCloud(false);
    }, 1200);
  }

  async function handleGoogleSignIn() {
    setAuthMessage('');
    const cfg = getSavedFirebaseConfig();
    if (!cfg) {
      document.getElementById('authSetupDetails').open = true;
      setAuthMessage('Connect your Firebase project config below once to enable real Google Sign-In & cloud sync.');
      return;
    }
    const btn = document.getElementById('googleSignInBtn');
    btn.disabled = true;
    try {
      await initFirebaseIfConfigured();
      const provider = new window.firebase.auth.GoogleAuthProvider();
      await fbAuth.signInWithPopup(provider);
      setAuthMessage('Signed in! Syncing your Hifz progress…', true);
      showToast('Signed in with Google.');
      closeModal('authModal');
    } catch (err) {
      setAuthMessage(err?.message || 'Google Sign-In was cancelled or blocked.');
    } finally {
      btn.disabled = false;
    }
  }

  // ============================================================
  // Sabaq Coach (Guided Daily Practice)
  // ============================================================
  let coachStep = 1; // 1: listen, 2: repeat, 3: recall, 4: link
  let coachCurrentAyah = null;
  let coachRecallRevealed = false;
  let coachHintVisible = false;
  let coachBonusMode = false;
  let coachShowTrans = true;

  function getCoachSurah() {
    return getSurah(state.sabaqCoach?.surah || state.currentSurah || 1);
  }

  function computeCoachQueue(surah) {
    const todayLog = state.dailyLog[todayKey()] || { ayahs: 0 };
    const goal = Math.max(1, state.settings.dailyGoal || 5);
    const remaining = Math.max(0, goal - todayLog.ayahs);
    const start = Math.max(1, Math.min(state.sabaqCoach?.startAyah || 1, surah.ayahs));
    const queue = [];

    // Include up to `remaining` (or 1 in bonus mode) unmemorized ayahs starting at startAyah
    const targetCount = remaining > 0 ? remaining : (coachBonusMode ? 1 : 0);
    for (let i = start; i <= surah.ayahs && queue.length < targetCount; i++) {
      if (!state.memorized[ayahKey(surah.n, i)]) {
        queue.push(i);
      }
    }
    // If remaining unmemorized ayahs after start are fewer than targetCount, wrap back to earlier unmemorized ayahs in this surah
    if (queue.length < targetCount) {
      for (let i = 1; i < start && queue.length < targetCount; i++) {
        if (!state.memorized[ayahKey(surah.n, i)]) {
          queue.push(i);
        }
      }
    }
    return { goal, doneToday: todayLog.ayahs, remaining, queue };
  }

  async function playCoachAudio(surahNum, ayahNum) {
    try {
      stopAudio();
      const urls = await loadSurahAudio(surahNum, state.settings.reciter);
      const url = urls[ayahNum - 1];
      if (!url) throw new Error('Missing audio URL');
      audioEl.src = url;
      audioEl.playbackRate = state.settings.speed || 1;
      await audioEl.play();
      showToast(`Playing ${getSurah(surahNum).en} · Ayah ${ayahNum}`);
    } catch {
      showToast('Could not stream recitation audio right now.');
    }
  }

  async function renderSabaqCoach() {
    const surah = getCoachSurah();
    const sel = document.getElementById('sabaqSurahSelect');
    if (sel.options.length !== DATA.SURAHS.length) {
      sel.innerHTML = DATA.SURAHS.map(s =>
        `<option value="${s.n}">${s.n}. ${escapeHtml(s.en)} (${s.ayahs})</option>`
      ).join('');
    }
    sel.value = String(surah.n);

    const startInput = document.getElementById('sabaqStartAyahInput');
    startInput.max = surah.ayahs;
    startInput.value = String(Math.max(1, Math.min(state.sabaqCoach?.startAyah || 1, surah.ayahs)));

    const repSel = document.getElementById('sabaqRepTargetSelect');
    repSel.value = String(state.sabaqCoach?.repTarget || 7);

    const { goal, doneToday, remaining, queue } = computeCoachQueue(surah);
    const pct = Math.min(100, Math.round((doneToday / goal) * 100));

    document.getElementById('coachDoneToday').textContent = doneToday;
    document.getElementById('coachGoalTotal').textContent = goal;
    document.getElementById('coachGoalBar').style.width = `${pct}%`;

    const pill = document.getElementById('coachRemainingPill');
    if (remaining === 0) {
      pill.textContent = 'Daily goal reached!';
      pill.classList.add('done');
    } else {
      pill.textContent = `${remaining} left today`;
      pill.classList.remove('done');
    }

    const stage = document.getElementById('coachStageCard');
    const strip = document.getElementById('coachQueueStrip');

    // Celebration view when daily goal is reached (and not in bonus mode)
    if (remaining === 0 && !coachBonusMode) {
      strip.innerHTML = `<span class="muted-text">All ${goal} target ayahs completed for today.</span>`;
      stage.innerHTML = `
        <div class="coach-celebrate">
          <div class="coach-celebrate-icon" aria-hidden="true">🌙</div>
          <h2>MashaAllah — Daily Goal Complete!</h2>
          <p>You completed <strong>${doneToday} / ${goal} ayahs</strong> today and kept your <strong>${computeStreak()}-day streak</strong> alive. Lock it in by reviewing your recent Sabqi or add a bonus ayah.</p>
          <div class="coach-celebrate-actions">
            <button class="btn-primary-sm" data-coach-action="bonus">Practice Bonus Ayah (+1)</button>
            <button class="btn-outline-sm" data-coach-action="goto-plan">Review Sabqi & Manzil</button>
            <button class="btn-subtle" data-coach-action="goto-progress">View Progress Map</button>
          </div>
        </div>
      `;
      return;
    }

    // All ayahs in this surah already memorized
    if (queue.length === 0) {
      strip.innerHTML = '';
      const dir = state.direction === 'desc' ? -1 : 1;
      let nextSurah = null;
      for (let n = surah.n + dir; n >= 1 && n <= 114; n += dir) {
        if (surahMemorizedCount(n) < getSurah(n).ayahs) {
          nextSurah = getSurah(n);
          break;
        }
      }
      if (!nextSurah) {
        for (let n = (dir === -1 ? 114 : 1); n >= 1 && n <= 114; n += dir) {
          if (surahMemorizedCount(n) < getSurah(n).ayahs) {
            nextSurah = getSurah(n);
            break;
          }
        }
      }
      stage.innerHTML = `
        <div class="coach-celebrate">
          <div class="coach-celebrate-icon" aria-hidden="true">✨</div>
          <h2>Surah ${escapeHtml(surah.en)} Complete!</h2>
          <p>Every ayah in ${escapeHtml(surah.en)} is marked memorized.${nextSurah ? ` Ready to move on to Surah ${escapeHtml(nextSurah.en)}?` : ' You have completed the entire Quran!'}</p>
          <div class="coach-celebrate-actions">
            ${nextSurah ? `<button class="btn-primary-sm" data-coach-action="next-surah" data-next="${nextSurah.n}">Start ${escapeHtml(nextSurah.en)} (${nextSurah.n}) →</button>` : ''}
            <button class="btn-outline-sm" data-coach-action="goto-progress">View 30-Juz Progress</button>
          </div>
        </div>
      `;
      return;
    }

    if (!coachCurrentAyah || !queue.includes(coachCurrentAyah)) {
      coachCurrentAyah = queue[0];
      coachStep = 1;
      coachRecallRevealed = false;
      coachHintVisible = false;
    }

    strip.innerHTML = `<span class="muted-text" style="margin-right:4px">Today's queue:</span>` + queue.map(num => {
      const active = num === coachCurrentAyah;
      return `<button class="queue-pill ${active ? 'active' : ''}" data-coach-ayah="${num}">${surah.en} ${num}</button>`;
    }).join('');

    if (!surahTextCache[String(surah.n)]) {
      stage.innerHTML = `<div class="loading-state">Loading Surah ${escapeHtml(surah.en)}…</div>`;
      try {
        await loadSurahText(surah.n);
      } catch {
        stage.innerHTML = `<div class="empty-state">Could not load Surah ${escapeHtml(surah.en)}. Check your connection and try again.</div>`;
        return;
      }
      if (activeView !== 'sabaq') return;
    }

    const ayahs = surahTextCache[String(surah.n)];
    const ayahObj = ayahs.find(a => a.n === coachCurrentAyah);
    const prevObj = coachCurrentAyah > 1 ? ayahs.find(a => a.n === coachCurrentAyah - 1) : null;
    if (!ayahObj) return;

    const cleanAr = stripBismillah(ayahObj.ar, surah.n, ayahObj.n);
    const prevCleanAr = prevObj ? stripBismillah(prevObj.ar, surah.n, prevObj.n) : '';
    const words = cleanAr.split(/\s+/).filter(Boolean);
    const firstWord = words[0] || '';
    const key = ayahKey(surah.n, ayahObj.n);
    const repCount = state.reps[key] || 0;
    const repTarget = state.sabaqCoach?.repTarget || 7;
    const endMark = state.settings.arabicNumerals ? `﴿${toArabicNum(ayahObj.n)}﴾` : `(${ayahObj.n})`;

    const stepDefs = [
      { n: 1, label: 'Listen & Read' },
      { n: 2, label: 'Repeat Aloud' },
      { n: 3, label: 'Recall Test' },
      { n: 4, label: 'Link & Save' }
    ];

    const stepsHtml = `<div class="coach-steps">${stepDefs.map(sd =>
      `<button class="coach-step ${coachStep === sd.n ? 'active' : ''} ${coachStep > sd.n ? 'completed' : ''}" data-coach-step="${sd.n}">
        <span class="coach-step-num">${coachStep > sd.n ? '✓' : sd.n}</span>
        <span>${sd.label}</span>
      </button>`
    ).join('')}</div>`;

    const metaHtml = `
      <div class="coach-ayah-meta">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="ayah-rosette">${state.settings.arabicNumerals ? toArabicNum(ayahObj.n) : ayahObj.n}</span>
          <strong>${escapeHtml(surah.en)} · Ayah ${ayahObj.n}</strong>
          <span class="muted-text">Juz ${ayahObj.juz} · p.${ayahObj.page}</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <button class="btn-outline-sm" data-coach-action="play">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            Listen
          </button>
          <button class="btn-subtle" data-coach-action="toggle-trans">${coachShowTrans ? 'Hide Meaning' : 'Show Meaning'}</button>
        </div>
      </div>
    `;

    let bodyHtml = '';
    if (coachStep === 1) {
      bodyHtml = `
        <div class="coach-ayah-box">
          <div class="coach-arabic" lang="ar">${escapeHtml(cleanAr)} <span class="ayah-end-mark">${endMark}</span></div>
          ${coachShowTrans && ayahObj.en ? `<div class="coach-translation">${escapeHtml(ayahObj.en)}</div>` : ''}
        </div>
        <p class="coach-instruction">Step 1: Listen carefully to the recitation and read the ayah slowly with proper tajweed and meaning.</p>
        <div class="coach-actions-bar">
          <button class="btn-subtle" data-coach-action="skip">Skip Ayah</button>
          <button class="btn-primary-sm" data-coach-action="step" data-next-step="2">Next: Repeat Aloud →</button>
        </div>
      `;
    } else if (coachStep === 2) {
      bodyHtml = `
        <div class="coach-ayah-box">
          <div class="coach-arabic" lang="ar">${escapeHtml(cleanAr)} <span class="ayah-end-mark">${endMark}</span></div>
          ${coachShowTrans && ayahObj.en ? `<div class="coach-translation">${escapeHtml(ayahObj.en)}</div>` : ''}
        </div>
        <div class="coach-rep-area">
          <button class="coach-rep-circle ${repCount >= repTarget ? 'done' : ''}" data-coach-action="tap-rep">
            <strong>${repCount}/${repTarget}</strong>
            <span>Tap to count</span>
          </button>
          <span class="muted-text">${repCount >= repTarget ? 'MashaAllah! Target repetitions reached.' : `Recite aloud slowly ${repTarget} times while looking, then without peeking.`}</span>
        </div>
        <div class="coach-actions-bar">
          <button class="btn-subtle" data-coach-action="step" data-next-step="1">← Back</button>
          <div class="coach-actions-group">
            <button class="btn-outline-sm" data-coach-action="reset-rep">Reset Count</button>
            <button class="btn-primary-sm" data-coach-action="step" data-next-step="3">Next: Recall Test →</button>
          </div>
        </div>
      `;
    } else if (coachStep === 3) {
      bodyHtml = `
        <div class="coach-ayah-box">
          ${coachRecallRevealed
            ? `<div class="coach-arabic" lang="ar">${escapeHtml(cleanAr)} <span class="ayah-end-mark">${endMark}</span></div>
               ${coachShowTrans && ayahObj.en ? `<div class="coach-translation">${escapeHtml(ayahObj.en)}</div>` : ''}`
            : coachHintVisible
              ? `<div class="coach-arabic" lang="ar">${escapeHtml(firstWord)} <span class="muted-text" style="font-size:0.75em">• • •</span></div>
                 <p class="muted-text" style="margin:6px 0 0">First word hint shown — finish reciting the ayah from memory.</p>`
              : `<div style="padding:26px 12px">
                   <div style="font-size:15px;font-weight:600;color:var(--ink);margin-bottom:6px">Ayah ${ayahObj.n} is hidden</div>
                   <p class="muted-text" style="margin:0">Recite it aloud from memory, then tap Reveal & Check below.</p>
                 </div>`
          }
        </div>
        <p class="coach-instruction">${coachRecallRevealed ? 'Did you recite the entire ayah cleanly without hesitation?' : 'Test yourself without looking before marking it memorized.'}</p>
        <div class="coach-actions-bar">
          <button class="btn-subtle" data-coach-action="step" data-next-step="2">← Repeat More</button>
          <div class="coach-actions-group">
            ${!coachRecallRevealed
              ? `<button class="btn-outline-sm" data-coach-action="toggle-hint">${coachHintVisible ? 'Hide Hint' : '1st Word Hint'}</button>
                 <button class="btn-primary-sm" data-coach-action="reveal">Reveal & Check</button>`
              : `<button class="btn-outline-sm" data-coach-action="retry-step2">Needs Another Try</button>
                 <button class="btn-primary-sm" data-coach-action="step" data-next-step="4">Recited Cleanly →</button>`
            }
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="coach-ayah-box">
          ${prevObj
            ? `<div class="coach-prev-ayah">
                 <div class="coach-link-label">Previous Ayah (${prevObj.n})</div>
                 <div class="coach-arabic" lang="ar" style="font-size:calc(var(--arabic-size) - 2px)">${escapeHtml(prevCleanAr)} <span class="ayah-end-mark">${state.settings.arabicNumerals ? `﴿${toArabicNum(prevObj.n)}﴾` : `(${prevObj.n})`}</span></div>
               </div>`
            : `<div class="coach-link-label">Opening Ayah of ${escapeHtml(surah.en)}</div>`
          }
          <div class="coach-link-label">${prevObj ? `Connect with New Ayah (${ayahObj.n})` : `New Ayah (${ayahObj.n})`}</div>
          <div class="coach-arabic" lang="ar">${escapeHtml(cleanAr)} <span class="ayah-end-mark">${endMark}</span></div>
        </div>
        <p class="coach-instruction">${prevObj ? 'Recite both ayahs together twice to lock the transition between them (rabt), then save!' : 'Recite this opening ayah once more with confidence, then mark it memorized.'}</p>
        <div class="coach-actions-bar">
          <button class="btn-subtle" data-coach-action="step" data-next-step="3">← Back</button>
          <button class="btn-primary-sm" data-coach-action="complete-ayah">Mark Memorized & Next →</button>
        </div>
      `;
    }

    stage.innerHTML = stepsHtml + metaHtml + bodyHtml;
    updateAiContextUI();
  }

  // ============================================================
  // Sabaq Coach — My AI Doubt Helper (Built-in + Gemini API)
  // ============================================================
  const AI_CONFIG_KEY = 'noor_hifz_ai_config_v1';
  let aiChatHistory = []; // [{ role: 'user' | 'assistant', text: string, isError?: boolean }]
  let aiBusy = false;

  function getAiConfig() {
    try {
      const raw = localStorage.getItem(AI_CONFIG_KEY);
      if (!raw) return { apiKey: '', model: 'gemini-3.8-flash' };
      const parsed = JSON.parse(raw);
      return {
        apiKey: String(parsed.apiKey || '').trim(),
        model: String(parsed.model || 'gemini-3.8-flash').trim()
      };
    } catch {
      return { apiKey: '', model: 'gemini-3.8-flash' };
    }
  }

  function getCurrentCoachContext() {
    const surah = getCoachSurah();
    const ayahNum = coachCurrentAyah || state.sabaqCoach?.startAyah || 1;
    const ayahs = surahTextCache[String(surah.n)] || [];
    const ayahObj = ayahs.find(a => a.n === ayahNum) || null;
    const prevObj = ayahNum > 1 ? ayahs.find(a => a.n === ayahNum - 1) || null : null;
    const cleanAr = ayahObj ? stripBismillah(ayahObj.ar, surah.n, ayahObj.n) : '';
    const prevCleanAr = prevObj ? stripBismillah(prevObj.ar, surah.n, prevObj.n) : '';
    const stepNames = {
      1: 'Step 1: Listen & Read',
      2: 'Step 2: Repeat Aloud',
      3: 'Step 3: Recall Test',
      4: 'Step 4: Link & Save'
    };
    return {
      surah,
      ayahNum,
      ayahObj,
      prevObj,
      cleanAr,
      prevCleanAr,
      stepLabel: stepNames[coachStep] || 'Sabaq Practice'
    };
  }

  function formatAiText(raw) {
    let html = escapeHtml(raw);
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Wrap Arabic runs gently so they render in Amiri Quran RTL
    html = html.replace(/([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:\s+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*)/g,
      '<span class="ai-arabic-inline" lang="ar">$1</span>');
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function renderAiMessages() {
    const box = document.getElementById('coachAiMessages');
    if (!box) return;
    if (!aiChatHistory.length) {
      const ctx = getCurrentCoachContext();
      box.innerHTML = `<div class="ai-msg assistant">Assalamu alaikum! I'm your **Hifz Helper** for **${escapeHtml(ctx.surah.en)} · Ayah ${ctx.ayahNum}**. Tap a quick doubt above or type your question below.</div>`.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      return;
    }
    box.innerHTML = aiChatHistory.map(m => {
      const cls = `ai-msg ${m.role}${m.isError ? ' error' : ''}`;
      return `<div class="${cls}">${m.role === 'user' ? escapeHtml(m.text) : formatAiText(m.text)}</div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function updateAiContextUI() {
    const cfg = getAiConfig();
    const badge = document.getElementById('aiModeBadge');
    const toggleBtn = document.getElementById('toggleAiKeyBtn');
    const ctxLabel = document.getElementById('aiContextLabel');
    if (!badge || !ctxLabel) return;

    const hasKey = !!cfg.apiKey;
    badge.textContent = hasKey ? 'Gemini AI Connected' : 'Built-in Helper';
    badge.classList.toggle('connected', hasKey);
    toggleBtn.textContent = hasKey ? 'AI Settings' : 'Connect Gemini Key';

    const ctx = getCurrentCoachContext();
    ctxLabel.textContent = `Context: ${ctx.surah.en} (${ctx.surah.n}:${ctx.ayahNum}) · ${ctx.stepLabel}`;
    renderAiMessages();
  }

  function buildBuiltinAiReply(question, ctx) {
    const q = question.toLowerCase();
    const words = ctx.cleanAr ? ctx.cleanAr.split(/\s+/).filter(Boolean) : [];
    const firstWord = words[0] || '';
    const lastWord = words[words.length - 1] || '';

    if (q.includes('word') || q.includes('break down') || q.includes('breakdown')) {
      if (!words.length) return `Open an ayah in Sabaq Coach first so I can break down its words for you.`;
      const list = words.map((w, i) => `${i + 1}. ${w}`).join('\n');
      return `**Word-by-word order for ${ctx.surah.en} ${ctx.surah.n}:${ctx.ayahNum}** (${words.length} words):\n${list}\n\nTry reading the first 3 words aloud together, then add 2 words at a time until the ending ${lastWord} feels natural.`;
    }

    if (q.includes('meaning') || q.includes('explain') || q.includes('message') || q.includes('understand')) {
      const meaning = ctx.ayahObj?.en || 'English translation is still loading for this ayah.';
      const tr = ctx.ayahObj?.tr ? `\n**Transliteration:** ${ctx.ayahObj.tr}` : '';
      return `**${ctx.surah.en} ${ctx.surah.n}:${ctx.ayahNum}**\n**Meaning (Sahih International):** ${meaning}${tr}\n\nUnderstanding the meaning helps anchor the sequence of words in memory. Connect your Gemini key above for deeper vocabulary & context questions.`;
    }

    if (q.includes('link') || q.includes('rabt') || q.includes('prev')) {
      if (!ctx.prevObj) {
        return `This is the **opening ayah** of ${ctx.surah.en} (${ctx.surah.n}:1). Focus on locking its first word ${firstWord} to the surah name "${ctx.surah.en}", then recite it with Ayah 2 together once you move forward.`;
      }
      const prevWords = ctx.prevCleanAr.split(/\s+/).filter(Boolean);
      const prevEnd = prevWords.slice(-2).join(' ');
      return `**Linking (Rabt) for ${ctx.surah.en} ${ctx.ayahNum - 1} → ${ctx.ayahNum}:**\n1. End of Ayah ${ctx.ayahNum - 1}: ${prevEnd}\n2. Start of Ayah ${ctx.ayahNum}: ${firstWord}\n\nSay just that seam together 3 times in a row, then recite both full ayahs back-to-back without stopping.`;
    }

    if (q.includes('step') || q.includes('practice') || q.includes('how should')) {
      const tips = {
        1: `**Step 1 (Listen & Read):** Play the recitation once while following every letter, then once more quietly mouthing along. Notice the opening word ${firstWord} and ending ${lastWord}.`,
        2: `**Step 2 (Repeat Aloud):** Say the ayah aloud cleanly ${state.sabaqCoach?.repTarget || 7} times in a steady rhythm — aim for accuracy before speed. Tapping the circle each time keeps your focus steady.`,
        3: `**Step 3 (Recall Test):** Try reciting from memory with **zero hints** first. If you hesitate, use **1st Word Hint** instead of peeking at the whole ayah, then repeat 2–3 more times in Step 2.`,
        4: `**Step 4 (Link & Save):** Recite the ending of the previous ayah straight into this new ayah twice without pausing so you never freeze at the transition.`
      };
      return tips[coachStep] || tips[1];
    }

    if (q.includes('memory') || q.includes('tip') || q.includes('memorize') || q.includes('hard') || q.includes('forget')) {
      const chunkNote = words.length > 8
        ? `This ayah has **${words.length} words**, so split it into two small chunks around the middle and connect them after each chunk feels effortless.`
        : `This ayah is compact (**${words.length} words**), great to master in one smooth breath.`;
      return `**Memory Tip for ${ctx.surah.en} ${ctx.surah.n}:${ctx.ayahNum}:**\n• ${chunkNote}\n• Anchor the start: ${firstWord}\n• Anchor the ending: ${lastWord}\n• Say it 3 times looking, then 3 times with your eyes closed before tapping **Recall Test**.`;
    }

    return `I'm currently in **Built-in Helper** mode (no Gemini key connected yet), so I can instantly help with **memory tips**, **ayah meaning**, **word breakdown**, **linking (rabt)**, and **step tips** for ${ctx.surah.en} ${ctx.surah.n}:${ctx.ayahNum}.\n\nClick **Connect Gemini Key** above to ask any custom open-ended doubt!`;
  }

  async function askGeminiAi(question, ctx, cfg) {
    const systemText = [
      'You are a warm, calm, respectful Quran Hifz (memorization) study assistant inside NoorHifz.',
      'Help students memorize accurately with practical memory tips, linking (rabt) cues, simple word meanings, and encouragement.',
      'Keep answers concise, well-structured, and easy to read (3–8 short lines or bullet points).',
      'Never invent tafsir quotes or issue fatwas. For exact tajweed, makharij pronunciation, or religious rulings, politely remind the student to confirm with a qualified Quran teacher.',
      `Current Surah: ${ctx.surah.n}. ${ctx.surah.en} (${ctx.surah.meaning})`,
      `Current Ayah: ${ctx.surah.n}:${ctx.ayahNum} — ${ctx.cleanAr}`,
      ctx.ayahObj?.en ? `Translation (Sahih International): ${ctx.ayahObj.en}` : '',
      ctx.ayahObj?.tr ? `Transliteration: ${ctx.ayahObj.tr}` : '',
      ctx.prevCleanAr ? `Previous Ayah (${ctx.surah.n}:${ctx.ayahNum - 1}): ${ctx.prevCleanAr}` : '',
      `Current Sabaq Coach step: ${ctx.stepLabel}`
    ].filter(Boolean).join('\n');

    const recentTurns = aiChatHistory
      .filter(m => !m.isError && m.role !== 'thinking')
      .slice(-6)
      .map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }]
      }));

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [...recentTurns, { role: 'user', parts: [{ text: question }] }]
      })
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(detail);
    }

    const data = await res.json();
    const reply = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
    if (!reply) throw new Error('Gemini returned an empty response.');
    return reply;
  }

  async function submitAiQuestion(rawQuestion) {
    const question = String(rawQuestion || '').trim();
    if (!question || aiBusy) return;

    const ctx = getCurrentCoachContext();
    const cfg = getAiConfig();
    aiChatHistory.push({ role: 'user', text: question });
    const sendBtn = document.getElementById('coachAiSendBtn');
    const inputEl = document.getElementById('coachAiInput');
    if (inputEl) inputEl.value = '';

    if (!cfg.apiKey) {
      const reply = buildBuiltinAiReply(question, ctx);
      aiChatHistory.push({ role: 'assistant', text: reply });
      renderAiMessages();
      return;
    }

    aiBusy = true;
    sendBtn.disabled = true;
    const box = document.getElementById('coachAiMessages');
    renderAiMessages();
    const thinkingEl = document.createElement('div');
    thinkingEl.className = 'ai-msg assistant thinking';
    thinkingEl.textContent = 'Thinking…';
    box.appendChild(thinkingEl);
    box.scrollTop = box.scrollHeight;

    try {
      const reply = await askGeminiAi(question, ctx, cfg);
      aiChatHistory.push({ role: 'assistant', text: reply });
    } catch (err) {
      aiChatHistory.push({
        role: 'assistant',
        isError: true,
        text: `Could not reach Gemini AI (${err?.message || 'network error'}). Check your API key or model in AI Settings, or clear your key to use the Built-in Helper.`
      });
    } finally {
      aiBusy = false;
      sendBtn.disabled = false;
      renderAiMessages();
    }
  }

  // ============================================================
  // Admin Dashboard (Verified Owner Only via Firestore Rules)
  // ============================================================
  let adminUsersCache = [];

  async function loadAdminUsers() {
    const banner = document.getElementById('adminStatusBanner');
    const tbody = document.getElementById('adminUsersBody');
    if (!isCurrentUserAdmin() || !fbDb) {
      banner.classList.add('error');
      banner.textContent = 'Admin dashboard requires a verified owner Google account connected to Firebase Firestore.';
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Not authorized.</td></tr>`;
      return;
    }

    banner.classList.remove('error');
    banner.textContent = '🔒 Protected by verified Google sign-in + Cloud Firestore Security Rules. Private notes & Gemini API keys are never exposed here.';
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Loading user progress…</td></tr>`;

    try {
      const snap = await fbDb.collection('users').get();
      adminUsersCache = snap.docs.map(doc => ({ id: doc.id, ...stripDangerousKeys(doc.data()) }));
      renderAdminDashboard();
    } catch (err) {
      banner.classList.add('error');
      banner.textContent = `Access denied by Firestore Security Rules (${err?.message || 'permission denied'}). Make sure firestore.rules is deployed with your verified admin email.`;
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Unable to load users. Deploy firestore.rules first.</td></tr>`;
    }
  }

  function renderAdminDashboard() {
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const totalUsers = adminUsersCache.length;
    const active7d = adminUsersCache.filter(u => Number(u.lastActiveAt || 0) >= weekAgo).length;
    const sumAyahs = adminUsersCache.reduce((a, u) => a + Number(u.memorizedAyahs || 0), 0);
    const avgPct = totalUsers ? ((sumAyahs / (totalUsers * DATA.TOTAL_AYAHS)) * 100).toFixed(1) : '0.0';

    document.getElementById('adminTotalUsers').textContent = totalUsers.toLocaleString();
    document.getElementById('adminActiveUsers').textContent = active7d.toLocaleString();
    document.getElementById('adminTotalAyahs').textContent = sumAyahs.toLocaleString();
    document.getElementById('adminAvgPct').textContent = `${avgPct}%`;

    const q = (document.getElementById('adminSearchInput')?.value || '').trim().toLowerCase();
    const sortBy = document.getElementById('adminSortSelect')?.value || 'recent';

    let rows = adminUsersCache.filter(u => {
      if (!q) return true;
      return `${u.displayName || ''} ${u.email || ''}`.toLowerCase().includes(q);
    });

    rows.sort((a, b) => {
      if (sortBy === 'ayahs') return Number(b.memorizedAyahs || 0) - Number(a.memorizedAyahs || 0);
      if (sortBy === 'surahs') return Number(b.completedSurahs || 0) - Number(a.completedSurahs || 0);
      if (sortBy === 'streak') return Number(b.streak || 0) - Number(a.streak || 0);
      return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
    });

    const tbody = document.getElementById('adminUsersBody');
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No users found yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(u => {
      const mem = Number(u.memorizedAyahs || 0);
      const pct = Math.min(100, Math.round((mem / DATA.TOTAL_AYAHS) * 100));
      const curS = getSurah(u.currentSurah || 1);
      const dirLabel = u.direction === 'desc' ? 'Back' : 'Front';
      const lastDate = u.lastActiveAt ? new Date(Number(u.lastActiveAt)).toLocaleDateString() : '—';
      return `
        <tr>
          <td>
            <div class="admin-user-cell">
              <strong>${escapeHtml(u.displayName || 'Learner')}</strong>
              <span>${escapeHtml(u.email || '')}</span>
            </div>
          </td>
          <td>${Number(u.completedSurahs || 0)} / 114</td>
          <td class="admin-progress-cell">
            <span>${mem.toLocaleString()} ayahs (${pct}%)</span>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          </td>
          <td>${dirLabel} · ${curS.n}. ${escapeHtml(curS.en)}</td>
          <td>🔥 ${Number(u.streak || 0)}d</td>
          <td>${Number(u.totalMinutes || 0)}m</td>
          <td>${escapeHtml(u.deadlineDate || '—')}</td>
          <td>${escapeHtml(lastDate)}</td>
        </tr>
      `;
    }).join('');
  }

  function exportAdminCsv() {
    if (!adminUsersCache.length) {
      showToast('No user records to export yet.');
      return;
    }
    const headers = ['Name', 'Email', 'Completed Surahs', 'Memorized Ayahs', 'Direction', 'Current Surah', 'Streak Days', 'Total Minutes', 'Daily Goal', 'Due Date', 'Last Active'];
    const lines = [
      headers.map(csvCell).join(','),
      ...adminUsersCache.map(u => [
        u.displayName || '',
        u.email || '',
        Number(u.completedSurahs || 0),
        Number(u.memorizedAyahs || 0),
        u.direction === 'desc' ? 'Back (114->1)' : 'Front (1->114)',
        `${u.currentSurah || 1}. ${getSurah(u.currentSurah || 1).en}`,
        Number(u.streak || 0),
        Number(u.totalMinutes || 0),
        Number(u.dailyGoal || 5),
        u.deadlineDate || '',
        u.lastActiveAt ? new Date(Number(u.lastActiveAt)).toISOString() : ''
      ].map(csvCell).join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noorhifz-users-${todayKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported safe CSV report.');
  }

  // ============================================================
  // Bookmarks & Notes
  // ============================================================
  let bookmarkTagState = 'all';
  let bookmarkSearchTerm = '';

  function renderBookmarks() {
    const tagLabels = {
      tricky: 'Hard Ayah',
      mutashabihat: 'Mutashabihat',
      tajweed: 'Tajweed',
      reflection: 'Reflection'
    };
    const q = bookmarkSearchTerm.trim().toLowerCase();
    const items = Object.values(state.bookmarks)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .filter(bm => {
        if (bookmarkTagState !== 'all' && bm.tag !== bookmarkTagState) return false;
        if (q) {
          const s = getSurah(bm.surah);
          if (!`${s.en} ${bm.note} ${bm.tag}`.toLowerCase().includes(q)) return false;
        }
        return true;
      });

    const el = document.getElementById('bookmarksList');
    if (!items.length) {
      el.innerHTML = `<div class="card empty-state">No bookmarks yet. Tap the bookmark icon on any ayah in Memorize Studio to save notes, tajweed cues, or mutashabihat.</div>`;
      return;
    }

    el.innerHTML = items.map(bm => {
      const s = getSurah(bm.surah);
      return `
        <div class="bookmark-card">
          <div class="bookmark-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong>${escapeHtml(s.en)} · Ayah ${bm.ayah}</strong>
              <span class="ayah-note-pill">${escapeHtml(tagLabels[bm.tag] || 'Note')}</span>
            </div>
            <div style="display:flex;gap:6px">
              <button class="btn-outline-sm" data-bm-open="${bm.surah}:${bm.ayah}">Open in Studio</button>
              <button class="btn-danger-ghost" data-bm-del="${bm.surah}:${bm.ayah}">Delete</button>
            </div>
          </div>
          ${bm.arabic ? `<div class="bookmark-ar" lang="ar">${escapeHtml(bm.arabic)}</div>` : ''}
          ${bm.note ? `<div class="bookmark-note">${escapeHtml(bm.note)}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  // ============================================================
  // Modals
  // ============================================================
  function openModal(id) {
    document.getElementById(id).hidden = false;
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
  }

  let surahPickerType = 'all';
  function renderSurahPicker() {
    const q = document.getElementById('surahSearchInput').value.trim().toLowerCase();
    const items = DATA.SURAHS.filter(s => {
      if (surahPickerType === 'Meccan' && s.type !== 'Meccan') return false;
      if (surahPickerType === 'Medinan' && s.type !== 'Medinan') return false;
      if (surahPickerType === 'juz30' && s.n < 78) return false;
      if (q && !`${s.n} ${s.en} ${s.meaning} ${s.ar}`.toLowerCase().includes(q)) return false;
      return true;
    });

    document.getElementById('surahPickerGrid').innerHTML = items.map(s => {
      const mem = surahMemorizedCount(s.n);
      return `
        <button class="picker-surah-card ${state.currentSurah === s.n ? 'selected' : ''}" data-pick-surah="${s.n}">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            <span class="surah-num-pill">${s.n}</span>
            <div style="min-width:0">
              <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(s.en)}</div>
              <div style="font-size:11px;color:var(--ink-muted)">${s.ayahs} ayahs${mem ? ` · ${mem} saved` : ''}</div>
            </div>
          </div>
          <span style="font-family:var(--font-arabic);font-size:18px;color:var(--primary);flex-shrink:0" lang="ar">${escapeHtml(s.ar.replace('سُورَةُ ', ''))}</span>
        </button>
      `;
    }).join('');
  }

  function openNoteModal(surahNum, ayahNum) {
    const key = ayahKey(surahNum, ayahNum);
    const ayahs = surahTextCache[String(surahNum)] || [];
    const ayahObj = ayahs.find(a => a.n === ayahNum);
    const cleanAr = ayahObj ? stripBismillah(ayahObj.ar, surahNum, ayahNum) : '';
    const existing = state.bookmarks[key];

    currentEditingNote = { surah: surahNum, ayah: ayahNum, arabic: cleanAr };
    document.getElementById('noteModalTitle').textContent = `${getSurah(surahNum).en} · Ayah ${ayahNum}`;
    document.getElementById('noteAyahPreview').textContent = cleanAr;
    document.getElementById('noteTagSelect').value = existing?.tag || 'tricky';
    document.getElementById('noteTextInput').value = existing?.note || '';
    document.getElementById('deleteNoteBtn').hidden = !existing;
    openModal('noteModal');
  }

  // ============================================================
  // Event Wiring
  // ============================================================
  function initSelectors() {
    const reciterSel = document.getElementById('reciterSelect');
    reciterSel.innerHTML = DATA.RECITERS.map(r =>
      `<option value="${r.id}">${escapeHtml(r.name)}</option>`
    ).join('');
    reciterSel.value = state.settings.reciter;
    document.getElementById('ayahRepeatSelect').value = String(state.settings.ayahRepeat);
    document.getElementById('rangeRepeatSelect').value = String(state.settings.rangeRepeat);
    document.getElementById('pauseSelect').value = String(state.settings.pauseSec);
    document.getElementById('speedSelect').value = String(state.settings.speed);

    document.getElementById('fontSizeRange').value = String(state.settings.arabicSize);
    document.getElementById('repTargetSelect').value = String(state.settings.repTarget);
    document.getElementById('toggleTranslation').checked = state.settings.showTranslation;
    document.getElementById('toggleTransliteration').checked = state.settings.showTransliteration;
    document.getElementById('toggleArabicNums').checked = state.settings.arabicNumerals;

    const planSurahSel = document.getElementById('planSurahSelect');
    planSurahSel.innerHTML = DATA.SURAHS.map(s =>
      `<option value="${s.n}">${s.n}. ${escapeHtml(s.en)} (${s.ayahs} ayahs)</option>`
    ).join('');
    planSurahSel.value = String(state.currentSurah);

    document.getElementById('deadlineDateInput').value = state.settings.deadlineDate || '';
    document.getElementById('deadlineScopeSelect').value = state.settings.deadlineScope || 'remaining';
    document.getElementById('deadlineDaysRange').value = String(state.settings.deadlineDaysPerWeek || 7);
  }

  function wireEvents() {
    // Brand click -> Organized Home Page
    document.querySelectorAll('[data-go-home]').forEach(btn => {
      btn.addEventListener('click', () => {
        switchView('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // Home dashboard navigation shortcuts
    document.querySelectorAll('[data-home-go]').forEach(btn => {
      btn.addEventListener('click', () => {
        switchView(btn.dataset.homeGo);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    document.getElementById('homeEditSetupBtn').addEventListener('click', openOnboarding);
    document.getElementById('homeOpenAccountBtn').addEventListener('click', () => {
      document.getElementById('openAuthBtn').click();
    });
    document.getElementById('homeOpenLegalBtn').addEventListener('click', () => openModal('legalModal'));

    // Sidebar nav
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.getElementById('mobileMenuBtn').addEventListener('click', openMobileSidebar);
    document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    // Theme toggle
    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        applyTheme();
        saveState();
      });
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', e => {
        if (e.target === bd) bd.hidden = true;
      });
    });

    // Surah Picker Modal
    document.getElementById('openSurahPickerBtn').addEventListener('click', () => {
      renderSurahPicker();
      openModal('surahModal');
      setTimeout(() => document.getElementById('surahSearchInput').focus(), 50);
    });
    document.getElementById('surahSearchInput').addEventListener('input', renderSurahPicker);
    document.getElementById('surahTypeFilter').addEventListener('click', e => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      surahPickerType = btn.dataset.type;
      document.querySelectorAll('#surahTypeFilter .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderSurahPicker();
    });
    document.getElementById('surahPickerGrid').addEventListener('click', e => {
      const card = e.target.closest('[data-pick-surah]');
      if (!card) return;
      closeModal('surahModal');
      selectSurah(Number(card.dataset.pickSurah));
    });

    // Quick surah strip
    document.getElementById('quickSurahStrip').addEventListener('click', e => {
      const chip = e.target.closest('[data-surah]');
      if (!chip) return;
      selectSurah(Number(chip.dataset.surah));
    });

    // Range inputs
    const onRangeChange = () => {
      const s = getSurah(state.currentSurah);
      const from = Math.max(1, Math.min(Number(document.getElementById('rangeFrom').value) || 1, s.ayahs));
      const to = Math.max(from, Math.min(Number(document.getElementById('rangeTo').value) || s.ayahs, s.ayahs));
      state.rangeFrom = from;
      state.rangeTo = to;
      document.getElementById('rangeFrom').value = from;
      document.getElementById('rangeTo').value = to;
      activeAyah = Math.max(from, Math.min(activeAyah, to));
      saveState();
      updatePlayerLabels();
      const ayahs = surahTextCache[String(s.n)];
      if (ayahs) renderAyahCards(s, ayahs);
    };
    document.getElementById('rangeFrom').addEventListener('change', onRangeChange);
    document.getElementById('rangeTo').addEventListener('change', onRangeChange);

    // Recall mode control
    document.querySelectorAll('.studio-toolbar .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        revealedAyahs.clear();
        saveState();
        document.querySelectorAll('.studio-toolbar .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        const s = getSurah(state.currentSurah);
        const ayahs = surahTextCache[String(s.n)];
        if (ayahs) renderAyahCards(s, ayahs);
      });
    });

    // Display popover
    const displayBtn = document.getElementById('displayMenuBtn');
    const displayPop = document.getElementById('displayPopover');
    displayBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = displayPop.hidden;
      displayPop.hidden = !open;
      displayBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', e => {
      if (!displayPop.hidden && !displayPop.contains(e.target) && e.target !== displayBtn) {
        displayPop.hidden = true;
        displayBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('fontSizeRange').addEventListener('input', e => {
      state.settings.arabicSize = Number(e.target.value);
      applyArabicSize();
      saveState();
    });
    document.getElementById('repTargetSelect').addEventListener('change', e => {
      state.settings.repTarget = Number(e.target.value);
      saveState();
      const ayahs = surahTextCache[String(state.currentSurah)];
      if (ayahs) renderAyahCards(getSurah(state.currentSurah), ayahs);
    });
    ['toggleTranslation', 'toggleTransliteration', 'toggleArabicNums'].forEach(id => {
      document.getElementById(id).addEventListener('change', e => {
        const map = {
          toggleTranslation: 'showTranslation',
          toggleTransliteration: 'showTransliteration',
          toggleArabicNums: 'arabicNumerals'
        };
        state.settings[map[id]] = e.target.checked;
        saveState();
        const ayahs = surahTextCache[String(state.currentSurah)];
        if (ayahs) renderAyahCards(getSurah(state.currentSurah), ayahs);
      });
    });

    // Banner actions
    document.getElementById('markRangeBtn').addEventListener('click', () => {
      const s = getSurah(state.currentSurah);
      const log = ensureTodayLog();
      let added = 0;
      const tKey = todayKey();
      for (let i = state.rangeFrom; i <= state.rangeTo; i++) {
        const k = ayahKey(s.n, i);
        if (!state.memorized[k]) {
          state.memorized[k] = tKey;
          added++;
        }
      }
      log.ayahs += added;
      saveState();
      updateSidebarStats();
      updateBannerProgress(s);
      const ayahs = surahTextCache[String(s.n)];
      if (ayahs) renderAyahCards(s, ayahs);
      showToast(added ? `Marked ${added} ayah${added === 1 ? '' : 's'} memorized!` : 'All ayahs in range already memorized.');
    });

    document.getElementById('addToSabaqBtn').addEventListener('click', () => {
      const s = getSurah(state.currentSurah);
      const existing = state.planItems.find(p => p.tier === 'sabaq' && p.surah === s.n && p.from === state.rangeFrom && p.to === state.rangeTo);
      if (existing) {
        showToast('Already listed in your Sabaq plan.');
        return;
      }
      state.planItems.unshift({
        id: `p-${Date.now()}`,
        tier: 'sabaq',
        surah: s.n,
        from: state.rangeFrom,
        to: state.rangeTo,
        note: 'Added from Memorize Studio',
        doneDate: null,
        confidence: 'good'
      });
      saveState();
      updateSidebarStats();
      showToast(`${s.en} (${state.rangeFrom}–${state.rangeTo}) set as today's Sabaq.`);
    });

    document.getElementById('playRangeTopBtn').addEventListener('click', () => {
      playAyah(state.rangeFrom, true);
    });

    // Prev/Next Surah & Finish Session
    document.getElementById('prevSurahBtn').addEventListener('click', () => {
      if (state.currentSurah > 1) selectSurah(state.currentSurah - 1);
    });
    document.getElementById('nextSurahBtn').addEventListener('click', () => {
      if (state.currentSurah < 114) selectSurah(state.currentSurah + 1);
    });
    document.getElementById('completeSessionBtn').addEventListener('click', () => {
      const log = ensureTodayLog();
      log.sessions += 1;
      if (log.minutes === 0) log.minutes = 10;
      saveState();
      updateSidebarStats();
      showToast('Session logged! Keep up your steady rhythm.');
    });

    // Ayah card delegation
    const ayahListEl = document.getElementById('ayahList');
    ayahListEl.addEventListener('click', e => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) {
        const card = e.target.closest('.ayah-card');
        if (card) {
          activeAyah = Number(card.dataset.ayah);
          document.querySelectorAll('.ayah-card').forEach(c => c.classList.toggle('active-focus', c === card));
          updatePlayerLabels();
        }
        return;
      }
      const action = actionEl.dataset.action;
      const ayahNum = Number(actionEl.dataset.ayah);
      activeAyah = ayahNum;
      if (action === 'memorize') {
        toggleMemorized(state.currentSurah, ayahNum);
      } else if (action === 'rep') {
        incrementRep(state.currentSurah, ayahNum);
      } else if (action === 'play') {
        playAyah(ayahNum, true);
      } else if (action === 'note') {
        openNoteModal(state.currentSurah, ayahNum);
      } else if (action === 'reveal' && state.mode !== 'full') {
        const key = ayahKey(state.currentSurah, ayahNum);
        if (revealedAyahs.has(key)) revealedAyahs.delete(key);
        else revealedAyahs.add(key);
        const s = getSurah(state.currentSurah);
        const ayahs = surahTextCache[String(s.n)];
        if (ayahs) renderAyahCards(s, ayahs);
      }
    });
    ayahListEl.addEventListener('contextmenu', e => {
      const repBtn = e.target.closest('[data-action="rep"]');
      if (repBtn) {
        e.preventDefault();
        incrementRep(state.currentSurah, Number(repBtn.dataset.ayah), true);
        showToast('Repetition counter reset.');
      }
    });

    // Audio player controls
    document.getElementById('playerPlayBtn').addEventListener('click', () => {
      if (isPlaying) {
        stopAudio();
      } else {
        playAyah(activeAyah || state.rangeFrom, true);
      }
    });
    document.getElementById('playerPrevBtn').addEventListener('click', () => {
      const target = Math.max(state.rangeFrom, (playingAyah || activeAyah) - 1);
      playAyah(target, true);
    });
    document.getElementById('playerNextBtn').addEventListener('click', () => {
      const target = Math.min(state.rangeTo, (playingAyah || activeAyah) + 1);
      playAyah(target, true);
    });
    document.getElementById('playerProgressTrack').addEventListener('click', e => {
      if (!audioEl.duration) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      audioEl.currentTime = ratio * audioEl.duration;
    });

    document.getElementById('reciterSelect').addEventListener('change', e => {
      state.settings.reciter = e.target.value;
      saveState();
      if (isPlaying) playAyah(playingAyah || activeAyah, false);
      else updatePlayerLabels();
    });
    document.getElementById('ayahRepeatSelect').addEventListener('change', e => {
      state.settings.ayahRepeat = Number(e.target.value);
      saveState();
    });
    document.getElementById('rangeRepeatSelect').addEventListener('change', e => {
      state.settings.rangeRepeat = Number(e.target.value);
      saveState();
    });
    document.getElementById('pauseSelect').addEventListener('change', e => {
      state.settings.pauseSec = Number(e.target.value);
      saveState();
    });
    document.getElementById('speedSelect').addEventListener('change', e => {
      state.settings.speed = Number(e.target.value);
      audioEl.playbackRate = state.settings.speed;
      saveState();
    });

    // Note Modal
    document.getElementById('saveNoteBtn').addEventListener('click', () => {
      if (!currentEditingNote) return;
      const key = ayahKey(currentEditingNote.surah, currentEditingNote.ayah);
      state.bookmarks[key] = {
        ...currentEditingNote,
        tag: document.getElementById('noteTagSelect').value,
        note: document.getElementById('noteTextInput').value.trim(),
        updatedAt: Date.now()
      };
      saveState();
      closeModal('noteModal');
      updateSidebarStats();
      const ayahs = surahTextCache[String(state.currentSurah)];
      if (ayahs) renderAyahCards(getSurah(state.currentSurah), ayahs);
      if (activeView === 'bookmarks') renderBookmarks();
      showToast('Bookmark saved.');
    });
    document.getElementById('deleteNoteBtn').addEventListener('click', () => {
      if (!currentEditingNote) return;
      delete state.bookmarks[ayahKey(currentEditingNote.surah, currentEditingNote.ayah)];
      saveState();
      closeModal('noteModal');
      updateSidebarStats();
      const ayahs = surahTextCache[String(state.currentSurah)];
      if (ayahs) renderAyahCards(getSurah(state.currentSurah), ayahs);
      if (activeView === 'bookmarks') renderBookmarks();
      showToast('Bookmark removed.');
    });

    // Daily Plan events
    document.getElementById('openAddPlanBtn').addEventListener('click', () => {
      const s = getSurah(document.getElementById('planSurahSelect').value);
      document.getElementById('planFromInput').max = s.ayahs;
      document.getElementById('planToInput').max = s.ayahs;
      document.getElementById('planFromInput').value = 1;
      document.getElementById('planToInput').value = Math.min(7, s.ayahs);
      document.getElementById('planNoteInput').value = '';
      openModal('planModal');
    });
    document.getElementById('planSurahSelect').addEventListener('change', e => {
      const s = getSurah(e.target.value);
      document.getElementById('planFromInput').max = s.ayahs;
      document.getElementById('planToInput').max = s.ayahs;
      document.getElementById('planFromInput').value = 1;
      document.getElementById('planToInput').value = Math.min(7, s.ayahs);
    });
    document.getElementById('savePlanBtn').addEventListener('click', () => {
      const surah = Number(document.getElementById('planSurahSelect').value);
      const s = getSurah(surah);
      const from = Math.max(1, Math.min(Number(document.getElementById('planFromInput').value) || 1, s.ayahs));
      const to = Math.max(from, Math.min(Number(document.getElementById('planToInput').value) || s.ayahs, s.ayahs));
      state.planItems.unshift({
        id: `p-${Date.now()}`,
        tier: document.getElementById('planTierSelect').value,
        surah,
        from,
        to,
        note: document.getElementById('planNoteInput').value.trim(),
        doneDate: null,
        confidence: 'good'
      });
      saveState();
      closeModal('planModal');
      updateSidebarStats();
      renderDailyPlan();
      showToast('Added to daily plan.');
    });

    document.getElementById('view-plan').addEventListener('click', e => {
      const btn = e.target.closest('[data-plan-action]');
      if (!btn) return;
      const action = btn.dataset.planAction;
      const item = state.planItems.find(p => p.id === btn.dataset.id);
      if (!item) return;
      if (action === 'toggle') {
        const today = todayKey();
        item.doneDate = item.doneDate === today ? null : today;
      } else if (action === 'delete') {
        state.planItems = state.planItems.filter(p => p.id !== item.id);
      } else if (action === 'conf') {
        item.confidence = btn.dataset.conf;
      } else if (action === 'open') {
        selectSurah(item.surah, item.from, item.to);
        return;
      }
      saveState();
      updateSidebarStats();
      renderDailyPlan();
    });

    // Timer
    document.querySelectorAll('.timer-presets .chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        clearInterval(timerInterval);
        timerRunning = false;
        timerDurationSec = Number(btn.dataset.mins) * 60;
        timerRemainingSec = timerDurationSec;
        document.querySelectorAll('.timer-presets .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
        updateTimerUI();
      });
    });
    document.getElementById('timerStartBtn').addEventListener('click', startPauseTimer);
    document.getElementById('timerResetBtn').addEventListener('click', () => {
      clearInterval(timerInterval);
      timerRunning = false;
      timerRemainingSec = timerDurationSec;
      updateTimerUI();
    });

    // Progress view filters & clicks
    document.getElementById('progressSearch').addEventListener('input', e => {
      progressSearchTerm = e.target.value;
      renderProgress();
    });
    document.getElementById('progressFilter').addEventListener('click', e => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      progressFilterState = btn.dataset.filter;
      document.querySelectorAll('#progressFilter .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderProgress();
    });
    document.getElementById('view-progress').addEventListener('click', e => {
      const el = e.target.closest('[data-open-surah]');
      if (!el) return;
      const sn = Number(el.dataset.openSurah);
      const an = el.dataset.openAyah ? Number(el.dataset.openAyah) : 1;
      selectSurah(sn, an, getSurah(sn).ayahs);
    });

    // Planner events
    ['plannerGoalSelect', 'plannerPaceRange', 'plannerDaysRange', 'plannerMinsRange'].forEach(id => {
      document.getElementById(id).addEventListener('input', renderPlanner);
    });
    document.getElementById('applyGoalBtn').addEventListener('click', () => {
      state.settings.dailyGoal = Number(document.getElementById('plannerPaceRange').value);
      saveState();
      updateSidebarStats();
      showToast(`Daily goal updated to ${state.settings.dailyGoal} ayahs/day.`);
    });

    // Due Date Reverse Calculator events
    document.getElementById('deadlineEditSetupBtn').addEventListener('click', openOnboarding);
    const saveAndRenderDeadline = () => {
      state.settings.deadlineDate = document.getElementById('deadlineDateInput').value;
      state.settings.deadlineScope = document.getElementById('deadlineScopeSelect').value;
      state.settings.deadlineDaysPerWeek = Number(document.getElementById('deadlineDaysRange').value);
      saveState();
      renderDeadline();
    };
    const clearPresetActive = () => {
      document.querySelectorAll('[data-preset-months]').forEach(b => b.classList.remove('active'));
    };
    document.getElementById('deadlineDateInput').addEventListener('input', () => {
      clearPresetActive();
      saveAndRenderDeadline();
    });
    document.getElementById('deadlineDateInput').addEventListener('change', () => {
      clearPresetActive();
      saveAndRenderDeadline();
    });
    document.getElementById('deadlineScopeSelect').addEventListener('change', saveAndRenderDeadline);
    document.getElementById('deadlineDaysRange').addEventListener('input', saveAndRenderDeadline);

    document.querySelectorAll('[data-preset-months]').forEach(btn => {
      btn.addEventListener('click', () => {
        const months = Number(btn.dataset.presetMonths);
        const d = new Date();
        d.setMonth(d.getMonth() + months);
        const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        document.getElementById('deadlineDateInput').value = val;
        document.querySelectorAll('[data-preset-months]').forEach(b => b.classList.toggle('active', b === btn));
        saveAndRenderDeadline();
      });
    });

    document.getElementById('applyDeadlineGoalBtn').addEventListener('click', () => {
      if (lastDeadlineAyahsPerDay <= 0) return;
      state.settings.dailyGoal = lastDeadlineAyahsPerDay;
      saveState();
      updateSidebarStats();
      showToast(`Daily goal set to ${lastDeadlineAyahsPerDay} ayahs/day!`);
    });

    // Admin Dashboard events
    document.getElementById('adminRefreshBtn').addEventListener('click', loadAdminUsers);
    document.getElementById('adminSearchInput').addEventListener('input', renderAdminDashboard);
    document.getElementById('adminSortSelect').addEventListener('change', renderAdminDashboard);
    document.getElementById('adminExportCsvBtn').addEventListener('click', exportAdminCsv);

    // Bookmarks view events
    document.getElementById('bookmarkSearch').addEventListener('input', e => {
      bookmarkSearchTerm = e.target.value;
      renderBookmarks();
    });
    document.getElementById('bookmarkTagFilter').addEventListener('click', e => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      bookmarkTagState = btn.dataset.tag;
      document.querySelectorAll('#bookmarkTagFilter .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderBookmarks();
    });
    document.getElementById('bookmarksList').addEventListener('click', e => {
      const openBtn = e.target.closest('[data-bm-open]');
      if (openBtn) {
        const [sn, an] = openBtn.dataset.bmOpen.split(':').map(Number);
        selectSurah(sn, an, getSurah(sn).ayahs);
        return;
      }
      const delBtn = e.target.closest('[data-bm-del]');
      if (delBtn) {
        delete state.bookmarks[delBtn.dataset.bmDel];
        saveState();
        updateSidebarStats();
        renderBookmarks();
        showToast('Bookmark removed.');
      }
    });

    // Onboarding events
    document.getElementById('onboardingSearch').addEventListener('input', e => {
      obSearchTerm = e.target.value;
      renderOnboarding();
    });
    document.getElementById('onboardingFilter').addEventListener('click', e => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      obFilterState = btn.dataset.obFilter;
      document.querySelectorAll('#onboardingFilter .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderOnboarding();
    });
    document.getElementById('onboardingSurahGrid').addEventListener('click', e => {
      const card = e.target.closest('[data-ob-surah]');
      if (!card) return;
      const sn = Number(card.dataset.obSurah);
      if (obSelected.has(sn)) obSelected.delete(sn);
      else obSelected.add(sn);
      renderOnboarding();
    });
    document.getElementById('obSelectJuz30Btn').addEventListener('click', () => {
      DATA.SURAHS.filter(s => s.n >= 78).forEach(s => obSelected.add(s.n));
      renderOnboarding();
    });
    document.getElementById('obSelectVisibleBtn').addEventListener('click', () => {
      getObFilteredSurahs().forEach(s => obSelected.add(s.n));
      renderOnboarding();
    });
    document.getElementById('obClearAllBtn').addEventListener('click', () => {
      obSelected.clear();
      obManualStartSurah = null;
      renderOnboarding();
    });
    document.getElementById('obDirectionToggle').addEventListener('click', e => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      obDirection = btn.dataset.obDir;
      obManualStartSurah = null;
      renderOnboarding();
    });
    document.getElementById('obStartSurahSelect').addEventListener('change', e => {
      obManualStartSurah = Number(e.target.value);
    });
    document.getElementById('obSkipBtn').addEventListener('click', () => finishOnboarding(true));
    document.getElementById('obSaveStartBtn').addEventListener('click', () => finishOnboarding(false));
    document.getElementById('reopenOnboardingBtn').addEventListener('click', () => {
      closeModal('settingsModal');
      openOnboarding();
    });

    // Settings / Backup / Legal / Reset
    document.getElementById('settingsBtn').addEventListener('click', () => openModal('settingsModal'));
    document.getElementById('openLegalBtn').addEventListener('click', () => openModal('legalModal'));
    document.getElementById('settingsLegalBtn').addEventListener('click', () => {
      closeModal('settingsModal');
      openModal('legalModal');
    });
    document.getElementById('exportDataBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `noorhifz-backup-${todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup exported.');
    });
    document.getElementById('importDataInput').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = stripDangerousKeys(JSON.parse(String(reader.result)));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Invalid backup structure');
          }
          const def = createDefaultState();
          state = {
            ...def,
            ...parsed,
            settings: { ...def.settings, ...(parsed.settings || {}) },
            sabaqCoach: { ...def.sabaqCoach, ...(parsed.sabaqCoach || {}) }
          };
          saveState();
          applyTheme();
          applyArabicSize();
          initSelectors();
          updateSidebarStats();
          renderMemorizeStudio(true);
          closeModal('settingsModal');
          showToast('Backup restored successfully.');
        } catch {
          showToast('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });
    document.getElementById('resetAllBtn').addEventListener('click', () => {
      if (!confirm('Reset all Hifz progress, bookmarks, and daily plans?')) return;
      stopAudio();
      state = createDefaultState();
      saveState();
      applyTheme();
      applyArabicSize();
      initSelectors();
      updateSidebarStats();
      renderMemorizeStudio(true);
      closeModal('settingsModal');
      openOnboarding();
      showToast('Progress reset.');
    });

    // Google Auth Modal events
    document.getElementById('openAuthBtn').addEventListener('click', () => {
      setAuthMessage('');
      const saved = getSavedFirebaseConfig();
      if (saved && !document.getElementById('firebaseConfigInput').value.trim()) {
        document.getElementById('firebaseConfigInput').value = JSON.stringify(saved, null, 2);
      }
      updateAuthUI();
      openModal('authModal');
    });
    document.getElementById('googleSignInBtn').addEventListener('click', handleGoogleSignIn);
    document.getElementById('syncNowBtn').addEventListener('click', async () => {
      await syncWithCloud(true);
      showToast('Progress synced with Google Cloud.');
    });
    document.getElementById('signOutBtn').addEventListener('click', async () => {
      if (fbAuth) await fbAuth.signOut();
      fbUser = null;
      updateAuthUI('Signed out · saved locally');
      showToast('Signed out.');
    });
    document.getElementById('saveFirebaseConfigBtn').addEventListener('click', async () => {
      const raw = document.getElementById('firebaseConfigInput').value.trim();
      try {
        const parsed = JSON.parse(raw);
        if (!parsed.apiKey || !parsed.projectId) {
          throw new Error('Config must include apiKey and projectId.');
        }
        localStorage.setItem(FB_CONFIG_KEY, JSON.stringify(parsed));
        fbReadyPromise = null;
        await initFirebaseIfConfigured();
        setAuthMessage('Firebase connected! Click "Continue with Google" above to sign in.', true);
        updateAuthUI('Ready to sign in');
      } catch (err) {
        setAuthMessage(`Invalid config JSON: ${err?.message || 'Check formatting.'}`);
      }
    });
    document.getElementById('clearFirebaseConfigBtn').addEventListener('click', () => {
      localStorage.removeItem(FB_CONFIG_KEY);
      document.getElementById('firebaseConfigInput').value = '';
      fbReadyPromise = null;
      fbAuth = null;
      fbDb = null;
      fbUser = null;
      setAuthMessage('Firebase config cleared. Progress saves locally.', true);
      updateAuthUI('Saved locally');
    });

    // Sabaq Coach events
    document.getElementById('sabaqSurahSelect').addEventListener('change', e => {
      state.sabaqCoach.surah = Number(e.target.value);
      state.sabaqCoach.startAyah = 1;
      coachCurrentAyah = null;
      coachStep = 1;
      coachRecallRevealed = false;
      coachHintVisible = false;
      coachBonusMode = false;
      saveState();
      renderSabaqCoach();
    });
    document.getElementById('sabaqStartAyahInput').addEventListener('change', e => {
      const s = getCoachSurah();
      const val = Math.max(1, Math.min(Number(e.target.value) || 1, s.ayahs));
      state.sabaqCoach.startAyah = val;
      e.target.value = String(val);
      coachCurrentAyah = null;
      coachStep = 1;
      coachRecallRevealed = false;
      coachHintVisible = false;
      saveState();
      renderSabaqCoach();
    });
    document.getElementById('sabaqRepTargetSelect').addEventListener('change', e => {
      state.sabaqCoach.repTarget = Number(e.target.value);
      saveState();
      renderSabaqCoach();
    });
    document.getElementById('sabaqOpenStudioBtn').addEventListener('click', () => {
      const s = getCoachSurah();
      selectSurah(s.n, coachCurrentAyah || state.sabaqCoach.startAyah || 1, s.ayahs);
    });
    document.getElementById('sabaqJumpAiBtn').addEventListener('click', () => {
      const card = document.getElementById('coachAiCard');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => document.getElementById('coachAiInput').focus(), 250);
    });

    // My AI Doubt Helper events
    document.getElementById('toggleAiKeyBtn').addEventListener('click', () => {
      const drawer = document.getElementById('aiKeyDrawer');
      drawer.hidden = !drawer.hidden;
      if (!drawer.hidden) {
        const cfg = getAiConfig();
        document.getElementById('geminiApiKeyInput').value = cfg.apiKey;
        document.getElementById('geminiModelSelect').value = cfg.model;
      }
    });
    document.getElementById('saveAiKeyBtn').addEventListener('click', () => {
      const apiKey = document.getElementById('geminiApiKeyInput').value.trim();
      const model = document.getElementById('geminiModelSelect').value;
      if (!apiKey) {
        showToast('Please paste a valid Gemini API key.');
        return;
      }
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ apiKey, model }));
      document.getElementById('aiKeyDrawer').hidden = true;
      updateAiContextUI();
      showToast('Gemini AI connected!');
    });
    document.getElementById('removeAiKeyBtn').addEventListener('click', () => {
      localStorage.removeItem(AI_CONFIG_KEY);
      document.getElementById('geminiApiKeyInput').value = '';
      document.getElementById('aiKeyDrawer').hidden = true;
      updateAiContextUI();
      showToast('Switched back to Built-in Helper.');
    });
    document.getElementById('clearAiChatBtn').addEventListener('click', () => {
      aiChatHistory = [];
      renderAiMessages();
    });
    document.getElementById('coachAiCard').addEventListener('click', e => {
      const chip = e.target.closest('[data-ai-prompt]');
      if (!chip) return;
      submitAiQuestion(chip.dataset.aiPrompt);
    });
    document.getElementById('coachAiForm').addEventListener('submit', e => {
      e.preventDefault();
      submitAiQuestion(document.getElementById('coachAiInput').value);
    });
    document.getElementById('coachQueueStrip').addEventListener('click', e => {
      const pill = e.target.closest('[data-coach-ayah]');
      if (!pill) return;
      coachCurrentAyah = Number(pill.dataset.coachAyah);
      coachStep = 1;
      coachRecallRevealed = false;
      coachHintVisible = false;
      renderSabaqCoach();
    });
    document.getElementById('coachStageCard').addEventListener('click', e => {
      const stepBtn = e.target.closest('[data-coach-step]');
      if (stepBtn) {
        coachStep = Number(stepBtn.dataset.coachStep);
        coachRecallRevealed = false;
        coachHintVisible = false;
        renderSabaqCoach();
        return;
      }
      const actBtn = e.target.closest('[data-coach-action]');
      if (!actBtn) return;
      const action = actBtn.dataset.coachAction;
      const surah = getCoachSurah();

      if (action === 'play') {
        playCoachAudio(surah.n, coachCurrentAyah);
      } else if (action === 'toggle-trans') {
        coachShowTrans = !coachShowTrans;
        renderSabaqCoach();
      } else if (action === 'step') {
        coachStep = Number(actBtn.dataset.nextStep);
        coachRecallRevealed = false;
        coachHintVisible = false;
        renderSabaqCoach();
      } else if (action === 'tap-rep') {
        const k = ayahKey(surah.n, coachCurrentAyah);
        state.reps[k] = (state.reps[k] || 0) + 1;
        saveState();
        renderSabaqCoach();
      } else if (action === 'reset-rep') {
        const k = ayahKey(surah.n, coachCurrentAyah);
        state.reps[k] = 0;
        saveState();
        renderSabaqCoach();
      } else if (action === 'toggle-hint') {
        coachHintVisible = !coachHintVisible;
        renderSabaqCoach();
      } else if (action === 'reveal') {
        coachRecallRevealed = true;
        renderSabaqCoach();
      } else if (action === 'retry-step2') {
        coachRecallRevealed = false;
        coachHintVisible = false;
        coachStep = 2;
        showToast('Take your time — repeat it a few more times.');
        renderSabaqCoach();
      } else if (action === 'skip') {
        const { queue } = computeCoachQueue(surah);
        const idx = queue.indexOf(coachCurrentAyah);
        if (queue.length > 1) {
          coachCurrentAyah = queue[(idx + 1) % queue.length];
          coachStep = 1;
          coachRecallRevealed = false;
          coachHintVisible = false;
          renderSabaqCoach();
        }
      } else if (action === 'complete-ayah') {
        const k = ayahKey(surah.n, coachCurrentAyah);
        if (!state.memorized[k]) {
          state.memorized[k] = todayKey();
          ensureTodayLog().ayahs += 1;
        }
        state.sabaqCoach.startAyah = Math.min(surah.ayahs, coachCurrentAyah + 1);
        coachCurrentAyah = null;
        coachStep = 1;
        coachRecallRevealed = false;
        coachHintVisible = false;
        coachBonusMode = false;
        saveState();
        updateSidebarStats();
        showToast(`MashaAllah — ${surah.en} Ayah saved!`);
        renderSabaqCoach();
      } else if (action === 'bonus') {
        coachBonusMode = true;
        coachCurrentAyah = null;
        coachStep = 1;
        renderSabaqCoach();
      } else if (action === 'next-surah') {
        state.sabaqCoach.surah = Number(actBtn.dataset.next);
        state.sabaqCoach.startAyah = 1;
        coachCurrentAyah = null;
        coachStep = 1;
        saveState();
        renderSabaqCoach();
      } else if (action === 'goto-plan') {
        switchView('plan');
      } else if (action === 'goto-progress') {
        switchView('progress');
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop:not([hidden])').forEach(m => m.hidden = true);
        displayPop.hidden = true;
        return;
      }
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (activeView !== 'memorize') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (isPlaying) stopAudio();
        else playAyah(activeAyah || state.rangeFrom, true);
      } else if (e.key.toLowerCase() === 'n') {
        activeAyah = Math.min(state.rangeTo, (activeAyah || state.rangeFrom) + 1);
        const card = document.getElementById(`ayah-card-${activeAyah}`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.querySelectorAll('.ayah-card').forEach(c => c.classList.toggle('active-focus', Number(c.dataset.ayah) === activeAyah));
        updatePlayerLabels();
      } else if (e.key.toLowerCase() === 'p') {
        activeAyah = Math.max(state.rangeFrom, (activeAyah || state.rangeFrom) - 1);
        const card = document.getElementById(`ayah-card-${activeAyah}`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.querySelectorAll('.ayah-card').forEach(c => c.classList.toggle('active-focus', Number(c.dataset.ayah) === activeAyah));
        updatePlayerLabels();
      } else if (e.key.toLowerCase() === 'r' && state.mode !== 'full') {
        const key = ayahKey(state.currentSurah, activeAyah);
        if (revealedAyahs.has(key)) revealedAyahs.delete(key);
        else revealedAyahs.add(key);
        const ayahs = surahTextCache[String(state.currentSurah)];
        if (ayahs) renderAyahCards(getSurah(state.currentSurah), ayahs);
      } else if (e.key.toLowerCase() === 'm') {
        toggleMemorized(state.currentSurah, activeAyah);
      } else if (e.key === '+' || e.key === '=') {
        incrementRep(state.currentSurah, activeAyah);
      }
    });
  }

  // ============================================================
  // First-Run Onboarding (Tick Finished Surahs)
  // ============================================================
  const obSelected = new Set();
  let obFilterState = 'all';
  let obSearchTerm = '';
  let obDirection = 'asc';
  let obManualStartSurah = null;

  function getObFilteredSurahs() {
    const q = obSearchTerm.trim().toLowerCase();
    return DATA.SURAHS.filter(s => {
      if (obFilterState === 'juz30' && s.n < 78) return false;
      if (obFilterState === 'last3' && s.n < 58) return false;
      if (obFilterState === 'selected' && !obSelected.has(s.n)) return false;
      if (q && !`${s.n} ${s.en} ${s.meaning} ${s.ar}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function findFirstUnfinishedSurah(dir = obDirection) {
    if (dir === 'desc') {
      for (let i = DATA.SURAHS.length - 1; i >= 0; i--) {
        if (!obSelected.has(DATA.SURAHS[i].n)) return DATA.SURAHS[i];
      }
      return DATA.SURAHS[DATA.SURAHS.length - 1];
    }
    for (const s of DATA.SURAHS) {
      if (!obSelected.has(s.n)) return s;
    }
    return DATA.SURAHS[0];
  }

  function getChosenStartSurah() {
    if (obManualStartSurah && !obSelected.has(obManualStartSurah)) {
      return getSurah(obManualStartSurah);
    }
    return findFirstUnfinishedSurah(obDirection);
  }

  function renderOnboarding() {
    const filtered = getObFilteredSurahs();
    const grid = document.getElementById('onboardingSurahGrid');
    grid.innerHTML = filtered.length
      ? filtered.map(s => {
          const checked = obSelected.has(s.n);
          return `
            <button type="button" class="ob-surah-card ${checked ? 'checked' : ''}" data-ob-surah="${s.n}" aria-pressed="${checked}">
              <span class="ob-check">${checked ? '✓' : ''}</span>
              <div class="ob-surah-info">
                <div class="ob-surah-title">${s.n}. ${escapeHtml(s.en)}</div>
                <div class="ob-surah-meta">${s.ayahs} ayahs · ${escapeHtml(s.meaning)}</div>
              </div>
              <span class="ob-surah-ar" lang="ar">${escapeHtml(s.ar.replace('سُورَةُ ', ''))}</span>
            </button>
          `;
        }).join('')
      : `<div class="empty-state" style="grid-column:1/-1">No surahs match that filter.</div>`;

    let totalAyahs = 0;
    obSelected.forEach(sn => {
      totalAyahs += getSurah(sn).ayahs;
    });
    document.getElementById('obSelectedCount').textContent = `${obSelected.size} surah${obSelected.size === 1 ? '' : 's'}`;
    document.getElementById('obSelectedAyahs').textContent = totalAyahs.toLocaleString();

    document.querySelectorAll('#obDirectionToggle .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.obDir === obDirection);
    });

    const startSel = document.getElementById('obStartSurahSelect');
    const orderedSurahs = obDirection === 'desc' ? DATA.SURAHS.slice().reverse() : DATA.SURAHS;
    startSel.innerHTML = orderedSurahs.map(s => {
      const tag = obSelected.has(s.n) ? ' (done)' : '';
      return `<option value="${s.n}">${s.n}. ${escapeHtml(s.en)}${tag}</option>`;
    }).join('');
    const chosen = getChosenStartSurah();
    startSel.value = String(chosen.n);
  }

  function openOnboarding() {
    obSelected.clear();
    DATA.SURAHS.forEach(s => {
      if (surahMemorizedCount(s.n) === s.ayahs) obSelected.add(s.n);
    });
    obFilterState = 'all';
    obSearchTerm = '';
    obDirection = state.direction || 'asc';
    obManualStartSurah = state.onboardingComplete ? state.currentSurah : null;
    document.getElementById('onboardingSearch').value = '';
    document.querySelectorAll('#onboardingFilter .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.obFilter === 'all'));
    renderOnboarding();
    document.getElementById('onboardingOverlay').hidden = false;
  }

  function finishOnboarding(skipped = false) {
    if (!skipped) {
      DATA.SURAHS.forEach(s => {
        const wasComplete = surahMemorizedCount(s.n) === s.ayahs;
        if (obSelected.has(s.n)) {
          for (let i = 1; i <= s.ayahs; i++) {
            const k = ayahKey(s.n, i);
            if (!state.memorized[k]) state.memorized[k] = 'baseline';
          }
        } else if (wasComplete) {
          for (let i = 1; i <= s.ayahs; i++) {
            delete state.memorized[ayahKey(s.n, i)];
          }
        }
      });

      state.direction = obDirection;
      const startSelVal = Number(document.getElementById('obStartSurahSelect').value);
      const nextSurah = startSelVal ? getSurah(startSelVal) : getChosenStartSurah();
      state.currentSurah = nextSurah.n;
      state.rangeFrom = 1;
      state.rangeTo = nextSurah.ayahs;
      activeAyah = 1;
      state.sabaqCoach = {
        ...state.sabaqCoach,
        surah: nextSurah.n,
        startAyah: 1
      };
      coachCurrentAyah = null;
      coachStep = 1;
      if (obSelected.size === 114) {
        switchView('plan');
      } else {
        switchView(FEATURE_FLAGS.SHOW_MEMORIZE_TAB ? 'memorize' : 'home');
      }
      showToast(obSelected.size
        ? `Saved ${obSelected.size} finished surah${obSelected.size === 1 ? '' : 's'} — starting at ${nextSurah.n}. ${nextSurah.en}.`
        : `Starting at ${nextSurah.n}. ${nextSurah.en}.`);
    }

    state.onboardingComplete = true;
    saveState();
    document.getElementById('onboardingOverlay').hidden = true;
    updateSidebarStats();
    renderMemorizeStudio(true);
    if (activeView === 'sabaq') renderSabaqCoach();
    if (activeView === 'progress') renderProgress();
    if (activeView === 'deadline') renderDeadline();
  }

  // ============================================================
  // Bootstrap
  // ============================================================
  function init() {
    applyTheme();
    applyArabicSize();
    applyFeatureFlags();
    initSelectors();
    wireEvents();
    updateSidebarStats();
    updateTimerUI();
    updateAuthUI();
    initFirebaseIfConfigured().catch(() => {});
    if (FEATURE_FLAGS.SHOW_MEMORIZE_TAB) {
      renderMemorizeStudio(true);
    } else {
      switchView('home');
    }
    if (!state.onboardingComplete) {
      openOnboarding();
    }
  }

  init();
})();
