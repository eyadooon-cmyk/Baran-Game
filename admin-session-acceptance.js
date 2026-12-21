(()=> {
"use strict";
const SUPABASE_URL="https://yabpmdzsiuyxxkcqakfs.supabase.co";
const SUPABASE_KEY="sb_publishable_lAcsTuoMnqyAv8jAz-SCVg_Jyc6T6Un";
const TURNSTILE_SITE_KEY="0x4AAAAAAGNY2P5q5hGyUECS";
const status=document.getElementById("status");
const form=document.getElementById("login");
const submit=document.getElementById("submit");
const logout=document.getElementById("logout");
const client=window.supabase?.createClient?.(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
let captchaToken=null;
let captchaWidgetId=null;
function show(message){status.textContent=message;}
function setSubmitEnabled(){submit.disabled=!(captchaToken&&form.checkValidity());}
function resetCaptcha(message){
 captchaToken=null;
 if(window.turnstile&&captchaWidgetId!==null)window.turnstile.reset(captchaWidgetId);
 setSubmitEnabled();
 if(message)show(message);
}
if(!client){show("تعذر تحميل مكتبة تسجيل الدخول. حدّث الصفحة وحاول مجدداً.");submit.disabled=true;return;}
if(!window.turnstile){show("تعذر تحميل حماية Cloudflare Turnstile. تحقق من الاتصال ثم حدّث الصفحة.");submit.disabled=true;return;}
captchaWidgetId=window.turnstile.render("#turnstile-widget",{
 sitekey:TURNSTILE_SITE_KEY,
 callback(token){captchaToken=token;setSubmitEnabled();show("تم اجتياز فحص الحماية. يمكنك تسجيل الدخول الآن.");},
 "expired-callback"(){resetCaptcha("انتهت صلاحية فحص الحماية. أعد إكماله.");},
 "error-callback"(){resetCaptcha("تعذر إكمال فحص الحماية. أعد المحاولة.");}
});
form.addEventListener("input",setSubmitEnabled);
async function verifyAdmin(){
 const {data:sessionData,error:sessionError}=await client.auth.getSession();
 if(sessionError||!sessionData.session){show("لا توجد جلسة دخول صالحة.");return;}
 const {data:userData,error:userError}=await client.auth.getUser();
 if(userError||!userData.user){show("تعذر تأكيد هوية الحساب.");return;}
 show("تم تأكيد تسجيل الدخول. جاري فحص صلاحية الإدارة للقراءة فقط…");
 const {data,error}=await client.functions.invoke("baran-purchase-controls",{body:{action:"snapshot"}});
 const controls=data?.controls;
 const validScopes=new Set(["store","supplier","game","product"]);
 const complete=Array.isArray(controls)&&controls.length>=60&&controls.every(item=>
  item&&typeof item==="object"&&!Array.isArray(item)&&
  validScopes.has(item.scope)&&typeof item.scope_key==="string"&&item.scope_key.trim().length>0&&
  typeof item.enabled==="boolean"
 );
 if(error||data?.success!==true||!complete){
  show("لم يتم إثبات صلاحية الإدارة.\\n"+(data?.error||error?.message||"استجابة صلاحيات ناقصة أو غير صالحة؛ لم يتم قبول الحساب."));
  return;
 }
 const count=controls.length;
 show("نجح فحص جلسة الإدارة.\\nتم التحقق من الحساب بواسطة خادم BARAN.\\nمفاتيح التحكم المقروءة: "+count+"\\nهذا الفحص للقراءة فقط؛ لم يتم تغيير أي مفتاح.");
 form.hidden=true;logout.hidden=false;
}
form.addEventListener("submit",async event=>{
 event.preventDefault();
 if(!captchaToken){show("أكمل فحص Cloudflare قبل تسجيل الدخول.");return;}
 submit.disabled=true;show("جاري تسجيل الدخول…");
 const tokenForRequest=captchaToken;
 captchaToken=null;
 try{
  const {error}=await client.auth.signInWithPassword({
   email:document.getElementById("email").value.trim(),
   password:document.getElementById("password").value,
   options:{captchaToken:tokenForRequest}
  });
  if(error)throw error;
  form.hidden=true;logout.hidden=false;
  await verifyAdmin();
 }catch(error){
  resetCaptcha("تعذر إكمال الفحص.\n"+(error?.message||"خطأ غير معروف.")+"\nأكمل فحص الحماية مجدداً قبل إعادة المحاولة.");
 }finally{
  if(!form.hidden)setSubmitEnabled();
 }
});
logout.addEventListener("click",async()=>{
 logout.disabled=true;
 try{await client.auth.signOut();form.hidden=false;logout.hidden=true;resetCaptcha("تم إنهاء جلسة المعاينة. أكمل فحص الحماية إذا أردت تسجيل الدخول مجدداً.");}
 catch(error){show("تعذر إنهاء الجلسة: "+(error?.message||""));}
 finally{logout.disabled=false;}
});
client.auth.getSession().then(({data,error})=>{if(!error&&data?.session){form.hidden=true;logout.hidden=false;verifyAdmin();}});
})();