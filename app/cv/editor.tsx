import { useState } from 'react';
import { Camera,Trash2,UserRound,Database } from 'lucide-react';
import type { Draft } from './draft';
import { Language,usePortuguese } from './language';
import s from './cv.module.css';

function Portrait({draft: d, change}: {draft: Draft; change: (patch: Partial<Draft>) => void}) {
  const pt = usePortuguese();
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  return <>
    <div className={s.photoTools}>
      {d.photo && d.photo !== failed
        ? <img src={d.photo} referrerPolicy="no-referrer" alt="" onError={() => setFailed(d.photo)}/>
        : <UserRound size={24}/>}
      <label className={s.choose}><Camera size={14}/>{d.photo ? (pt ? 'Trocar foto' : 'Change photo') : (pt ? 'Adicionar foto' : 'Add photo')}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 5_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
            setError(pt ? 'Escolha um JPG, PNG ou WebP de até 5 MB.' : 'Choose a JPG, PNG or WebP under 5 MB.'); return;
          }
          const reader = new FileReader();
          reader.onload = () => { setError(''); change({photo: String(reader.result)}); };
          reader.onerror = () => setError(pt ? 'Erro ao ler a foto.' : 'Cannot read this photo.');
          reader.readAsDataURL(file);
        }}/>
      </label>
      {d.photo && <button className={s.remove} aria-label={pt ? 'Remover foto' : 'Remove photo'} onClick={() => change({photo: ''})}><Trash2 size={14}/></button>}
      <label><input type="checkbox" checked={d.flag} onChange={e => change({flag: e.target.checked})}/> {pt ? 'Brasil' : 'Brazil flag'}</label>
    </div>
    {error && <span role="alert">{error}</span>}
  </>;
}


type Props={draft:Draft;change:(patch:Partial<Draft>)=>void};
export default function Editor({draft:d,change}:Props){
 const pt=d.locale==='pt';
 return <Language.Provider value={d.locale}><div className={s.fields}>
   <div className={s.field}><span className={s.fieldLabel}><Database size={15}/> {pt?'Conteúdo e ordem':'Content & order'}</span>
   <p>{pt?'O CV usa diretamente o Knowledge, na ordem dos itens e até os limites definidos.':'The CV reads Knowledge directly, in its order and up to the configured limits.'}</p>
   <a className={s.choose} href="/knowledge">{pt?'Editar Knowledge':'Edit Knowledge'} ↗</a></div>
   <div className={s.field}><span className={s.fieldLabel}>{pt?'Apresentação local':'Local presentation'}</span></div>
   <Portrait key={d.locale} draft={d} change={change}/>
   <label className={s.field}><span className={s.fieldLabel}>{pt?'Rodapé':'Footer label'}</span><input value={d.footer} onChange={e=>change({footer:e.target.value})}/></label>
 </div></Language.Provider>;
}
