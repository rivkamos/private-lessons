'use strict';

const { ValidationError } = require('../domain/errors');

const DEFAULT_BUFFER_MINUTES = 15;
const BUFFER_MAX = 120;
const LINK_MAX = 500;

function normalizeZoomLink(value) {
  const link = typeof value === 'string' ? value.trim() : '';
  if (link === '') return '';
  let url = null;
  try {
    url = new URL(link);
  } catch {
    /* נזרוק למטה */
  }
  // רק https: הקישור מוצג לתלמיד כקישור לחיץ
  if (!url || url.protocol !== 'https:' || link.length > LINK_MAX) {
    throw new ValidationError('קישור הזום חייב להתחיל ב־https://', 'zoomLink');
  }
  return url.href;
}

function normalizeBuffer(value) {
  if (!Number.isInteger(value) || value < 0 || value > BUFFER_MAX) {
    throw new ValidationError(`המרווח חייב להיות מספר שלם בין 0 ל־${BUFFER_MAX} דקות`, 'bufferMinutes');
  }
  return value;
}

function createSettingsService({ db }) {
  const get = db.prepare('SELECT value FROM settings WHERE key = ?');
  const put = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
  );

  function read(key, fallback) {
    const row = get.get(key);
    return row ? row.value : fallback;
  }

  function getSettings() {
    return {
      zoomLink: read('zoom_link', ''),
      bufferMinutes: Number(read('buffer_minutes', DEFAULT_BUFFER_MINUTES)),
    };
  }

  const save = db.transaction((zoomLink, bufferMinutes) => {
    put.run('zoom_link', zoomLink);
    put.run('buffer_minutes', String(bufferMinutes));
  });

  return {
    getSettings,
    updateSettings({ zoomLink, bufferMinutes } = {}) {
      save(normalizeZoomLink(zoomLink), normalizeBuffer(bufferMinutes));
      return getSettings();
    },
  };
}

module.exports = { createSettingsService };
