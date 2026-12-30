'use strict';

const { openDb } = require('../server/db');
const { createServices } = require('../server/application');

const PASSWORD = 'correct-horse-battery';

function fakeClock(startIso = '2026-12-02T10:00:00.000Z') {
  let t = new Date(startIso).getTime();
  return {
    now: () => new Date(t),
    advance(ms) {
      t += ms;
    },
  };
}

function makeServices(opts = {}) {
  const db = openDb(':memory:');
  const clock = opts.clock || fakeClock();
  const services = createServices({ db, clock, teacherPassword: PASSWORD, ...opts });
  return { db, clock, services };
}

module.exports = { PASSWORD, fakeClock, makeServices };
