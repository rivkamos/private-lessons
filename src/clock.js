'use strict';

// שעון אמיתי. שכבת השירות מקבלת שעון מזורק כדי שבבדיקות אפשר יהיה להשתמש בשעון מדומה.
const systemClock = {
  now: () => new Date(),
};

module.exports = { systemClock };
