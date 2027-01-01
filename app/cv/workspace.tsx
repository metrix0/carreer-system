'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, FileLock2, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { applicationContext } from './profile';
import { cvProfiles, cvOverrides } from './knowledge';
import Preview from './preview';
import styles from './cv.module.css';

type State = { status: 'loading' | 'signedOut' | 'denied' | 'error' } |
  { status: 'ready'; snapshot: ReturnType<typeof cvProfiles> };

export default function CvWorkspace() {
  const context = applicationContext(useSearchParams().getAll('application_id'));
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const generation=useRef(0);

  useEffect(() => {
    let controller: AbortController | undefined;
    async function load(signal: AbortSignal) {
      try {
        const { data, error, status } = await supabase.rpc('get_cv_knowledge').abortSignal(signal);
        if (signal.aborted) return;
        if (error) {
          const denied = status === 401 || status === 403 || error.code === '42501';
          setState({ status: denied ? 'denied' : 'error' });
        } else {
          setState({ status: 'ready', snapshot: cvProfiles(data) });
        }
      } catch {
        if (!signal.aborted) setState({ status: 'error' });
      }
    }

    // INITIAL_SESSION also covers direct visits to the static page. Schedule the
    // RPC outside the auth callback and discard results after sign-out/switch.
    let timer: number | undefined;
    let currentUser: string | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session && currentUser === session.user.id) return;
      currentUser = session?.user.id;
      generation.current++;
      window.clearTimeout(timer);
      controller?.abort();
      if (!session) {
        setState({ status: 'signedOut' });
        return;
      }
      setState({ status: 'loading' });
      controller = new AbortController();
      const { signal } = controller;
      timer = window.setTimeout(() => void load(signal), 0);
    });
    return () => {
      generation.current++;
      data.subscription.unsubscribe();
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [attempt]);

  function refresh() {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }

  if (state.status === 'ready') {
    return <Preview snapshot={state.snapshot} context={context} save={async drafts=>{
      const started=generation.current;
      const {data,error}=await supabase.rpc('save_cv_knowledge',{
        p_expected:state.snapshot.expected,p_overrides:cvOverrides(state.snapshot.base,drafts),
      });
      if(started!==generation.current)throw Error('session');
      if(error||!data)throw Error(error?.code==='40001'?'conflict':'save');
      const snapshot=cvProfiles(data);
      setState({status:'ready',snapshot});
      return snapshot.profile;
    }}/>;
  }
  const loading = state.status === 'loading';
  const message = {
    loading: 'Checking access…',
    signedOut: 'Sign in on the dashboard with the workspace owner account, then return here.',
    denied: 'Only the confirmed workspace owner can view this profile.',
    error: 'The CV profile is unavailable. Please try again.',
  }[state.status];

  return (
    <section className={styles.message}>
      <FileLock2 size={30}/>
      <h1>CV editor</h1>
      <p role={loading ? 'status' : 'alert'}>{message}</p>
      {!loading && <div>
        <a href="/"><ArrowLeft size={15}/> Dashboard</a>
        <button onClick={refresh}><RefreshCw size={14}/> Retry</button>
      </div>}
    </section>
  );
}
