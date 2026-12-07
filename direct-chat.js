(function(){
"use strict";
const $=id=>document.getElementById(id);
const endpoint="https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-direct-chat";
let adminMode=false, currentConversation=null, currentCustomer=null, customers=[], conversations=[], poll=null, view="list", deferCustomerThreadLoad=false, customerLoadSeq=0, emojiPanelOpen=false, presenceTimer=null, replyTarget=null, messageSearchOpen=false;
const PRESENCE_SESSION_ID=globalThis.crypto?.randomUUID?.()||"00000000-0000-4000-8000-"+Math.random().toString(16).slice(2).padEnd(12,"0").slice(0,12);
const RAHAF_MEMBER_CODE="BG-000004";
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
function customerTitle(customer){const name=String(customer?.full_name||customer?.display_name||customer?.name||"").trim();return name&&name!==String(customer?.member_code||"").trim()?name:"محادثة مباشرة";}
function setCustomerChatTitle(customer){const title=$("bcpTitle");if(!title)return;title.textContent=customerTitle(customer);if(customer?.member_code===RAHAF_MEMBER_CODE)title.append(el("span","bcp-vip-badge","✦ VIP"));}
async function api(method="GET",params={},body){
 const {data:{session},error}=await sb.auth.getSession();if(error||!session)throw new Error("انتهت الجلسة، سجّل الدخول مجدداً.");
 const u=new URL(endpoint);Object.entries(params).forEach(([k,v])=>v&&u.searchParams.set(k,v));
 const r=await fetch(u,{method,headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_KEY,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"تعذر تنفيذ الطلب.");return d;
}
function styles(){if($("baranChatPageStyles"))return;const s=el("style");s.id="baranChatPageStyles";s.textContent=`
#baranChatApp{position:fixed;inset:0;z-index:100500;width:100vw;height:100vh;height:100dvh;min-height:0;overflow:hidden;background:#100c15;color:#f6effb;display:none;direction:rtl;font-family:inherit}
html:has(body.baran-chat-page-open),body.baran-chat-page-open{width:100%!important;height:100%!important;min-height:100%!important;margin:0!important;overflow:hidden!important;overscroll-behavior:none!important}
body.baran-chat-page-open> :not(#baranChatApp){display:none!important}
body.baran-chat-page-open>#baranChatApp{display:flex!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;min-height:100dvh!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;z-index:2147483000!important;overflow:hidden!important;}
#baranChatApp.customer-page .bcp-layout{display:flex;max-width:none;width:100%;height:100%;min-height:0;padding:clamp(8px,1.8vw,22px);gap:0}
#baranChatApp.customer-page .bcp-sidebar{display:none!important}
#baranChatApp.customer-page .bcp-main{display:flex!important;flex:1 1 auto;width:100%;max-width:none;min-width:0;height:100%;border-radius:0;border:0;background:#120e17}
#baranChatApp.customer-page .bcp-chat-head{padding:16px 22px;min-height:82px}
#baranChatApp.customer-page .bcp-thread{padding:clamp(16px,3vw,34px);gap:14px}
#baranChatApp.customer-page .bcp-bubble{max-width:min(78%,760px);padding:13px 16px;font-size:14px}
#baranChatApp.customer-page .bcp-compose{padding:16px 22px calc(14px + env(safe-area-inset-bottom,0px))}
#baranChatApp.customer-page .bcp-compose textarea{min-height:52px;max-height:160px}
#baranChatApp.customer-page .bcp-send,#baranChatApp.customer-page .bcp-emoji-toggle{height:52px}
#baranChatApp.customer-page .bcp-status{padding:8px 22px}
#baranChatApp.customer-page .bcp-chat-title{font-size:16px}
#baranChatApp.customer-page .bcp-chat-hint{font-size:12px}
#baranChatApp.customer-page .bcp-back{display:none!important}
@media(max-width:680px){
 #baranChatApp.customer-page .bcp-layout{display:flex;padding:0}
 #baranChatApp.customer-page .bcp-main{border-radius:0}
 #baranChatApp.customer-page .bcp-chat-head{min-height:72px;padding:10px 14px}
 #baranChatApp.customer-page .bcp-thread{padding:12px 10px 18px}
 #baranChatApp.customer-page .bcp-bubble{max-width:88%;font-size:14px}
 #baranChatApp.customer-page .bcp-compose{padding:10px 10px calc(10px + env(safe-area-inset-bottom,0px))}
 #baranChatApp.customer-page .bcp-status{padding:6px 12px}
}
#baranChatApp.open{display:flex;flex-direction:column}
#baranChatApp *{box-sizing:border-box}
.bcp-top{height:64px;flex:0 0 64px;display:flex;align-items:center;gap:12px;padding:0 18px;background:#1b1422;border-bottom:1px solid #493456}
.bcp-brand{font-weight:900;letter-spacing:.5px;color:#e8d1f7}.bcp-subtitle{font-size:11px;color:#bca9c9;margin-right:auto}
.bcp-close,.bcp-back{border:1px solid #60476e;background:#2a1d34;color:#f4e9fa;border-radius:10px;padding:9px 12px;cursor:pointer}
.bcp-layout{display:grid;grid-template-columns:minmax(280px,350px) minmax(0,1fr);flex:1;min-height:0;max-width:1250px;width:100%;margin:0 auto;padding:14px;gap:12px}
.bcp-sidebar,.bcp-main{min-height:0;border:1px solid #493456;border-radius:16px;background:#191320;overflow:hidden}
.bcp-sidebar{display:flex;flex-direction:column}.bcp-side-head{padding:16px;border-bottom:1px solid #3b2b45}
.bcp-side-head h3{margin:0 0 10px;font-size:17px}.bcp-search{width:100%;border:1px solid #574265!important;background:#100c15!important;color:#fff!important;border-radius:11px!important;padding:11px!important}
.bcp-list{overflow:auto;flex:1}.bcp-person{display:flex;width:100%;align-items:center;gap:11px;padding:13px 14px;text-align:right;background:transparent;border:0;border-bottom:1px solid #30243a;color:#f6effb;cursor:pointer}
.bcp-person.active,.bcp-person:hover{background:#30213b}.bcp-avatar{width:43px;height:43px;flex:0 0 43px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,#8656a5,#39234b);font-weight:900;font-size:17px}
.bcp-person-info{min-width:0;flex:1}.bcp-person-name{font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bcp-person-last{font-size:11px;color:#bdaec8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:4px}.bcp-empty{padding:22px;text-align:center;color:#bbaac6;font-size:13px}
.bcp-main{display:flex;flex-direction:column;position:relative}.bcp-chat-head{display:flex;align-items:center;gap:11px;padding:13px 16px;border-bottom:1px solid #3b2b45;background:#201729;min-height:72px}
.bcp-chat-title{font-weight:900}.bcp-chat-hint{font-size:11px;color:#bbaac6;margin-top:3px}.bcp-back{display:none}
.bcp-thread{flex:1;min-height:0;overflow:auto;padding:18px;display:flex;flex-direction:column;gap:10px;background-color:#120e17;background-image:radial-gradient(#74548813 1px,transparent 1px);background-size:18px 18px}
.bcp-bubble{max-width:min(78%,560px);padding:10px 13px;border-radius:15px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;font-size:13px;box-shadow:0 3px 10px #0003}
.bcp-bubble.mine{align-self:flex-start;background:#54366a;border:1px solid #79538e;color:white;border-top-left-radius:4px}
.bcp-bubble.theirs{align-self:flex-end;background:#29212f;border:1px solid #4a3b54;color:#f4eefa;border-top-right-radius:4px}
.bcp-meta{display:block;font-size:10px;opacity:.65;margin-top:5px}
.bcp-admin-author{display:table;margin:0 0 7px;padding:4px 9px;border:1px solid #d2a85d;border-radius:999px;background:linear-gradient(110deg,#56366d,#30203d);color:#f5d99a;font-size:11px;font-weight:900;letter-spacing:.15px;box-shadow:0 2px 10px #0003}
.bcp-bubble:has(.bcp-admin-author){border-color:#9b78b1;box-shadow:0 4px 15px #0004,0 0 0 1px #c99b5b22}
.bcp-compose{display:flex;align-items:flex-end;gap:8px;padding:12px;border-top:1px solid #3b2b45;background:#201729;position:relative}
.bcp-emoji-toggle{height:45px;min-width:44px;border:1px solid #624b70;border-radius:12px;background:#2c2036;color:#f5eafa;font-size:21px;cursor:pointer}
.bcp-emoji-panel{position:absolute;bottom:calc(100% + 8px);right:12px;z-index:8;display:grid;grid-template-columns:repeat(8,38px);gap:4px;padding:10px;border:1px solid #705483;border-radius:15px;background:#21172a;box-shadow:0 12px 35px #0009;max-width:calc(100vw - 32px)}
.bcp-emoji-panel[hidden]{display:none}
.bcp-emoji{width:38px;height:38px;border:0;border-radius:9px;background:transparent;color:#fff;font-size:23px;cursor:pointer}
.bcp-emoji:hover{background:#4a3458}
.bcp-date{align-self:center;margin:8px 0;padding:5px 12px;border:1px solid #493456;border-radius:999px;background:#21172a;color:#cdbbd8;font-size:10px}
.bcp-bubble .bcp-meta{display:flex;gap:5px;align-items:center;justify-content:flex-end}
.bcp-read{color:#b9e7f5;font-weight:900}
.bcp-compose textarea{resize:none;max-height:132px;min-height:45px;overflow-y:auto}
@media(max-width:680px){.bcp-emoji-panel{grid-template-columns:repeat(7,36px);right:8px}.bcp-emoji{width:36px;height:36px}}
.bcp-compose textarea{flex:1;min-width:0;max-height:110px;min-height:45px;resize:vertical;border:1px solid #5c456b!important;background:#100c15!important;color:#fff!important;border-radius:13px!important;padding:11px!important;margin:0!important}
#baranChatApp .bcp-compose{position:relative;z-index:3;padding-bottom:calc(9px + env(safe-area-inset-bottom,0px))}
#baranChatApp .bcp-compose textarea{display:block;width:100%;font-size:16px;line-height:1.45;pointer-events:auto;touch-action:pan-y;user-select:text;-webkit-user-select:text;-webkit-appearance:none}
#baranChatApp .bcp-compose textarea:disabled{opacity:.72;cursor:not-allowed}
.bcp-send{border:0;border-radius:12px;background:linear-gradient(130deg,#9059b1,#57326e);color:#fff;font-weight:800;padding:0 19px;height:45px;cursor:pointer}.bcp-send:disabled{opacity:.5}
.bcp-welcome{margin:auto;text-align:center;padding:30px;color:#c4b3ce}.bcp-welcome b{display:block;color:#ead8f4;font-size:19px;margin-bottom:8px}
.bcp-status{font-size:11px;color:#c4b3ce;padding:5px 15px;background:#191320}
.bcp-open{width:100%;margin-top:10px;padding:10px 13px;border-radius:11px;border:1px solid #8b62a2;background:linear-gradient(110deg,#694080,#382449);color:#fff;font-weight:800;cursor:pointer}.bcp-support-launch{width:100%;margin:12px 0;padding:13px;border-radius:13px;border:1px solid #8b62a2;background:linear-gradient(110deg,#57376b,#30203d);color:#fff;font-weight:800;cursor:pointer}
@media(max-width:680px){
 .bcp-top{height:56px;flex-basis:56px;padding:0 10px}.bcp-subtitle{display:none}
 .bcp-layout{display:block;padding:8px;min-height:0}
 .bcp-sidebar,.bcp-main{height:100%;border-radius:13px}
 #baranChatApp:not(.mobile-thread) .bcp-main{display:none}
 #baranChatApp.mobile-thread .bcp-sidebar{display:none}
 #baranChatApp.mobile-thread .bcp-main{display:flex}
 .bcp-back{display:inline-block}.bcp-chat-head{min-height:64px;padding:10px}
 .bcp-thread{padding:12px}.bcp-bubble{max-width:88%}.bcp-compose{padding:9px}.bcp-send{padding:0 14px}
}

/* Customer conversation: true edge-to-edge app layout */
#baranChatApp.customer-page{position:fixed!important;inset:0!important;width:100%!important;height:100vh!important;height:100dvh!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:#0d0912!important}
#baranChatApp.customer-page .bcp-top{height:72px;min-height:72px;flex:0 0 72px;padding:0 clamp(16px,3vw,36px);background:linear-gradient(105deg,#24142f 0%,#17101f 55%,#21132c 100%);border-bottom:1px solid #68477b}
#baranChatApp.customer-page .bcp-brand{font-size:17px;letter-spacing:.2px}
#baranChatApp.customer-page .bcp-subtitle{display:block;font-size:12px;color:#d2b9e1;margin-right:14px}
#baranChatApp.customer-page .bcp-layout{display:flex!important;flex:1 1 0!important;min-height:0!important;height:auto!important;max-height:none!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;gap:0!important}
#baranChatApp.customer-page .bcp-main{display:flex!important;position:relative!important;flex:1 1 0!important;min-width:0!important;min-height:0!important;width:100%!important;height:auto!important;max-width:none!important;margin:0!important;border:0!important;border-radius:0!important;overflow:hidden!important;background:#120d18!important}
#baranChatApp.customer-page .bcp-chat-head{flex:0 0 auto;min-height:88px;padding:16px clamp(16px,4vw,48px);background:linear-gradient(100deg,#21162b,#18111f);border-bottom:1px solid #4a3558}
#baranChatApp.customer-page .bcp-avatar{width:52px;height:52px;flex-basis:52px;border:1px solid #c39bd6;box-shadow:0 0 0 4px #a16abb1c;font-size:20px}
#baranChatApp.customer-page .bcp-chat-title{font-size:18px;font-weight:900;line-height:1.4}
#baranChatApp.customer-page .bcp-chat-hint{font-size:12px;color:#c6b2d2;margin-top:5px}
#baranChatApp.customer-page .bcp-thread{flex:1 1 0!important;min-height:0!important;overflow-y:auto!important;padding:clamp(18px,4vw,48px)!important;gap:18px!important;background-color:#100b15;background-image:radial-gradient(#a77ac018 1px,transparent 1px);background-size:22px 22px}
#baranChatApp.customer-page .bcp-welcome{max-width:520px;margin:28px auto;padding:24px 28px;border:1px solid #594267;border-radius:20px;background:linear-gradient(145deg,#25182f,#19111f);box-shadow:0 12px 38px #0005}
#baranChatApp.customer-page .bcp-welcome b{font-size:20px;color:#f4e8fb}
#baranChatApp.customer-page .bcp-welcome span{display:block;color:#c8b5d3;line-height:1.8}
#baranChatApp.customer-page .bcp-bubble{max-width:min(76%,720px)!important;padding:14px 18px!important;border-radius:18px!important;font-size:15px!important;line-height:1.8!important;box-shadow:0 5px 18px #0004!important}
#baranChatApp.customer-page .bcp-bubble.mine{background:linear-gradient(135deg,#70458a,#503165)!important;border:1px solid #a77ac0!important;border-bottom-left-radius:5px!important}
#baranChatApp.customer-page .bcp-bubble.theirs{background:#251d2c!important;border:1px solid #51405c!important;border-bottom-right-radius:5px!important}
#baranChatApp.customer-page .bcp-meta{font-size:11px!important;color:#e0d1e8}
#baranChatApp.customer-page .bcp-status{flex:0 0 auto;padding:8px clamp(16px,4vw,48px);background:#17101e;color:#cdb9d8;border-top:1px solid #382941}
#baranChatApp.customer-page .bcp-compose{flex:0 0 auto;align-items:flex-end;gap:10px;padding:16px clamp(14px,3vw,36px) calc(16px + env(safe-area-inset-bottom,0px))!important;background:#1c1423;border-top:1px solid #50375f;box-shadow:0 -8px 28px #0003}
#baranChatApp.customer-page .bcp-compose textarea{min-height:54px!important;max-height:150px!important;padding:15px 17px!important;border-radius:16px!important;border-color:#745589!important;background:#100b15!important;font-size:16px!important}
#baranChatApp.customer-page .bcp-send,#baranChatApp.customer-page .bcp-emoji-toggle{height:54px!important;min-width:54px;border-radius:15px!important}
#baranChatApp.customer-page .bcp-send{min-width:94px;font-size:14px}
#baranChatApp.customer-page .bcp-close{padding:11px 16px;border-radius:13px;border-color:#806092;background:#382447;font-weight:800}
#baranChatApp.customer-page .bcp-back{display:none!important}
@media(max-width:680px){
 #baranChatApp.customer-page .bcp-top{height:62px;min-height:62px;flex-basis:62px;padding:0 12px;gap:8px}
 #baranChatApp.customer-page .bcp-brand{font-size:14px}
 #baranChatApp.customer-page .bcp-subtitle{display:none}
 #baranChatApp.customer-page .bcp-close{padding:9px 11px;font-size:12px;white-space:nowrap}
 #baranChatApp.customer-page .bcp-layout{display:flex!important;padding:0!important;height:auto!important}
 #baranChatApp.customer-page .bcp-main{display:flex!important;height:auto!important;border-radius:0!important}
 #baranChatApp.customer-page .bcp-chat-head{min-height:76px;padding:10px 14px;gap:12px}
 #baranChatApp.customer-page .bcp-avatar{width:46px;height:46px;flex-basis:46px}
 #baranChatApp.customer-page .bcp-chat-title{font-size:16px}
 #baranChatApp.customer-page .bcp-thread{padding:16px 12px 22px!important;gap:14px!important}
 #baranChatApp.customer-page .bcp-bubble{max-width:88%!important;padding:12px 14px!important;font-size:14px!important}
 #baranChatApp.customer-page .bcp-compose{gap:7px;padding:10px 9px calc(10px + env(safe-area-inset-bottom,0px))!important}
 #baranChatApp.customer-page .bcp-compose textarea{min-height:48px!important;padding:12px!important}
 #baranChatApp.customer-page .bcp-send,#baranChatApp.customer-page .bcp-emoji-toggle{height:48px!important;min-width:46px}
 #baranChatApp.customer-page .bcp-send{min-width:68px;padding:0 10px;font-size:12px}
 #baranChatApp.customer-page .bcp-status{padding:6px 12px;font-size:10px}
}

/* Natural chat tools: reply, search, copy and jump-to-latest */
.bcp-head-actions{display:flex;align-items:center;gap:7px;margin-right:auto}
.bcp-tool-btn{border:1px solid #624b70;background:#2c2036;color:#f5eafa;border-radius:11px;min-width:40px;height:40px;padding:0 10px;cursor:pointer;font-size:15px}
.bcp-searchbar{display:none;padding:10px 16px;background:#1a1221;border-bottom:1px solid #493456}
.bcp-searchbar.open{display:flex;gap:8px;align-items:center}
.bcp-searchbar input{width:100%;min-width:0;border:1px solid #624b70!important;background:#100c15!important;color:#fff!important;border-radius:10px!important;padding:10px!important}
.bcp-search-count{font-size:11px;color:#cdb9d8;white-space:nowrap}
.bcp-reply-preview{display:none;align-items:center;gap:10px;padding:9px 12px;border:1px solid #745589;border-radius:12px;background:#2b1d36;color:#f2e7f8;min-width:0}
.bcp-reply-preview.open{display:flex}
.bcp-reply-copy{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:#d9c8e4}
.bcp-reply-cancel{border:0;background:transparent;color:#f0d7ff;font-size:20px;cursor:pointer}
.bcp-reply-quote{margin-bottom:8px;padding:7px 10px;border-right:3px solid #d2a85d;border-radius:7px;background:#ffffff12;color:#e4c9f3;font-size:12px}
.bcp-bubble-tools{display:flex;align-items:center;gap:14px;justify-content:flex-end;margin-top:5px;padding:0 2px;opacity:.78}
.bcp-bubble-tool{appearance:none;border:0!important;background:transparent!important;box-shadow:none!important;color:#d9b8eb!important;border-radius:0!important;padding:2px 0!important;min-width:0!important;height:auto!important;font:inherit;font-size:11px!important;font-weight:700;line-height:1.4;cursor:pointer;text-decoration:none!important;transition:color .15s ease,opacity .15s ease;}
.bcp-bubble-tool:hover,.bcp-bubble-tool:focus-visible{color:#fff!important;opacity:1;outline:none;text-decoration:underline!important;text-underline-offset:3px;}
.bcp-bubble-tool:active{opacity:.65;transform:scale(.98)}
.bcp-bubble.search-match{outline:2px solid #d6ae65;outline-offset:3px}
.bcp-jump-latest{position:absolute;z-index:4;bottom:104px;left:22px;border:1px solid #8965a0;border-radius:999px;background:#392447;color:#fff;padding:9px 13px;box-shadow:0 5px 18px #0007;cursor:pointer;display:none}
.bcp-jump-latest.show{display:block}
#baranChatApp.customer-page .bcp-searchbar{padding:10px clamp(16px,4vw,48px)}
#baranChatApp.customer-page .bcp-reply-preview{margin:0 14px}
@media(max-width:680px){.bcp-head-actions{gap:4px}.bcp-tool-btn{min-width:36px;height:36px;padding:0 8px}.bcp-bubble-tools{opacity:1}.bcp-jump-latest{bottom:94px;left:12px}}
/* Mobile composer: give the message field its own full-width row */
@media(max-width:680px){
 #baranChatApp .bcp-compose{display:grid!important;grid-template-columns:auto auto minmax(0,1fr);align-items:center;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px))!important}
 #baranChatApp .bcp-compose textarea{grid-column:1/-1!important;width:100%!important;min-width:0!important;min-height:58px!important;max-height:144px!important;padding:13px 14px!important;line-height:1.55!important;resize:none!important}
 #baranChatApp .bcp-compose .bcp-emoji-toggle{grid-column:1;grid-row:2;width:46px;min-width:46px;height:44px!important}
 #baranChatApp .bcp-compose .bcp-send{grid-column:2;grid-row:2;min-width:76px;height:44px!important;padding:0 14px!important;font-size:13px}
 #baranChatApp .bcp-reply-preview{margin:0 12px 8px;min-height:40px}
}


/* Conversational message styling: sender names are plain labels, not boxed badges */
.bcp-admin-author,.bcp-bubble:has(.bcp-admin-author){display:none!important}
.bcp-sender-name{display:block;margin:0 0 5px;font-size:11px;font-weight:800;letter-spacing:0;color:#e4c4f4;opacity:.92}
.bcp-vip-badge{display:inline-flex;align-items:center;gap:4px;margin-right:8px;padding:3px 8px;border:1px solid #d6b36b;border-radius:999px;background:linear-gradient(120deg,#5a3a70,#34203f);color:#f7d98f;font-size:9px;font-weight:900;letter-spacing:.55px;line-height:1.2;vertical-align:middle;box-shadow:0 0 10px #d6b36b22}
.bcp-vip-inline{margin-right:7px;padding:2px 7px;font-size:8px;box-shadow:none}
.bcp-sender-name:has(.bcp-vip-badge){color:#f2d5a0!important;font-weight:900;text-shadow:0 0 12px #d6b36b30}
.bcp-chat-title .bcp-vip-badge{font-size:9px;padding:4px 9px;margin-right:9px}
.bcp-bubble.mine .bcp-sender-name{color:#f3d9ff}
.bcp-bubble.theirs .bcp-sender-name{color:#d8b8e9}
.bcp-bubble{border:0!important;border-radius:19px!important;padding:11px 15px!important;box-shadow:0 2px 8px #0002!important}
.bcp-bubble.mine{background:linear-gradient(145deg,#67417e,#513064)!important;border-bottom-right-radius:5px!important}
.bcp-bubble.theirs{background:#29222f!important;border:1px solid #403447!important;border-bottom-left-radius:5px!important}
.bcp-bubble .bcp-meta{justify-content:flex-end;color:#cbbbd4;font-size:10px!important;margin-top:6px!important}
#baranChatApp.customer-page .bcp-bubble{border-radius:19px!important}
#baranChatApp.customer-page .bcp-bubble.mine{border-bottom-right-radius:5px!important}
#baranChatApp.customer-page .bcp-bubble.theirs{border-bottom-left-radius:5px!important}
/* Ensure the customer-page legacy bubble borders cannot restore a boxed message frame */
#baranChatApp .bcp-bubble.mine,#baranChatApp .bcp-bubble.theirs{border:0!important;outline:0!important}
#baranChatApp.customer-page .bcp-bubble.mine,#baranChatApp.customer-page .bcp-bubble.theirs{border:0!important;outline:0!important}
/* Compact message actions: hidden behind a subtle overflow trigger */
#baranChatApp .bcp-bubble-tools{position:relative;display:flex!important;justify-content:flex-end;align-items:center;gap:0;margin-top:3px;padding:0 1px;min-height:22px}
#baranChatApp .bcp-actions-toggle{appearance:none!important;-webkit-appearance:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:26px!important;min-width:26px!important;max-width:26px!important;height:22px!important;min-height:22px!important;margin:0!important;padding:0!important;border:0!important;border-radius:7px!important;background:transparent!important;box-shadow:none!important;color:#d9c3e6!important;font-size:19px!important;font-weight:700!important;line-height:1!important;opacity:.38;cursor:pointer;transition:opacity .16s ease,background .16s ease}
#baranChatApp .bcp-bubble:hover .bcp-actions-toggle,#baranChatApp .bcp-bubble:focus-within .bcp-actions-toggle,#baranChatApp .bcp-bubble-tools.open .bcp-actions-toggle{opacity:.95;background:#ffffff0d!important}
#baranChatApp .bcp-actions-menu{position:absolute;z-index:8;right:0;bottom:calc(100% + 5px);display:none;align-items:center;gap:3px;padding:4px;border:1px solid #765b86;border-radius:11px;background:#21162b;box-shadow:0 7px 22px #0008;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
#baranChatApp .bcp-bubble-tools.open .bcp-actions-menu{display:flex}
#baranChatApp .bcp-actions-menu .bcp-bubble-tool{appearance:none!important;-webkit-appearance:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:34px!important;min-width:34px!important;max-width:34px!important;height:32px!important;min-height:32px!important;margin:0!important;padding:0!important;border:0!important;border-radius:8px!important;background:transparent!important;box-shadow:none!important;color:#eadcf2!important;font-size:17px!important;font-weight:600!important;line-height:1!important;cursor:pointer}
#baranChatApp .bcp-actions-menu .bcp-bubble-tool:hover,#baranChatApp .bcp-actions-menu .bcp-bubble-tool:focus-visible{background:#ffffff16!important;color:#fff!important;outline:none}
@media(max-width:680px){#baranChatApp .bcp-actions-toggle{opacity:.58}#baranChatApp .bcp-actions-menu{bottom:calc(100% + 3px)}}


`;document.head.append(s);}
function ensureApp(){if($("baranChatApp"))return;const app=el("div");app.id="baranChatApp";
 const top=el("header","bcp-top");top.append(el("strong","bcp-brand","BARAN GAME · مركز المحادثات"),el("span","bcp-subtitle","محادثة الدعم الرسمية"),Object.assign(el("button","bcp-close","العودة للمتجر ←"),{type:"button",onclick:closePage}));
 const layout=el("div","bcp-layout"),side=el("aside","bcp-sidebar"),sh=el("div","bcp-side-head"),heading=el("h3","","💬 المحادثات"),search=el("input","bcp-search");search.id="bcpSearch";search.placeholder="ابحث عن مستخدم...";search.addEventListener("input",renderList);const list=el("div","bcp-list");list.id="bcpList";sh.append(heading,search);side.append(sh,list);
 const main=el("main","bcp-main"),chatHead=el("div","bcp-chat-head"),back=el("button","bcp-back","← المحادثات");back.type="button";back.onclick=()=>setView("list");const avatar=el("div","bcp-avatar","B");avatar.id="bcpAvatar";const titleWrap=el("div"),title=el("div","bcp-chat-title","اختر محادثة");title.id="bcpTitle";const hint=el("div","bcp-chat-hint","رسائلك مع إدارة باران");hint.id="bcpHint";titleWrap.append(title,hint);const headActions=el("div","bcp-head-actions");const searchBtn=el("button","bcp-tool-btn","⌕");searchBtn.type="button";searchBtn.title="البحث في الرسائل";searchBtn.setAttribute("aria-label","البحث في الرسائل");searchBtn.onclick=()=>{messageSearchOpen=!messageSearchOpen;$("bcpSearchBar").classList.toggle("open",messageSearchOpen);if(messageSearchOpen)$("bcpMessageSearch").focus();else{$("bcpMessageSearch").value="";filterVisibleMessages();}};headActions.append(searchBtn);chatHead.append(back,avatar,titleWrap,headActions);
 const searchBar=el("div","bcp-searchbar");searchBar.id="bcpSearchBar";const messageSearch=el("input");messageSearch.id="bcpMessageSearch";messageSearch.type="search";messageSearch.placeholder="ابحث ضمن رسائل المحادثة...";const searchCount=el("span","bcp-search-count","");searchCount.id="bcpSearchCount";messageSearch.addEventListener("input",filterVisibleMessages);searchBar.append(messageSearch,searchCount);
 const thread=el("div","bcp-thread");thread.id="bcpThread";const jump=el("button","bcp-jump-latest","↓ آخر الرسائل");jump.type="button";jump.id="bcpJumpLatest";jump.onclick=()=>{thread.scrollTo({top:thread.scrollHeight,behavior:"smooth"});jump.classList.remove("show");};thread.addEventListener("scroll",()=>{const gap=thread.scrollHeight-thread.scrollTop-thread.clientHeight;jump.classList.toggle("show",gap>180);});
 const status=el("div","bcp-status","");status.id="bcpStatus";const form=el("form","bcp-compose"),ta=el("textarea");ta.id="bcpInput";ta.rows=1;ta.maxLength=2000;ta.placeholder="اكتب رسالة...";ta.required=true;
 const emojiToggle=el("button","bcp-emoji-toggle","😊");emojiToggle.type="button";emojiToggle.title="إضافة سمايل أو إيموجي";emojiToggle.setAttribute("aria-label","إضافة إيموجي");
 const emojiPanel=el("div","bcp-emoji-panel");emojiPanel.id="bcpEmojiPanel";emojiPanel.hidden=true;
 ["😀","😃","😄","😁","😆","😅","😂","🤣","😊","😇","🙂","🙃","😉","😍","🥰","😘","😋","😎","🤩","🥳","🤗","🤔","😴","😭","😢","😡","👍","👎","👏","🙏","❤️","💕","🔥","🎉","✨","💜","💙","✅","👌","🤝","💯","🌹","⭐","⚡"].forEach(emoji=>{const b=el("button","bcp-emoji",emoji);b.type="button";b.setAttribute("aria-label","إضافة "+emoji);b.onclick=()=>insertEmoji(emoji);emojiPanel.append(b);});
 emojiToggle.onclick=()=>{emojiPanel.hidden=!emojiPanel.hidden;emojiPanelOpen=!emojiPanel.hidden;};
 ta.addEventListener("input",()=>{ta.style.height="auto";ta.style.height=Math.min(144,Math.max(58,ta.scrollHeight))+"px";});
 ta.addEventListener("keydown",ev=>{if(ev.key==="Enter"&&!ev.shiftKey){ev.preventDefault();form.requestSubmit();}});
 const replyPreview=el("div","bcp-reply-preview");replyPreview.id="bcpReplyPreview";const replyText=el("span","bcp-reply-copy","");replyText.id="bcpReplyText";const replyCancel=el("button","bcp-reply-cancel","×");replyCancel.type="button";replyCancel.title="إلغاء الرد";replyCancel.onclick=clearReply;replyPreview.append(replyText,replyCancel);
 const send=el("button","bcp-send","إرسال");send.type="submit";form.append(emojiPanel,ta,emojiToggle,send);form.addEventListener("submit",sendMessage);main.append(chatHead,searchBar,thread,jump,status,replyPreview,form);layout.append(side,main);app.append(top,layout);document.body.append(app);}
function setView(v){view=v;const app=$("baranChatApp");app.classList.toggle("mobile-thread",v==="thread");if(v==="thread")startRahafPresence();else stopRahafPresence();}
async function updateRahafPresence(conversationId){try{await api("POST",{}, {action:"presence",conversation_id:conversationId||null,session_id:PRESENCE_SESSION_ID});}catch(error){console.warn("BARAN private chat presence update failed:",error?.message||error);}}
function stopRahafPresence(){if(presenceTimer)clearInterval(presenceTimer);presenceTimer=null;if(adminMode||!adminMode)void updateRahafPresence(null);}
function startRahafPresence(){if(presenceTimer)clearInterval(presenceTimer);presenceTimer=null;const app=$("baranChatApp");const open=!!currentConversation&&view==="thread"&&app?.classList.contains("open")&&document.visibilityState==="visible";const active=adminMode?(open&&currentCustomer?.member_code===RAHAF_MEMBER_CODE):open;if(!active){void updateRahafPresence(null);return;}void updateRahafPresence(currentConversation);presenceTimer=setInterval(()=>{const stillOpen=!!currentConversation&&view==="thread"&&$("baranChatApp")?.classList.contains("open")&&document.visibilityState==="visible";const stillActive=adminMode?(stillOpen&&currentCustomer?.member_code===RAHAF_MEMBER_CODE):stillOpen;if(stillActive)void updateRahafPresence(currentConversation);else stopRahafPresence();},15000);}
function updatePeerPresence(presence,peerLabel){const hint=$("bcpHint");if(!hint)return;const seen=presence?.last_seen_at?new Date(presence.last_seen_at).getTime():0;const age=Date.now()-seen;if(seen&&age>=0&&age<45000){hint.textContent=peerLabel+" · متصل الآن";return;}if(seen){const mins=Math.max(1,Math.floor(age/60000));hint.textContent=peerLabel+" · آخر ظهور منذ "+(mins<60?mins+" دقيقة":Math.floor(mins/60)+" ساعة");return;}hint.textContent=peerLabel+" · الحالة غير متاحة حالياً";}
function clearReply(){replyTarget=null;const preview=$("bcpReplyPreview");if(preview)preview.classList.remove("open");}
function beginReply(message){replyTarget=String(message||"").replace(/^↪ [^\n]*\n\n/,"").slice(0,180);$("bcpReplyText").textContent="الرد على: "+replyTarget;$("bcpReplyPreview").classList.add("open");$("bcpInput").focus();}
async function copyMessage(message){try{await navigator.clipboard.writeText(String(message||""));$("bcpStatus").textContent="تم نسخ الرسالة.";}catch{$("bcpStatus").textContent="تعذر النسخ من المتصفح؛ حدّد النص وانسخه يدوياً.";}}
function filterVisibleMessages(){const query=($("bcpMessageSearch")?.value||"").trim().toLocaleLowerCase();const bubbles=[...document.querySelectorAll("#bcpThread .bcp-bubble")];let count=0;bubbles.forEach(b=>{const match=!query||b.textContent.toLocaleLowerCase().includes(query);b.classList.toggle("search-match",!!query&&match);b.style.display=match?"":"none";if(query&&match)count++;});if($("bcpSearchCount"))$("bcpSearchCount").textContent=query?count+" نتيجة":"";}
function insertEmoji(emoji){const input=$("bcpInput");if(!input)return;const start=input.selectionStart??input.value.length,end=input.selectionEnd??start;input.setRangeText(emoji,start,end,"end");input.focus();input.dispatchEvent(new Event("input",{bubbles:true}));$("bcpEmojiPanel").hidden=true;emojiPanelOpen=false;}
function startChatPolling(){
 if(poll)clearInterval(poll);
 const app=$("baranChatApp");
 if(!app?.classList.contains("open")||document.visibilityState!=="visible")return;
 poll=setInterval(()=>{
  if(document.visibilityState!=="visible"||!$("baranChatApp")?.classList.contains("open"))return;
  if(adminMode&&currentConversation)void loadThread();
  else if(adminMode)void loadAdminList();
  else void loadCustomerThread();
 },8000);
}
function stopChatPolling(){if(poll)clearInterval(poll);poll=null;}
function refreshOpenChat(){
 if(document.visibilityState!=="visible"||!$("baranChatApp")?.classList.contains("open"))return;
 if(adminMode&&currentConversation)void loadThread();
 else if(adminMode)void loadAdminList();
 else void loadCustomerThread();
}
function openPage(isAdmin){if(adminMode)stopRahafPresence();ensureApp();clearReply();messageSearchOpen=false;$("bcpSearchBar").classList.remove("open");$("bcpMessageSearch").value="";const nextAdmin=!!isAdmin;const sameMode=adminMode===nextAdmin;adminMode=nextAdmin;const app=$("baranChatApp");app.classList.add("open");document.body.classList.add("baran-chat-page-open");startChatPolling();app.classList.toggle("admin-view",adminMode);app.classList.toggle("customer-page",!adminMode);app.dataset.view=adminMode?"admin":"customer";if(!sameMode||adminMode){currentConversation=null;currentCustomer=null;}setView("list");
 $("bcpSearch").placeholder=adminMode?"ابحث باسم العميل أو رقمه...":"محادثة إدارة باران";
 $("bcpSearch").style.display=adminMode?"block":"none";
 $("bcpTitle").textContent=adminMode?"اختر عميلاً":"محادثة الدعم الرسمية";$("bcpHint").textContent=adminMode?"ابدأ محادثة مباشرة مع أي عميل":"القناة الرسمية للتواصل مع إدارة BARAN GAME";$("bcpAvatar").textContent=adminMode?"👥":"B";
 $("bcpThread").replaceChildren();const welcome=el("div","bcp-welcome");welcome.append(el("b","",adminMode?"مركز محادثات العملاء":"محادثتك الرسمية مع إدارة باران"),el("span","",adminMode?"اختر عميلاً من القائمة لفتح المحادثة":"اكتب رسالتك هنا، وستبقى هذه المحادثة محفوظة عند عودتك"));$("bcpThread").append(welcome);
 $("bcpInput").disabled=false;$("bcpInput").placeholder=adminMode?"اكتب رسالة...":"اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="";$("bcpEmojiPanel").hidden=true;

 if(adminMode)loadAdminList();else{setView("thread");if(!deferCustomerThreadLoad)loadCustomerThread();}
}
function renderList(){const list=$("bcpList");if(!list)return;list.replaceChildren();const q=($("bcpSearch")?.value||"").trim().toLowerCase();
 const rows=adminMode?customers.filter(c=>[c.full_name,c.phone,c.member_code,c.email].some(x=>(x||"").toLowerCase().includes(q))):[];
 if(!adminMode){list.append(el("div","bcp-empty","هذه مساحة محادثتك المباشرة مع إدارة باران."));return;}
 if(!rows.length){list.append(el("div","bcp-empty",q?"ما لقينا مستخدم مطابق.":"ما في مستخدمين لعرضهم."));return;}
 rows.forEach(c=>{const conv=c.conversation;const b=el("button","bcp-person"+(currentCustomer?.id===c.id?" active":"" ));b.type="button";const av=el("div","bcp-avatar",(c.full_name||c.member_code||"B").trim().slice(0,1).toUpperCase());const info=el("div","bcp-person-info"),name=el("div","bcp-person-name",c.full_name||c.member_code||c.phone||"مستخدم باران"),last=el("div","bcp-person-last",conv?.last_message||c.phone||c.email||"اضغط لبدء محادثة");info.append(name,last);b.append(av,info);b.onclick=()=>startConversation(c);list.append(b);});
}
async function loadAdminList(){try{const d=await api("GET",{action:"customers"});customers=d.customers||[];const cv=await api("GET");conversations=cv.conversations||[];const map=new Map(conversations.map(x=>[x.customer_id,x]));customers=customers.map(c=>({...c,conversation:c.conversation||map.get(c.id)||null}));renderList();$("bcpStatus").textContent="";}catch(e){$("bcpStatus").textContent=e.message;}}
async function startConversation(c){currentCustomer=c;currentConversation=null;stopRahafPresence();renderList();const conversationTitle=customerTitle(c);setCustomerChatTitle(c);$("bcpHint").textContent=[c.member_code,c.phone].filter(Boolean).join(" · ")||"محادثة مباشرة";$("bcpAvatar").textContent=(c.full_name||"B").slice(0,1);setView("thread");$("bcpInput").disabled=false;
 try{const d=await api("POST",{}, {action:"start",customer_id:c.id});currentConversation=d.conversation.id;startRahafPresence();await loadThread();}catch(e){$("bcpStatus").textContent=e.message;}}
async function loadThread(){if(!currentConversation)return;try{const d=await api("GET",{conversation_id:currentConversation});drawMessages(d.messages||[]);if(currentCustomer?.member_code===RAHAF_MEMBER_CODE)updatePeerPresence(d.peer_presence,"رهف ناصر");$("bcpStatus").textContent="متصل بالمحادثة";}catch(e){$("bcpStatus").textContent=e.message;}}
async function ensureCustomerConversation(){const d=await api("POST",{}, {action:"ensure"});if(!d.conversation?.id)throw new Error("تعذر تهيئة المحادثة.");currentConversation=d.conversation.id;return currentConversation;}
async function loadCustomerThread(){const seq=++customerLoadSeq;try{if(!currentConversation)await ensureCustomerConversation();if(seq!==customerLoadSeq)return;const knownId=currentConversation;const d=await api("GET",{conversation_id:knownId});if(seq!==customerLoadSeq)return;if(!d.conversation){if(currentConversation){$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="تعذر تحديث الرسائل مؤقتاً؛ يمكنك متابعة الكتابة والمحاولة مجدداً.";return;}$("bcpThread").replaceChildren();const w=el("div","bcp-welcome");w.append(el("b","","لا توجد محادثة بعد"),el("span","","عندما تبدأ الإدارة محادثة معك ستصلك رسالة إشعار وتظهر هنا."));$("bcpThread").append(w);$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="المحادثة جاهزة؛ جارٍ تحديث الرسائل.";setView("thread");return;}currentConversation=d.conversation.id;currentCustomer={full_name:"إدارة باران"};startRahafPresence();$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";drawMessages(d.messages||[]);updatePeerPresence(d.peer_presence,"إدارة باران");$("bcpStatus").textContent="محادثة خاصة مع إدارة باران";setView("thread");}catch(e){if(seq!==customerLoadSeq)return;$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="تعذر تحميل السجل حالياً: "+e.message+" — يمكنك كتابة الرسالة والمحاولة مجدداً.";}}
function drawMessages(rows){const box=$("bcpThread");if(!box)return;const bottom=box.scrollHeight-box.scrollTop-box.clientHeight<100;box.replaceChildren();let dayKey="";rows.forEach(m=>{const dt=new Date(m.created_at),nextDay=dt.toLocaleDateString("ar-SY");if(nextDay!==dayKey){dayKey=nextDay;box.append(el("div","bcp-date",nextDay));}const mine=adminMode?m.sender_role==="admin":m.sender_role==="customer";const b=el("div","bcp-bubble "+(mine?"mine":"theirs"));let visibleMessage=m.message||"",quoted="";const replyMatch=visibleMessage.match(/^↪ ([^\n]*)\n\n([\s\S]*)$/);if(replyMatch){quoted=replyMatch[1];visibleMessage=replyMatch[2];}const sender=m.sender_role==="admin"?(adminMode?"أنت":"إدارة باران"):m.sender_role==="customer"?(adminMode?(currentCustomer?.full_name||currentCustomer?.member_code||"العميل"):"أنت"):"مساعد باران";const senderNode=el("small","bcp-sender-name",sender);if(adminMode&&m.sender_role==="customer"&&currentCustomer?.member_code===RAHAF_MEMBER_CODE)senderNode.append(el("span","bcp-vip-badge bcp-vip-inline","✦ VIP"));b.append(senderNode);if(quoted)b.append(el("div","bcp-reply-quote","↪ "+quoted));b.append(document.createTextNode(visibleMessage));const time=dt.toLocaleTimeString("ar-SY",{hour:"2-digit",minute:"2-digit"});const meta=el("small","bcp-meta",time);if(mine&&m.read_at)meta.append(el("span","bcp-read","✓✓ تمت القراءة"));b.append(meta);const tools=el("div","bcp-bubble-tools");const toggle=el("button","bcp-actions-toggle","⋯");toggle.type="button";toggle.setAttribute("aria-label","خيارات الرسالة");toggle.setAttribute("aria-expanded","false");toggle.title="خيارات الرسالة";const menu=el("div","bcp-actions-menu");const reply=el("button","bcp-bubble-tool","↩");reply.type="button";reply.setAttribute("aria-label","الرد على الرسالة");reply.title="رد";reply.onclick=()=>{tools.classList.remove("open");toggle.setAttribute("aria-expanded","false");beginReply(visibleMessage);};const copy=el("button","bcp-bubble-tool","⧉");copy.type="button";copy.setAttribute("aria-label","نسخ نص الرسالة");copy.title="نسخ";copy.onclick=()=>{tools.classList.remove("open");toggle.setAttribute("aria-expanded","false");copyMessage(visibleMessage);};toggle.onclick=()=>{const opened=tools.classList.toggle("open");toggle.setAttribute("aria-expanded",String(opened));};menu.append(reply,copy);tools.append(toggle,menu);b.append(tools);box.append(b);});filterVisibleMessages();if(bottom)box.scrollTop=box.scrollHeight;}
async function sendMessage(e){e.preventDefault();const input=$("bcpInput"),plainMessage=input.value.trim();if(!plainMessage)return;const quotePrefix=replyTarget?"↪ "+replyTarget.replace(/[\r\n]+/g," ").slice(0,180)+"\n\n":"";const message=quotePrefix+plainMessage.slice(0,2000-quotePrefix.length);const btn=e.submitter||$("bcpAppSend");if(btn)btn.disabled=true;try{if(!adminMode&&!currentConversation)await ensureCustomerConversation();if(!currentConversation)throw new Error("اختر محادثة أولاً.");await api("POST",{}, {action:"send",conversation_id:currentConversation,message});input.value="";input.style.height="58px";clearReply();$("bcpEmojiPanel").hidden=true;await (adminMode?loadThread():loadCustomerThread());}catch(x){$("bcpStatus").textContent=x.message;}finally{if(btn)btn.disabled=false;}}
function closePage(){clearReply();messageSearchOpen=false;stopRahafPresence();$("baranChatApp")?.classList.remove("open","mobile-thread","customer-page");document.body.classList.remove("baran-chat-page-open");stopChatPolling();}
async function launchAdmin(id){openPage(true);if(!id)return false;try{const detail=await api("GET",{conversation_id:String(id)});const conv=detail.conversation;if(!conv?.id){$("bcpStatus").textContent="المحادثة المرتبطة بالإشعار غير موجودة.";return false;}currentConversation=conv.id;currentCustomer=detail.customer||{full_name:"عميل باران"};startRahafPresence();setCustomerChatTitle(currentCustomer);$("bcpHint").textContent=[currentCustomer.member_code,currentCustomer.phone].filter(Boolean).join(" · ")||"محادثة مباشرة";$("bcpAvatar").textContent=(currentCustomer.full_name||"B").slice(0,1);$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالة...";setView("thread");drawMessages(detail.messages||[]);$("bcpStatus").textContent="تم فتح المحادثة المحددة";return true;}catch(e){$("bcpStatus").textContent="تعذر فتح المحادثة: "+e.message;return false;}}
async function launchCustomerNotification(id){if(!id)return false;deferCustomerThreadLoad=true;openPage(false);deferCustomerThreadLoad=false;try{const detail=await api("GET",{conversation_id:String(id)});const conv=detail.conversation;if(!conv?.id){$("bcpStatus").textContent="المحادثة المرتبطة بالإشعار غير موجودة أو لا تملك صلاحية الوصول.";return false;}currentConversation=conv.id;currentCustomer={full_name:"إدارة باران"};startRahafPresence();$("bcpTitle").textContent="محادثة الدعم الرسمية";$("bcpHint").textContent="القناة الرسمية للتواصل مع إدارة BARAN GAME";$("bcpAvatar").textContent="B";$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالة...";setView("thread");drawMessages(detail.messages||[]);$("bcpStatus").textContent="تم فتح المحادثة المرتبطة بالإشعار";return true;}catch(e){$("bcpStatus").textContent="تعذر فتح المحادثة: "+e.message;return false;}}
function mount(){styles();ensureApp();
 ["baranUserDirectoryList","opsCustomers"].forEach(listId=>{const list=$(listId);if(!list||list.dataset.chatPageBound)return;list.dataset.chatPageBound="1";const decorate=()=>list.querySelectorAll(".customer-directory-item[data-customer-id]").forEach(card=>{if(card.querySelector(".bcp-open"))return;const id=card.dataset.customerId;if(!id)return;const b=el("button","bcp-open","💬 مراسلة مباشرة");b.type="button";b.onclick=()=>launchAdminForCustomer(id);card.append(b);});new MutationObserver(decorate).observe(list,{childList:true,subtree:true});decorate();});
}
async function launchAdminForCustomer(id){openPage(true);try{const d=await api("GET",{action:"customers"});customers=d.customers||[];renderList();const c=customers.find(x=>x.id===id);if(c)await startConversation(c);else $("bcpStatus").textContent="تعذر العثور على حساب العميل.";}catch(e){$("bcpStatus").textContent=e.message;}}
window.openBaranDirectChatNotification=async function(item,audience){if(item?.entity_type!=="direct_chat"||!item.entity_id)return false;if(audience==="admin")return await launchAdmin(String(item.entity_id));return await launchCustomerNotification(String(item.entity_id));};
window.openBaranDirectChatAdmin=launchAdminForCustomer;window.openBaranDirectChatCustomer=()=>openPage(false);window.openBaranDirectChatInbox=()=>openPage(true);
document.addEventListener("DOMContentLoaded",mount);if(document.readyState!=="loading")mount();
document.addEventListener("visibilitychange",()=>{
 if(document.visibilityState==="visible"){refreshOpenChat();startChatPolling();}
 else stopChatPolling();
 if(document.visibilityState==="visible")startRahafPresence();
 else stopRahafPresence();
});
})();