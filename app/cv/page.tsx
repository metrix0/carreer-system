import { Suspense } from 'react';
import { ChevronRight, LockKeyhole, Radar } from 'lucide-react';
import CvWorkspace from './workspace';
import styles from './cv.module.css';

export const metadata = { title: 'CV preview · Career Radar' };

export default function CvPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <nav aria-label="Breadcrumb">
          <a href="/"><Radar size={22}/>Career Radar</a>
          <ChevronRight size={15}/> CV
          <span><LockKeyhole size={14}/> Owner only</span>
        </nav>
      </header>
      <main className={styles.main}>
        <Suspense fallback={<p role="status">Opening preview…</p>}>
          <CvWorkspace/>
        </Suspense>
      </main>
    </div>
  );
}
