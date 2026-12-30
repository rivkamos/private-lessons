'use strict';

const { createAuthService } = require('./authService');
const { createStudentService } = require('./studentService');
const { createSettingsService } = require('./settingsService');
const { createAvailabilityService } = require('./availabilityService');
const { createLessonService } = require('./lessonService');
const { ValidationError } = require('../domain/errors');

/**
 * נקודת הכניסה לשכבת השירות. כל התלות מוזרקות: מסד, שעון וסיסמה.
 */
function createServices({ db, clock, teacherPassword, sessionTtlMs }) {
  const settings = createSettingsService({ db });
  const availability = createAvailabilityService({ db });
  return {
    settings,
    availability,
    lessons: createLessonService({ db, clock, availability, settings }),
    auth: createAuthService({ db, clock, teacherPassword, sessionTtlMs }),
    students: createStudentService({ db, clock }),
  };
}

module.exports = { createServices, ValidationError };
