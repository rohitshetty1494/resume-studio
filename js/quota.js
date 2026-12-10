// Client-side mirror of the public LaTeX-on-HTTP fair-use quota
// (https://latex.ytotech.com/docs/api/rate-limiting/). The service does not
// expose its rate-limit headers to browsers, so compiles are counted here and
// paced to stay well inside the limits. Going over the quota repeatedly gets
// an IP banned for hours, so this errs on the side of caution.

const DAY = 86400e3;
const MONDAY_OFFSET = 4 * DAY; // 1970-01-01 was a Thursday; windows reset Monday 00:00 UTC

export const WINDOWS = [
  { name: 'second', limit: 2, start: (t) => Math.floor(t / 1e3) * 1e3, len: 1e3 },
  { name: 'minute', limit: 6, start: (t) => Math.floor(t / 60e3) * 60e3, len: 60e3 },
  { name: 'hour', limit: 40, start: (t) => Math.floor(t / 3600e3) * 3600e3, len: 3600e3 },
  { name: 'day', limit: 150, start: (t) => Math.floor(t / DAY) * DAY, len: DAY },
  { name: 'week', limit: 400, start: (t) => Math.floor((t - MONDAY_OFFSET) / (7 * DAY)) * 7 * DAY + MONDAY_OFFSET, len: 7 * DAY },
];

// Requests kept back from automatic compiles for the person's own clicks.
const RESERVE = { second: 0, minute: 1, hour: 4, day: 12, week: 30 };

const KEY = 'resume-studio:quota';

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { stamps: Array.isArray(v.stamps) ? v.stamps : [], blockedUntil: v.blockedUntil || 0 };
  } catch {
    return { stamps: [], blockedUntil: 0 };
  }
}

function persist(q) {
  const weekAgo = Date.now() - 8 * DAY;
  q.stamps = q.stamps.filter((t) => t > weekAgo);
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage full or disabled */ }
}

export const quota = {
  record(now = Date.now()) {
    const q = load();
    q.stamps.push(now);
    persist(q);
  },

  block(seconds, now = Date.now()) {
    const q = load();
    q.blockedUntil = Math.max(q.blockedUntil, now + Math.max(1, seconds) * 1000);
    persist(q);
  },

  usage(now = Date.now()) {
    const q = load();
    return WINDOWS.map((w) => {
      const start = w.start(now);
      const used = q.stamps.filter((t) => t >= start).length;
      return { ...w, used, remaining: w.limit - used, resetsAt: start + w.len };
    });
  },

  blockedUntil() {
    return load().blockedUntil;
  },

  // When may the next compile be sent? `auto` keeps the reserve free and paces
  // automatic compiles across the hour; manual compiles may use the reserve.
  nextAllowed({ auto }, now = Date.now()) {
    let at = Math.max(now, this.blockedUntil());
    let reason = at > now ? 'blocked' : null;
    const usage = this.usage(now);
    for (const w of usage) {
      const keep = auto ? RESERVE[w.name] : 0;
      if (w.remaining - keep <= 0 && w.resetsAt > at) {
        at = w.resetsAt;
        reason = w.name;
      }
    }
    if (auto && !reason) {
      // Spread what is left of the hour, allowing roughly twice the even rate
      // so short editing sessions still feel live.
      const hour = usage.find((w) => w.name === 'hour');
      const spare = Math.max(1, hour.remaining - RESERVE.hour);
      const pace = ((hour.resetsAt - now) / spare) * 0.5;
      const q = load();
      const last = q.stamps.length ? Math.max(...q.stamps) : 0;
      const minGap = Math.max(10e3, pace);
      if (last + minGap > at) {
        at = last + minGap;
        reason = 'pace';
      }
    }
    return { at, reason, wait: Math.max(0, at - now) };
  },

  remainingThisHour(now = Date.now()) {
    return this.usage(now).find((w) => w.name === 'hour').remaining;
  },
};
