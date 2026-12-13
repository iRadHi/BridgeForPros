# שיעורי בית – ברידג'

מערכת לשיעורי בית: מאמנים מפרסמים, שחקנים עונים, מאמנים מדרגים. ראו [SPEC.md](SPEC.md).

**Stack:** React + Vite (GitHub Pages) · Supabase (DB, Auth, Storage)

## הקמה חד-פעמית
1. פרויקט ב-Supabase → **SQL Editor** → הדביקו את `supabase/schema.sql` → **Run**.
2. **Authentication → Users → Add user**: צרו את עצמכם עם אימייל `<username>@bridge.local` וסיסמה,
   ואז ב-SQL Editor: `update profiles set role = 'admin' where username = '<username>';`
3. פריסת הפונקציה ליצירת משתמשים: `npx supabase functions deploy create-user --project-ref <ref>`
4. העתיקו `.env.example` ל-`.env.local` ומלאו URL + Publishable key.

## פיתוח
```
npm install
npm run dev      # http://localhost:5173
npm test         # בדיקות: שליפת תמונות מ-Word (דורש את תיקיית Practice ליד הפרויקט), בורד ומשחק
```

## פריסה ל-GitHub Pages
ב-GitHub: **Settings → Pages → Source: GitHub Actions**, ו-**Settings → Secrets and variables → Actions → Variables**:
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. כל push ל-`main` מפרסם.
