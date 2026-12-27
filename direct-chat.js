(function(){
"use strict";
const $=id=>document.getElementById(id);
const endpoint="https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-direct-chat";
let adminMode=false, currentConversation=null, currentCustomer=null, customers=[], conversations=[], poll=null, view="list", deferCustomerThreadLoad=false, customerLoadSeq=0, emojiPanelOpen=false, presenceTimer=null, replyTarget=null, messageSearchOpen=false;
let renderedMessages=[], adminThreadLoadSeq=0, olderMessagesCursor=null, olderMessagesCursorId=null, hasOlderMessages=false, loadingOlderMessages=false;
const PRESENCE_SESSION_ID=globalThis.crypto?.randomUUID?.()||"00000000-0000-4000-8000-"+Math.random().toString(16).slice(2).padEnd(12,"0").slice(0,12);
const RAHAF_MEMBER_CODE="BG-000004";
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
function customerTitle(customer){const name=String(customer?.full_name||customer?.display_name||customer?.name||"").trim();return name&&name!==String(customer?.member_code||"").trim()?name:"محادثة مباشرة";}
function setCustomerChatTitle(customer,displayTitle=customerTitle(customer)){const title=$("bcpTitle");if(!title)return;title.textContent=displayTitle;if(customer?.member_code===RAHAF_MEMBER_CODE)title.append(el("span","bcp-vip-badge","✦ VIP"));}
async function api(method="GET",params={},body){
 const {data:{session},error}=await sb.auth.getSession();if(error||!session)throw new Error("انتهت الجلسة، سجّل الدخول مجدداً.");
 const u=new URL(endpoint);Object.entries(params).forEach(([k,v])=>v&&u.searchParams.set(k,v));
 const r=await fetch(u,{method,headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_KEY,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"تعذر تنفيذ الطلب.");return d;
}
function styles(){
 const previousStyles=$("baranChatPageStyles");if(previousStyles)previousStyles.remove();
 const s=el("style");s.id="baranChatPageStyles";s.textContent=`
/* BARAN direct chat — unified visual system */
#baranChatApp{position:fixed;inset:0;z-index:100500;width:100vw;height:100vh;height:100dvh;min-height:0;overflow:hidden;display:none;direction:rtl;color:#f7f0fb;font-family:inherit;background:#100b16;--chat-bg:#100b16;--chat-panel:#1b1423;--chat-panel-soft:#241a2e;--chat-border:#493557;--chat-muted:#bbaac8;--chat-lilac:#d9bce9;--chat-purple:#8b6ba8;--chat-gold:#e5c27b}
html:has(body.baran-chat-page-open),body.baran-chat-page-open{width:100%!important;height:100%!important;min-height:100%!important;margin:0!important;overflow:hidden!important;overscroll-behavior:none!important}
body.baran-chat-page-open> :not(#baranChatApp){display:none!important}
body.baran-chat-page-open>#baranChatApp{display:flex!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;z-index:2147483000!important;overflow:hidden!important}
#baranChatApp.open{display:flex;flex-direction:column}
#baranChatApp *{box-sizing:border-box}
#baranChatApp button,#baranChatApp input,#baranChatApp textarea{font:inherit}
#baranChatApp button{ -webkit-tap-highlight-color:transparent }
/* A global storefront rule targets every <header>; isolate this in-app header from the storefront hero. */
#baranChatApp header.bcp-top{position:relative!important;isolation:auto!important;min-height:66px!important;height:66px!important;max-height:66px!important;flex:0 0 66px!important;padding:0 clamp(14px,2.4vw,30px)!important;text-align:initial!important;overflow:hidden!important;background:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%)!important;background-image:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%)!important;border-bottom:1px solid #513a60!important;box-shadow:0 5px 24px #0003!important;}
#baranChatApp header.bcp-top:before,#baranChatApp header.bcp-top:after{display:none!important;content:none!important;}
.bcp-top{height:66px;min-height:66px;flex:0 0 66px;display:flex;align-items:center;gap:13px;padding:0 clamp(14px,2.4vw,30px);background:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%);border-bottom:1px solid #513a60;box-shadow:0 5px 24px #0003;position:relative;z-index:2}
.bcp-brand{font-size:15px;font-weight:950;letter-spacing:.35px;color:#f0dff8;white-space:nowrap}
.bcp-subtitle{margin-right:auto;font-size:11px;color:#c5b2d1}
.bcp-close,.bcp-back{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid #654c76;background:#30213c;color:#f6ebfb;border-radius:12px;padding:10px 14px;cursor:pointer;font-size:12px;font-weight:800;transition:background .18s ease,border-color .18s ease,transform .18s ease}
.bcp-close:hover,.bcp-back:hover{background:#493057;border-color:#9875ad}
.bcp-layout{display:grid;grid-template-columns:minmax(280px,350px) minmax(0,1fr);flex:1;min-height:0;max-width:1480px;width:100%;margin:0 auto;padding:14px;gap:14px}
.bcp-sidebar,.bcp-main{min-width:0;min-height:0;border:1px solid var(--chat-border);border-radius:22px;background:linear-gradient(155deg,#1d1526,#17111e 72%);overflow:hidden;box-shadow:0 14px 42px #0003}
.bcp-sidebar{display:flex;flex-direction:column}
.bcp-side-head{padding:19px 17px 15px;border-bottom:1px solid #3c2b49;background:linear-gradient(145deg,#24192f,#1b1423)}
.bcp-side-head h3{margin:0 0 13px;font-size:17px;font-weight:900;color:#f2e7f8}
.bcp-search{width:100%;min-height:44px;border:1px solid #584267!important;background:#120d18!important;color:#fff!important;border-radius:13px!important;padding:11px 13px!important;outline:none}
.bcp-search:focus,.bcp-searchbar input:focus{border-color:#a17bb8!important;box-shadow:0 0 0 3px #a17bb822}
.bcp-list{overflow:auto;flex:1;padding:8px}
.bcp-person{display:flex;width:100%;align-items:center;gap:12px;padding:12px;text-align:right;background:transparent;border:1px solid transparent;border-radius:15px;color:#f6effb;cursor:pointer;transition:background .18s ease,border-color .18s ease}
.bcp-person+.bcp-person{margin-top:4px}
.bcp-person.active,.bcp-person:hover{background:linear-gradient(110deg,#392746,#2b1d36);border-color:#60466f}
.bcp-avatar{width:48px;height:48px;flex:0 0 48px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#a77bc0,#503364 75%);border:1px solid #c09bd2;color:#fff;font-weight:950;font-size:18px;box-shadow:0 0 0 4px #a77bc018,0 5px 15px #0003}
.bcp-person-info{min-width:0;flex:1}
.bcp-person-name{font-weight:850;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#f7effb}
.bcp-person-last{font-size:11px;color:#bbaac8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:5px}
.bcp-empty{padding:24px 18px;text-align:center;color:#bbaac8;font-size:13px;line-height:1.8}
.bcp-main{display:flex;flex-direction:column;position:relative;background:linear-gradient(160deg,#191220,#120d18 65%);border-color:#4b3658}
.bcp-chat-head{display:flex;align-items:center;gap:13px;padding:13px 20px;border-bottom:1px solid #44314f;background:linear-gradient(100deg,#24192e,#1b1424);min-height:82px;flex:0 0 auto}
.bcp-chat-head>div:nth-of-type(2){min-width:0}
.bcp-chat-title{font-size:17px;font-weight:950;line-height:1.4;color:#fbf5ff}
.bcp-chat-hint{font-size:11px;color:#c2b0cf;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bcp-back{display:none}
.bcp-head-actions{display:flex;align-items:center;gap:7px;margin-right:auto}
.bcp-tool-btn{display:inline-flex;align-items:center;justify-content:center;border:1px solid #5b456a;background:#30223b;color:#f5eafa;border-radius:12px;min-width:40px;height:40px;padding:0 10px;cursor:pointer;font-size:18px;transition:background .18s ease,border-color .18s ease}
.bcp-tool-btn:hover{background:#4b3459;border-color:#9876ac}
.bcp-searchbar{display:none;padding:10px 18px;background:#1a1221;border-bottom:1px solid #493456}
.bcp-searchbar.open{display:flex;gap:9px;align-items:center}
.bcp-searchbar input{width:100%;min-width:0;min-height:42px;border:1px solid #624b70!important;background:#100c15!important;color:#fff!important;border-radius:12px!important;padding:10px 13px!important;outline:none}
.bcp-search-count{font-size:11px;color:#cdb9d8;white-space:nowrap}
.bcp-thread{flex:1;min-height:0;overflow:auto;padding:clamp(16px,2.5vw,30px);display:flex;flex-direction:column;gap:13px;background-color:#120d18;background-image:radial-gradient(#a77ac016 1px,transparent 1px),linear-gradient(145deg,#17101f,#100b16 68%);background-size:22px 22px,100% 100%;scrollbar-color:#654b75 transparent;scrollbar-width:thin}
.bcp-bubble{position:relative;max-width:min(78%,650px);padding:12px 16px 10px;border:0!important;border-radius:19px!important;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;font-size:14px;color:#f8f1fb;box-shadow:0 5px 18px #0003!important;animation:bcpMessageIn .18s ease-out}
.bcp-bubble.mine{align-self:flex-start;background:linear-gradient(140deg,#76508f,#56366d 75%)!important;border-bottom-right-radius:6px!important}
.bcp-bubble.theirs{align-self:flex-end;background:linear-gradient(145deg,#302638,#261d30)!important;border-bottom-left-radius:6px!important}
@keyframes bcpMessageIn{from{opacity:.55;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
.bcp-sender-name{display:block;margin:0 0 5px;font-size:11px;font-weight:850;letter-spacing:0;color:#e5c9f2;opacity:.96}
.bcp-bubble.mine .bcp-sender-name{color:#f4dfff}
.bcp-bubble.theirs .bcp-sender-name{color:#d9b9e9}
.bcp-vip-badge{display:inline-flex;align-items:center;gap:4px;margin-right:8px;padding:3px 8px;border:1px solid #d6b36b;border-radius:999px;background:linear-gradient(120deg,#5a3a70,#34203f);color:#f7d98f;font-size:9px;font-weight:950;letter-spacing:.45px;line-height:1.2;vertical-align:middle;box-shadow:0 0 12px #d6b36b25}
.bcp-vip-inline{margin-right:7px;padding:2px 7px;font-size:8px;box-shadow:none}
.bcp-sender-name:has(.bcp-vip-badge){color:#f2d5a0!important;font-weight:950;text-shadow:0 0 12px #d6b36b30}
.bcp-chat-title .bcp-vip-badge{font-size:9px;padding:4px 9px;margin-right:9px}
.bcp-meta{display:flex;gap:5px;align-items:center;justify-content:flex-end;margin-top:6px;font-size:10px;color:#d0bfd9;opacity:.82}
.bcp-read{color:#c6efff;font-weight:900}
.bcp-date{align-self:center;margin:8px 0;padding:6px 13px;border:1px solid #4d3a5b;border-radius:999px;background:#21172b;color:#d3c1df;font-size:10px;box-shadow:0 4px 12px #0002}
.bcp-admin-author,.bcp-bubble:has(.bcp-admin-author){display:none!important}
.bcp-bubble-tools{position:relative;display:flex;align-items:center;justify-content:flex-end;gap:0;margin-top:3px;padding:0 1px;min-height:22px}
.bcp-actions-toggle{appearance:none!important;-webkit-appearance:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:28px!important;min-width:28px!important;max-width:28px!important;height:24px!important;min-height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:8px!important;background:transparent!important;box-shadow:none!important;color:#e3cceF!important;font-size:20px!important;font-weight:800!important;line-height:1!important;opacity:.48;cursor:pointer;transition:opacity .16s ease,background .16s ease}
.bcp-bubble:hover .bcp-actions-toggle,.bcp-bubble:focus-within .bcp-actions-toggle,.bcp-bubble-tools.open .bcp-actions-toggle{opacity:1;background:#ffffff12!important}
.bcp-actions-menu{position:absolute;z-index:8;right:0;bottom:calc(100% + 5px);display:none;align-items:center;gap:3px;padding:5px;border:1px solid #765b86;border-radius:12px;background:#21162b;box-shadow:0 9px 26px #0009;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.bcp-bubble-tools.open .bcp-actions-menu{display:flex}
.bcp-actions-menu .bcp-bubble-tool{appearance:none!important;-webkit-appearance:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:36px!important;min-width:36px!important;max-width:36px!important;height:34px!important;min-height:34px!important;margin:0!important;padding:0!important;border:0!important;border-radius:9px!important;background:transparent!important;box-shadow:none!important;color:#eadcf2!important;font-size:18px!important;font-weight:700!important;line-height:1!important;cursor:pointer}
.bcp-actions-menu .bcp-bubble-tool:hover,.bcp-actions-menu .bcp-bubble-tool:focus-visible{background:#ffffff18!important;color:#fff!important;outline:none}
.bcp-bubble.search-match{outline:2px solid #d6ae65!important;outline-offset:3px}
.bcp-jump-latest{position:absolute;z-index:4;bottom:112px;left:22px;border:1px solid #8965a0;border-radius:999px;background:linear-gradient(130deg,#65427a,#392447);color:#fff;padding:10px 15px;box-shadow:0 7px 20px #0007;cursor:pointer;display:none;font-size:12px;font-weight:800}
.bcp-jump-latest.show{display:block}
.bcp-status{flex:0 0 auto;min-height:28px;padding:6px 18px;background:#18111f;color:#c8b7d3;font-size:10px;border-top:1px solid #35263f}
.bcp-compose{position:relative;z-index:3;display:flex;align-items:flex-end;gap:9px;padding:12px 15px calc(12px + env(safe-area-inset-bottom,0px));background:linear-gradient(100deg,#211729,#1a1322);border-top:1px solid #493456;box-shadow:0 -8px 24px #0003}
.bcp-compose textarea{display:block;flex:1;min-width:0;width:100%;min-height:52px;max-height:144px;resize:none;overflow-y:auto;border:1px solid #684e7a!important;background:#110c17!important;color:#fff!important;border-radius:17px!important;padding:14px 16px!important;margin:0!important;font-size:15px!important;line-height:1.5!important;outline:none;box-shadow:inset 0 1px 5px #0003}
.bcp-compose textarea:focus{border-color:#a17bb8!important;box-shadow:0 0 0 3px #a17bb822,inset 0 1px 5px #0003}
.bcp-compose textarea:disabled{opacity:.65;cursor:not-allowed}
.bcp-emoji-toggle,.bcp-send{height:52px;min-width:52px;display:inline-flex;align-items:center;justify-content:center;border:1px solid #634a73;border-radius:15px;background:#30213c;color:#f5eafa;cursor:pointer;transition:transform .16s ease,background .16s ease}
.bcp-emoji-toggle{font-size:21px}
.bcp-emoji-toggle:hover{background:#493257}
.bcp-send{min-width:86px;padding:0 18px;border:1px solid #a17ab7;background:linear-gradient(135deg,#966bb0,#67427e);color:#fff;font-weight:900;font-size:13px;box-shadow:0 5px 14px #0003}
.bcp-send:hover{background:linear-gradient(135deg,#aa80c2,#76508e)}
.bcp-send:disabled{opacity:.5;cursor:not-allowed}
.bcp-emoji-panel{position:absolute;bottom:calc(100% + 8px);right:14px;z-index:8;display:grid;grid-template-columns:repeat(8,38px);gap:4px;padding:10px;border:1px solid #705483;border-radius:16px;background:#21172a;box-shadow:0 12px 35px #0009;max-width:calc(100vw - 32px)}
.bcp-emoji-panel[hidden]{display:none}
.bcp-emoji{width:38px;height:38px;border:0;border-radius:10px;background:transparent;color:#fff;font-size:22px;cursor:pointer}
.bcp-emoji:hover{background:#4a3458}
.bcp-reply-preview{display:none;align-items:center;gap:10px;margin:0 15px 8px;padding:10px 13px;border:1px solid #745589;border-radius:13px;background:linear-gradient(110deg,#2b1d36,#21172b);color:#f2e7f8;min-width:0}
.bcp-reply-preview.open{display:flex}
.bcp-reply-copy{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:#e1d0eb}
.bcp-reply-cancel{border:0;background:transparent;color:#f0d7ff;font-size:21px;cursor:pointer}
.bcp-reply-quote{margin-bottom:8px;padding:8px 11px;border-right:3px solid #d2a85d;border-radius:8px;background:#ffffff12;color:#ead3f4;font-size:12px}
.bcp-welcome{max-width:520px;margin:auto;text-align:center;padding:30px 28px;color:#c4b3ce;border:1px solid #4c3859;border-radius:22px;background:linear-gradient(145deg,#25182f,#19111f);box-shadow:0 12px 38px #0005}
.bcp-welcome b{display:block;color:#f4e8fb;font-size:20px;margin-bottom:8px}
.bcp-welcome span{display:block;color:#c8b5d3;line-height:1.8}
.bcp-open,.bcp-support-launch{width:100%;margin:12px 0;padding:12px 14px;border-radius:13px;border:1px solid #8b62a2;background:linear-gradient(110deg,#694080,#382449);color:#fff;font-weight:850;cursor:pointer}
.bcp-bubble-tool{appearance:none;border:0!important;background:transparent!important;box-shadow:none!important;color:#eadcf2!important;border-radius:0!important;padding:2px 0!important;min-width:0!important;height:auto!important;font-size:11px!important;font-weight:800;line-height:1.4;cursor:pointer}
#baranChatApp.customer-page{position:fixed!important;inset:0!important;width:100%!important;height:100vh!important;height:100dvh!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:#100b16!important}
#baranChatApp.customer-page .bcp-layout{display:flex!important;flex:1 1 0!important;min-height:0!important;height:auto!important;max-height:none!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;gap:0!important}
#baranChatApp.customer-page .bcp-sidebar{display:none!important}
#baranChatApp.customer-page .bcp-main{display:flex!important;position:relative!important;flex:1 1 0!important;min-width:0!important;min-height:0!important;width:100%!important;height:auto!important;max-width:none!important;margin:0!important;border:0!important;border-radius:0!important;overflow:hidden!important;background:#120d18!important}
#baranChatApp.customer-page .bcp-chat-head{min-height:84px;padding:14px clamp(16px,4vw,48px);background:linear-gradient(100deg,#21162b,#18111f);border-bottom:1px solid #4a3558}
#baranChatApp.customer-page .bcp-avatar{width:52px;height:52px;flex-basis:52px;font-size:20px}
#baranChatApp.customer-page .bcp-chat-title{font-size:18px}
#baranChatApp.customer-page .bcp-thread{padding:clamp(18px,4vw,48px);gap:16px}
#baranChatApp.customer-page .bcp-bubble{max-width:min(76%,720px);font-size:15px;padding:14px 18px 11px}
#baranChatApp.customer-page .bcp-status{padding:7px clamp(16px,4vw,48px)}
#baranChatApp.customer-page .bcp-compose{padding:14px clamp(14px,3vw,36px) calc(14px + env(safe-area-inset-bottom,0px))}
#baranChatApp.customer-page .bcp-back{display:none!important}
#baranChatApp.customer-page .bcp-top{padding:0 clamp(14px,3vw,36px)}
@media(max-width:760px){
 .bcp-top{height:58px;min-height:58px;flex-basis:58px;padding:0 11px;gap:9px}
 .bcp-brand{font-size:13px}
 .bcp-subtitle{display:none}
 .bcp-close{padding:9px 11px;font-size:11px;white-space:nowrap}
 .bcp-layout{display:block;padding:8px;min-height:0}
 .bcp-sidebar,.bcp-main{height:100%;border-radius:17px}
 #baranChatApp:not(.mobile-thread) .bcp-main{display:none}
 #baranChatApp.mobile-thread .bcp-sidebar{display:none}
 #baranChatApp.mobile-thread .bcp-main{display:flex}
 .bcp-back{display:inline-flex;padding:8px 10px;font-size:11px}
 .bcp-chat-head{min-height:70px;padding:9px 11px;gap:10px}
 .bcp-avatar{width:43px;height:43px;flex-basis:43px;font-size:16px}
 .bcp-chat-title{font-size:15px}
 .bcp-chat-hint{font-size:10px;max-width:48vw}
 .bcp-head-actions{gap:4px}
 .bcp-tool-btn{min-width:36px;height:36px;padding:0 8px}
 .bcp-thread{padding:14px 11px 18px;gap:11px}
 .bcp-bubble{max-width:89%;padding:11px 13px 9px;font-size:13px}
 .bcp-bubble-tools{min-height:24px}
 .bcp-actions-toggle{opacity:.7}
 .bcp-jump-latest{bottom:110px;left:11px;padding:9px 12px}
 .bcp-status{padding:5px 11px;font-size:9px}
 .bcp-compose{display:grid;grid-template-columns:auto auto minmax(0,1fr);align-items:center;gap:7px;padding:9px 9px calc(9px + env(safe-area-inset-bottom,0px))}
 .bcp-compose textarea{grid-column:1/-1;width:100%;min-width:0;min-height:54px;max-height:132px;padding:12px 13px!important;font-size:16px!important}
 .bcp-compose .bcp-emoji-toggle{grid-column:1;grid-row:2;width:44px;min-width:44px;height:43px}
 .bcp-compose .bcp-send{grid-column:2;grid-row:2;min-width:72px;height:43px;padding:0 12px;font-size:12px}
 .bcp-emoji-panel{grid-template-columns:repeat(7,36px);right:8px}
 .bcp-emoji{width:36px;height:36px}
 .bcp-reply-preview{margin:0 9px 7px;min-height:40px}
 #baranChatApp header.bcp-top{height:56px!important;min-height:56px!important;max-height:56px!important;flex:0 0 56px!important;padding:0 10px!important;gap:8px!important;background:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%)!important;background-image:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%)!important}
 #baranChatApp.customer-page .bcp-top{height:56px;min-height:56px;flex-basis:56px;padding:0 10px;gap:8px}
 #baranChatApp.customer-page .bcp-brand{font-size:12px}
 #baranChatApp.customer-page .bcp-close{padding:8px 10px;font-size:10px}
 #baranChatApp.customer-page .bcp-layout{display:flex!important;padding:0!important;height:auto!important}
 #baranChatApp.customer-page .bcp-main{display:flex!important;height:auto!important;border-radius:0!important}
 #baranChatApp.customer-page .bcp-chat-head{min-height:70px;padding:9px 12px;gap:10px}
 #baranChatApp.customer-page .bcp-avatar{width:43px;height:43px;flex-basis:43px}
 #baranChatApp.customer-page .bcp-chat-title{font-size:15px}
 #baranChatApp.customer-page .bcp-thread{padding:14px 11px 20px;gap:12px}
 #baranChatApp.customer-page .bcp-bubble{max-width:89%;padding:11px 13px 9px;font-size:13px}
 #baranChatApp.customer-page .bcp-compose{gap:7px;padding:9px 9px calc(9px + env(safe-area-inset-bottom))}
 #baranChatApp.customer-page .bcp-compose textarea{min-height:54px;padding:12px 13px!important}
 #baranChatApp.customer-page .bcp-send,#baranChatApp.customer-page .bcp-emoji-toggle{height:43px;min-width:44px}
 #baranChatApp.customer-page .bcp-send{min-width:72px;padding:0 12px;font-size:12px}
 #baranChatApp.customer-page .bcp-status{padding:5px 11px}
}
@media(min-width:761px) and (max-width:1050px){
 .bcp-layout{grid-template-columns:minmax(240px,290px) minmax(0,1fr);padding:10px;gap:10px}
 .bcp-thread{padding:18px}
 .bcp-bubble{max-width:86%}
}
@media(prefers-reduced-motion:reduce){#baranChatApp *,#baranChatApp *::before,#baranChatApp *::after{animation-duration:.01ms!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
`;document.head.append(s);
}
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
function openPage(isAdmin){if(adminMode)stopRahafPresence();ensureApp();clearReply();messageSearchOpen=false;$("bcpSearchBar").classList.remove("open");$("bcpMessageSearch").value="";const nextAdmin=!!isAdmin;const sameMode=adminMode===nextAdmin;adminMode=nextAdmin;const app=$("baranChatApp");app.classList.add("open");document.body.classList.add("baran-chat-page-open");startChatPolling();app.classList.toggle("admin-view",adminMode);app.classList.toggle("customer-page",!adminMode);app.dataset.view=adminMode?"admin":"customer";if(!sameMode||adminMode){currentConversation=null;currentCustomer=null;renderedMessages=[];}setView("list");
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
async function startConversation(c){currentCustomer=c;currentConversation=null;resetMessagePaging({messages:[],has_more:false});renderedMessages=[];$("bcpThread").replaceChildren();stopRahafPresence();renderList();const conversationTitle=customerTitle(c);setCustomerChatTitle(c,conversationTitle);$("bcpHint").textContent=[c.member_code,c.phone].filter(Boolean).join(" · ")||"محادثة مباشرة";$("bcpAvatar").textContent=(c.full_name||"B").slice(0,1);setView("thread");$("bcpInput").disabled=false;
 try{const d=await api("POST",{}, {action:"start",customer_id:c.id});currentConversation=d.conversation.id;startRahafPresence();await loadThread();}catch(e){$("bcpStatus").textContent=e.message;}}
async function loadThread(){const conversationId=currentConversation;if(!conversationId)return;const seq=++adminThreadLoadSeq;try{const d=await api("GET",{conversation_id:conversationId});if(seq!==adminThreadLoadSeq||currentConversation!==conversationId||!adminMode)return;syncMessagePaging(d);drawMessages(mergeKnownMessages(d.messages||[]));if(currentCustomer?.member_code===RAHAF_MEMBER_CODE)updatePeerPresence(d.peer_presence,"رهف ناصر");$("bcpStatus").textContent="متصل بالمحادثة";}catch(e){if(seq===adminThreadLoadSeq&&currentConversation===conversationId)$("bcpStatus").textContent=e.message;}}
async function ensureCustomerConversation(){const d=await api("POST",{}, {action:"ensure"});if(!d.conversation?.id)throw new Error("تعذر تهيئة المحادثة.");currentConversation=d.conversation.id;return currentConversation;}
async function loadCustomerThread(){const seq=++customerLoadSeq;try{if(!currentConversation)await ensureCustomerConversation();if(seq!==customerLoadSeq)return;const knownId=currentConversation;const d=await api("GET",{conversation_id:knownId});if(seq!==customerLoadSeq)return;if(!d.conversation){if(currentConversation){$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="تعذر تحديث الرسائل مؤقتاً؛ يمكنك متابعة الكتابة والمحاولة مجدداً.";return;}$("bcpThread").replaceChildren();const w=el("div","bcp-welcome");w.append(el("b","","لا توجد محادثة بعد"),el("span","","عندما تبدأ الإدارة محادثة معك ستصلك رسالة إشعار وتظهر هنا."));$("bcpThread").append(w);$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="المحادثة جاهزة؛ جارٍ تحديث الرسائل.";setView("thread");return;}currentConversation=d.conversation.id;currentCustomer={full_name:"إدارة باران"};startRahafPresence();$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";syncMessagePaging(d);drawMessages(mergeKnownMessages(d.messages||[]));updatePeerPresence(d.peer_presence,"إدارة باران");$("bcpStatus").textContent="محادثة خاصة مع إدارة باران";setView("thread");}catch(e){if(seq!==customerLoadSeq)return;$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالتك إلى إدارة باران...";$("bcpStatus").textContent="تعذر تحميل السجل حالياً: "+e.message+" — يمكنك كتابة الرسالة والمحاولة مجدداً.";}}
function resetMessagePaging(data){olderMessagesCursor=data?.messages?.[0]?.created_at||null;olderMessagesCursorId=data?.messages?.[0]?.id||null;hasOlderMessages=!!data?.has_more;loadingOlderMessages=false;}
function syncMessagePaging(data){if(!renderedMessages.length)resetMessagePaging(data);else hasOlderMessages=hasOlderMessages||!!data?.has_more;}
async function loadOlderMessages(){const box=$("bcpThread");if(!box||!currentConversation||!hasOlderMessages||!olderMessagesCursor||loadingOlderMessages)return;loadingOlderMessages=true;const conversationId=currentConversation;const previousHeight=box.scrollHeight;const previousTop=box.scrollTop;try{const d=await api("GET",{conversation_id:conversationId,before:olderMessagesCursor,before_id:olderMessagesCursorId});if(currentConversation!==conversationId)return;const older=d.messages||[];if(older.length){olderMessagesCursor=older[0].created_at;olderMessagesCursorId=older[0].id;drawMessages(mergeKnownMessages([...older,...renderedMessages]));box.scrollTop=box.scrollHeight-previousHeight+previousTop;}hasOlderMessages=!!d.has_more;if(!older.length)hasOlderMessages=false;}catch(e){$("bcpStatus").textContent="تعذر تحميل الرسائل الأقدم: "+e.message;}finally{loadingOlderMessages=false;}}
function mergeKnownMessages(rows){const merged=new Map((Array.isArray(rows)?rows:[]).filter(m=>m?.id).map(m=>[m.id,m]));for(const m of renderedMessages){if(m?.id&&!merged.has(m.id))merged.set(m.id,m);}return [...merged.values()].sort((a,b)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime());}
function drawMessages(rows){const box=$("bcpThread");if(!box)return;renderedMessages=Array.isArray(rows)?rows.slice():[];const bottom=box.scrollHeight-box.scrollTop-box.clientHeight<100;box.replaceChildren();let dayKey="";renderedMessages.forEach(m=>{const dt=new Date(m.created_at),nextDay=dt.toLocaleDateString("ar-SY");if(nextDay!==dayKey){dayKey=nextDay;box.append(el("div","bcp-date",nextDay));}const mine=adminMode?m.sender_role==="admin":m.sender_role==="customer";const b=el("div","bcp-bubble "+(mine?"mine":"theirs"));let visibleMessage=m.message||"",quoted="";const replyMatch=visibleMessage.match(/^↪ ([^\n]*)\n\n([\s\S]*)$/);if(replyMatch){quoted=replyMatch[1];visibleMessage=replyMatch[2];}const sender=m.sender_role==="admin"?(adminMode?"أنت":"إدارة باران"):m.sender_role==="customer"?(adminMode?(currentCustomer?.full_name||currentCustomer?.member_code||"العميل"):"أنت"):"مساعد باران";const senderNode=el("small","bcp-sender-name",sender);if(adminMode&&m.sender_role==="customer"&&currentCustomer?.member_code===RAHAF_MEMBER_CODE)senderNode.append(el("span","bcp-vip-badge bcp-vip-inline","✦ VIP"));b.append(senderNode);if(quoted)b.append(el("div","bcp-reply-quote","↪ "+quoted));b.append(document.createTextNode(visibleMessage));const time=dt.toLocaleTimeString("ar-SY",{hour:"2-digit",minute:"2-digit"});const meta=el("small","bcp-meta",time);if(mine&&m.read_at)meta.append(el("span","bcp-read","✓✓ تمت القراءة"));b.append(meta);const tools=el("div","bcp-bubble-tools");const toggle=el("button","bcp-actions-toggle","⋯");toggle.type="button";toggle.setAttribute("aria-label","خيارات الرسالة");toggle.setAttribute("aria-expanded","false");toggle.title="خيارات الرسالة";const menu=el("div","bcp-actions-menu");const reply=el("button","bcp-bubble-tool","↩");reply.type="button";reply.setAttribute("aria-label","الرد على الرسالة");reply.title="رد";reply.onclick=()=>{tools.classList.remove("open");toggle.setAttribute("aria-expanded","false");beginReply(visibleMessage);};const copy=el("button","bcp-bubble-tool","⧉");copy.type="button";copy.setAttribute("aria-label","نسخ نص الرسالة");copy.title="نسخ";copy.onclick=()=>{tools.classList.remove("open");toggle.setAttribute("aria-expanded","false");copyMessage(visibleMessage);};toggle.onclick=()=>{const opened=tools.classList.toggle("open");toggle.setAttribute("aria-expanded",String(opened));};menu.append(reply,copy);tools.append(toggle,menu);b.append(tools);box.append(b);});filterVisibleMessages();if(bottom)box.scrollTop=box.scrollHeight;}
async function sendMessage(e){e.preventDefault();const input=$("bcpInput"),plainMessage=input.value.trim();if(!plainMessage)return;const quotePrefix=replyTarget?"↪ "+replyTarget.replace(/[\r\n]+/g," ").slice(0,180)+"\n\n":"";const message=quotePrefix+plainMessage.slice(0,2000-quotePrefix.length);const btn=e.submitter||$("bcpAppSend");if(btn)btn.disabled=true;try{if(!adminMode&&!currentConversation)await ensureCustomerConversation();if(!currentConversation)throw new Error("اختر محادثة أولاً.");const sent=await api("POST",{}, {action:"send",conversation_id:currentConversation,message});if(sent?.message?.id&&!renderedMessages.some(m=>m.id===sent.message.id))drawMessages([...renderedMessages,sent.message]);input.value="";input.style.height="58px";clearReply();$("bcpEmojiPanel").hidden=true;await (adminMode?loadThread():loadCustomerThread());}catch(x){$("bcpStatus").textContent=x.message;}finally{if(btn)btn.disabled=false;}}
function closePage(){clearReply();messageSearchOpen=false;stopRahafPresence();$("baranChatApp")?.classList.remove("open","mobile-thread","customer-page");document.body.classList.remove("baran-chat-page-open");stopChatPolling();}
async function launchAdmin(id){openPage(true);if(!id)return false;try{const detail=await api("GET",{conversation_id:String(id)});const conv=detail.conversation;if(!conv?.id){$("bcpStatus").textContent="المحادثة المرتبطة بالإشعار غير موجودة.";return false;}currentConversation=conv.id;currentCustomer=detail.customer||{full_name:"عميل باران"};startRahafPresence();setCustomerChatTitle(currentCustomer);$("bcpHint").textContent=[currentCustomer.member_code,currentCustomer.phone].filter(Boolean).join(" · ")||"محادثة مباشرة";$("bcpAvatar").textContent=(currentCustomer.full_name||"B").slice(0,1);$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالة...";setView("thread");resetMessagePaging(detail);drawMessages(detail.messages||[]);$("bcpStatus").textContent="تم فتح المحادثة المحددة";return true;}catch(e){$("bcpStatus").textContent="تعذر فتح المحادثة: "+e.message;return false;}}
async function launchCustomerNotification(id){if(!id)return false;deferCustomerThreadLoad=true;openPage(false);deferCustomerThreadLoad=false;renderedMessages=[];try{const detail=await api("GET",{conversation_id:String(id)});const conv=detail.conversation;if(!conv?.id){$("bcpStatus").textContent="المحادثة المرتبطة بالإشعار غير موجودة أو لا تملك صلاحية الوصول.";return false;}currentConversation=conv.id;currentCustomer={full_name:"إدارة باران"};startRahafPresence();$("bcpTitle").textContent="محادثة الدعم الرسمية";$("bcpHint").textContent="القناة الرسمية للتواصل مع إدارة BARAN GAME";$("bcpAvatar").textContent="B";$("bcpInput").disabled=false;$("bcpInput").placeholder="اكتب رسالة...";setView("thread");resetMessagePaging(detail);drawMessages(detail.messages||[]);$("bcpStatus").textContent="تم فتح المحادثة المرتبطة بالإشعار";return true;}catch(e){$("bcpStatus").textContent="تعذر فتح المحادثة: "+e.message;return false;}}
function mount(){styles();ensureApp();bindDirectChatPagination();
 ["baranUserDirectoryList","opsCustomers"].forEach(listId=>{const list=$(listId);if(!list||list.dataset.chatPageBound)return;list.dataset.chatPageBound="1";const decorate=()=>list.querySelectorAll(".customer-directory-item[data-customer-id]").forEach(card=>{if(card.querySelector(".bcp-open"))return;const id=card.dataset.customerId;if(!id)return;const b=el("button","bcp-open","💬 مراسلة مباشرة");b.type="button";b.onclick=()=>launchAdminForCustomer(id);card.append(b);});new MutationObserver(decorate).observe(list,{childList:true,subtree:true});decorate();});
}
async function launchAdminForCustomer(id){openPage(true);try{const d=await api("GET",{action:"customers"});customers=d.customers||[];renderList();const c=customers.find(x=>x.id===id);if(c)await startConversation(c);else $("bcpStatus").textContent="تعذر العثور على حساب العميل.";}catch(e){$("bcpStatus").textContent=e.message;}}
window.openBaranDirectChatNotification=async function(item,audience){if(item?.entity_type!=="direct_chat"||!item.entity_id)return false;if(audience==="admin")return await launchAdmin(String(item.entity_id));return await launchCustomerNotification(String(item.entity_id));};
window.openBaranDirectChatAdmin=launchAdminForCustomer;window.openBaranDirectChatCustomer=()=>openPage(false);window.openBaranDirectChatInbox=()=>openPage(true);
function bindDirectChatPagination(){const thread=$("bcpThread");if(thread&&!thread.dataset.paginationBound){thread.dataset.paginationBound="1";thread.addEventListener("scroll",()=>{if(thread.scrollTop<=48)void loadOlderMessages();},{passive:true});}}
document.addEventListener("DOMContentLoaded",mount);if(document.readyState!=="loading")mount();
document.addEventListener("visibilitychange",()=>{
 if(document.visibilityState==="visible"){refreshOpenChat();startChatPolling();}
 else stopChatPolling();
 if(document.visibilityState==="visible")startRahafPresence();
 else stopRahafPresence();
});
})();