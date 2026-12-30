export type KnowledgeValue = string | number | boolean | null | KnowledgeValue[] | {[key:string]:KnowledgeValue};
export interface CandidateKnowledge {
 updated_at:string;
 knowledge:Record<string,KnowledgeValue>;
 identity:Record<string,KnowledgeValue>;
 identity_updated_at:string|null;
}
export function knowledgeLabel(key:string){return ({'pt-BR':'Português',en:'English',cpf:'CPF',rg:'RG',application_writing:'Application answers',document_title:'Document title'} as Record<string,string>)[key]||key.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());}
