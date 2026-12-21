(()=> {
"use strict";
const SUPABASE_URL="https://yabpmdzsiuyxxkcqakfs.supabase.co";
const SUPABASE_KEY="sb_publishable_lAcsTuoMnqyAv8jAz-SCVg_Jyc6T6Un";
const status=document.getElementById("status");
const form=document.getElementById("login");
const submit=document.getElementById("submit");
const logout=document.getElementById("logout");
const client=window.supabase?.createClient?.(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
function show(message){status.textContent=message;}
if(!client){show("تعذر تحميل مكتبة تسجيل الدخول. حدّث الصفحة وحاول مجدداً.");submit.disabled=true;return;}
async function verifyAdmin(){
 const {data:sessionData,error:sessionError}=await client.auth.getSession();
 if(sessionError||!sessionData.session){show("لا توجد جلسة دخول صالحة.");return;}
 const {data:userData,error:userError}=await client.auth.getUser();
 if(userError||!userData.user){show("تعذر تأكيد هوية الحساب.");return;}
 show("تم تأكيد تسجيل الدخول. جاري فحص صلاحية الإدارة للقراءة فقط…");
 const {data,error}=await client.functions.invoke("baran-purchase-controls",{body:{action:"snapshot"}});
 if(error||!data?.success){show("لم يتم إثبات صلاحية الإدارة.\n"+(data?.error||error?.message||"استجابة غير مكتملة."));return;}
 const count=Array.isArray(data.controls)?data.controls.length:0;
 show("نجح فحص جلسة الإدارة.\nتم التحقق من الحساب بواسطة خادم BARAN.\nمفاتيح التحكم المقروءة: "+count+"\nهذا الفحص للقراءة فقط؛ لم يتم تغيير أي مفتاح.");
 form.hidden=true;logout.hidden=false;
}
form.addEventListener("submit",async event=>{
 event.preventDefault();submit.disabled=true;show("جاري تسجيل الدخول…");
 try{
  const {error}=await client.auth.signInWithPassword({email:document.getElementById("email").value.trim(),password:document.getElementById("password").value});
  if(error)throw error;
  form.hidden=true;logout.hidden=false;
  await verifyAdmin();
 }catch(error){show("تعذر إكمال الفحص.\n"+(error?.message||"خطأ غير معروف."));}
 finally{submit.disabled=false;}
});
logout.addEventListener("click",async()=>{
 logout.disabled=true;
 try{await client.auth.signOut();form.hidden=false;logout.hidden=true;show("تم إنهاء جلسة المعاينة.");}
 catch(error){show("تعذر إنهاء الجلسة: "+(error?.message||""));}
 finally{logout.disabled=false;}
});
client.auth.getSession().then(({data,error})=>{if(!error&&data?.session){form.hidden=true;logout.hidden=false;verifyAdmin();}});
})();