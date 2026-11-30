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
    await window.baranEnsureTurnstile("device","baranDeviceTurnstile");
    field.value="";field.focus();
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
          const captchaToken=await window.baranTurnstileToken("device");
          const {data,error}=await verifier.auth.signInWithPassword({email,password,options:{captchaToken}});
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
  const injectLockStyles = () => {
    if(document.getElementById("baranNativeLockStyles")) return;
    const style=document.createElement("style");style.id="baranNativeLockStyles";
    style.textContent=`
      #lockScreen:not(.hidden){position:fixed!important;inset:0!important;z-index:99999!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:22px 16px!important;overflow:auto!important;background:radial-gradient(ellipse at 50% 12%,#563276 0%,#21132f 35%,#09070e 78%)!important}
      #lockScreen .lock-card{width:min(100%,430px)!important;margin:auto!important;padding:30px 24px 22px!important;border:1px solid #8e65aa!important;border-radius:28px!important;background:linear-gradient(155deg,rgba(37,25,49,.97),rgba(15,12,22,.99))!important;box-shadow:0 28px 90px #000b,inset 0 1px #ffffff18!important;color:#fff!important;text-align:center!important;backdrop-filter:blur(18px)}
      #baranNativeLockPanel{display:grid;gap:15px;direction:rtl}
      .baran-lock-brand{display:flex;justify-content:center;align-items:center;gap:9px;color:#f5eaff;font-size:15px;font-weight:1000;letter-spacing:1.2px}
      .baran-lock-brand b{color:#c58cf0}
      .baran-lock-emblem{display:grid;place-items:center;width:78px;height:78px;margin:10px auto 2px;border:1px solid #bd8be8;border-radius:25px;background:radial-gradient(circle at 30% 20%,#c18ae955,#75429d33 65%,#21142e);box-shadow:0 0 0 8px #a76ad015,0 12px 35px #0007;color:#e6c8ff;font-size:35px;font-weight:1000}
      .baran-lock-heading{margin:2px 0 0;color:#fff;font-size:25px;font-weight:1000;line-height:1.35}
      .baran-lock-subtitle{margin:0;color:#c7b5d5;font-size:13px;line-height:1.9}
      .baran-lock-account{display:inline-flex;justify-self:center;align-items:center;gap:8px;max-width:100%;padding:7px 12px;border:1px solid #80609577;border-radius:999px;background:#ffffff08;color:#ddc8ed;font-size:11px;direction:ltr}
      .baran-lock-account i{width:7px;height:7px;border-radius:50%;background:#a78bfa;box-shadow:0 0 9px #a78bfa}
      .baran-lock-primary{display:grid;place-items:center;gap:8px;min-height:112px;padding:17px!important;border:1px solid #c99be8!important;border-radius:19px!important;background:linear-gradient(120deg,#a96bd0,#7541a2)!important;color:#fff!important;box-shadow:0 12px 28px #0005,inset 0 1px #ffffff55!important;font-weight:1000!important}
      .baran-lock-primary .baran-lock-fingerprint{font-size:35px;line-height:1}
      .baran-lock-primary small{color:#f3e7fb;font-size:11px;font-weight:600}
      .baran-lock-pin{display:grid;gap:9px;padding:14px;border:1px solid #674b7a;border-radius:17px;background:#ffffff06;text-align:right}
      .baran-lock-pin label{color:#e8d8f3;font-size:12px;font-weight:800}
      .baran-lock-pin input{width:100%;height:48px!important;border:1px solid #76578d!important;border-radius:12px!important;background:#100b17!important;color:#fff!important;text-align:center!important;letter-spacing:7px;font-size:20px!important}
      .baran-lock-pin button,.baran-lock-secondary{min-height:45px!important;border:1px solid #795b90!important;border-radius:12px!important;background:#2b1d38!important;color:#f4e8fb!important;font-weight:800!important}
      .baran-lock-links{display:flex;justify-content:center;flex-wrap:wrap;gap:10px}
      .baran-lock-link{padding:7px 9px!important;border:0!important;background:transparent!important;color:#d0a8ee!important;font-size:12px!important;text-decoration:underline;text-underline-offset:4px}
      .baran-lock-status{min-height:20px;margin:0;color:#f2d6ff;font-size:12px;line-height:1.7}
      .baran-lock-fallback{display:grid;gap:9px;padding:14px;border:1px solid #604873;border-radius:16px;background:#09070e66;text-align:right}
      .baran-lock-fallback input{width:100%;min-height:46px;padding:10px 12px;border:1px solid #76578d;border-radius:11px;background:#100b17;color:#fff}
      .baran-lock-fallback button{min-height:45px;border-radius:11px}
      .baran-lock-logout{justify-self:center;border:0!important;background:transparent!important;color:#a99aaf!important;font-size:12px!important}
      @media(max-width:380px){#lockScreen .lock-card{padding:24px 17px 18px!important;border-radius:22px!important}.baran-lock-heading{font-size:22px}.baran-lock-emblem{width:68px;height:68px}}
      @media(prefers-reduced-motion:no-preference){.baran-lock-primary{transition:transform .18s ease,filter .18s ease}.baran-lock-primary:active{transform:scale(.985);filter:brightness(1.08)}}
    `;
    document.head.appendChild(style);
  };
  const maskAccount = value => {
    const email=String(value||"");
    const at=email.indexOf("@");
    if(at<2)return email;
    return email.slice(0,1)+"•••"+email.slice(at);
  };
  const renderLock = () => {
    const screen=document.getElementById("lockScreen"),card=screen?.querySelector(".lock-card");
    if(!screen||!card||screen.classList.contains("hidden")||!currentUser)return;
    setupPanel();injectLockStyles();
    let panel=document.getElementById("baranNativeLockPanel");
    if(!panel){
      panel=document.createElement("div");panel.id="baranNativeLockPanel";
      panel.innerHTML='<div class="baran-lock-brand"><span>𝗕𝗔𝗥𝗔𝗡</span><b>𝗚𝗔𝗠𝗘</b></div><div class="baran-lock-emblem" aria-hidden="true">B</div><h2 class="baran-lock-heading">أهلاً بعودتك</h2><p class="baran-lock-subtitle">افتح متجرك بأمان وسرعة</p><div class="baran-lock-account"><i></i><span id="baranLockAccountLabel"></span></div><div id="baranLockPrimaryActions"></div><button id="baranLockAlternativesToggle" class="baran-lock-link" type="button">طريقة أخرى؟ استخدم PIN أو كلمة المرور</button><div id="baranLockAlternatives" hidden><div id="baranLockPinArea"></div><div class="baran-lock-links"><button id="baranLockPasswordToggle" class="baran-lock-link" type="button">الدخول بكلمة المرور</button></div><div id="baranLockPasswordArea" class="baran-lock-fallback" hidden><label for="lockPassword">كلمة مرور الحساب</label></div></div><p id="baranLockStatus" class="baran-lock-status" role="status" aria-live="polite"></p><button id="baranLockSignOut" class="baran-lock-logout" type="button">تسجيل الخروج</button>';
      card.prepend(panel);
      const oldLogo=card.querySelector(":scope > .logo"),oldTitle=card.querySelector(":scope > #lockTitle"),oldDescription=card.querySelector(":scope > #lockDescription");
      if(oldLogo)oldLogo.hidden=true;if(oldTitle)oldTitle.hidden=true;if(oldDescription)oldDescription.hidden=true;
      const password=document.getElementById("lockPassword"),submit=document.getElementById("lockButton"),messageEl=document.getElementById("lockMessage");
      const passwordArea=panel.querySelector("#baranLockPasswordArea");
      if(password)passwordArea.appendChild(password);
      if(submit)passwordArea.appendChild(submit);
      if(messageEl)panel.querySelector("#baranLockStatus").appendChild(messageEl);
      const legacyLogout=Array.from(card.querySelectorAll("button")).find(x=>(x.getAttribute("onclick")||"").includes("signOut"));
      if(legacyLogout)legacyLogout.hidden=true;
      panel.querySelector("#baranLockAlternativesToggle").addEventListener("click",()=>{
        const alternatives=panel.querySelector("#baranLockAlternatives");
        alternatives.hidden=!alternatives.hidden;
        panel.querySelector("#baranLockAlternativesToggle").textContent=alternatives.hidden?"طريقة أخرى؟ استخدم PIN أو كلمة المرور":"إخفاء طرق الدخول الأخرى";
      });
      panel.querySelector("#baranLockPasswordToggle").addEventListener("click",()=>{
        passwordArea.hidden=!passwordArea.hidden;
        panel.querySelector("#baranLockPasswordToggle").textContent=passwordArea.hidden?"الدخول بكلمة المرور":"إخفاء كلمة المرور";
        if(!passwordArea.hidden)password?.focus();
      });
      panel.querySelector("#baranLockSignOut").addEventListener("click",()=>{if(typeof window.signOut==="function")window.signOut();});
    }
    const cfg=read(),primary=panel.querySelector("#baranLockPrimaryActions"),pinArea=panel.querySelector("#baranLockPinArea");
    panel.querySelector("#baranLockAccountLabel").textContent=maskAccount(currentUser.email);
    primary.replaceChildren();pinArea.replaceChildren();
    const status=panel.querySelector("#baranLockStatus");
    const oldMessage=document.getElementById("lockMessage");
    if(oldMessage && oldMessage.parentElement!==status)status.appendChild(oldMessage);
    const passwordArea=panel.querySelector("#baranLockPasswordArea");
    const alternatives=panel.querySelector("#baranLockAlternatives");
    const alternativesToggle=panel.querySelector("#baranLockAlternativesToggle");
    alternatives.hidden=!!(cfg.credential||cfg.pin);
    alternativesToggle.hidden=!!(!cfg.credential&&!cfg.pin);
    if(!cfg.credential&&!cfg.pin)passwordArea.hidden=false;
    if(cfg.credential){
      const biometric=document.createElement("button");biometric.type="button";biometric.className="baran-lock-primary";
      biometric.innerHTML='<span class="baran-lock-fingerprint" aria-hidden="true">◎</span><span>فتح بالبصمة</span><small>استخدم بصمة الإصبع أو قفل الجهاز</small>';
      biometric.addEventListener("click",async()=>{biometric.disabled=true;message("lockMessage","ضع إصبعك على المستشعر أو أكّد قفل الشاشة...");try{await unlockWithBiometric();}catch(e){message("lockMessage",e.message||"تعذر فتح المتجر بالبصمة.");}finally{biometric.disabled=false;}});
      primary.appendChild(biometric);
    }
    if(cfg.pin){
      const wrap=document.createElement("div");wrap.className="baran-lock-pin";
      wrap.innerHTML='<label for="baranDevicePinEntry">رمز PIN الخاص بهذا الجهاز</label><input id="baranDevicePinEntry" type="password" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="••••••" aria-label="رمز PIN الخاص بهذا الجهاز"><button id="baranDevicePinSubmit" type="button">فتح باستخدام PIN</button>';
      const input=wrap.querySelector("input"),button=wrap.querySelector("button");
      const unlock=async()=>{const pin=input.value.trim();if(!/^\d{6,12}$/.test(pin)){message("lockMessage","أدخل PIN من 6 إلى 12 رقماً.");return;}button.disabled=true;try{const hash=await derivePin(pin,fromB64u(cfg.pin.salt));if(hash!==cfg.pin.hash)throw new Error("رمز PIN غير صحيح.");showApp(currentUser);}catch(e){message("lockMessage",e.message||"تعذر فتح المتجر.");}finally{button.disabled=false;}};
      button.addEventListener("click",unlock);input.addEventListener("keydown",e=>{if(e.key==="Enter")unlock();});
      pinArea.appendChild(wrap);
    }
    panel.querySelector("#baranLockPasswordToggle").hidden=!!(!cfg.credential&&!cfg.pin);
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