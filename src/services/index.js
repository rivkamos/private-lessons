'use strict';

const { createAuthService } = require('./authService');
const { createStudentService } = require('./studentService');
const { ValidationError } = require('./errors');

/**
 * נקודת הכניסה לשכבת השירות. כל התלות מוזרקות: מסד, שעון וסיסמה.
 */
function createServices({ db, clock, teacherPassword, sessionTtlMs }) {
  return {
    auth: createAuthService({ db, clock, teacherPassword, sessionTtlMs }),
    students: createStudentService({ db, clock }),
  };
}

module.exports = { createServices, ValidationError };
