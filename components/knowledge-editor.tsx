import {useState} from 'react';
import {Plus,X,ArrowUp,ArrowDown} from 'lucide-react';
import {knowledgeLabel,type KnowledgeValue,historyFieldEntries,newHistoryRecord,type HistorySection} from '@/lib/knowledge';

const types=['Text','Number','Yes / No','List','Group','Not provided'];
export function blank(type:string):KnowledgeValue{
  switch(type){
    case 'Number':return 0;
    case 'Yes / No':return false;
    case 'List':return [];
    case 'Group':return {};
    case 'Not provided':return null;
    default:return '';
  }
}
export function FieldType({type,change}:{type:string;change:(type:string)=>void}){
  return <select aria-label="Value type" value={type} onChange={e=>change(e.target.value)}>
    {types.map(t=><option key={t}>{t}</option>)}
  </select>;
}

type Props={label:string;value:KnowledgeValue;change:(v:KnowledgeValue)=>void;fixed?:boolean;history?:HistorySection;historyRow?:HistorySection};
export default function KnowledgeEditor({label,value,change,fixed,history,historyRow}:Props){
  const [key,setKey]=useState(''),[type,setType]=useState('Text');
  if(value===null)return <FieldType type="Not provided" change={t=>change(blank(t))}/>;
  if(typeof value==='boolean')return <select aria-label={label} value={String(value)} onChange={e=>change(e.target.value==='true')}>
    <option value="true">Yes</option><option value="false">No</option>
  </select>;
  if(typeof value==='number')return <input aria-label={label} type="number" step="any" required key={label} value={value}
    onChange={e=>{if(Number.isFinite(e.target.valueAsNumber))change(e.target.valueAsNumber);}}/>;
  if(typeof value==='string')return <textarea aria-label={label} rows={Math.min(10,Math.max(1,Math.ceil(value.length/75),value.split('\n').length))} value={value} onChange={e=>change(e.target.value)}/>;
  const list=Array.isArray(value);
  const name=key.trim();
  const duplicate=!list&&Object.hasOwn(value,name);
  const add=()=>{
    if(duplicate)return;
    if(list)change([...value,history?newHistoryRecord(history):label==='Skills'?{label:'New category',items:[],limits:{cv:0,website:0}}:blank(type)]);
    else if(name&&!duplicate)change({...value,[name]:blank(type)});
    setKey('');
  }
  const entries=!list&&historyRow?historyFieldEntries({...value,start_date:value.start_date??'',end_date:value.end_date??''},historyRow):Object.entries(value);
  return <div className="k-tree">
    {entries.filter(([k])=>k!=='cv_id').map(([k,item])=>{
      const title=list?'Item '+(Number(k)+1):knowledgeLabel(k);
      return <div className="k-child" key={list?k+":"+value.length:k}>
        <div className="k-line"><strong>{title}</strong>
          {list&&!fixed&&<><button className="plain" type="button" aria-label={'Move '+title+' up'} disabled={Number(k)===0} onClick={()=>{const next=[...value];const i=Number(k);[next[i-1],next[i]]=[next[i],next[i-1]];change(next);}}><ArrowUp size={14}/></button><button className="plain" type="button" aria-label={'Move '+title+' down'} disabled={Number(k)===value.length-1} onClick={()=>{const next=[...value];const i=Number(k);[next[i+1],next[i]]=[next[i],next[i+1]];change(next);}}><ArrowDown size={14}/></button></>}
          {!fixed&&<button className="plain" type="button" title={'Remove '+title} aria-label={'Remove '+title} onClick={()=>{
            if(list)change(value.filter((_,i)=>i!==Number(k)));
            else change(Object.fromEntries(Object.entries(value).filter(([field])=>field!==k)));
          }}><X size={14}/></button>}
        </div>
        <KnowledgeEditor label={title} value={item} fixed={fixed} historyRow={list?history:undefined} change={next=>change(list?value.map((v,i)=>i===Number(k)?next:v):{...value,[k]:next})}/>
      </div>;
    })}
    {!fixed&&<div className="k-add">
      {!list&&<input aria-label={'New field in '+label} placeholder="New field name" ref={el=>{el?.setCustomValidity(name?"Add this field or clear its name before saving.":"");}} value={key} onChange={e=>setKey(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}}/>}
      {!history&&<FieldType type={type} change={setType}/>}
      <button type="button" disabled={!list&&(!name||duplicate)} onClick={add}><Plus size={15}/>{history?(history==='employment_history'?'Add experience':'Add education'):list?'Add item':'Add field'}</button>
      {duplicate&&<small>Field already exists.</small>}
    </div>}
  </div>;
}

