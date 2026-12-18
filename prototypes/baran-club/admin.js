'use strict';
const demoMembers=[
 {ref:'DEMO-1001',tier:'GOLD',profit:420,points:2350,due:75},
 {ref:'DEMO-1002',tier:'SILVER',profit:180,points:910,due:0},
 {ref:'DEMO-1003',tier:'PLATINUM',profit:920,points:4810,due:0},
 {ref:'DEMO-1004',tier:'BRONZE',profit:64,points:125,due:30}
];
const rows=document.getElementById('member-rows');
const search=document.getElementById('member-search');
function renderMembers(){
 const q=(search.value||'').trim().toUpperCase();
 const found=demoMembers.filter(member=>member.ref.includes(q));
 rows.replaceChildren();
 found.forEach(member=>{
  const tr=document.createElement('tr');
  [member.ref,member.tier,'$'+member.profit.toFixed(2),member.points.toLocaleString('en-US'),member.due.toLocaleString('en-US')].forEach(value=>{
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
  const id=button.dataset.club-admin-panel;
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
