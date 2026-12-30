import { useState } from 'react'
import { isIOS, isInstalled, promptInstall } from '../lib/install'
import Modal from './Modal'

/** "Install the app": the browser's own prompt, or how to do it by hand. Nothing when already installed. */
export default function InstallApp() {
  const [help, setHelp] = useState(false)
  if (isInstalled()) return null
  return (
    <>
      <button type="button" className="secondary" onClick={async () => !(await promptInstall()) && setHelp(true)}>
        התקנת האפליקציה
      </button>
      {help && (
        <Modal title="התקנת האפליקציה" onClose={() => setHelp(false)}>
          {isIOS() ? (
            <ol>
              <li>פתחו את האתר ב-Safari.</li>
              <li>לחצו על כפתור השיתוף (ריבוע עם חץ למעלה) בתחתית המסך.</li>
              <li>גללו ובחרו "הוספה למסך הבית", ואז "הוסף".</li>
            </ol>
          ) : (
            <ol>
              <li>פתחו את האתר ב-Chrome.</li>
              <li>לחצו על תפריט שלוש הנקודות (⋮) למעלה.</li>
              <li>בחרו "התקנת אפליקציה" או "הוספה למסך הבית", ואז "התקן".</li>
            </ol>
          )}
          <p className="muted small">אחרי ההתקנה יופיע אייקון Bridge For Pros במסך הבית, והאפליקציה תיפתח ממנו במסך מלא.</p>
        </Modal>
      )}
    </>
  )
}
