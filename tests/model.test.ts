import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sortTasks,safeUrl,type Task} from '../lib/model';
import {preview} from './preview';
import {readSubmissionDetails} from '../lib/submission-details';

test('submission history displays both answer groups and keeps attachments and salary as ordinary answers', () => {
 const custom = {question: 'Technology', answer: 'React'};
 const other = [
  {question: 'CV attached', answer: 'CVbr.pdf'},
  {question: 'Pretensão salarial', answer: 'R$ 4.000'},
  {question: 'Tem disponibilidade imediata?', answer: 'Sim'},
 ];
 assert.deepEqual(readSubmissionDetails({
  custom_answers: [custom, {question: 'E-mail', answer: 'contact@example.org'}],
  other_answers: [...other, {question: 'Data de nascimento', answer: '01/01/2000'}],
  cv_version: 'old.pdf',
 }), {customAnswers: [custom], otherAnswers: other});
});

test('submission history preserves recorded legacy fields without adding empty answers', () => {
 assert.deepEqual(readSubmissionDetails({cv_version: 'CVbr.pdf (link enviado)', salary_expectation: ' '}), {
  customAnswers: [],
  otherAnswers: [{question: 'CV', answer: 'CVbr.pdf (link enviado)'}],
 });
 assert.deepEqual(readSubmissionDetails({salary_expectation: 'R$ 4.000'}), {
  customAnswers: [],
  otherAnswers: [{question: 'Salary expectation', answer: 'R$ 4.000'}],
 });
 assert.equal(readSubmissionDetails({custom_answers: [], other_answers: []}), null);
});

test('actions rank proximity before deadlines, preserve source stages',()=>{
 const base=preview().actions[0];const tasks=[{...base,id:'a',last_stage:'discovered',deadline:'2026-01-01'},{...base,id:'b',last_stage:'interview',deadline:'2026-12-01'},{...base,id:'c',last_stage:'screening',deadline:null},{...base,id:'d',last_stage:'screening',deadline:'2026-11-11'}] as Task[];
 assert.deepEqual(sortTasks(tasks).map(t=>t.id),['b','d','c','a']);assert.equal(tasks[0].id,'a');
});
test('unmatched mail sorts last and keeps the recorded task owner',()=>{
 const base=preview().actions[0];
 const mail={...base,id:'mail',application_id:null,last_stage:null,responsible:'Candidate'};
 const agent={...base,id:'agent',responsible:'Agent'};
 assert.deepEqual(sortTasks([mail,agent]).map(t=>[t.id,t.responsible]),[
  ['agent','Agent'],['mail','Candidate'],
 ]);
});
test('unsafe and malformed links cannot become executable URLs',()=>{assert.equal(safeUrl('javascript:alert(1)'),undefined);assert.equal(safeUrl('not a url'),undefined);assert.equal(safeUrl('https://example.com/apply'),'https://example.com/apply');});
import {normalizeTracker} from '../lib/import';
test('import does not mistake automated assessment invitations or sent emails for interviews or receipts',()=>{
 const rows=[['ID','Company'],['one','Example','Engineer','90','APTA','Remoto','UNKNOWN','','','https://example.com','E-MAIL ENVIADO — Gmail SENT; sem confirmação RH','Aguardar RH'],['two','Other','Intern','90','APTA','Remoto','UNKNOWN','','','https://example.net',"SUBMETIDA E CONFIRMADA 03/11/2026 — 'Sua resposta foi registrada.'",'Aguardar RH']];
 const data=normalizeTracker({opportunities:rows,processes:[[],['Example','Engineer','','E-MAIL ENVIADO','','','','','Entrevista automatizada Digaí','AGUARDANDO RH','','','','','','','','one']],discarded:[],rules:[]});
 assert.equal(data.applications[0].submission_verified,false);assert.equal(data.applications[0].stage,'discovered');assert.equal(data.applications[1].stage,'subscribed');assert.equal(data.applications[1].submitted_at,'2026-11-03T12:00:00-03:00');
});
test('import merges repeated Gupy requisitions and retains source rows',()=>{
 const row=['one','Example','Engineer','90','APTA','Remoto','UNKNOWN','','','https://example.gupy.io/jobs/123',"ENVIADA — Gupy 'Candidatura finalizada!' 2026-10-17"];
 const result=normalizeTracker({opportunities:[[],row,['two',...row.slice(1)]],processes:[],discarded:[],rules:[]});assert.equal(result.applications.length,1);assert.equal(result.aliases.two,'one');
});
