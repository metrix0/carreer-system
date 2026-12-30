import { Suspense } from 'react';
import { ChevronRight, Radar } from 'lucide-react';
import CvWorkspace from './workspace';
import styles from './cv.module.css';

export const metadata = { title: 'CV editor · Career Radar' };

export default function CvPage() {
  return (
    <div className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.nav}>
        <a href="/" aria-label="Career Radar"><Radar size={20}/>Career Radar</a>
        <ChevronRight size={14}/> <span>CV</span>
      </nav>
      <main className={styles.main}>
        <Suspense fallback={<p role="status">Opening editor…</p>}>
          <CvWorkspace/>
        </Suspense>
      </main>
    </div>
  );
}
