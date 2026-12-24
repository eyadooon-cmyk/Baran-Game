'use strict';
const STORAGE_KEY='baran.club.prototype.controls.v1';
function normalizeControls(value={}){
 const safe=value&&typeof value==='object'?value:{};
 const clubEnabled=safe.clubEnabled!==false;
 return {clubEnabled,pointsEnabled:clubEnabled&&safe.pointsEnabled!==false};
}
function resolveControls(value={}){
 const state=normalizeControls(value);
 return {clubEnabled:state.clubEnabled,pointsEnabled:state.pointsEnabled,tiersEnabled:state.clubEnabled};
}
function readControls(){
 try{return normalizeControls(JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}'));}
 catch{return normalizeControls();}
}
function writeControls(value){
 const state=normalizeControls(value);
 try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}catch{}
 return state;
}
const api={storageKey:STORAGE_KEY,normalize:normalizeControls,resolve:resolveControls,read:readControls,write:writeControls};
if(typeof window!=='undefined')window.BaranClubControls=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
