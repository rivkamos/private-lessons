# מערכת לקביעת שיעורים פרטיים במתמטיקה

לקוח: HTML, CSS ו־JS. שרת: Node.js ו־Express. מסד נתונים: SQLite (better-sqlite3).

## הרצה

```bash
npm install
cp .env.example .env      # ולהגדיר TEACHER_PASSWORD
npm start                 # http://localhost:3000/admin
npm test
```

כדי לפתוח מהנייד באותה רשת: `http://<כתובת-IP-של-המחשב>:3000/admin`.

## מבנה

```
src/
  server.js            נקודת כניסה: env, DB, שעון אמיתי
  app.js               נתיבי Express (API ודפים)
  db.js                סכמת SQLite
  clock.js             שעון מערכת (מוזרק לשכבת השירות)
  loginLimiter.js      הגבלת ניסיונות כניסה
  services/            שכבת השירות: לוגיקה בלבד, בלי HTTP
public/                admin.html / student.html והקבצים שלהם
test/                  בדיקות node:test עם DB בזיכרון ושעון מדומה
```

## אבטחה (משימה 1)

- סיסמת המורה נבדקת בשרת מול hash מסוג scrypt. הסשן נשמר בעוגייה HttpOnly ו־SameSite=Strict, ובטבלה נשמר רק hash של האסימון.
- הקישור האישי: 256 ביט אקראיים (`/s/<43 תווים>`). קישור שגוי וקישור לא קיים מקבלים תשובה זהה.
- ה־API של התלמיד מחזיר רק את שם התלמיד שהקישור שייך לו.
- כותרות CSP ו־`Referrer-Policy: no-referrer`, כדי שהקישור לא ידלוף הלאה.
