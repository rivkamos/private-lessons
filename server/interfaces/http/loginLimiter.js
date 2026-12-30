'use strict';

/**
 * הגבלת ניסיונות כניסה שגויים לפי כתובת IP, בזיכרון.
 * אחרי `max` כישלונות בתוך `windowMs` הכתובת נחסמת עד שהחלון מסתיים.
 */
function createLoginLimiter({ clock, max = 10, windowMs = 15 * 60 * 1000 }) {
  const failures = new Map(); // ip -> { count, windowStart }

  function entry(ip) {
    const now = clock.now().getTime();
    let e = failures.get(ip);
    if (!e || now - e.windowStart >= windowMs) {
      e = { count: 0, windowStart: now };
      failures.set(ip, e);
    }
    return e;
  }

  return {
    isBlocked(ip) {
      return entry(ip).count >= max;
    },
    recordFailure(ip) {
      entry(ip).count += 1;
    },
    reset(ip) {
      failures.delete(ip);
    },
  };
}

module.exports = { createLoginLimiter };
