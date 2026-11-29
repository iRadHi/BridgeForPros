export default function SetupNeeded() {
  return (
    <div className="card">
      <h1>המערכת עדיין לא מחוברת ל-Supabase</h1>
      <p>
        צרו קובץ <code>.env.local</code> לפי <code>.env.example</code> עם ה-Project URL וה-Publishable key, והפעילו
        מחדש.
      </p>
    </div>
  )
}
