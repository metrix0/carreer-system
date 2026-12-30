'use client';
import {useEffect,useState} from 'react';
import {ArrowLeft,Download} from 'lucide-react';
import {supabase} from '@/lib/supabase';

export default function ReviewCv(){
  const [user,setUser]=useState<string|null>();
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange((_,session)=>setUser(session?.user.id??null));
    return ()=>data.subscription.unsubscribe();
  },[]);
  return <main>
    {user?<DocumentView key={user}/>:<div className="auth">{user===null?<a href="/">Sign in to view this CV</a>:'Checking session…'}</div>}
  </main>;
}

function DocumentView(){
  const [url,setUrl]=useState(''),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true,objectUrl='';
    async function load(){
      const id=new URLSearchParams(location.search).get('id');
      if(!id||!/^[-0-9a-f]{36}$/i.test(id))throw Error();
      const {data,error}=await supabase.from('application_cvs').select('pdf_base64').eq('id',id).single();
      if(!active)return;
      if(error||!data)throw Error();
      const binary=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
      objectUrl=URL.createObjectURL(new Blob([binary],{type:'application/pdf'}));
      setUrl(objectUrl);
    }
    void load().catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[]);
  return <>
    <header><a href="/" className="nav-button"><ArrowLeft size={15}/>Dashboard</a>
      {url&&<a href={url} download="CV.pdf" className="nav-button"><Download size={15}/>Download CV</a>}
    </header>
    {url?<iframe title="Saved application CV" src={url} style={{width:'100%',height:'calc(100dvh - 56px)',border:0}}/>:
      <p className="workspace" role="status">{failed?'CV unavailable. Check the link and your account.':'Loading CV…'}</p>}
  </>;
}
