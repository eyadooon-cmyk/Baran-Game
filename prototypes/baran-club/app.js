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