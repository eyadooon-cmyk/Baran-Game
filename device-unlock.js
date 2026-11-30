/* BARAN GAME — device quick unlock (WebAuthn + local PIN)
 * This is a convenience lock for an already authenticated Supabase session.
 * It does not replace server-side Supabase authentication or protect against
 * a person who can modify this browser's local storage/devtools.
 */
(() => {
  "use strict";
  const VERSION = 1;
  const keyFor = id => "baran.deviceUnlock.v1." + id;
  const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const fromB64u = value => Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4-value.length%4)%4)), c=>c.charCodeAt(0));
  const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
  const read = () => {
    try { return currentUser?.id ? JSON.parse(localStorage.getItem(keyFor(currentUser.id)) || "{}") : {}; }
    catch (_) { return {}; }
  };
  const write = value => {
    if (!currentUser?.id) throw new Error("سجّل الدخول أولاً.");
    localStorage.setItem(keyFor(currentUser.id), JSON.stringify({...value,version:VERSION}));
  };
  const message = (id,text) => { const el=document.getElementById(id); if(el && el.textContent!==text)el.textContent=text; };
  const confirmPassword = async () => {
    if(!currentUser?.email) throw new Error("تعذر تحديد الحساب الحالي.");
    const host=document.getElementById("baranDeviceUnlockSettings");
    if(!host) throw new Error("تعذر فتح نافذة التأكيد.");
    let box=document.getElementById("baranDevicePasswordConfirm");
    if(!box){
      box=document.createElement("div");box.id="baranDevicePasswordConfirm";
      box.style.cssText="display:grid;gap:8px;margin-top:12px;padding:12px;border:1px solid var(--border-color,#777);border-radius:12px";
      box.innerHTML='<label for="baranDeviceConfirmPassword">أكد كلمة مرور حسابك للمتابعة</label><input id="baranDeviceConfirmPassword" type="password" autocomplete="current-password" placeholder="كلمة المرور"><div id="baranDeviceTurnstile" class="baran-turnstile-box" style="display:flex;justify-content:center;min-height:65px"></div><button id="baranDeviceConfirmButton" class="full" type="button">تأكيد كلمة المرور</button><button id="baranDeviceCancelConfirm" class="full secondary" type="button">إلغاء</button>';
      host.appendChild(box);
    }
    box.hidden=false;
    const field=box.querySelector("#baranDeviceConfirmPassword"), ok=box.querySelector("#baranDeviceConfirmButton"), cancel=box.querySelector("#baranDeviceCancelConfirm");
    await window.baranEnsureTurnstile("device","baranDeviceTurnstile");\n    field.value="";field.focus();
    return new Promise((resolve,reject)=>{
      const cleanup=()=>{ok.removeEventListener("click",submit);cancel.removeEventListener("click",abort);field.removeEventListener("keydown",key);ok.disabled=false;};
      const abort=()=>{cleanup();box.hidden=true;reject(new Error("تم إلغاء العملية."));};
      const key=e=>{if(e.key==="Enter"){e.preventDefault();submit();}};
      const submit=async()=>{
        const password=field.value;
        if(!password){message("baranDeviceUnlockStatus","أدخل كلمة المرور للمتابعة.");return;}
        ok.disabled=true;
        try{
          const email=currentUser.email;
          // Verify credentials with an isolated client so this check cannot replace
          // or disturb the user's active BARAN session.
          const verifier=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
            auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
          });
          const captchaToken=await window.baranTurnstileToken("device");\n          const {data,error}=await verifier.auth.signInWithPassword({email,password,options:{captchaToken}});
          if(error){
            const code=String(error.code||"").toLowerCase();
            const detail=String(error.message||"").toLowerCase();
            if(code==="invalid_credentials"||detail.includes("invalid login credentials")){
              throw new Error("رفضت خدمة تسجيل الدخول كلمة المرور لهذا البريد. تأكد أن الحساب يستخدم كلمة مرور وليس دخول Google فقط.");
            }
            throw new Error("تعذر التحقق حالياً بسبب مشكلة اتصال أو مصادقة. حاول بعد قليل.");
          }
          if(!data?.user?.id||data.user.id!==currentUser.id)throw new Error("بيانات الدخول تخص حساباً مختلفاً عن الحساب المفتوح حالياً.");
          cleanup();field.value="";box.hidden=true;resolve();
        }catch(e){message("baranDeviceUnlockStatus",e.message||"تعذر تأكيد كلمة المرور.");ok.disabled=false;}
      };
      ok.addEventListener("click",submit);cancel.addEventListener("click",abort);field.addEventListener("keydown",key);
    });
  };
  const registerBiometricNow = async button => {
    if(!currentUser?.id || !currentUser?.email){message("baranDeviceUnlockStatus","انتهت الجلسة. سجّل الدخول مجدداً.");return;}
    if(!window.PublicKeyCredential || !navigator.credentials?.create || !window.isSecureContext){message("baranDeviceUnlockStatus","يلزم متصفح يدعم بصمة الويب واتصال HTTPS.");return;}
    button.disabled=true;
    const user=currentUser, challenge=randomBytes(32);
    let userId;
    try{userId=Uint8Array.from(user.id.replace(/-/g,"").match(/.{2}/g).map(x=>parseInt(x,16)));}
    catch(_){message("baranDeviceUnlockStatus","تعذر تجهيز بيانات الحساب.");button.disabled=false;return;}
    // Start WebAuthn synchronously inside this second tap; do not await network work first.
    let pending;
    try{
      pending=navigator.credentials.create({publicKey:{
        challenge,rp:{name:"BARAN GAME",id:location.hostname},
        user:{id:userId,name:user.email,displayName:user.user_metadata?.full_name||user.email},
        pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],
        authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"discouraged",userVerification:"required"},
        timeout:60000,attestation:"none"
      }});
    }catch(e){message("baranDeviceUnlockStatus",e.message||"تعذر بدء نافذة البصمة.");button.disabled=false;return;}
    try{
      const cred=await pending;
      if(!cred?.response?.getPublicKey)throw new Error("لم يستطع المتصفح توفير مفتاح البصمة. حدّث Chrome وحاول مجدداً.");
      const client=JSON.parse(new TextDecoder().decode(cred.response.clientDataJSON));
      if(client.type!=="webauthn.create"||client.challenge!==b64u(challenge)||client.origin!==location.origin)throw new Error("تعذر التحقق من تسجيل بصمة هذا الجهاز.");
      const authData=new Uint8Array(cred.response.getAuthenticatorData());
      if(authData.length<37 || !(authData[32]&0x04))throw new Error("لم يتم تأكيد التحقق الحيوي من الجهاز.");
      if(currentUser?.id!==user.id)throw new Error("تغير الحساب أثناء العملية. سجّل الدخول مجدداً.");
      const old=read(),publicKey=cred.response.getPublicKey();
      write({...old,credential:{id:b64u(cred.rawId),publicKey:b64u(publicKey),algorithm:cred.response.getPublicKeyAlgorithm(),counter:new DataView(authData.buffer,authData.byteOffset).getUint32(33)}});
      const saved=read();
      if(saved.credential?.id!==b64u(cred.rawId))throw new Error("لم يتم حفظ إعداد البصمة على هذا الجهاز.");
      message("baranDeviceUnlockStatus","تم تفعيل بصمة الجهاز بنجاح.");
      setupPanel();
    }catch(e){message("baranDeviceUnlockStatus",e.message||"تعذر تفعيل البصمة.");}
    finally{button.disabled=false;}
  };
  const derivePin = async (pin,salt) => {
    const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveBits"]);
    const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,256);
    return b64u(bits);
  };
  const setupPanel = () => {
    const host=document.querySelector("#accountSecuritySettings .account-security-content");
    if(!host) return;
    if(document.getElementById("baranDeviceUnlockSettings")) return;
    const panel=document.createElement("div");
    panel.className="account-security-card";
    panel.id="baranDeviceUnlockSettings";
    panel.innerHTML='<h3>الدخول السريع على هذا الجهاز</h3><p class="small">فعّل رمز PIN أو بصمة الجهاز لفتح جلسة محفوظة على هذا الجهاز. تبقى كلمة المرور وتسجيل الدخول المعتاد متاحين دائماً.</p><label for="baranNewDevicePin">رمز PIN جديد (6 أرقام على الأقل)</label><input id="baranNewDevicePin" inputmode="numeric" autocomplete="new-password" maxlength="12" type="password" placeholder="••••••"><button id="baranSaveDevicePin" class="full" type="button">حفظ رمز PIN لهذا الجهاز</button><button id="baranRegisterBiometric" class="full secondary" type="button">تفعيل بصمة الإصبع / قفل الجهاز</button><button id="baranRemoveDeviceUnlock" class="full secondary" type="button">إزالة وسائل الدخول السريع من هذا الجهاز</button><div id="baranDeviceUnlockStatus" class="small account-feedback" role="status"></div>';
    host.appendChild(panel);
    document.getElementById("baranSaveDevicePin").addEventListener("click", async()=>{
      const pin=document.getElementById("baranNewDevicePin").value.trim();
      if(!/^\d{6,12}$/.test(pin)){message("baranDeviceUnlockStatus","اختر PIN من 6 إلى 12 رقماً.");return;}
      const button=document.getElementById("baranSaveDevicePin");button.disabled=true;
      try{
        await confirmPassword();
        const salt=randomBytes(16),hash=await derivePin(pin,salt);
        const old=read();write({...old,pin:{salt:b64u(salt),hash}});
        document.getElementById("baranNewDevicePin").value="";
        message("baranDeviceUnlockStatus","تم حفظ PIN لهذا الجهاز. يمكنك استخدامه عند فتح جلسة محفوظة.");
      }catch(e){message("baranDeviceUnlockStatus",e.message||"تعذر حفظ PIN.");}
      finally{button.disabled=false;}
    });
    document.getElementById("baranRegisterBiometric").addEventListener("click", async()=>{
      const button=document.getElementById("baranRegisterBiometric");button.disabled=true;
      try{
        if(!window.PublicKeyCredential || !navigator.credentials?.create)throw new Error("هذا المتصفح لا يدعم بصمة الويب. جرّب Chrome على جهاز يدعم قفل الشاشة.");
        if(!window.isSecureContext)throw new Error("يلزم فتح المتجر عبر HTTPS.");
        await confirmPassword();
        const status=document.getElementById("baranDeviceUnlockStatus");
        status.textContent="";
        const begin=document.createElement("button");begin.type="button";begin.className="full";begin.textContent="ابدأ تسجيل البصمة الآن";
        status.append("تم تأكيد كلمة المرور. اضغط الزر التالي لبدء نافذة البصمة مباشرةً: ",begin);
        begin.addEventListener("click",()=>registerBiometricNow(begin),{once:true});
      }catch(e){message("baranDeviceUnlockStatus",e.message||"تعذر بدء تفعيل البصمة.");}
      finally{button.disabled=false;}
    });
    document.getElementById("baranRemoveDeviceUnlock").addEventListener("click",()=>{
      if(!currentUser?.id)return;
      localStorage.removeItem(keyFor(currentUser.id));
      message("baranDeviceUnlockStatus","تمت إزالة إعدادات PIN والبصمة المحفوظة على هذا الجهاز فقط.");
      renderLock();
    });
    const cfg=read();
    message("baranDeviceUnlockStatus",[
      cfg.pin?"PIN مفعّل":"PIN غير مفعّل",
      cfg.credential?"بصمة الجهاز مفعّلة":"بصمة الجهاز غير مفعّلة"
    ].join(" · "));
  };
  const derToP1363 = der => {
    let i=2;if(der[1]&0x80)i=2+(der[1]&0x7f);
    if(der[i++]!==0x02)throw new Error("توقيع البصمة غير صالح.");
    const rl=der[i++],r=der.slice(i,i+rl);i+=rl;
    if(der[i++]!==0x02)throw new Error("توقيع البصمة غير صالح.");
    const sl=der[i++],s=der.slice(i,i+sl);
    const trim=x=>x[0]===0?x.slice(1):x;
    const out=new Uint8Array(64),rr=trim(r),ss=trim(s);
    if(rr.length>32||ss.length>32)throw new Error("توقيع البصمة غير صالح.");
    out.set(rr,32-rr.length);out.set(ss,64-ss.length);return out;
  };
  const verifyAssertion = async (assertion,cfg,challenge) => {
    const response=assertion.response;
    const clientBytes=new Uint8Array(response.clientDataJSON);
    const client=JSON.parse(new TextDecoder().decode(clientBytes));
    if(client.type!=="webauthn.get"||client.challenge!==b64u(challenge)||client.origin!==location.origin)throw new Error("فشل التحقق من تحدي البصمة.");
    const auth=new Uint8Array(response.authenticatorData);
    if(auth.length<37 || !(auth[32]&1) || !(auth[32]&4))throw new Error("لم يؤكد الجهاز حضورك وبصمتك.");
    const rpHash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(location.hostname)));
    if(rpHash.some((v,i)=>v!==auth[i]))throw new Error("البصمة غير مرتبطة بنطاق BARAN GAME.");
    const counter=new DataView(auth.buffer,auth.byteOffset).getUint32(33);
    if(cfg.credential.counter && counter && counter<=cfg.credential.counter)throw new Error("تم رفض بصمة مكررة أو غير صالحة.");
    const alg=cfg.credential.algorithm;
    let key,signature=new Uint8Array(response.signature),verifyAlgorithm;
    if(alg===-7){
      key=await crypto.subtle.importKey("spki",fromB64u(cfg.credential.publicKey),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
      verifyAlgorithm={name:"ECDSA",hash:"SHA-256"};signature=derToP1363(signature);
    }else if(alg===-257){
      key=await crypto.subtle.importKey("spki",fromB64u(cfg.credential.publicKey),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
      verifyAlgorithm={name:"RSASSA-PKCS1-v1_5"};
    }else throw new Error("خوارزمية بصمة غير مدعومة على هذا الجهاز.");
    const clientHash=new Uint8Array(await crypto.subtle.digest("SHA-256",clientBytes));
    const signed=new Uint8Array(auth.length+clientHash.length);signed.set(auth);signed.set(clientHash,auth.length);
    if(!await crypto.subtle.verify(verifyAlgorithm,key,signature,signed))throw new Error("لم يتم قبول بصمة الجهاز.");
    cfg.credential.counter=counter||cfg.credential.counter;write(cfg);
  };
  const unlockWithBiometric = async () => {
    const cfg=read();if(!cfg.credential)throw new Error("لم يتم تفعيل البصمة على هذا الجهاز.");
    const challenge=randomBytes(32);
    const assertion=await navigator.credentials.get({publicKey:{
      challenge,rpId:location.hostname,allowCredentials:[{type:"public-key",id:fromB64u(cfg.credential.id)}],
      userVerification:"required",timeout:60000
    }});
    await verifyAssertion(assertion,cfg,challenge);
    if(currentUser)showApp(currentUser);
  };
  const renderLock = () => {
    const screen=document.getElementById("lockScreen"),card=screen?.querySelector(".lock-card");
    if(!screen||!card||screen.classList.contains("hidden")||!currentUser)return;
    setupPanel();
    let tools=document.getElementById("baranDeviceUnlockActions");
    if(!tools){tools=document.createElement("div");tools.id="baranDeviceUnlockActions";tools.style.cssText="display:grid;gap:8px;margin-top:12px";card.insertBefore(tools,document.getElementById("lockMessage"));}
    tools.replaceChildren();
    const cfg=read();
    if(cfg.credential){
      const b=document.createElement("button");b.className="full";b.type="button";b.textContent="استخدام بصمة الإصبع / قفل الجهاز";
      b.addEventListener("click",async()=>{b.disabled=true;message("lockMessage","ضع إصبعك أو أكّد قفل الشاشة...");try{await unlockWithBiometric();}catch(e){message("lockMessage",e.message||"تعذر فتح المتجر بالبصمة.");}finally{b.disabled=false;}});tools.appendChild(b);
    }
    if(cfg.pin){
      const input=document.createElement("input");input.id="baranDevicePinEntry";input.type="password";input.inputMode="numeric";input.autocomplete="one-time-code";input.maxLength=12;input.placeholder="رمز PIN لهذا الجهاز";input.setAttribute("aria-label","رمز PIN لهذا الجهاز");
      const b=document.createElement("button");b.className="full secondary";b.type="button";b.textContent="فتح باستخدام PIN";
      b.addEventListener("click",async()=>{const pin=input.value.trim();if(!/^\d{6,12}$/.test(pin)){message("lockMessage","أدخل PIN صحيحاً من 6 إلى 12 رقماً.");return;}b.disabled=true;try{const hash=await derivePin(pin,fromB64u(cfg.pin.salt));if(hash!==cfg.pin.hash)throw new Error("رمز PIN غير صحيح.");showApp(currentUser);}catch(e){message("lockMessage",e.message||"تعذر فتح المتجر.");}finally{b.disabled=false;}});
      tools.append(input,b);
    }
  };
  const observer=new MutationObserver(renderLock);
  window.baranDeviceUnlockHasConfigured = userId => { try { const cfg=JSON.parse(localStorage.getItem("baran.deviceUnlock.v1."+userId)||"{}"); return !!(cfg.pin||cfg.credential); } catch (_) { return false; } };
  const start=()=>{
    setupPanel();
    const screen=document.getElementById("lockScreen");
    if(screen)observer.observe(screen,{attributes:true,attributeFilter:["class"]});
    renderLock();
    const settings=document.getElementById("accountSecuritySettings");
    if(settings)new MutationObserver(setupPanel).observe(settings,{childList:true,subtree:true});
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();