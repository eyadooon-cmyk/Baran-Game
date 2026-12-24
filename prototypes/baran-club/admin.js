'use strict';
const demoMembers=[
 {ref:'DEMO-1001',tier:'BRONZE',points:2350,due:75},
 {ref:'DEMO-1002',tier:'SILVER · مثال',points:910,due:0},
 {ref:'DEMO-1003',tier:'BRONZE',points:4810,due:0},
 {ref:'DEMO-1004',tier:'BRONZE',points:125,due:30}
];
const rows=document.getElementById('member-rows');
const search=document.getElementById('member-search');
function renderMembers(){
 const q=(search.value||'').trim().toUpperCase();
 const found=demoMembers.filter(member=>member.ref.includes(q));
 rows.replaceChildren();
 found.forEach(member=>{
  const tr=document.createElement('tr');
  [member.ref,member.tier,'—',member.points.toLocaleString('en-US'),member.due.toLocaleString('en-US')].forEach(value=>{
   const td=document.createElement('td');td.textContent=value;tr.appendChild(td);
  });
  rows.appendChild(tr);
 });
 document.getElementById('member-count').textContent=found.length+' سجلات';
 if(!found.length){const tr=document.createElement('tr');const td=document.createElement('td');td.colSpan=5;td.textContent='لا توجد نتيجة ضمن البيانات التجريبية.';tr.appendChild(td);rows.appendChild(tr);}
}
search.addEventListener('input',renderMembers);
renderMembers();
document.querySelectorAll('.club-admin-admin-tabs [data-panel]').forEach(button=>{
 button.addEventListener('click',()=>{
  const id=button.dataset.panel;
  document.querySelectorAll('.club-admin-admin-tabs button').forEach(item=>{const active=item===button;item.classList.toggle('club-admin-active',active);item.setAttribute('aria-current',active?'page':'false');});
  document.querySelectorAll('.club-admin-panel').forEach(panel=>panel.classList.toggle('club-admin-active',panel.id===id));
 });
});
function calculateRefund(){
 const value=id=>{const raw=Number(document.getElementById(id).value);return Number.isFinite(raw)?Math.max(0,raw):0;};
 const corrected=value('profit-original')-value('customer-refund')+value('supplier-recovery');
 document.getElementById('corrected-profit').textContent=(corrected<0?'-':'')+'$'+Math.abs(corrected).toFixed(2);
}
['profit-original','customer-refund','supplier-recovery'].forEach(id=>document.getElementById(id).addEventListener('input',calculateRefund));
calculateRefund();


// Local preview switches only; never use browser storage as production authorization.
const clubEnabledInput=document.getElementById('club-enabled');
const pointsEnabledInput=document.getElementById('points-enabled');
const controlState=document.getElementById('club-control-state');
function renderClubControls(){
 const state=window.BaranClubControls.read();
 clubEnabledInput.checked=state.clubEnabled;
 pointsEnabledInput.checked=state.pointsEnabled;
 pointsEnabledInput.disabled=!state.clubEnabled;
 controlState.textContent=!state.clubEnabled
  ?'النادي متوقف؛ النقاط متوقفة معه.'
  :state.pointsEnabled
   ?'النادي والنقاط ظاهران في المعاينة.'
   :'النقاط متوقفة؛ مستويات العضوية ما زالت ظاهرة.';
}
function saveClubControls(){
 window.BaranClubControls.write({clubEnabled:clubEnabledInput.checked,pointsEnabled:pointsEnabledInput.checked});
 renderClubControls();
}
clubEnabledInput.addEventListener('change',saveClubControls);
pointsEnabledInput.addEventListener('change',saveClubControls);
window.addEventListener('storage',event=>{
 if(event.key===window.BaranClubControls.storageKey)renderClubControls();
});
renderClubControls();
