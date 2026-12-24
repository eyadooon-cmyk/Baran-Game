function showView(id){
  const nextView=document.getElementById(id);
  if(!nextView||!nextView.classList.contains('view'))return;
  document.querySelectorAll('.view').forEach((view)=>view.classList.toggle('active',view===nextView));
  document.querySelectorAll('[data-view]').forEach((button)=>{
    const active=button.dataset.view===id;
    if(button.closest('.bottom-nav'))button.classList.toggle('active',active);
    if(button.matches('button'))button.setAttribute('aria-current',active?'page':'false');
  });
  window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
document.addEventListener('click',(event)=>{
  const target=event.target instanceof Element?event.target:null;
  const control=target?.closest('[data-view],[data-demo-action]');
  if(!control)return;
  if(control.dataset.view){
    if(control.tagName==='A')event.preventDefault();
    showView(control.dataset.view);
    return;
  }
  if(control.dataset.demoAction==='terms'){
    window.alert('هذه واجهة تجريبية فقط؛ لا يتم خصم نقاط أو إصدار قسائم حقيقية.');
  }
});

// Fixture-only read states for customer UI verification. No network or account data is read.
const customerDemoState=new URLSearchParams(window.location.search).get('demoState');
const customerStateCopy={
  loading:{title:'جارٍ تحميل بيانات النقاط',body:'ننتظر اكتمال قراءة بيانات العضوية والنقاط. لا تعرض الواجهة رصيداً افتراضياً أثناء التحميل.',kind:'loading'},
  empty:{title:'لا توجد حركات نقاط بعد',body:'عند توفر نشاط مؤهل سيظهر رصيدك وسجل الحركات هنا. عدم وجود حركات لا يعني وجود رصيد مستحق.',kind:'empty'},
  unavailable:{title:'بيانات النقاط غير متاحة حالياً',body:'تعذرت قراءة بيانات العضوية. لم نعتبر تعذر القراءة رصيداً صفرياً، ولم نعرض أرقاماً قديمة على أنها حديثة.',kind:'unavailable'},
  partial:{title:'عرض جزئي للبيانات',body:'بعض أقسام النقاط غير مكتملة حالياً. نعرض حالة واضحة بدلاً من دمج بيانات ناقصة مع رصيد كامل.',kind:'partial'}
};
if(Object.hasOwn(customerStateCopy,customerDemoState)){
  const state=customerStateCopy[customerDemoState];
  const stateTargets=[
    {view:'home',anchor:'.welcome-row',hide:['.member-card','.stats-grid','.progress-card']},
    {view:'rewards',anchor:'.page-intro',hide:['.balance-banner']},
    {view:'history',anchor:'.page-intro',hide:['.history-summary','.activity-list']}
  ];
  for(const target of stateTargets){
    const view=document.getElementById(target.view);
    const anchor=view?.querySelector(target.anchor);
    if(!view||!anchor)continue;
    for(const selector of target.hide){
      const element=view.querySelector(selector);
      if(element)element.hidden=true;
    }
    const panel=document.createElement('section');
    panel.className='customer-data-state '+state.kind;
    panel.dataset.customerState=state.kind;
    panel.setAttribute('role','status');
    panel.setAttribute('aria-live','polite');
    const heading=document.createElement('b');
    heading.textContent=state.title;
    const message=document.createElement('p');
    message.textContent=state.body;
    panel.append(heading,message);
    anchor.insertAdjacentElement('afterend',panel);
  }
  document.querySelector('.demo-pill')?.replaceChildren(document.createTextNode('معاينة حالات الواجهة'));
}


// Prototype-only pause switches. These never call production APIs.
function applyClubPreviewControls(){
  const controls=window.BaranClubControls.read();
  const main=document.querySelector('main');
  const nav=document.querySelector('.bottom-nav');
  let notice=document.getElementById('club-control-notice');
  if(!notice){
    notice=document.createElement('section');
    notice.id='club-control-notice';
    notice.className='info-note';
    const icon=document.createElement('span');
    icon.textContent='ⓘ';
    const message=document.createElement('p');
    notice.append(icon,message);
    notice.setAttribute('role','status');
    notice.setAttribute('aria-live','polite');
    main?.prepend(notice);
  }
  if(!controls.clubEnabled){
    document.querySelectorAll('.view').forEach(view=>{view.hidden=true;});
    if(nav)nav.hidden=true;
    notice.hidden=false;
    notice.querySelector('p').textContent='نادي BARAN CLUB متوقف مؤقتاً. لا يتم احتساب تقدم أو نقاط خلال فترة الإيقاف.';
    return;
  }
  document.querySelectorAll('.view').forEach(view=>{view.hidden=false;});
  if(nav)nav.hidden=false;
  if(!controls.pointsEnabled){
    document.querySelectorAll('#rewards,#history,[data-view="rewards"],[data-view="history"],.points-card,.balance-banner,.history-summary,.activity-list').forEach(el=>{el.hidden=true;});
    notice.hidden=false;
    notice.querySelector('p').textContent='النقاط متوقفة مؤقتاً. مستويات العضوية وتقدمها ما زالت متاحة.';
    if(document.getElementById('rewards')?.classList.contains('active')||document.getElementById('history')?.classList.contains('active'))showView('home');
    return;
  }
  document.querySelectorAll('#rewards,#history,[data-view="rewards"],[data-view="history"],.points-card,.balance-banner,.history-summary,.activity-list').forEach(el=>{el.hidden=false;});
  notice.hidden=true;
}
applyClubPreviewControls();
window.addEventListener('storage',event=>{
  if(event.key===window.BaranClubControls.storageKey)applyClubPreviewControls();
});
