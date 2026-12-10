// =========================================================
// ГЛОБАЛНО СЪСТОЯНИЕ И ЗАЩИТНИ ПОМОЩНИЦИ
// =========================================================
let currentUnit = 'C';
let currentLayer = 'rain';
let deviceCity = { name: 'Варна', countryCode: 'BG', lat: 43.2141, lon: 27.9147 };
let currentCity = { ...deviceCity };
let lastWeatherData = null;
let displayedTemp = null;
let hourlyChartInstance = null;
let marineChartInstance = null;
let activeRequestId = 0;

// Състояние за морската секция (30 дни + кеширана годишна графика)
let marineMode = '30d'; // '30d' | 'year'
let currentMarineState = null;

// Безопасно четене/запис в localStorage (защита при инкогнито/лимити)
function safeStorageGet(key, fallback = null) {
    try {
        const val = localStorage.getItem(key);
        return val !== null ? val : fallback;
    } catch {
        return fallback;
    }
}

function safeStorageSet(key, val) {
    try {
        localStorage.setItem(key, val);
    } catch { /* игнорираме при забранен storage */ }
}

function isValidNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
}

// Fetch с таймаут и проверка за JSON грешки от Open-Meteo
async function fetchJsonSafe(url, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json && json.error) throw new Error(json.reason || 'API грешка');
        return json;
    } finally {
        clearTimeout(timer);
    }
}

function safeCreateIcons() {
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
        lucide.createIcons();
    }
}

// Тема: 'auto' (автоматично след залез / преди изгрев) | 'dark' | 'light'
let themePreference = safeStorageGet('vremcho_theme_pref', 'auto');
let activeDarkMode = false;

// Режим на основната прогноза: 'weekly' | 'hourly'
let forecastMode = 'weekly';
let selectedHourlyDay = 'next24';

// Състояние за лунния календар
let selectedMoonDate = new Date();
let viewCalYear = selectedMoonDate.getFullYear();
let viewCalMonth = selectedMoonDate.getMonth();

// Последно търсени градове
let recentCities = [];
try {
    recentCities = JSON.parse(safeStorageGet('vremcho_recent_v2', '[]')) || [];
} catch {
    recentCities = [];
}

const popularCitiesByCountry = {
    BG: [
        { name: 'Варна', lat: 43.2141, lon: 27.9147 },
        { name: 'София', lat: 42.6977, lon: 23.3219 },
        { name: 'Пловдив', lat: 42.1354, lon: 24.7453 },
        { name: 'Бургас', lat: 42.5048, lon: 27.4626 },
        { name: 'Русе', lat: 43.8356, lon: 25.9657 },
        { name: 'Стара Загора', lat: 42.4258, lon: 25.6345 },
        { name: 'Велико Търново', lat: 43.0757, lon: 25.6172 }
    ],
    DEFAULT: [
        { name: 'Варна', lat: 43.2141, lon: 27.9147 },
        { name: 'София', lat: 42.6977, lon: 23.3219 },
        { name: 'Пловдив', lat: 42.1354, lon: 24.7453 },
        { name: 'Лондон', lat: 51.5074, lon: -0.1278 },
        { name: 'Париж', lat: 48.8566, lon: 2.3522 }
    ]
};

const weatherCodes = {
    0: { desc: 'Ясно и слънчево', type: 'clear', theme: 'theme-clear' },
    1: { desc: 'Предимно слънчево', type: 'clear', theme: 'theme-clear' },
    2: { desc: 'Разкъсана облачност', type: 'partly', theme: 'theme-clear' },
    3: { desc: 'Облачно', type: 'cloudy', theme: 'theme-cloudy' },
    45: { desc: 'Мъгла', type: 'fog', theme: 'theme-fog' },
    48: { desc: 'Скреж и мъгла', type: 'fog', theme: 'theme-fog' },
    51: { desc: 'Лек ръмеж', type: 'drizzle', theme: 'theme-rain' },
    53: { desc: 'Умерен ръмеж', type: 'drizzle', theme: 'theme-rain' },
    55: { desc: 'Силен ръмеж', type: 'drizzle', theme: 'theme-rain' },
    61: { desc: 'Слаб дъжд', type: 'rain', theme: 'theme-rain' },
    63: { desc: 'Умерен дъжд', type: 'rain', theme: 'theme-rain' },
    65: { desc: 'Силен дъжд', type: 'rain', theme: 'theme-rain' },
    71: { desc: 'Слаб снеговалеж', type: 'snow', theme: 'theme-snow' },
    73: { desc: 'Умерен снеговалеж', type: 'snow', theme: 'theme-snow' },
    75: { desc: 'Силен снеговалеж', type: 'snow', theme: 'theme-snow' },
    77: { desc: 'Снежни зърна', type: 'snow', theme: 'theme-snow' },
    80: { desc: 'Краткотраен дъжд', type: 'rain', theme: 'theme-rain' },
    81: { desc: 'Проливен дъжд', type: 'rain', theme: 'theme-rain' },
    82: { desc: 'Пороен дъжд', type: 'rain', theme: 'theme-rain' },
    85: { desc: 'Снежна виелица', type: 'snow', theme: 'theme-snow' },
    86: { desc: 'Силен снеговалеж', type: 'snow', theme: 'theme-snow' },
    95: { desc: 'Гръмотевична буря', type: 'storm', theme: 'theme-storm' },
    96: { desc: 'Буря с градушка', type: 'storm', theme: 'theme-storm' },
    99: { desc: 'Силна буря с градушка', type: 'storm', theme: 'theme-storm' }
};

function getWeatherInfo(code) {
    return weatherCodes[code] || { desc: 'Променливо време', type: 'partly', theme: 'theme-cloudy' };
}

function formatTemp(celsius) {
    if (!isValidNum(celsius)) return '--';
    return currentUnit === 'F' ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius);
}

function formatWaterTemp(celsius) {
    if (!isValidNum(celsius)) return '--';
    const val = currentUnit === 'F' ? (celsius * 9) / 5 + 32 : celsius;
    return Number(val.toFixed(1));
}

function formatWaterDiff(diffCelsius) {
    if (!isValidNum(diffCelsius)) return null;
    const val = currentUnit === 'F' ? (diffCelsius * 9) / 5 : diffCelsius;
    return Number(val.toFixed(1));
}

// =========================================================
// 0. ТЪМНА / СВЕТЛА / АВТОМАТИЧНА ТЕМА
// =========================================================
const THEME_ICONS = {
    auto: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8a2.83 2.83 0 0 0 4 4 4 4 0 1 1-4-4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/></svg>`,
    dark: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
    light: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`
};

function isAfterSunsetOrBeforeSunrise(data) {
    if (!data || !data.current || !data.daily) {
        const h = new Date().getHours();
        return h < 6 || h >= 20;
    }
    const sunriseIso = data.daily.sunrise && data.daily.sunrise[1];
    const sunsetIso = data.daily.sunset && data.daily.sunset[1];
    const currentIso = data.current.time;

    if (sunriseIso && sunsetIso && currentIso && sunriseIso.includes('T') && sunsetIso.includes('T') && currentIso.includes('T')) {
        const toMins = (iso) => {
            const [hh, mm] = iso.split('T')[1].split(':').map(Number);
            return hh * 60 + mm;
        };
        const nowM = toMins(currentIso);
        const riseM = toMins(sunriseIso);
        const setM = toMins(sunsetIso);
        return nowM < riseM || nowM >= setM;
    }
    return data.current.is_day === 0;
}

function updateThemeButtonUI() {
    const btn = document.getElementById('theme-toggle');
    const ico = document.getElementById('theme-toggle-icon');
    const lbl = document.getElementById('theme-toggle-label');
    if (!btn) return;

    ico.innerHTML = THEME_ICONS[themePreference] || THEME_ICONS.auto;
    if (themePreference === 'auto') {
        lbl.textContent = 'Авто';
        btn.title = 'Тема: Автоматична (тъмна след залез и преди изгрев)';
    } else if (themePreference === 'dark') {
        lbl.textContent = 'Тъмна';
        btn.title = 'Тема: Тъмна (кликни за Светла)';
    } else {
        lbl.textContent = 'Светла';
        btn.title = 'Тема: Светла (кликни за Автоматична)';
    }
}

function applyTheme(data) {
    const weatherTheme = (data && data.current) ? getWeatherInfo(data.current.weather_code).theme : 'theme-clear';
    const isNightBySun = isAfterSunsetOrBeforeSunrise(data);

    if (themePreference === 'dark') activeDarkMode = true;
    else if (themePreference === 'light') activeDarkMode = false;
    else activeDarkMode = isNightBySun;

    document.body.className = `${weatherTheme}${activeDarkMode ? ' dark-mode' : ''}`;
    setupAmbientScene(weatherTheme, activeDarkMode);
    updateThemeButtonUI();
}

document.getElementById('theme-toggle').addEventListener('click', () => {
    const order = ['auto', 'dark', 'light'];
    themePreference = order[(order.indexOf(themePreference) + 1) % order.length];
    safeStorageSet('vremcho_theme_pref', themePreference);

    applyTheme(lastWeatherData);
    if (lastWeatherData) {
        renderWeeklyBoard(lastWeatherData.daily);
        if (forecastMode === 'hourly') renderHourlySection(lastWeatherData);
    }
    if (currentMarineState) renderMarineChart();
});

// =========================================================
// 1. МНОГОЦВЕТНИ АНИМИРАНИ SVG ИКОНИ ЗА ВРЕМЕТО
// =========================================================
function getWeatherSVG(type, isNight = false) {
    if (type === 'clear') {
        if (isNight) {
            return `<svg viewBox="0 0 64 64" fill="none">
                <defs>
                    <linearGradient id="mG" x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
                        <stop stop-color="#fde68a"/><stop offset="1" stop-color="#f59e0b"/>
                    </linearGradient>
                </defs>
                <path d="M41.5 40.5A17 17 0 0 1 23.5 16a17 17 0 1 0 24.5 22.8 16.9 16.9 0 0 1-6.5 1.7Z" fill="url(#mG)"/>
                <circle cx="46" cy="18" r="2" fill="#fef08a"/>
                <circle cx="52" cy="26" r="1.4" fill="#fde68a" opacity="0.8"/>
            </svg>`;
        }
        return `<svg viewBox="0 0 64 64" fill="none">
            <defs>
                <radialGradient id="sG" cx="0.35" cy="0.35" r="0.7">
                    <stop offset="0%" stop-color="#fef08a"/><stop offset="65%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#f59e0b"/>
                </radialGradient>
            </defs>
            <g class="wsvg-sun-rays" stroke="#fbbf24" stroke-width="3.2" stroke-linecap="round">
                <line x1="32" y1="6" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="58"/>
                <line x1="6" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="58" y2="32"/>
                <line x1="13.6" y1="13.6" x2="17.8" y2="17.8"/><line x1="46.2" y1="46.2" x2="50.4" y2="50.4"/>
                <line x1="50.4" y1="13.6" x2="46.2" y2="17.8"/><line x1="17.8" y1="46.2" x2="13.6" y2="50.4"/>
            </g>
            <circle cx="32" cy="32" r="13.5" fill="url(#sG)"/>
        </svg>`;
    }

    if (type === 'partly') {
        const orb = isNight
            ? `<path d="M44 28a11 11 0 0 1-11-14 11 11 0 1 0 15.5 13.3c-1.4.5-2.9.7-4.5.7Z" fill="#fcd34d"/>`
            : `<circle cx="42" cy="22" r="10.5" fill="#fbbf24"/>`;
        return `<svg viewBox="0 0 64 64" fill="none">
            ${orb}
            <g class="wsvg-cloud">
                <path d="M19 48h26a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 20.5 25a11.5 11.5 0 0 0-1.5 23Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
            </g>
        </svg>`;
    }

    if (type === 'cloudy') {
        return `<svg viewBox="0 0 64 64" fill="none">
            <path d="M26 39h22a8.5 8.5 0 0 0 1.1-16.9A11 11 0 0 0 27.6 20a9.5 9.5 0 0 0-1.6 19Z" fill="#cbd5e1"/>
            <g class="wsvg-cloud">
                <path d="M16 48h28a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 19.5 25a11.5 11.5 0 0 0-3.5 23Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
            </g>
        </svg>`;
    }

    if (type === 'fog') {
        return `<svg viewBox="0 0 64 64" fill="none">
            <g class="wsvg-cloud">
                <path d="M16 36h30a9 9 0 0 0 1-17.9A12 12 0 0 0 23.5 16a10 10 0 0 0-7.5 20Z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.4"/>
            </g>
            <g stroke="#94a3b8" stroke-width="3" stroke-linecap="round">
                <line x1="13" y1="43" x2="51" y2="43"/>
                <line x1="18" y1="50" x2="46" y2="50" opacity="0.75"/>
            </g>
        </svg>`;
    }

    if (type === 'drizzle' || type === 'rain') {
        return `<svg viewBox="0 0 64 64" fill="none">
            <g class="wsvg-cloud">
                <path d="M16 39h29a9.5 9.5 0 0 0 1.2-18.9A13 13 0 0 0 21 17.5a10.5 10.5 0 0 0-5 21.5Z" fill="#cbd5e1" stroke="#64748b" stroke-width="1.4"/>
            </g>
            <g stroke="#38bdf8" stroke-width="3" stroke-linecap="round">
                <line class="wsvg-drop-1" x1="23" y1="44" x2="20" y2="53"/>
                <line class="wsvg-drop-2" x1="33" y1="44" x2="30" y2="53"/>
                <line class="wsvg-drop-3" x1="43" y1="44" x2="40" y2="53"/>
            </g>
        </svg>`;
    }

    if (type === 'snow') {
        return `<svg viewBox="0 0 64 64" fill="none">
            <g class="wsvg-cloud">
                <path d="M16 38h29a9.5 9.5 0 0 0 1.2-18.9A13 13 0 0 0 21 16.5a10.5 10.5 0 0 0-5 21.5Z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.4"/>
            </g>
            <g fill="#bae6fd">
                <circle class="wsvg-drop-1" cx="22" cy="48" r="2.8"/>
                <circle class="wsvg-drop-2" cx="32" cy="51" r="3.2"/>
                <circle class="wsvg-drop-3" cx="42" cy="48" r="2.8"/>
            </g>
        </svg>`;
    }

    return `<svg viewBox="0 0 64 64" fill="none">
        <g class="wsvg-cloud">
            <path d="M15 37h30a9.5 9.5 0 0 0 1.2-18.9A13 13 0 0 0 20.5 15.5a10.5 10.5 0 0 0-5.5 21.5Z" fill="#94a3b8" stroke="#475569" stroke-width="1.5"/>
        </g>
        <path class="wsvg-bolt" d="M34 36L25 48h7l-3 10 12-14h-7l3-8h-3Z" fill="#facc15" stroke="#eab308" stroke-width="1"/>
    </svg>`;
}

// =========================================================
// 2. ПАРАЛАКС ДВИГАТЕЛ + 3D НАКЛОН ЗА МОРСКИТЕ КАРТИ + CANVAS
// =========================================================
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const parallaxState = {
    targetX: 0,
    targetY: 0,
    curX: 0,
    curY: 0,
    scrollY: 0,
    curScrollY: 0
};

if (!prefersReducedMotion && window.matchMedia('(pointer: fine)').matches) {
    window.addEventListener('mousemove', (e) => {
        parallaxState.targetX = (e.clientX / window.innerWidth - 0.5) * 2;
        parallaxState.targetY = (e.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
        parallaxState.targetX = 0;
        parallaxState.targetY = 0;
    });

    // 3D паралакс наклон за морските картички
    document.querySelectorAll('[data-tilt-card]').forEach(card => {
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            const nx = (x / rect.width - 0.5) * 2;
            const ny = (y / rect.height - 0.5) * 2;
            card.style.setProperty('--mx', `${x.toFixed(1)}px`);
            card.style.setProperty('--my', `${y.toFixed(1)}px`);
            card.style.setProperty('--rx', `${(-ny * 5.5).toFixed(2)}deg`);
            card.style.setProperty('--ry', `${(nx * 6.5).toFixed(2)}deg`);
            card.style.setProperty('--ty', `-4px`);
        });
        card.addEventListener('mouseleave', () => {
            card.style.setProperty('--rx', '0deg');
            card.style.setProperty('--ry', '0deg');
            card.style.setProperty('--ty', '0px');
        });
    });
}

window.addEventListener('scroll', () => {
    parallaxState.scrollY = window.scrollY;
}, { passive: true });

document.querySelectorAll('.t-cell').forEach(cell => {
    cell.addEventListener('mousemove', (e) => {
        const rect = cell.getBoundingClientRect();
        cell.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        cell.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
    });
});

function updateDOMParallax() {
    if (prefersReducedMotion) return;

    parallaxState.curX += (parallaxState.targetX - parallaxState.curX) * 0.075;
    parallaxState.curY += (parallaxState.targetY - parallaxState.curY) * 0.075;
    parallaxState.curScrollY += (parallaxState.scrollY - parallaxState.curScrollY) * 0.1;

    document.querySelectorAll('.parallax-layer').forEach(el => {
        const strength = parseFloat(el.dataset.parallax || '8');
        el.style.setProperty('--px', `${(parallaxState.curX * strength).toFixed(2)}px`);
        el.style.setProperty('--py', `${(parallaxState.curY * strength).toFixed(2)}px`);
    });

    if (window.innerWidth > 900) {
        document.querySelectorAll('[data-scroll-parallax]').forEach(el => {
            const factor = parseFloat(el.dataset.scrollParallax || '0');
            const clamped = Math.max(-24, Math.min(24, parallaxState.curScrollY * factor));
            el.style.setProperty('--sy', `${clamped.toFixed(2)}px`);
        });
    }
}

const ambientCanvas = document.getElementById('ambient-canvas');
const ambientCtx = ambientCanvas ? ambientCanvas.getContext('2d') : null;
let ambientParticles = [];
let ambientTheme = 'theme-clear';
let ambientIsDark = false;
let lightningAlpha = 0;

function resizeAmbientCanvas() {
    if (!ambientCanvas) return;
    ambientCanvas.width = window.innerWidth;
    ambientCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeAmbientCanvas);
resizeAmbientCanvas();

function setupAmbientScene(theme, isDark) {
    if (!ambientCanvas) return;
    ambientTheme = theme;
    ambientIsDark = isDark;
    ambientParticles = [];

    const w = ambientCanvas.width;
    const h = ambientCanvas.height;

    if (isDark) {
        for (let i = 0; i < 75; i++) {
            const depth = 0.25 + Math.random() * 0.85;
            ambientParticles.push({
                kind: 'star',
                x: Math.random() * w,
                y: Math.random() * h * 0.85,
                r: (0.6 + Math.random() * 1.4) * depth,
                depth,
                phase: Math.random() * Math.PI * 2,
                speed: 0.014 + Math.random() * 0.024
            });
        }
    }

    if (theme === 'theme-rain' || theme === 'theme-storm') {
        const count = theme === 'theme-storm' ? 95 : 65;
        for (let i = 0; i < count; i++) {
            const depth = 0.45 + Math.random() * 0.75;
            ambientParticles.push({
                kind: 'rain',
                x: Math.random() * w,
                y: Math.random() * h,
                len: (10 + Math.random() * 14) * depth,
                vy: (8 + Math.random() * 6) * depth,
                vx: -2.2 * depth,
                depth
            });
        }
    } else if (theme === 'theme-snow') {
        for (let i = 0; i < 60; i++) {
            const depth = 0.35 + Math.random() * 0.85;
            ambientParticles.push({
                kind: 'snow',
                x: Math.random() * w,
                y: Math.random() * h,
                r: (1.4 + Math.random() * 2.5) * depth,
                vy: (0.65 + Math.random() * 1.15) * depth,
                depth,
                phase: Math.random() * Math.PI * 2
            });
        }
    } else {
        for (let i = 0; i < 6; i++) {
            const depth = 0.35 + Math.random() * 0.75;
            ambientParticles.push({
                kind: 'orb',
                x: Math.random() * w,
                y: Math.random() * h * 0.65,
                r: (120 + Math.random() * 150) * depth,
                vx: (0.1 + Math.random() * 0.16) * depth,
                depth
            });
        }
    }
}

function animateAmbientCanvas() {
    updateDOMParallax();
    if (!ambientCtx || !ambientCanvas) return;

    const w = ambientCanvas.width;
    const h = ambientCanvas.height;
    ambientCtx.clearRect(0, 0, w, h);

    if (ambientTheme === 'theme-storm') {
        if (Math.random() < 0.004) lightningAlpha = 0.24;
        if (lightningAlpha > 0.005) {
            ambientCtx.fillStyle = `rgba(255, 255, 255, ${lightningAlpha})`;
            ambientCtx.fillRect(0, 0, w, h);
            lightningAlpha *= 0.88;
        }
    }

    const pX = parallaxState.curX;
    const pY = parallaxState.curY;
    const sY = parallaxState.curScrollY;

    for (const p of ambientParticles) {
        const ox = -pX * 34 * p.depth;
        const oy = -pY * 24 * p.depth - sY * 0.14 * p.depth;

        if (p.kind === 'star') {
            p.phase += p.speed;
            const alpha = 0.22 + 0.68 * (0.5 + 0.5 * Math.sin(p.phase));
            const drawX = ((p.x + ox) % w + w) % w;
            const drawY = ((p.y + oy) % h + h) % h;
            ambientCtx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
            ambientCtx.beginPath();
            ambientCtx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
            ambientCtx.fill();
        } else if (p.kind === 'rain') {
            p.x += p.vx;
            p.y += p.vy;
            if (p.y > h) { p.y = -20; p.x = Math.random() * w; }
            if (p.x < 0) p.x = w;
            const drawX = p.x + ox * 0.5;
            const drawY = p.y + oy * 0.2;
            ambientCtx.strokeStyle = ambientIsDark ? 'rgba(147, 197, 253, 0.28)' : 'rgba(29, 78, 216, 0.2)';
            ambientCtx.lineWidth = 1.15 * p.depth;
            ambientCtx.beginPath();
            ambientCtx.moveTo(drawX, drawY);
            ambientCtx.lineTo(drawX + p.vx * 1.4, drawY + p.len);
            ambientCtx.stroke();
        } else if (p.kind === 'snow') {
            p.phase += 0.02;
            p.y += p.vy;
            p.x += Math.sin(p.phase) * 0.6;
            if (p.y > h) { p.y = -10; p.x = Math.random() * w; }
            const drawX = ((p.x + ox * 0.7) % w + w) % w;
            const drawY = ((p.y + oy * 0.3) % h + h) % h;
            ambientCtx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            ambientCtx.beginPath();
            ambientCtx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
            ambientCtx.fill();
        } else if (p.kind === 'orb') {
            p.x += p.vx;
            if (p.x - p.r > w) p.x = -p.r;
            const drawX = p.x + ox * 1.3;
            const drawY = p.y + oy * 0.8;
            const grad = ambientCtx.createRadialGradient(drawX, drawY, 0, drawX, drawY, p.r);
            const tint = ambientIsDark
                ? 'rgba(56, 189, 248, 0.08)'
                : (ambientTheme === 'theme-clear' ? 'rgba(254, 240, 138, 0.24)' : 'rgba(255, 255, 255, 0.22)');
            grad.addColorStop(0, tint);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ambientCtx.fillStyle = grad;
            ambientCtx.beginPath();
            ambientCtx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
            ambientCtx.fill();
        }
    }
    requestAnimationFrame(animateAmbientCanvas);
}
animateAmbientCanvas();

// =========================================================
// 3. НАВИГАЦИЯ И ПРЕВКЛЮЧВАНЕ 7-ДНЕВНА / 24-ЧАСОВА
// =========================================================
function switchMainTab(targetId) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === targetId);
    });
    document.querySelectorAll('.tab-section').forEach(sec => {
        sec.classList.toggle('hidden', sec.id !== targetId);
    });

    if (targetId === 'radar-view') updateWeatherMap();
    if (targetId === 'moon-view') renderMoonSection();
}

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchMainTab(btn.dataset.tab));
});

document.getElementById('logo-home').addEventListener('click', (e) => {
    e.preventDefault();
    switchMainTab('forecast-view');
    fetchWeather(deviceCity);
});

function setForecastMode(mode, dayChoice = null) {
    forecastMode = mode;
    if (dayChoice !== null) selectedHourlyDay = dayChoice;

    const isWeekly = mode === 'weekly';
    document.getElementById('btn-mode-weekly').classList.toggle('active', isWeekly);
    document.getElementById('btn-mode-weekly').setAttribute('aria-selected', isWeekly);
    document.getElementById('btn-mode-hourly').classList.toggle('active', !isWeekly);
    document.getElementById('btn-mode-hourly').setAttribute('aria-selected', !isWeekly);

    document.getElementById('weekly-view').classList.toggle('hidden', !isWeekly);
    document.getElementById('hourly-view').classList.toggle('hidden', isWeekly);

    const titleEl = document.getElementById('forecast-panel-title');
    const subEl = document.getElementById('forecast-panel-sub');

    if (isWeekly) {
        titleEl.textContent = '7-дневна прогноза';
        subEl.textContent = 'Кликни върху ден за почасови детайли';
    } else {
        titleEl.textContent = '24-часова прогноза';
        subEl.textContent = 'Вертикалната линия отбелязва текущия час за лесно сравнение между дните';
        if (lastWeatherData) renderHourlySection(lastWeatherData);
    }
}

document.getElementById('btn-mode-weekly').addEventListener('click', () => setForecastMode('weekly'));
document.getElementById('btn-mode-hourly').addEventListener('click', () => setForecastMode('hourly', 'next24'));

// =========================================================
// 4. ЛОКАЦИЯ И ЛЕНТА С ГРАДОВЕ
// =========================================================
function saveRecentCity(cityObj) {
    const defaults = popularCitiesByCountry[deviceCity.countryCode || 'BG'] || popularCitiesByCountry.DEFAULT;
    if (defaults.some(c => c.name.toLowerCase() === cityObj.name.toLowerCase())) return;
    if (cityObj.name === deviceCity.name) return;

    recentCities = recentCities.filter(c => c.name.toLowerCase() !== cityObj.name.toLowerCase());
    recentCities.unshift({ name: cityObj.name, lat: cityObj.lat, lon: cityObj.lon });
    recentCities = recentCities.slice(0, 5);
    safeStorageSet('vremcho_recent_v2', JSON.stringify(recentCities));
}

function removeRecentCity(name) {
    recentCities = recentCities.filter(c => c.name !== name);
    safeStorageSet('vremcho_recent_v2', JSON.stringify(recentCities));
    renderCountryCitiesBar(deviceCity.countryCode || 'BG');
}

function renderCountryCitiesBar(countryCode) {
    const container = document.getElementById('country-cities-list');
    container.innerHTML = '';

    const countryList = popularCitiesByCountry[countryCode] || popularCitiesByCountry.DEFAULT;

    countryList.forEach(city => {
        const btn = document.createElement('button');
        btn.className = `city-chip ${city.name === currentCity.name ? 'active' : ''}`;
        btn.textContent = city.name;
        btn.addEventListener('click', () => fetchWeather(city));
        container.appendChild(btn);
    });

    recentCities.forEach(city => {
        const wrap = document.createElement('div');
        wrap.className = 'city-chip-wrap is-recent';

        const btn = document.createElement('button');
        btn.className = `city-chip ${city.name === currentCity.name ? 'active' : ''}`;
        btn.textContent = city.name;
        btn.addEventListener('click', () => fetchWeather(city));

        const del = document.createElement('button');
        del.className = 'city-remove-btn';
        del.title = `Премахни ${city.name}`;
        del.textContent = '×';
        del.addEventListener('click', (e) => {
            e.stopPropagation();
            removeRecentCity(city.name);
        });

        wrap.appendChild(btn);
        wrap.appendChild(del);
        container.appendChild(wrap);
    });

    document.getElementById('device-loc-btn').classList.toggle('active', currentCity.name === deviceCity.name);
}

async function detectDeviceLocation() {
    if (!navigator.geolocation) {
        renderCountryCitiesBar('BG');
        fetchWeather(deviceCity);
        return;
    }

    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const { latitude: lat, longitude: lon } = pos.coords;
            try {
                const geoData = await fetchJsonSafe(
                    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=bg`,
                    6000
                );
                const detectedName = geoData.city || geoData.locality || 'Моята локация';
                const countryCode = geoData.countryCode || 'BG';

                deviceCity = { name: detectedName, countryCode, lat, lon };
                document.getElementById('device-city-label').textContent = detectedName;
                renderCountryCitiesBar(countryCode);
                fetchWeather(deviceCity);
            } catch {
                deviceCity = { name: 'Моята локация', countryCode: 'BG', lat, lon };
                renderCountryCitiesBar('BG');
                fetchWeather(deviceCity);
            }
        },
        () => {
            renderCountryCitiesBar('BG');
            fetchWeather(deviceCity);
        },
        { timeout: 6000 }
    );
}

document.getElementById('device-loc-btn').addEventListener('click', () => {
    if (navigator.geolocation) detectDeviceLocation();
    else fetchWeather(deviceCity);
});

// =========================================================
// 5. ИЗВЛИЧАНЕ НА МЕТЕО, AQI И МОРСКИ ДАННИ (С ЗАЩИТА ОТ ГРЕШКИ)
// =========================================================
function getCityCacheKey(cityObj) {
    return `vremcho_cache_${Number(cityObj.lat).toFixed(2)}_${Number(cityObj.lon).toFixed(2)}`;
}

async function fetchWeather(cityObj) {
    const reqId = ++activeRequestId;
    showStatus('', true);

    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${cityObj.lat}&longitude=${cityObj.lon}&past_days=1&forecast_days=7&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl&hourly=temperature_2m,weather_code,precipitation_probability,wind_speed_10m,wind_direction_10m,pressure_msl,dew_point_2m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant&timezone=auto`;
    const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${cityObj.lat}&longitude=${cityObj.lon}&current=european_aqi,pm2_5,pm10`;

    // Морската секция се зарежда независимо и не блокира основното време
    loadMarineDataForCity(cityObj, reqId);

    try {
        const [weatherData, aqiData] = await Promise.all([
            fetchJsonSafe(weatherUrl, 10000),
            fetchJsonSafe(aqiUrl, 8000).catch(() => null)
        ]);

        // Ако потребителят вече е избрал друг град, игнорираме стария отговор
        if (reqId !== activeRequestId) return;

        if (!weatherData || !weatherData.current || !weatherData.daily || !weatherData.hourly) {
            throw new Error('Непълни данни от метео сървъра.');
        }

        currentCity = cityObj;
        lastWeatherData = { ...weatherData, aqi: aqiData };

        safeStorageSet(getCityCacheKey(cityObj), JSON.stringify({
            savedAt: Date.now(),
            data: lastWeatherData
        }));

        updateUI(lastWeatherData);
        renderCountryCitiesBar(deviceCity.countryCode || 'BG');

        if (!document.getElementById('radar-view').classList.contains('hidden')) {
            updateWeatherMap();
        }
    } catch {
        if (reqId !== activeRequestId) return;

        // Опитваме да заредим кешираните данни за града при проблем с API / интернет
        const cachedRaw = safeStorageGet(getCityCacheKey(cityObj), null);
        if (cachedRaw) {
            try {
                const cached = JSON.parse(cachedRaw);
                if (cached && cached.data && cached.data.current) {
                    currentCity = cityObj;
                    lastWeatherData = cached.data;
                    updateUI(lastWeatherData);
                    renderCountryCitiesBar(deviceCity.countryCode || 'BG');
                    const minsAgo = Math.max(1, Math.round((Date.now() - cached.savedAt) / 60000));
                    showStatus(`Временна грешка при връзка с API. Показани са запазени данни отпреди ${minsAgo} мин.`, false, true, true);
                    return;
                }
            } catch { /* продължаваме към стандартната грешка */ }
        }

        showStatus('Не успяхме да заредим метеорологичните данни. Проверете интернет връзката си.', false, true, false);
    }
}

// =========================================================
// 6. МОРСКА СЕКЦИЯ — АВТОМАТИЧНО РАЗПОЗНАВАНЕ НА КРАЙБРЕЖНИ ГРАДОВЕ
// =========================================================
function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getSeaState(waveMeters) {
    if (!isValidNum(waveMeters)) return 'Няма данни за вълнението';
    if (waveMeters < 0.1) return '0 бала · Тихо (огледално море)';
    if (waveMeters < 0.5) return '1–2 бала · Спокойно море';
    if (waveMeters < 1.25) return '3 бала · Слабо вълнение';
    if (waveMeters < 2.5) return '4 бала · Умерено вълнение';
    if (waveMeters < 4.0) return '5 бала · Значително вълнение';
    return '6+ бала · Бурно море';
}

function toISODateString(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function aggregateDailySeries(times, values) {
    const byDay = new Map();
    for (let i = 0; i < times.length; i++) {
        const val = values[i];
        if (!isValidNum(val) || typeof times[i] !== 'string') continue;
        const dayKey = times[i].split('T')[0];
        const entry = byDay.get(dayKey) || { sum: 0, count: 0 };
        entry.sum += val;
        entry.count += 1;
        byDay.set(dayKey, entry);
    }

    const dates = [];
    const temps = [];
    for (const [dayKey, stats] of byDay.entries()) {
        dates.push(dayKey);
        temps.push(Number((stats.sum / stats.count).toFixed(2)));
    }
    return { dates, temps };
}

function findClosestValidIndex(arr, targetIdx, maxRadius = 18) {
    if (!Array.isArray(arr) || !arr.length) return -1;
    const clamped = Math.max(0, Math.min(arr.length - 1, targetIdx));
    if (isValidNum(arr[clamped])) return clamped;
    for (let offset = 1; offset <= maxRadius; offset++) {
        if (clamped - offset >= 0 && isValidNum(arr[clamped - offset])) return clamped - offset;
        if (clamped + offset < arr.length && isValidNum(arr[clamped + offset])) return clamped + offset;
    }
    return -1;
}

function hideMarineSection() {
    const sec = document.getElementById('marine-section');
    if (sec) sec.classList.add('hidden');
    currentMarineState = null;
    if (marineChartInstance) {
        marineChartInstance.destroy();
        marineChartInstance = null;
    }
}

async function loadMarineDataForCity(cityObj, reqId) {
    const sec = document.getElementById('marine-section');
    const url30d = `https://marine-api.open-meteo.com/v1/marine?latitude=${cityObj.lat}&longitude=${cityObj.lon}&current=sea_surface_temperature,wave_height,wave_direction,wave_period&hourly=sea_surface_temperature,wave_height&past_days=30&forecast_days=1&cell_selection=sea&timezone=auto`;

    try {
        const data = await fetchJsonSafe(url30d, 10000);
        if (reqId !== activeRequestId) return;

        // 1. Проверка дали морската клетка е достатъчно близо до града (до 28 км)
        const distKm = (isValidNum(data.latitude) && isValidNum(data.longitude))
            ? haversineKm(cityObj.lat, cityObj.lon, data.latitude, data.longitude)
            : 0;

        const hTimes = (data.hourly && Array.isArray(data.hourly.time)) ? data.hourly.time : [];
        const hTemps = (data.hourly && Array.isArray(data.hourly.sea_surface_temperature)) ? data.hourly.sea_surface_temperature : [];
        const hWaves = (data.hourly && Array.isArray(data.hourly.wave_height)) ? data.hourly.wave_height : [];

        const validTempsCount = hTemps.filter(isValidNum).length;

        // Ако градът не е крайбрежен (няма морска температура или морето е далеч) -> крием секцията
        if (distKm > 28 || validTempsCount < 6) {
            hideMarineSection();
            return;
        }

        // Определяме текущия индекс в почасовия масив
        const currentTimeIso = (data.current && data.current.time) ? data.current.time : hTimes[hTimes.length - 1];
        let nowIdx = hTimes.findIndex(t => t === currentTimeIso);
        if (nowIdx < 0 && currentTimeIso) {
            const hourPrefix = currentTimeIso.slice(0, 13);
            nowIdx = hTimes.findIndex(t => t.startsWith(hourPrefix));
        }
        if (nowIdx < 0) nowIdx = Math.max(0, hTimes.length - 24);

        const nowTemp = (data.current && isValidNum(data.current.sea_surface_temperature))
            ? data.current.sea_surface_temperature
            : hTemps[findClosestValidIndex(hTemps, nowIdx)];
        const nowWave = (data.current && isValidNum(data.current.wave_height))
            ? data.current.wave_height
            : hWaves[findClosestValidIndex(hWaves, nowIdx)];

        const yestIdxT = findClosestValidIndex(hTemps, nowIdx - 24);
        const yestIdxW = findClosestValidIndex(hWaves, nowIdx - 24);
        const weekIdxT = findClosestValidIndex(hTemps, nowIdx - 168);
        const weekIdxW = findClosestValidIndex(hWaves, nowIdx - 168);

        // Дневна серия за последните 30 дни (отрязваме до днешния ден)
        const daily30 = aggregateDailySeries(hTimes.slice(0, nowIdx + 1), hTemps.slice(0, nowIdx + 1));

        currentMarineState = {
            city: { ...cityObj },
            reqId,
            now: {
                temp: nowTemp,
                wave: nowWave,
                period: data.current ? data.current.wave_period : null,
                dir: data.current ? data.current.wave_direction : null
            },
            yesterday: {
                temp: yestIdxT >= 0 ? hTemps[yestIdxT] : null,
                wave: yestIdxW >= 0 ? hWaves[yestIdxW] : null
            },
            weekAgo: {
                temp: weekIdxT >= 0 ? hTemps[weekIdxT] : null,
                wave: weekIdxW >= 0 ? hWaves[weekIdxW] : null
            },
            series30d: daily30,
            seriesYear: null,
            yearError: false
        };

        marineMode = '30d';
        updateMarineModeButtons();
        sec.classList.remove('hidden');
        renderMarineCards();
        renderMarineChart();
        safeCreateIcons();
    } catch {
        // Ако Marine API откаже или даде таймаут, не чупим приложението — просто скриваме секцията
        if (reqId === activeRequestId) {
            hideMarineSection();
        }
    }
}

async function loadMarineYearlyData() {
    if (!currentMarineState) return;
    const state = currentMarineState;
    const overlay = document.getElementById('marine-chart-status');

    overlay.innerHTML = '<span>Зареждане на температурата на водата за последните 12 месеца...</span>';
    overlay.classList.remove('hidden');

    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 365);

    const urlYear = `https://marine-api.open-meteo.com/v1/marine?latitude=${state.city.lat}&longitude=${state.city.lon}&hourly=sea_surface_temperature&start_date=${toISODateString(start)}&end_date=${toISODateString(end)}&cell_selection=sea&timezone=auto`;

    try {
        const data = await fetchJsonSafe(urlYear, 13000);
        if (!currentMarineState || currentMarineState.reqId !== state.reqId) return;

        const hTimes = (data.hourly && Array.isArray(data.hourly.time)) ? data.hourly.time : [];
        const hTemps = (data.hourly && Array.isArray(data.hourly.sea_surface_temperature)) ? data.hourly.sea_surface_temperature : [];
        const dailyYear = aggregateDailySeries(hTimes, hTemps);

        if (!dailyYear.temps.length) {
            throw new Error('Няма годишни данни');
        }

        state.seriesYear = dailyYear;
        state.yearError = false;
        overlay.classList.add('hidden');
        if (marineMode === 'year') renderMarineChart();
    } catch {
        if (!currentMarineState || currentMarineState.reqId !== state.reqId) return;
        state.yearError = true;
        overlay.innerHTML = `
            <span>Годишните данни за водата временно не са достъпни от API.</span>
            <button type="button" class="status-retry-btn" id="marine-year-retry">Опитай отново</button>
        `;
        overlay.classList.remove('hidden');
        const retryBtn = document.getElementById('marine-year-retry');
        if (retryBtn) retryBtn.addEventListener('click', () => loadMarineYearlyData());
    }
}

function setDeltaBadge(elId, currentTemp, pastTemp, suffix) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.className = 'm-card-delta';
    if (!isValidNum(currentTemp) || !isValidNum(pastTemp)) {
        el.textContent = 'Няма данни';
        return;
    }
    const diff = formatWaterDiff(currentTemp - pastTemp);
    if (diff > 0.05) {
        el.classList.add('warmer');
        el.textContent = `+${diff}° ${suffix}`;
    } else if (diff < -0.05) {
        el.classList.add('cooler');
        el.textContent = `${diff}° ${suffix}`;
    } else {
        el.textContent = 'Без промяна';
    }
}

function renderMarineCards() {
    if (!currentMarineState) return;
    const { city, now, yesterday, weekAgo } = currentMarineState;

    document.getElementById('marine-city-title').textContent = city.name;
    document.getElementById('marine-temp-now').textContent = `${formatWaterTemp(now.temp)}°`;
    document.getElementById('marine-wave-now').textContent = isValidNum(now.wave) ? `${now.wave.toFixed(1)} м` : '-- м';
    const extraNow = isValidNum(now.period) ? ` · период ${Math.round(now.period)} сек.` : '';
    document.getElementById('marine-state-now').textContent = `${getSeaState(now.wave)}${extraNow}`;

    document.getElementById('marine-temp-yest').textContent = `${formatWaterTemp(yesterday.temp)}°`;
    document.getElementById('marine-wave-yest').textContent = isValidNum(yesterday.wave) ? `${yesterday.wave.toFixed(1)} м` : '-- м';
    document.getElementById('marine-state-yest').textContent = getSeaState(yesterday.wave);
    setDeltaBadge('marine-yest-delta', now.temp, yesterday.temp, 'днес');

    document.getElementById('marine-temp-week').textContent = `${formatWaterTemp(weekAgo.temp)}°`;
    document.getElementById('marine-wave-week').textContent = isValidNum(weekAgo.wave) ? `${weekAgo.wave.toFixed(1)} м` : '-- м';
    document.getElementById('marine-state-week').textContent = getSeaState(weekAgo.wave);
    setDeltaBadge('marine-week-delta', now.temp, weekAgo.temp, 'днес');
}

function updateMarineModeButtons() {
    const is30 = marineMode === '30d';
    document.getElementById('btn-marine-30d').classList.toggle('active', is30);
    document.getElementById('btn-marine-30d').setAttribute('aria-selected', is30);
    document.getElementById('btn-marine-year').classList.toggle('active', !is30);
    document.getElementById('btn-marine-year').setAttribute('aria-selected', !is30);
}

function renderMarineChart() {
    if (!currentMarineState || typeof Chart === 'undefined') return;
    const overlay = document.getElementById('marine-chart-status');
    const isYear = marineMode === 'year';

    document.getElementById('marine-chart-title').textContent = isYear
        ? 'Температура на водата — през последната година'
        : 'Температура на водата — последните 30 дни';

    const series = isYear ? currentMarineState.seriesYear : currentMarineState.series30d;
    if (!series || !series.temps.length) {
        if (isYear) loadMarineYearlyData();
        return;
    }

    overlay.classList.add('hidden');

    const monthsShort = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];
    const convertedTemps = series.temps.map(t => formatWaterTemp(t));
    const labels = series.dates.map(iso => {
        const [, mm, dd] = iso.split('-').map(Number);
        return `${dd} ${monthsShort[mm - 1]}`;
    });

    const validConverted = convertedTemps.filter(isValidNum);
    const minT = validConverted.length ? Math.min(...validConverted) : null;
    const maxT = validConverted.length ? Math.max(...validConverted) : null;
    const avgT = validConverted.length
        ? Number((validConverted.reduce((a, b) => a + b, 0) / validConverted.length).toFixed(1))
        : null;

    document.getElementById('marine-stat-min').textContent = minT !== null ? `${minT}°` : '--°';
    document.getElementById('marine-stat-avg').textContent = avgT !== null ? `${avgT}°` : '--°';
    document.getElementById('marine-stat-max').textContent = maxT !== null ? `${maxT}°` : '--°';

    const ctx = document.getElementById('marineChart').getContext('2d');
    if (marineChartInstance) marineChartInstance.destroy();

    const lineColor = activeDarkMode ? '#38bdf8' : '#0284c7';
    const tickColor = activeDarkMode ? '#94a3b8' : '#475569';
    const gridColor = activeDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
    const zeroLineColor = activeDarkMode ? 'rgba(56, 189, 248, 0.3)' : 'rgba(2, 132, 199, 0.28)';

    const gradient = ctx.createLinearGradient(0, 0, 0, 320);
    gradient.addColorStop(0, activeDarkMode ? 'rgba(56, 189, 248, 0.3)' : 'rgba(2, 132, 199, 0.24)');
    gradient.addColorStop(1, 'rgba(56, 189, 248, 0)');

    const yMin = currentUnit === 'F' ? 20 : -5;
    const yMax = currentUnit === 'F' ? 100 : 35;
    const yStep = currentUnit === 'F' ? 10 : 5;
    const zeroRef = currentUnit === 'F' ? 32 : 0;

    marineChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: `Вода (°${currentUnit})`,
                data: convertedTemps,
                borderColor: lineColor,
                backgroundColor: gradient,
                borderWidth: 2.6,
                pointRadius: isYear ? 0 : 3,
                pointHoverRadius: 6,
                pointHoverBorderWidth: 2.2,
                pointHoverBorderColor: activeDarkMode ? '#0f172a' : '#ffffff',
                pointBackgroundColor: lineColor,
                fill: true,
                tension: 0.35,
                spanGaps: true
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 20, left: 4, right: 8 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    position: 'tempPoint',
                    caretSize: 6,
                    caretPadding: 10,
                    backgroundColor: activeDarkMode ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.9)',
                    titleColor: '#f8fafc',
                    bodyColor: '#e2e8f0',
                    borderColor: 'rgba(255,255,255,0.14)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 10,
                    displayColors: false,
                    callbacks: {
                        title: (items) => {
                            const idx = items[0].dataIndex;
                            const iso = series.dates[idx];
                            if (!iso) return items[0].label;
                            const [yy, mm, dd] = iso.split('-').map(Number);
                            return `${dd} ${monthsShort[mm - 1]} ${yy} г.`;
                        },
                        label: (item) => `Температура на водата: ${item.parsed.y}°${currentUnit}`
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        color: tickColor,
                        maxTicksLimit: isYear ? 12 : 10,
                        autoSkip: true
                    }
                },
                y: {
                    min: yMin,
                    max: yMax,
                    grid: {
                        color: (context) => (context.tick && context.tick.value === zeroRef) ? zeroLineColor : gridColor
                    },
                    ticks: {
                        stepSize: yStep,
                        color: tickColor,
                        callback: v => `${v}°`
                    }
                }
            }
        }
    });
}

document.getElementById('btn-marine-30d').addEventListener('click', () => {
    marineMode = '30d';
    updateMarineModeButtons();
    renderMarineChart();
});

document.getElementById('btn-marine-year').addEventListener('click', () => {
    marineMode = 'year';
    updateMarineModeButtons();
    if (currentMarineState && currentMarineState.seriesYear) {
        renderMarineChart();
    } else {
        loadMarineYearlyData();
    }
});

// =========================================================
// 7. ПОМОЩНИ ФУНКЦИИ ЗА ВЯТЪР, AQI И АНИМАЦИЯ НА ГРАДУСИТЕ
// =========================================================
function getWindDirShort(deg) {
    if (!isValidNum(deg)) return '--';
    const dirs = ['Сев.', 'СИ', 'Изт.', 'ЮИ', 'Юг', 'ЮЗ', 'Зап.', 'СЗ'];
    return dirs[Math.round(deg / 45) % 8];
}

function getWindDirFull(deg) {
    if (!isValidNum(deg)) return 'Няма данни';
    const dirs = ['Север', 'Североизток', 'Изток', 'Югоизток', 'Юг', 'Югозапад', 'Запад', 'Северозапад'];
    return dirs[Math.round(deg / 45) % 8];
}

function getAQIStatus(aqi) {
    if (aqi <= 20) return { label: 'Отличен', bg: 'rgba(16, 185, 129, 0.16)', color: '#10b981' };
    if (aqi <= 40) return { label: 'Добър', bg: 'rgba(132, 204, 22, 0.18)', color: '#65a30d' };
    if (aqi <= 60) return { label: 'Умерен', bg: 'rgba(245, 158, 11, 0.18)', color: '#d97706' };
    if (aqi <= 80) return { label: 'Замърсен', bg: 'rgba(249, 115, 22, 0.18)', color: '#ea580c' };
    return { label: 'Лош', bg: 'rgba(239, 68, 68, 0.18)', color: '#ef4444' };
}

function animateTemperature(targetTemp) {
    const el = document.getElementById('current-temp');
    if (!isValidNum(targetTemp)) {
        el.textContent = '--°';
        return;
    }
    if (displayedTemp === null || displayedTemp === targetTemp) {
        displayedTemp = targetTemp;
        el.textContent = `${targetTemp}°`;
        return;
    }

    const start = displayedTemp;
    const diff = targetTemp - start;
    const duration = 420;
    const startTime = performance.now();

    function step(now) {
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = `${Math.round(start + diff * eased)}°`;
        if (progress < 1) requestAnimationFrame(step);
        else displayedTemp = targetTemp;
    }
    requestAnimationFrame(step);
}

// =========================================================
// 8. ТЕЛЕМЕТРИЯ: НАЛЯГАНЕ И СЛЪНЧЕВА ДЪГА
// =========================================================
function updatePressureWidget(currentPressure, hourly, localHourIdx) {
    if (!isValidNum(currentPressure)) {
        document.getElementById('pressure').innerHTML = `-- <small>hPa</small>`;
        document.getElementById('pressure-delta').textContent = 'Няма данни';
        return;
    }

    const pNow = Math.round(currentPressure);
    document.getElementById('pressure').innerHTML = `${pNow} <small>hPa</small>`;

    const clamped = Math.max(980, Math.min(1040, currentPressure));
    const angle = ((clamped - 1010) / 30) * 78;
    document.getElementById('baro-needle').setAttribute('transform', `rotate(${angle.toFixed(1)} 46 44)`);

    const pArr = (hourly && Array.isArray(hourly.pressure_msl)) ? hourly.pressure_msl : [];
    const startIdx = Math.max(0, localHourIdx - 12);
    const slice = pArr.slice(startIdx, startIdx + 24).filter(isValidNum);
    const prevIdx = Math.max(0, localHourIdx - 6);
    const prevVal = isValidNum(pArr[prevIdx]) ? pArr[prevIdx] : currentPressure;
    const delta = currentPressure - prevVal;

    const badge = document.getElementById('pressure-trend-badge');
    const sign = delta > 0 ? '+' : '';
    document.getElementById('pressure-delta').textContent = `6 ч. промяна: ${sign}${delta.toFixed(1)} hPa`;

    if (delta >= 0.8) {
        badge.textContent = '↑ Покачва се';
        badge.style.background = 'rgba(16, 185, 129, 0.16)';
        badge.style.color = '#10b981';
    } else if (delta <= -0.8) {
        badge.textContent = '↓ Спада';
        badge.style.background = 'rgba(249, 115, 22, 0.16)';
        badge.style.color = '#fb923c';
    } else {
        badge.textContent = '→ Стабилно';
        badge.style.background = 'var(--accent-soft)';
        badge.style.color = 'var(--accent)';
    }

    const sparkHost = document.getElementById('pressure-sparkline');
    if (slice.length < 2) {
        sparkHost.innerHTML = '';
        return;
    }

    const minP = Math.min(...slice) - 1;
    const maxP = Math.max(...slice) + 1;
    const span = Math.max(2, maxP - minP);
    const w = 220;
    const h = 24;

    const pts = slice.map((val, idx) => {
        const x = (idx / Math.max(1, slice.length - 1)) * w;
        const y = h - 4 - ((val - minP) / span) * (h - 8);
        return [x, y];
    });

    const lineD = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(' ');
    const areaD = `${lineD} L ${w} ${h} L 0 ${h} Z`;
    const nowPos = Math.min(pts.length - 1, Math.max(0, localHourIdx - startIdx));
    const [nx, ny] = pts[nowPos];

    sparkHost.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
            <defs>
                <linearGradient id="pSparkFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
                </linearGradient>
            </defs>
            <path d="${areaD}" fill="url(#pSparkFill)"/>
            <path d="${lineD}" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="3" fill="var(--accent)" stroke="var(--dot-ring)" stroke-width="1.4"/>
        </svg>
    `;
}

function updateSunArcWidget(sunriseIso, sunsetIso, currentTimeIso) {
    if (!sunriseIso || !sunsetIso || !currentTimeIso) return;
    const sunriseStr = sunriseIso.split('T')[1] || '--:--';
    const sunsetStr = sunsetIso.split('T')[1] || '--:--';
    document.getElementById('sunrise-time').textContent = sunriseStr;
    document.getElementById('sunset-time').textContent = sunsetStr;

    const toMins = (iso) => {
        const [hh, mm] = iso.split('T')[1].split(':').map(Number);
        return hh * 60 + mm;
    };

    const riseM = toMins(sunriseIso);
    const setM = toMins(sunsetIso);
    const nowM = toMins(currentTimeIso);
    const totalM = Math.max(1, setM - riseM);

    document.getElementById('daylight-duration').textContent = `${Math.floor(totalM / 60)} ч. ${totalM % 60} м.`;

    const ghStartM = Math.max(0, setM - 45);
    document.getElementById('golden-hour-time').textContent =
        `${String(Math.floor(ghStartM / 60)).padStart(2, '0')}:${String(ghStartM % 60).padStart(2, '0')}`;

    const progress = Math.max(0, Math.min(1, (nowM - riseM) / totalM));
    const theta = Math.PI * (1 - progress);
    const sunX = 90 + 74 * Math.cos(theta);
    const sunY = 54 - 46 * Math.sin(theta);

    document.getElementById('sun-marker').setAttribute('transform', `translate(${sunX.toFixed(1)}, ${sunY.toFixed(1)})`);
    const progressPath = document.getElementById('sun-arc-progress');
    progressPath.setAttribute('d', progress <= 0.01 ? 'M 16 54' : `M 16 54 A 74 46 0 0 1 ${sunX.toFixed(1)} ${sunY.toFixed(1)}`);
}

// =========================================================
// 9. ОСНОВНО ОБНОВЯВАНЕ НА ИНТЕРФЕЙСА
// =========================================================
function updateUI(data) {
    const current = data.current || {};
    const daily = data.daily || {};
    const hourly = data.hourly || {};
    const info = getWeatherInfo(current.weather_code);
    const isNight = isAfterSunsetOrBeforeSunrise(data);

    applyTheme(data);

    const timePart = (current.time && current.time.includes('T')) ? current.time.split('T')[1] : '12:00';
    const localHour = parseInt(timePart.slice(0, 2), 10) || 12;
    const todayHourIdx = 24 + localHour;

    document.getElementById('city-name').textContent = currentCity.name;
    const localDateObj = current.time ? new Date(current.time) : new Date();
    const dateFmt = localDateObj.toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' });
    document.getElementById('current-date').textContent = `${dateFmt.charAt(0).toUpperCase() + dateFmt.slice(1)} · ${timePart}`;

    animateTemperature(formatTemp(current.temperature_2m));
    document.getElementById('main-weather-icon').innerHTML = getWeatherSVG(info.type, isNight);
    document.getElementById('weather-desc').textContent = info.desc;
    document.getElementById('feels-like').textContent = `${formatTemp(current.apparent_temperature)}°`;
    document.getElementById('temp-max').textContent = `${formatTemp(daily.temperature_2m_max ? daily.temperature_2m_max[1] : null)}°`;
    document.getElementById('temp-min').textContent = `${formatTemp(daily.temperature_2m_min ? daily.temperature_2m_min[1] : null)}°`;

    // Сравнение с вчера по същия час
    const diffPill = document.getElementById('yesterday-diff-pill');
    diffPill.className = 'diff-pill';
    const yestTemp = (hourly.temperature_2m && isValidNum(hourly.temperature_2m[localHour])) ? hourly.temperature_2m[localHour] : null;
    if (isValidNum(current.temperature_2m) && isValidNum(yestTemp)) {
        const diffYest = formatTemp(current.temperature_2m) - formatTemp(yestTemp);
        if (diffYest > 0) {
            diffPill.classList.add('warmer');
            diffPill.textContent = `+${diffYest}° по-топло от вчера`;
        } else if (diffYest < 0) {
            diffPill.classList.add('cooler');
            diffPill.textContent = `${diffYest}° по-студено от вчера`;
        } else {
            diffPill.textContent = 'Като вчера по това време';
        }
    } else {
        diffPill.textContent = 'Няма данни за сравнение с вчера';
    }

    // Вятър
    const windDeg = isValidNum(current.wind_direction_10m) ? current.wind_direction_10m : 0;
    document.getElementById('wind-speed').textContent = isValidNum(current.wind_speed_10m) ? `${Math.round(current.wind_speed_10m)} km/h` : '-- km/h';
    document.getElementById('wind-dir-short').textContent = getWindDirShort(windDeg);
    document.getElementById('wind-dir').textContent = getWindDirFull(windDeg);
    const gustVal = isValidNum(current.wind_gusts_10m) ? current.wind_gusts_10m : current.wind_speed_10m;
    document.getElementById('wind-gusts').textContent = isValidNum(gustVal) ? `Пориви: ${Math.round(gustVal)} km/h` : 'Пориви: --';
    document.getElementById('wind-arrow').style.transform = `rotate(${windDeg + 180}deg)`;

    // Въздух (EU AQI) — с fallback ако API откаже
    const aqiBadge = document.getElementById('aqi-badge');
    if (data.aqi && data.aqi.current && isValidNum(data.aqi.current.european_aqi)) {
        const aqiVal = Math.round(data.aqi.current.european_aqi);
        const status = getAQIStatus(aqiVal);
        document.getElementById('aqi-val').textContent = aqiVal;
        aqiBadge.textContent = status.label;
        aqiBadge.style.background = status.bg;
        aqiBadge.style.color = status.color;
        document.getElementById('aqi-marker').style.left = `${Math.min(96, Math.max(4, aqiVal))}%`;
        const pm25 = isValidNum(data.aqi.current.pm2_5) ? data.aqi.current.pm2_5.toFixed(1) : '--';
        const pm10 = isValidNum(data.aqi.current.pm10) ? data.aqi.current.pm10.toFixed(1) : '--';
        document.getElementById('aqi-details').textContent = `PM2.5: ${pm25} · PM10: ${pm10}`;
    } else {
        document.getElementById('aqi-val').textContent = '--';
        aqiBadge.textContent = 'Няма данни';
        aqiBadge.style.background = 'var(--surface-subtle)';
        aqiBadge.style.color = 'var(--text-muted)';
        document.getElementById('aqi-details').textContent = 'Временно недостъпно';
    }

    // Влажност
    const hum = isValidNum(current.relative_humidity_2m) ? Math.round(current.relative_humidity_2m) : null;
    document.getElementById('humidity').textContent = hum !== null ? `${hum}%` : '--%';
    document.getElementById('humidity-arc').style.strokeDashoffset = hum !== null ? (113.1 * (1 - hum / 100)).toFixed(1) : '113.1';
    document.getElementById('humidity-desc').textContent = hum === null ? 'Няма данни' : hum < 35 ? 'Сух въздух' : hum <= 65 ? 'Комфортна' : 'Висока влажност';
    const dewNow = (hourly.dew_point_2m && isValidNum(hourly.dew_point_2m[todayHourIdx])) ? hourly.dew_point_2m[todayHourIdx] : null;
    document.getElementById('dew-point').textContent = dewNow !== null ? `Оросяване: ${formatTemp(dewNow)}°` : 'Относителна';

    // UV Индекс
    const uv = (daily.uv_index_max && isValidNum(daily.uv_index_max[1])) ? Math.round(daily.uv_index_max[1]) : 0;
    document.getElementById('uv-index').textContent = uv;
    const uvBadge = document.getElementById('uv-desc');
    const uvTip = document.getElementById('uv-tip');
    if (uv <= 2) { uvBadge.textContent = 'Нисък'; uvTip.textContent = 'Защита не е нужна'; }
    else if (uv <= 5) { uvBadge.textContent = 'Умерен'; uvTip.textContent = 'Слънчеви очила на обяд'; }
    else if (uv <= 7) { uvBadge.textContent = 'Висок'; uvTip.textContent = 'Използвайте SPF 30+'; }
    else { uvBadge.textContent = 'Много висок'; uvTip.textContent = 'Избягвайте пряко слънце'; }
    document.getElementById('uv-marker').style.left = `${Math.min(96, Math.max(4, (uv / 11) * 100))}%`;

    // Налягане и Слънце
    updatePressureWidget(current.pressure_msl, hourly, todayHourIdx);
    if (daily.sunrise && daily.sunset) {
        updateSunArcWidget(daily.sunrise[1], daily.sunset[1], current.time);
    }

    renderWeeklyBoard(daily);
    if (forecastMode === 'hourly') renderHourlySection(data);
    safeCreateIcons();
}

// =========================================================
// 10. 7-ДНЕВНА ПРОГНОЗА — ЕДИННА ОТВОРЕНА ГРАФИКА
// =========================================================
function buildSmoothSegmentPath(pts) {
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
}

function renderUnifiedDualChart(maxTemps, minTemps) {
    const host = document.getElementById('weekly-dual-chart');
    if (!maxTemps.length || !minTemps.length) return;

    const warmColor = activeDarkMode ? '#fb923c' : '#ea580c';
    const coolColor = activeDarkMode ? '#38bdf8' : '#0284c7';

    const allTemps = [...maxTemps, ...minTemps].filter(isValidNum);
    if (!allTemps.length) return;

    const gMin = Math.min(...allTemps);
    const gMax = Math.max(...allTemps);
    const span = Math.max(5, gMax - gMin);

    const viewW = maxTemps.length * 100;
    const viewH = 184;
    const topPad = 36;
    const bottomPad = 36;
    const usableH = viewH - topPad - bottomPad;

    const toY = (t) => topPad + (1 - (t - gMin) / span) * usableH;

    const maxPts = maxTemps.map((v, i) => ({ x: (i + 0.5) * 100, y: toY(v), val: v }));
    const minPts = minTemps.map((v, i) => ({ x: (i + 0.5) * 100, y: toY(v), val: v }));

    const maxPastD = maxPts.length > 1 ? `M ${maxPts[0].x} ${maxPts[0].y.toFixed(1)} L ${maxPts[1].x} ${maxPts[1].y.toFixed(1)}` : '';
    const minPastD = minPts.length > 1 ? `M ${minPts[0].x} ${minPts[0].y.toFixed(1)} L ${minPts[1].x} ${minPts[1].y.toFixed(1)}` : '';
    const maxFutureD = buildSmoothSegmentPath(maxPts.slice(1));
    const minFutureD = buildSmoothSegmentPath(minPts.slice(1));

    const revMinPts = [...minPts.slice(1)].reverse();
    const ribbonD = revMinPts.length > 1
        ? `${maxFutureD} L ${revMinPts[0].x.toFixed(1)} ${revMinPts[0].y.toFixed(1)} ${revMinPts.slice(1).map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')} Z`
        : '';

    const guidesSvg = maxPts.map((mp, i) => `
        <line x1="${mp.x}" y1="${mp.y.toFixed(1)}" x2="${mp.x}" y2="${minPts[i].y.toFixed(1)}"
              stroke="currentColor" stroke-opacity="${i === 0 ? '0.08' : '0.12'}" stroke-width="1" stroke-dasharray="2 3"/>
    `).join('');

    const colsHtml = maxPts.map((mp, i) => {
        const np = minPts[i];
        const maxTopPct = (mp.y / viewH) * 100;
        const minTopPct = (np.y / viewH) * 100;
        const maxLblTop = Math.max(4, mp.y - 24);
        const minLblTop = Math.min(viewH - 18, np.y + 13);

        return `
            <div class="dual-col-hit ${i === 0 ? 'is-yesterday' : ''}" data-col="${i}" title="Кликни за 24-часова прогноза">
                <span class="temp-lbl is-max" style="top: ${maxLblTop.toFixed(1)}px;">${mp.val}°</span>
                <span class="temp-dot" style="top: ${maxTopPct.toFixed(2)}%; background: ${warmColor};"></span>
                <span class="temp-dot" style="top: ${minTopPct.toFixed(2)}%; background: ${coolColor};"></span>
                <span class="temp-lbl is-min" style="top: ${minLblTop.toFixed(1)}px;">${np.val}°</span>
            </div>
        `;
    }).join('');

    host.innerHTML = `
        <svg class="dual-svg" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="none">
            <defs>
                <linearGradient id="dualRibbonGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="${warmColor}" stop-opacity="0.16"/>
                    <stop offset="100%" stop-color="${coolColor}" stop-opacity="0.14"/>
                </linearGradient>
            </defs>
            ${guidesSvg}
            ${ribbonD ? `<path d="${ribbonD}" fill="url(#dualRibbonGrad)"/>` : ''}
            ${maxPastD ? `<path d="${maxPastD}" fill="none" stroke="${warmColor}" stroke-opacity="0.45" stroke-width="2.4" stroke-dasharray="5 5"/>` : ''}
            ${minPastD ? `<path d="${minPastD}" fill="none" stroke="${coolColor}" stroke-opacity="0.45" stroke-width="2.4" stroke-dasharray="5 5"/>` : ''}
            ${maxFutureD ? `<path class="dual-curve" d="${maxFutureD}" fill="none" stroke="${warmColor}" stroke-width="2.8" stroke-linecap="round"/>` : ''}
            ${minFutureD ? `<path class="dual-curve" d="${minFutureD}" fill="none" stroke="${coolColor}" stroke-width="2.8" stroke-linecap="round"/>` : ''}
        </svg>
        <div class="dual-cols-overlay">${colsHtml}</div>
    `;
}

function renderWeeklyBoard(daily) {
    if (!daily || !Array.isArray(daily.time)) return;
    const headerGrid = document.getElementById('weekly-header-grid');
    const windGrid = document.getElementById('weekly-wind-grid');
    headerGrid.innerHTML = '';
    windGrid.innerHTML = '';

    const daysBg = ['Неделя', 'Понеделник', 'Вторник', 'Сряда', 'Четвъртък', 'Петък', 'Събота'];
    const monthsBg = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

    const maxTemps = [];
    const minTemps = [];
    const totalDays = Math.min(8, daily.time.length);

    for (let i = 0; i < totalDays; i++) {
        const date = new Date(daily.time[i] + 'T12:00:00');
        const dayName = i === 0 ? 'Вчера' : i === 1 ? 'Днес' : i === 2 ? 'Утре' : daysBg[date.getDay()];
        const dateStr = `${date.getDate()} ${monthsBg[date.getMonth()]}`;
        const info = getWeatherInfo(daily.weather_code ? daily.weather_code[i] : 0);
        const rainProb = (daily.precipitation_probability_max && daily.precipitation_probability_max[i]) || 0;
        const windMax = Math.round((daily.wind_speed_10m_max && daily.wind_speed_10m_max[i]) || 0);
        const windDeg = (daily.wind_direction_10m_dominant && daily.wind_direction_10m_dominant[i]) || 0;

        maxTemps.push(formatTemp(daily.temperature_2m_max[i]));
        minTemps.push(formatTemp(daily.temperature_2m_min[i]));

        const dayCol = document.createElement('div');
        dayCol.className = `day-col ${i === 0 ? 'is-yesterday' : ''} ${i === 1 ? 'is-today' : ''}`;
        dayCol.dataset.col = i;
        dayCol.innerHTML = `
            <span class="day-name">${dayName}</span>
            <span class="day-date">${dateStr}</span>
            <div class="day-svg-wrap">${getWeatherSVG(info.type, false)}</div>
            <span class="day-rain">${rainProb >= 15 ? `💧 ${rainProb}%` : ''}</span>
        `;
        headerGrid.appendChild(dayCol);

        const windCol = document.createElement('div');
        windCol.className = `wind-col ${i === 0 ? 'is-yesterday' : ''}`;
        windCol.dataset.col = i;
        windCol.title = `Вятър от ${getWindDirFull(windDeg)} (${windMax} km/h)`;
        windCol.innerHTML = `
            <div class="wind-arrow-badge">
                <svg viewBox="0 0 24 24" fill="none" style="transform: rotate(${windDeg + 180}deg);">
                    <path d="M12 3L17.5 19L12 15.2L6.5 19L12 3Z" fill="currentColor"/>
                </svg>
            </div>
            <span class="wind-speed-txt">${windMax} km/h</span>
            <span class="wind-dir-txt">${getWindDirShort(windDeg)}</span>
        `;
        windGrid.appendChild(windCol);
    }

    renderUnifiedDualChart(maxTemps, minTemps);

    const board = document.getElementById('weekly-board');
    board.querySelectorAll('[data-col]').forEach(el => {
        const colIdx = parseInt(el.dataset.col, 10);
        el.addEventListener('mouseenter', () => {
            board.querySelectorAll(`[data-col="${colIdx}"]`).forEach(c => c.classList.add('col-hover'));
        });
        el.addEventListener('mouseleave', () => {
            board.querySelectorAll(`[data-col="${colIdx}"]`).forEach(c => c.classList.remove('col-hover'));
        });
        el.addEventListener('click', () => setForecastMode('hourly', colIdx));
    });
}

// =========================================================
// 11. 24-ЧАСОВА ПРОГНОЗА (ТУЛТИП ОТ ТОЧКАТА + ТЕКУЩ ЧАС)
// =========================================================
if (typeof Chart !== 'undefined') {
    Chart.Tooltip.positioners.tempPoint = function (items) {
        if (!items.length) return false;
        const tempItem = items.find(i => i.datasetIndex === 0) || items[0];
        const pos = tempItem.element.tooltipPosition();
        const areaTop = this.chart.chartArea ? this.chart.chartArea.top : 0;
        return {
            x: pos.x,
            y: pos.y,
            yAlign: pos.y < areaTop + 66 ? 'top' : 'bottom'
        };
    };
}

const currentTimeLinePlugin = {
    id: 'currentTimeLine',
    afterDatasetsDraw(chart, _args, opts) {
        if (!opts || opts.markerIndex === undefined || opts.markerIndex < 0) return;

        const { ctx, chartArea } = chart;
        const meta = chart.getDatasetMeta(0);
        const idx = Math.min(opts.markerIndex, meta.data.length - 1);
        const point = meta.data[idx];
        if (!point) return;

        const px = point.x;
        const py = point.y;
        const color = opts.color || '#0284c7';
        const label = opts.label || 'Сега';

        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.moveTo(px, chartArea.top + 22);
        ctx.lineTo(px, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.fillStyle = opts.halo || 'rgba(2, 132, 199, 0.2)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.strokeStyle = opts.ring || '#ffffff';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();

        ctx.font = '700 11px "Space Grotesk", sans-serif';
        const textW = ctx.measureText(label).width;
        const pillW = textW + 16;
        const pillH = 20;
        const pillX = Math.max(chartArea.left + 2, Math.min(chartArea.right - pillW - 2, px - pillW / 2));
        const pillY = chartArea.top + 2;

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 10);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
        ctx.restore();
    }
};

function renderHourlySection(data) {
    if (!data || !data.hourly || !data.daily) return;
    const daily = data.daily;
    const hourly = data.hourly;

    const localTimeStr = (data.current && data.current.time && data.current.time.includes('T'))
        ? data.current.time.split('T')[1]
        : '12:00';
    const localHour = parseInt(localTimeStr.slice(0, 2), 10) || 12;

    const pillsHost = document.getElementById('hourly-day-pills');
    pillsHost.innerHTML = '';

    const daysBgShort = ['Нед', 'Пон', 'Вто', 'Сря', 'Чет', 'Пет', 'Съб'];
    const options = [{ key: 'next24', label: 'Следващите 24 ч.' }];
    for (let i = 0; i < Math.min(8, daily.time.length); i++) {
        const d = new Date(daily.time[i] + 'T12:00:00');
        const lbl = i === 0 ? 'Вчера' : i === 1 ? 'Днес' : i === 2 ? 'Утре' : `${daysBgShort[d.getDay()]} ${d.getDate()}`;
        options.push({ key: i, label: lbl });
    }

    options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = `h-day-pill ${selectedHourlyDay === opt.key ? 'active' : ''}`;
        btn.textContent = opt.label;
        btn.addEventListener('click', () => {
            selectedHourlyDay = opt.key;
            renderHourlySection(data);
        });
        pillsHost.appendChild(btn);
    });

    const startIdx = selectedHourlyDay === 'next24' ? (24 + localHour) : (selectedHourlyDay * 24);
    const sliceTimes = hourly.time.slice(startIdx, startIdx + 24);
    const sliceTemps = hourly.temperature_2m.slice(startIdx, startIdx + 24).map(t => formatTemp(t));
    const sliceRain = hourly.precipitation_probability.slice(startIdx, startIdx + 24);
    const sliceCodes = hourly.weather_code.slice(startIdx, startIdx + 24);
    const sliceWind = hourly.wind_speed_10m.slice(startIdx, startIdx + 24);
    const sliceWindDir = hourly.wind_direction_10m.slice(startIdx, startIdx + 24);
    const sliceIsDay = hourly.is_day.slice(startIdx, startIdx + 24);
    const labels = sliceTimes.map(t => t.split('T')[1]);

    const currentHourMarkerIdx = selectedHourlyDay === 'next24' ? 0 : localHour;
    const isNowView = selectedHourlyDay === 'next24' || selectedHourlyDay === 1;
    const markerLabel = isNowView ? `Сега · ${localTimeStr}` : `Този час · ${String(localHour).padStart(2, '0')}:00`;

    if (typeof Chart !== 'undefined') {
        const ctx = document.getElementById('hourlyChart').getContext('2d');
        if (hourlyChartInstance) hourlyChartInstance.destroy();

        const lineColor = selectedHourlyDay === 0 ? '#64748b' : (activeDarkMode ? '#38bdf8' : '#0284c7');
        const markerColor = activeDarkMode ? '#fb923c' : '#ea580c';
        const tickColor = activeDarkMode ? '#94a3b8' : '#475569';
        const gridColor = activeDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';

        const gradient = ctx.createLinearGradient(0, 0, 0, 240);
        gradient.addColorStop(0, selectedHourlyDay === 0 ? 'rgba(100,116,139,0.22)' : 'rgba(56,189,248,0.24)');
        gradient.addColorStop(1, 'rgba(56,189,248,0)');

        hourlyChartInstance = new Chart(ctx, {
            type: 'line',
            plugins: [currentTimeLinePlugin],
            data: {
                labels,
                datasets: [
                    {
                        label: `Температура (°${currentUnit})`,
                        data: sliceTemps,
                        borderColor: lineColor,
                        backgroundColor: gradient,
                        borderWidth: 2.6,
                        pointRadius: 3.5,
                        pointHoverRadius: 7,
                        pointHoverBorderWidth: 2.5,
                        pointHoverBorderColor: activeDarkMode ? '#0f172a' : '#ffffff',
                        pointBackgroundColor: lineColor,
                        fill: true,
                        tension: 0.36,
                        yAxisID: 'y'
                    },
                    {
                        type: 'bar',
                        label: 'Вероятност за валеж (%)',
                        data: sliceRain,
                        backgroundColor: 'rgba(56, 189, 248, 0.22)',
                        borderRadius: 4,
                        barPercentage: 0.45,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                layout: { padding: { top: 32, left: 6, right: 6 } },
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false },
                    currentTimeLine: {
                        markerIndex: currentHourMarkerIdx,
                        label: markerLabel,
                        color: markerColor,
                        halo: activeDarkMode ? 'rgba(251, 146, 60, 0.26)' : 'rgba(234, 88, 12, 0.22)',
                        ring: activeDarkMode ? '#0f172a' : '#ffffff'
                    },
                    tooltip: {
                        position: 'tempPoint',
                        caretSize: 6,
                        caretPadding: 10,
                        backgroundColor: activeDarkMode ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.9)',
                        titleColor: '#f8fafc',
                        bodyColor: '#e2e8f0',
                        borderColor: 'rgba(255,255,255,0.14)',
                        borderWidth: 1,
                        padding: 10,
                        cornerRadius: 10,
                        displayColors: false,
                        callbacks: {
                            title: (items) => `${items[0].label} ч.`,
                            label: (item) => item.datasetIndex === 0
                                ? `Температура: ${item.parsed.y}°${currentUnit}`
                                : `Валеж: ${item.parsed.y}%`
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: tickColor, maxTicksLimit: 12 }
                    },
                    y: {
                        grid: { color: gridColor },
                        ticks: { color: tickColor, callback: v => `${v}°` }
                    },
                    y1: { display: false, min: 0, max: 100 }
                }
            }
        });
    }

    const strip = document.getElementById('hourly-strip');
    strip.innerHTML = '';
    let activeSlotEl = null;

    sliceTimes.forEach((timeIso, idx) => {
        const hhmm = timeIso.split('T')[1];
        const wInfo = getWeatherInfo(sliceCodes[idx]);
        const isMatchedHour = idx === currentHourMarkerIdx;
        const rain = sliceRain[idx] || 0;
        const wSpd = Math.round(sliceWind[idx] || 0);
        const wDeg = sliceWindDir[idx] || 0;

        const slot = document.createElement('div');
        slot.className = `h-slot ${isMatchedHour ? 'is-current-hour' : ''}`;
        slot.innerHTML = `
            <span class="h-time">${hhmm}</span>
            ${isMatchedHour ? `<span class="h-now-tag">${isNowView ? 'Сега' : 'Този час'}</span>` : ''}
            <div class="h-ico">${getWeatherSVG(wInfo.type, sliceIsDay[idx] === 0)}</div>
            <strong class="h-temp">${sliceTemps[idx]}°</strong>
            <span class="h-rain">${rain >= 15 ? `💧 ${rain}%` : ''}</span>
            <span class="h-wind">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" style="transform: rotate(${wDeg + 180}deg);">
                    <path d="M12 3L17 19L12 15.5L7 19L12 3Z" fill="currentColor"/>
                </svg>
                ${wSpd}
            </span>
        `;
        if (isMatchedHour) activeSlotEl = slot;
        strip.appendChild(slot);
    });

    if (activeSlotEl) {
        requestAnimationFrame(() => {
            const targetScroll = activeSlotEl.offsetLeft - (strip.clientWidth / 2) + (activeSlotEl.clientWidth / 2);
            strip.scrollTo({ left: Math.max(0, targetScroll), behavior: 'smooth' });
        });
    }
}

// =========================================================
// 12. РАДАР КАРТА
// =========================================================
function updateWeatherMap() {
    const iframe = document.getElementById('weather-map-iframe');
    document.getElementById('map-city-title').textContent = currentCity.name;
    const metricTemp = currentUnit === 'C' ? 'C' : 'F';
    iframe.src = `https://embed.windy.com/embed2.html?lat=${currentCity.lat}&lon=${currentCity.lon}&detailLat=${currentCity.lat}&detailLon=${currentCity.lon}&width=650&height=550&zoom=7&level=surface&overlay=${currentLayer}&product=ecmwf&menu=&message=true&marker=true&calendar=now&pressure=true&type=map&location=coordinates&detail=&metricWind=km%2Fh&metricTemp=%C2%B0${metricTemp}&radarRange=-1`;
}

document.querySelectorAll('.layer-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.layer-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentLayer = btn.dataset.layer;
        updateWeatherMap();
    });
});

// =========================================================
// 13. ЛУНА И ИНТЕРАКТИВЕН КАЛЕНДАР
// =========================================================
function calculateAstronomy(date) {
    const d = (date.getTime() - Date.UTC(2000, 0, 1, 12, 0, 0)) / 86400000;

    const M_sun = ((357.5291 + 0.98560028 * d) % 360 + 360) % 360;
    const M_sun_rad = M_sun * Math.PI / 180;
    const L_sun = ((280.4665 + 0.98564736 * d + 1.915 * Math.sin(M_sun_rad) + 0.020 * Math.sin(2 * M_sun_rad)) % 360 + 360) % 360;
    const R_sun_AU = 1.00014 - 0.01671 * Math.cos(M_sun_rad) - 0.00014 * Math.cos(2 * M_sun_rad);
    const sunDistKm = R_sun_AU * 149597870.7;
    const sunAngDiam = (2 * Math.atan(696340 / sunDistKm) * 180 / Math.PI);

    const L_moon = ((218.3165 + 13.176396 * d) % 360 + 360) % 360;
    const M_moon = ((134.963 + 13.064993 * d) % 360 + 360) % 360;
    const M_moon_rad = M_moon * Math.PI / 180;

    const moonLon = ((L_moon + 6.289 * Math.sin(M_moon_rad) - 1.274 * Math.sin(2 * (L_moon - L_sun) * Math.PI / 180 - M_moon_rad) + 0.658 * Math.sin(2 * (L_moon - L_sun) * Math.PI / 180)) % 360 + 360) % 360;
    const moonDistKm = 385001 - 20905 * Math.cos(M_moon_rad) - 3699 * Math.cos(2 * (L_moon - L_sun) * Math.PI / 180 - M_moon_rad) - 2956 * Math.cos(2 * (L_moon - L_sun) * Math.PI / 180);
    const moonAngDiam = (2 * Math.atan(1737.4 / moonDistKm) * 180 / Math.PI);

    const phaseAngle = ((moonLon - L_sun) % 360 + 360) % 360;
    const cyclePos = phaseAngle / 360;
    const illumination = Math.round(((1 - Math.cos(phaseAngle * Math.PI / 180)) / 2) * 100);

    let phaseName = '';
    if (cyclePos < 0.03 || cyclePos > 0.97) phaseName = 'Новолуние';
    else if (cyclePos < 0.22) phaseName = 'Изгряващ сърп';
    else if (cyclePos <= 0.28) phaseName = 'Първа четвърт';
    else if (cyclePos < 0.47) phaseName = 'Нарастваща луна';
    else if (cyclePos <= 0.53) phaseName = 'Пълнолуние';
    else if (cyclePos < 0.72) phaseName = 'Намаляваща луна';
    else if (cyclePos <= 0.78) phaseName = 'Последна четвърт';
    else phaseName = 'Намаляващ сърп';

    const zodiacs = [
        '♈ Овен', '♉ Телец', '♊ Близнаци', '♋ Рак', '♌ Лъв', '♍ Дева',
        '♎ Везни', '♏ Скорпион', '♐ Стрелец', '♑ Козирог', '♒ Водолей', '♓ Риби'
    ];
    const zodiac = zodiacs[Math.floor(moonLon / 30) % 12];

    return { cyclePos, illumination, phaseName, zodiac, moonDistKm, moonAngDiam, sunDistKm, sunAngDiam };
}

function createRealisticMoonSVG(cyclePos, isMini = false) {
    const r = 46, cx = 50, cy = 50;
    const strokeW = isMini ? 5 : 2;

    if (cyclePos <= 0.025 || cyclePos >= 0.975) {
        return `<svg viewBox="0 0 100 100" width="100%" height="100%"><circle cx="${cx}" cy="${cy}" r="${r}" fill="#111827" stroke="#374151" stroke-width="${strokeW}" /></svg>`;
    }
    if (cyclePos >= 0.475 && cyclePos <= 0.525) {
        return `<svg viewBox="0 0 100 100" width="100%" height="100%">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="#f8fafc" stroke="#94a3b8" stroke-width="${strokeW}" />
            <circle cx="38" cy="36" r="7" fill="#e2e8f0" opacity="0.6" />
            <circle cx="62" cy="58" r="10" fill="#e2e8f0" opacity="0.5" />
            <circle cx="46" cy="68" r="5" fill="#e2e8f0" opacity="0.6" />
        </svg>`;
    }

    const isWaxing = cyclePos < 0.5;
    const rx = Math.abs(Math.cos(cyclePos * 2 * Math.PI)) * r;
    const sweepOuter = isWaxing ? 1 : 0;
    const sweepInner = (cyclePos < 0.25 || (cyclePos > 0.5 && cyclePos < 0.75)) ? (isWaxing ? 0 : 1) : (isWaxing ? 1 : 0);
    const lightPath = `M ${cx} ${cy - r} A ${r} ${r} 0 0 ${sweepOuter} ${cx} ${cy + r} A ${rx} ${r} 0 0 ${sweepInner} ${cx} ${cy - r} Z`;

    return `<svg viewBox="0 0 100 100" width="100%" height="100%">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#111827" stroke="#374151" stroke-width="${strokeW}" />
        <path d="${lightPath}" fill="#f8fafc" />
    </svg>`;
}

function formatSpaceNum(num) {
    const parts = num.toFixed(2).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join('.');
}

function findExactPhaseTime(startTimestamp, targetFraction) {
    let t = startTimestamp;
    const step = 3600 * 1000;
    for (let i = 0; i < 720; i++) {
        const p1 = calculateAstronomy(new Date(t)).cyclePos;
        const p2 = calculateAstronomy(new Date(t + step)).cyclePos;
        const crossed = targetFraction === 0 ? (p1 > 0.8 && p2 < 0.2) : (p1 <= targetFraction && p2 >= targetFraction);

        if (crossed) {
            let low = t, high = t + step;
            for (let j = 0; j < 18; j++) {
                const mid = (low + high) / 2;
                const pm = calculateAstronomy(new Date(mid)).cyclePos;
                const isBefore = targetFraction === 0 ? (pm > 0.5) : (pm < targetFraction);
                if (isBefore) low = mid; else high = mid;
            }
            return new Date((low + high) / 2);
        }
        t += step;
    }
    return new Date(startTimestamp);
}

function updateMoonDetailsForDate(dateObj) {
    const targetNoon = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 12, 0, 0);
    const astro = calculateAstronomy(targetNoon);
    const monthsGen = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];

    document.getElementById('moon-selected-title').textContent = `Луна на ${targetNoon.getDate()} ${monthsGen[targetNoon.getMonth()]}`;
    document.getElementById('hero-moon-svg').innerHTML = createRealisticMoonSVG(astro.cyclePos, false);
    document.getElementById('moon-phase-name').textContent = astro.phaseName;
    document.getElementById('moon-zodiac').textContent = astro.zodiac;
    document.getElementById('moon-illumination').textContent = `${astro.illumination}%`;
    document.getElementById('moon-cycle-pos').textContent = (astro.cyclePos > 0.985 || astro.cyclePos < 0.015) ? '0.01' : astro.cyclePos.toFixed(2);
    document.getElementById('moon-distance').textContent = `${formatSpaceNum(astro.moonDistKm)} km`;
    document.getElementById('moon-ang-diam').textContent = `${astro.moonAngDiam.toFixed(2)}°`;
    document.getElementById('sun-distance').textContent = `${formatSpaceNum(astro.sunDistKm)} km`;
    document.getElementById('sun-ang-diam').textContent = `${astro.sunAngDiam.toFixed(2)}°`;

    renderCycleStrip(targetNoon);
}

function renderCycleStrip(referenceDate) {
    const container = document.getElementById('cycle-phases-grid');
    container.innerHTML = '';

    const monthsGen = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
    document.getElementById('cycle-strip-title').textContent = `Основни фази от лунния цикъл (${monthsGen[referenceDate.getMonth()]} ${referenceDate.getFullYear()} г.)`;

    const currentPos = calculateAstronomy(referenceDate).cyclePos;
    const searchStart = referenceDate.getTime() - (currentPos * 29.530588 + 2) * 86400000;

    const newMoon1 = findExactPhaseTime(searchStart, 0);
    const firstQ = findExactPhaseTime(newMoon1.getTime() + 4 * 86400000, 0.25);
    const fullMoon = findExactPhaseTime(firstQ.getTime() + 4 * 86400000, 0.50);
    const lastQ = findExactPhaseTime(fullMoon.getTime() + 4 * 86400000, 0.75);
    const newMoon2 = findExactPhaseTime(lastQ.getTime() + 4 * 86400000, 0);

    [
        { date: newMoon1, name: 'Новолуние', frac: 0 },
        { date: firstQ, name: 'Първа четвърт', frac: 0.25 },
        { date: fullMoon, name: 'Пълнолуние', frac: 0.50 },
        { date: lastQ, name: 'Последна четвърт', frac: 0.75 },
        { date: newMoon2, name: 'Новолуние', frac: 0 }
    ].forEach(m => {
        const dayDiff = Math.round(
            (new Date(m.date.getFullYear(), m.date.getMonth(), m.date.getDate()) -
             new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())) / 86400000
        );
        const diffText = dayDiff > 0 ? `след ${dayDiff} ${dayDiff === 1 ? 'ден' : 'дни'}`
            : dayDiff < 0 ? `преди ${Math.abs(dayDiff)} ${Math.abs(dayDiff) === 1 ? 'ден' : 'дни'}`
            : 'Избран ден';

        const col = document.createElement('div');
        col.className = 'cycle-col';
        col.innerHTML = `
            <span class="cycle-date">${m.date.getDate()} ${monthsGen[m.date.getMonth()]}</span>
            <span class="cycle-time">${m.date.toTimeString().slice(0, 5)}</span>
            <span class="cycle-diff">${diffText}</span>
            <div class="cycle-moon-icon">${createRealisticMoonSVG(m.frac, false)}</div>
            <span class="cycle-name">${m.name}</span>
        `;
        col.addEventListener('click', () => {
            selectedMoonDate = new Date(m.date.getFullYear(), m.date.getMonth(), m.date.getDate());
            viewCalYear = selectedMoonDate.getFullYear();
            viewCalMonth = selectedMoonDate.getMonth();
            renderMoonSection();
        });
        container.appendChild(col);
    });
}

function renderMoonCalendar() {
    const grid = document.getElementById('moon-calendar-grid');
    grid.innerHTML = '';

    const monthsFull = ['Януари', 'Февруари', 'Март', 'Април', 'Май', 'Юни', 'Юли', 'Август', 'Септември', 'Октомври', 'Ноември', 'Декември'];
    const monthsShort = ['Яну', 'Фев', 'Мар', 'Апр', 'Май', 'Юни', 'Юли', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'];

    document.getElementById('prev-year-lbl').textContent = viewCalYear - 1;
    document.getElementById('cur-year-lbl').textContent = `${viewCalYear} г.`;
    document.getElementById('next-year-lbl').textContent = viewCalYear + 1;
    document.getElementById('prev-month-lbl').textContent = monthsShort[(viewCalMonth + 11) % 12];
    document.getElementById('cur-month-lbl').textContent = monthsFull[viewCalMonth];
    document.getElementById('next-month-lbl').textContent = monthsShort[(viewCalMonth + 1) % 12];

    const firstOfMonth = new Date(viewCalYear, viewCalMonth, 1);
    let startOffset = firstOfMonth.getDay() - 1;
    if (startOffset < 0) startOffset = 6;

    const daysInMonth = new Date(viewCalYear, viewCalMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewCalYear, viewCalMonth, 0).getDate();

    const monthStartMs = new Date(viewCalYear, viewCalMonth, 1).getTime();
    const majorPhaseDays = {};
    [0, 0.25, 0.5, 0.75].forEach(frac => {
        [monthStartMs - 3 * 86400000, monthStartMs + 14 * 86400000].forEach(searchFrom => {
            const exact = findExactPhaseTime(searchFrom, frac);
            if (exact.getFullYear() === viewCalYear && exact.getMonth() === viewCalMonth) {
                majorPhaseDays[exact.getDate()] = frac;
            }
        });
    });

    const today = new Date();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    for (let i = 0; i < totalCells; i++) {
        let cellDate, isOther = false;
        if (i < startOffset) {
            cellDate = new Date(viewCalYear, viewCalMonth - 1, daysInPrevMonth - startOffset + i + 1);
            isOther = true;
        } else if (i >= startOffset + daysInMonth) {
            cellDate = new Date(viewCalYear, viewCalMonth + 1, i - (startOffset + daysInMonth) + 1);
            isOther = true;
        } else {
            cellDate = new Date(viewCalYear, viewCalMonth, i - startOffset + 1);
        }

        const isSelected = cellDate.toDateString() === selectedMoonDate.toDateString();
        const isToday = cellDate.toDateString() === today.toDateString();

        const btn = document.createElement('button');
        btn.className = `cal-day-btn ${isOther ? 'other-month' : ''} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`;
        btn.textContent = cellDate.getDate();

        if (!isOther && majorPhaseDays[cellDate.getDate()] !== undefined) {
            const badge = document.createElement('span');
            badge.className = 'cal-phase-dot';
            badge.innerHTML = createRealisticMoonSVG(majorPhaseDays[cellDate.getDate()], true);
            btn.appendChild(badge);
        }

        btn.addEventListener('click', () => {
            selectedMoonDate = cellDate;
            viewCalYear = cellDate.getFullYear();
            viewCalMonth = cellDate.getMonth();
            renderMoonSection();
        });
        grid.appendChild(btn);
    }
}

function renderMoonSection() {
    updateMoonDetailsForDate(selectedMoonDate);
    renderMoonCalendar();
}

document.getElementById('moon-today-btn').addEventListener('click', () => {
    selectedMoonDate = new Date();
    viewCalYear = selectedMoonDate.getFullYear();
    viewCalMonth = selectedMoonDate.getMonth();
    renderMoonSection();
});
document.getElementById('prev-year-btn').addEventListener('click', () => { viewCalYear--; renderMoonCalendar(); });
document.getElementById('next-year-btn').addEventListener('click', () => { viewCalYear++; renderMoonCalendar(); });
document.getElementById('prev-month-btn').addEventListener('click', () => {
    viewCalMonth--;
    if (viewCalMonth < 0) { viewCalMonth = 11; viewCalYear--; }
    renderMoonCalendar();
});
document.getElementById('next-month-btn').addEventListener('click', () => {
    viewCalMonth++;
    if (viewCalMonth > 11) { viewCalMonth = 0; viewCalYear++; }
    renderMoonCalendar();
});

// =========================================================
// 14. ТЪРСАЧКА С КЛАВИАТУРНА НАВИГАЦИЯ, °C / °F И СТАТУС БАНЕР
// =========================================================
const searchInput = document.getElementById('city-input');
const searchDropdown = document.getElementById('search-results');
let searchTimeout = null;
let searchResultsCache = [];
let searchActiveIndex = -1;

function selectSearchedCity(place) {
    const cityObj = { name: place.name, lat: place.latitude, lon: place.longitude };
    searchInput.value = '';
    searchDropdown.classList.add('hidden');
    searchActiveIndex = -1;
    saveRecentCity(cityObj);
    switchMainTab('forecast-view');
    fetchWeather(cityObj);
}

function highlightSearchItem() {
    searchDropdown.querySelectorAll('li').forEach((li, idx) => {
        li.classList.toggle('kbd-active', idx === searchActiveIndex);
    });
}

searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    const query = e.target.value.trim();
    if (query.length < 2) {
        searchDropdown.classList.add('hidden');
        return;
    }

    searchTimeout = setTimeout(async () => {
        try {
            const data = await fetchJsonSafe(
                `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=bg`,
                7000
            );
            searchDropdown.innerHTML = '';
            searchActiveIndex = -1;
            searchResultsCache = data.results || [];

            if (!searchResultsCache.length) {
                searchDropdown.innerHTML = '<li><span>Няма намерени градове</span></li>';
            } else {
                searchResultsCache.forEach(place => {
                    const li = document.createElement('li');
                    const sub = [place.admin1, place.country].filter(Boolean).join(', ');
                    li.innerHTML = `<strong>${place.name}</strong><span>${sub}</span>`;
                    li.addEventListener('click', () => selectSearchedCity(place));
                    searchDropdown.appendChild(li);
                });
            }
            searchDropdown.classList.remove('hidden');
        } catch {
            searchDropdown.innerHTML = '<li><span>Грешка при търсене. Опитайте отново.</span></li>';
            searchDropdown.classList.remove('hidden');
        }
    }, 300);
});

searchInput.addEventListener('keydown', (e) => {
    if (searchDropdown.classList.contains('hidden') || !searchResultsCache.length) {
        if (e.key === 'Escape') searchInput.blur();
        return;
    }

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        searchActiveIndex = (searchActiveIndex + 1) % searchResultsCache.length;
        highlightSearchItem();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        searchActiveIndex = (searchActiveIndex - 1 + searchResultsCache.length) % searchResultsCache.length;
        highlightSearchItem();
    } else if (e.key === 'Enter' && searchActiveIndex >= 0) {
        e.preventDefault();
        selectSearchedCity(searchResultsCache[searchActiveIndex]);
    } else if (e.key === 'Escape') {
        searchDropdown.classList.add('hidden');
        searchInput.blur();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        searchInput.focus();
    }
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) searchDropdown.classList.add('hidden');
});

document.getElementById('unit-toggle').addEventListener('click', (e) => {
    currentUnit = currentUnit === 'C' ? 'F' : 'C';
    e.target.textContent = `°${currentUnit}`;
    if (lastWeatherData) {
        updateUI(lastWeatherData);
        if (!document.getElementById('radar-view').classList.contains('hidden')) updateWeatherMap();
    }
    if (currentMarineState) {
        renderMarineCards();
        renderMarineChart();
    }
});

function showStatus(msg, hide, showRetry = false, isWarning = false) {
    const el = document.getElementById('status-message');
    const txt = document.getElementById('status-text');
    const retryBtn = document.getElementById('status-retry-btn');

    if (hide) {
        el.classList.add('hidden');
        el.classList.remove('is-warning');
        return;
    }
    txt.textContent = msg;
    el.classList.toggle('is-warning', isWarning);
    retryBtn.classList.toggle('hidden', !showRetry);
    el.classList.remove('hidden');
}

document.getElementById('status-retry-btn').addEventListener('click', () => {
    fetchWeather(currentCity);
});

// --- Стартиране ---
updateThemeButtonUI();
safeCreateIcons();
detectDeviceLocation();