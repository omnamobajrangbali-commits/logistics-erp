"use strict";
(()=>{
const $=id=>document.getElementById(id);
const cid=()=>document.documentElement.dataset.activeCompanyId||"";
async function api(url,body,methodOverride,requestOptions={}){
 const headers={};
 const activeCid=cid();
 if(/^\d+$/.test(activeCid)&&Number(activeCid)>0)headers["x-company-id"]=activeCid;
 const options={cache:"no-store",credentials:"same-origin",...(requestOptions||{})};
 const m=(methodOverride||(body!==undefined?"POST":"GET")).toUpperCase();
 if(m!=="GET"&&m!=="HEAD"){
  options.method=m;
  if(body!==undefined){
   headers["Content-Type"]="application/json";
   options.body=JSON.stringify(body);
  }
 }
 if(Object.keys(headers).length)options.headers=headers;
 const canRetry=m==="GET"||m==="HEAD";
 const retryDelays=canRetry?[800]:[];
 const isPreview=/preview|parse/i.test(String(url))||(body&&String(body.mode||"").toLowerCase()==="preview");
 const isCommit=!canRetry&&(/import|commit/i.test(String(url))||(body&&String(body.mode||"").toLowerCase()==="commit"));
 const timeoutMs=canRetry?60000:(isCommit?120000:(isPreview?45000:30000));
 const fetchFn=window.erpPreviewDemo?.fetch||window.fetch;
 let response=null;
 let lastErr=null;
 for(let attempt=0;attempt<=retryDelays.length;attempt++){
  const controller=typeof AbortController!=="undefined"?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
  try{
   response=await fetchFn(url,controller?{...options,signal:controller.signal}:options);
  }catch(netErr){
   if(netErr?.name==="AbortError"&&attempt<retryDelays.length){
    await new Promise(resolve=>setTimeout(resolve,retryDelays[attempt]));
    continue;
   }
   if(netErr?.name==="AbortError"){
    if(isCommit){
     throw Error("Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates.");
    }
    throw Error(`Request timed out after ${Math.round(timeoutMs/1000)}s for ${url}. Server or database may be busy — please try again.`);
   }
   lastErr=netErr;
   if(attempt<retryDelays.length){
    await new Promise(resolve=>setTimeout(resolve,retryDelays[attempt]));
    continue;
   }
   throw Error(netErr?.message||`Network error while loading ${url}. Please try again.`);
  }finally{
   if(timer)clearTimeout(timer);
  }
  const isTransientGateway=response.status===502||response.status===503||response.status===504;
  const ct=(response.headers.get("content-type")||"").toLowerCase();
  if(isTransientGateway&&attempt<retryDelays.length){
   await new Promise(resolve=>setTimeout(resolve,retryDelays[attempt]));
   continue;
  }
  if(!ct.includes("application/json")){
   const snippet=await response.text().catch(()=>"");
   const isHtml=/^\s*<!doctype|^\s*<html/i.test(snippet);
   if(isTransientGateway){
    throw Error(`Server is temporarily busy or restarting (HTTP ${response.status}) for ${url}. Please click Refresh in a few seconds.`);
   }
   throw Error(
    isHtml
     ? `Server returned an unexpected HTML response (HTTP ${response.status}) for ${url}. Please check backend logs and database connectivity.`
     : (snippet.slice(0,180)||`Invalid non-JSON response (HTTP ${response.status})`)
   );
  }
  const data=await response.json();
  if(!response.ok||!data.success){
   const err=Error(data.message||`REQUEST FAILED (HTTP ${response.status})`);
   err.status=response.status;
   err.payload=data;
   throw err;
  }
  return data;
 }
 throw lastErr||Error(`REQUEST FAILED FOR ${url}`);
}
function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
function status(root,text,type){if(!root)return;root.querySelectorAll("[data-status]").forEach(node=>{node.textContent=text||"";node.className="ef-status "+(type||"");});}
function getUserStamp(){
 return window.erpGetCurrentUser?window.erpGetCurrentUser():{userId:"1",username:"user",fullName:"ERP USER",label:"ERP-USER"};
}
function fmtShortTime(iso){
 if(!iso)return "";
 try{return new Date(iso).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});}catch{return "";}
}
function fmtINR(val){
 const n=Number(val)||0;
 return "₹"+n.toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:2});
}

/* ========================================================
   MULTI-WINDOW & SPLIT-SCREEN WORKSPACE MANAGER
   ======================================================== */
const erpWindowManager=(()=>{
 const LAUNCH_MODE_KEY="raja_erp_launch_mode_v2";
 const panes=new Map();
 const navigationHistory=[];
 let order=[];
 let activeKey=null;
 let secondaryKey=null;
 let splitMode=false;
 let wired=false;
 let splitPickerPane=null;

 function isCompactDevice(){
  try{
   return Boolean(window.matchMedia?.("(max-width: 768px), (pointer: coarse)")?.matches);
  }catch{return false;}
 }

 function getLaunchMode(){
  // Keep mobile modules inside the current workspace so company/FY context is retained.
  if(isCompactDevice())return "tab";
  try{
   const v=localStorage.getItem(LAUNCH_MODE_KEY);
   if(v==="newtab"||v==="split"||v==="tab")return v;
  }catch{}
  return "tab";
 }

 function setLaunchMode(mode){
  wireControls();
  const m=isCompactDevice()?"tab":((mode==="newtab"||mode==="split"||mode==="tab")?mode:"tab");
  try{localStorage.setItem(LAUNCH_MODE_KEY,m);}catch{}
  if(m==="split"){
   splitMode=true;
   if(!secondaryKey)secondaryKey=order.find(k=>k!==activeKey)||null;
  }
  syncLaunchModeUi();
  if(panes.size>0)renderLayout();
 }

 function syncLaunchModeUi(){
  const m=getLaunchMode();
  document.querySelectorAll(".erp-launch-mode-btn[data-launch-mode]").forEach(btn=>{
   const on=btn.dataset.launchMode===m;
   btn.classList.toggle("is-active",on);
   btn.setAttribute("aria-pressed",String(on));
  });
 }

 const SPLIT_CATALOG=[
  {code:"LDM-01",label:"Lead Management",mod:"CRM",tone:"amber"},
  {code:"PRT-01",label:"Party Master",mod:"MST",tone:"teal"},
  {code:"MST",label:"Master Hub",mod:"MST",tone:"emerald"},
  {code:"VHC-01",label:"Vehicle Master",mod:"MST",tone:"emerald"},
  {code:"VHC-02",label:"Vehicle Compliance",mod:"OPS",tone:"blue"},
  {code:"VHC-03",label:"Vehicle Maintenance",mod:"OPS",tone:"amber"},
  {code:"VHC-04",label:"Vehicle Accounting",mod:"FIN",tone:"purple"},
  {code:"VHC-REG",label:"Vehicle Register",mod:"MST",tone:"teal"},
  {code:"CST-01",label:"Customer Master",mod:"MST",tone:"teal"},
  {code:"LSM-01",label:"Lead Source Master",mod:"MST",tone:"amber"},
  {code:"ETP-01",label:"Enquiry Type Master",mod:"MST",tone:"teal"},
  {code:"EMP-01",label:"Employee Master",mod:"MST",tone:"violet"},
  {code:"BRN-01",label:"Branch Master",mod:"MST",tone:"teal"},
  {code:"RPT-01",label:"Summary Reports",mod:"RPT",tone:"rose"},
  {code:"OPS",label:"Operations",mod:"OPS",tone:"sky"},
  {code:"TCM-01",label:"Tax Classification",mod:"MST",tone:"emerald"},
  {code:"FIN",label:"Finance",mod:"FIN",tone:"violet"},
  {code:"TAX",label:"Tax & Regulatory",mod:"TAX",tone:"emerald"},
  {code:"GST-REG",label:"GST Display Register",mod:"TAX",tone:"teal"},
  {code:"HRA",label:"HRA Desk",mod:"HRA",tone:"purple"},
  {code:"BUD-01",label:"Budget & Performance",mod:"BUD",tone:"emerald"},
  {code:"DB",label:"Dashboard",mod:"DB",tone:"slate"}
 ];

 function ensureSplitPickerPane(){
  if(splitPickerPane)return splitPickerPane;
  const p=el("div","erp-win-pane erp-split-picker-pane");
  p.id="erpSplitPickerPane";
  p.innerHTML=`
   <div class="erp-split-picker-head">
    <div>
     <span class="erp-split-picker-kicker">SIDE-BY-SIDE SPLIT SCREEN</span>
     <strong>SELECT 2ND WINDOW FOR RIGHT PANE</strong>
    </div>
    <button type="button" class="erp-split-picker-close" id="erpSplitPickerCloseBtn" data-tip="Exit Split View and return to Single Window">CLOSE SPLIT ×</button>
   </div>
   <div class="erp-split-picker-body">
    <form class="erp-split-picker-form" id="erpSplitPickerForm" autocomplete="off">
     <input type="text" id="erpSplitPickerInput" placeholder="Enter T-Code (e.g. LDM-01, BRN-01, RPT-01)..." maxlength="20">
     <button type="submit" class="erp-btn erp-btn-primary">OPEN RIGHT →</button>
    </form>
    <div class="erp-split-picker-grid" id="erpSplitPickerGrid"></div>
   </div>`;
  const grid=p.querySelector("#erpSplitPickerGrid");
  SPLIT_CATALOG.forEach(item=>{
   const b=el("button",`erp-split-pick-btn is-${item.tone}`);
   b.type="button";
   b.dataset.splitCode=item.code;
   b.dataset.tip=`Open ${item.code} (${item.label}) in Right Split Pane`;
   b.innerHTML=`<span>${item.code}</span><strong>${item.label}</strong><small>${item.mod} · OPEN SIDE-BY-SIDE</small>`;
   b.addEventListener("click",()=>{
    window.erpTcodeRouter?.open(item.code,{inSplit:true,forceSameTab:true});
   });
   grid.appendChild(b);
  });
  p.querySelector("#erpSplitPickerCloseBtn").addEventListener("click",()=>{
   splitMode=false;
   renderLayout();
  });
  p.querySelector("#erpSplitPickerForm").addEventListener("submit",ev=>{
   ev.preventDefault();
   const val=p.querySelector("#erpSplitPickerInput").value.trim();
   if(val)window.erpTcodeRouter?.open(val,{inSplit:true,forceSameTab:true});
  });
  splitPickerPane=p;
  return p;
 }

 function getViewport(){
  const container=$("companyModuleContainer");
  if(!container)return null;
  let vp=container.querySelector("#erpWinViewport");
  if(!vp){
   container.replaceChildren();
   vp=document.createElement("div");
   vp.id="erpWinViewport";
   vp.className="erp-win-viewport";
   container.appendChild(vp);
  }
  return vp;
 }

 function showScreenShell(){
  const period=$("financialPeriodScreen");
  const ws=$("erpModuleWorkspace");
  const explorer=$("erpModuleExplorer");
  const explorerFrame=$("erpExplorerFrame");
  const detail=$("erpModuleScreen");
  if(period)period.hidden=true;
  if(ws)ws.hidden=false;
  if(explorer)explorer.hidden=true;
  if(explorerFrame)explorerFrame.hidden=true;
  if(detail)detail.hidden=false;
  document.documentElement.dataset.erpCurrentScreen="module-detail";
 }

 function showExplorerShell(){
  navigationHistory.length=0;
  activeKey=null;
  secondaryKey=null;
  const ws=$("erpModuleWorkspace");
  const explorer=$("erpModuleExplorer");
  const explorerFrame=$("erpExplorerFrame");
  const detail=$("erpModuleScreen");
  if(ws)ws.hidden=false;
  if(detail)detail.hidden=true;
  if(explorerFrame)explorerFrame.hidden=false;
  if(explorer)explorer.hidden=false;
  document.documentElement.dataset.erpCurrentScreen="module-home";
  delete document.documentElement.dataset.activeScreenCode;
  syncExplorerBadge();
  syncLaunchModeUi();
 }

 function syncExplorerBadge(){
  const btn=$("erpReturnToOpenWinsBtn");
  const countEl=$("erpOpenWinsCount");
  if(countEl)countEl.textContent=String(panes.size);
  if(btn)btn.hidden=panes.size===0;
 }

 function rememberNavigation(fromKey,toKey){
  if(!fromKey||fromKey===toKey||!panes.has(fromKey))return;
  if(navigationHistory[navigationHistory.length-1]!==fromKey)navigationHistory.push(fromKey);
 }

 function back(){
  while(navigationHistory.length){
   const previous=navigationHistory.pop();
   if(!panes.has(previous))continue;
   const current=activeKey;
   activeKey=previous;
   if(splitMode&&current&&current!==previous)secondaryKey=current;
   showScreenShell();
   renderLayout();
   return true;
  }
  showExplorerShell();
  return false;
 }

 function swapPanes(){
  if(!activeKey||!secondaryKey)return;
  const tmp=activeKey;
  activeKey=secondaryKey;
  secondaryKey=tmp;
  renderLayout();
 }

 function wireControls(){
  if(wired)return;
  wired=true;
  syncLaunchModeUi();
  document.addEventListener("keydown",ev=>{
   if(ev.altKey&&!ev.ctrlKey&&!ev.metaKey&&ev.key==="ArrowLeft"){
    const detail=$("erpModuleScreen");
    if(!detail||detail.hidden)return;
    ev.preventDefault();
    ev.stopPropagation();
    back();
   }
  },true);
  const historyBackBtn=$("erpBackHistoryBtn");
  if(historyBackBtn)historyBackBtn.addEventListener("click",back);
  document.addEventListener("click",ev=>{
   const modeBtn=ev.target.closest?.(".erp-launch-mode-btn[data-launch-mode]");
   if(modeBtn){
    setLaunchMode(modeBtn.dataset.launchMode);
   }
  });
  const splitBtn=$("erpSplitToggleBtn");
  if(splitBtn){
   splitBtn.addEventListener("click",()=>{
    splitMode=!splitMode;
    if(splitMode&&!secondaryKey){
     secondaryKey=order.find(k=>k!==activeKey)||null;
    }
    renderLayout();
   });
  }
  const tcodeBtn=$("erpWinTcodeBtn");
  if(tcodeBtn){
   tcodeBtn.addEventListener("click",()=>window.erpTcodeRouter?.openPalette());
  }
  const retBtn=$("erpReturnToOpenWinsBtn");
  if(retBtn){
   retBtn.addEventListener("click",()=>{
    if(!panes.size)return;
    showScreenShell();
    renderLayout();
   });
  }
 }

 function shouldAutoNewTab(targetKey,opts={}){
  if(opts.forceSameTab||opts.inSplit||opts.onClose||opts.restoreState)return false;
  if(window.__erpBranchBeforeFY)return false;
  if(getLaunchMode()!=="newtab")return false;
  if(panes.has(targetKey))return false;
  const explorer=$("erpModuleExplorer");
  const explorerVisible=explorer&&!explorer.hidden;
  if(explorerVisible||panes.size>=1)return true;
  return false;
 }

 function renderLayout(){
  wireControls();
  syncLaunchModeUi();
  const vp=getViewport();
  const tabsEl=$("erpWinTabs");
  const splitBtn=$("erpSplitToggleBtn");
  const popout=$("erpPopoutTabBtn");
  if(!vp)return;

  if(!activeKey||!panes.has(activeKey)){
   activeKey=order[order.length-1]||null;
  }
  if(secondaryKey===activeKey||!panes.has(secondaryKey)){
   secondaryKey=order.find(k=>k!==activeKey)||null;
  }

  const hasTwo=panes.size>=2&&Boolean(secondaryKey);
  const showSplit=splitMode&&panes.size>=1;
  vp.classList.toggle("is-split",showSplit);

  panes.forEach((meta,key)=>{
   const show=showSplit?(key===activeKey||key===secondaryKey):(key===activeKey);
   meta.pane.hidden=!show;
   meta.pane.classList.toggle("is-focused",key===activeKey);
   meta.pane.classList.toggle("is-secondary",showSplit&&hasTwo&&key===secondaryKey);
   if(meta.slotLabel){
    meta.slotLabel.textContent=(key===activeKey?"LEFT":"RIGHT")+" · "+(meta.tcode||key);
   }
   if(meta.paneBar)meta.paneBar.hidden=!showSplit;
   if(meta.swapBtn)meta.swapBtn.hidden=!hasTwo;
   if(meta.popBtn)meta.popBtn.href=window.erpBuildTcodeUrl?window.erpBuildTcodeUrl(meta.tcode||key):("/?tcode="+encodeURIComponent(meta.tcode||key));
  });

  if(showSplit&&!hasTwo){
   const picker=ensureSplitPickerPane();
   picker.querySelectorAll(".erp-split-pick-btn").forEach(b=>{
    b.disabled=b.dataset.splitCode===activeKey;
   });
   if(picker.parentElement!==vp)vp.appendChild(picker);
   picker.hidden=false;
  }else if(splitPickerPane){
   splitPickerPane.hidden=true;
  }

  if(tabsEl){
   tabsEl.replaceChildren();
   order.forEach(key=>{
    const meta=panes.get(key);
    if(!meta)return;
    const isAct=key===activeKey;
    const isSec=showSplit&&hasTwo&&key===secondaryKey;
    const tab=el("div","erp-win-tab"+(isAct?" is-active":"")+(isSec?" is-secondary":""));
    tab.setAttribute("role","tab");
    tab.setAttribute("aria-selected",String(isAct));

    const mainBtn=el("button","erp-win-tab-btn");
    mainBtn.type="button";
    const cleanTitle=String(meta.title||key).replace(/^MASTER\s*[·\-–]\s*/i,"");
    mainBtn.dataset.tip=`Switch to ${meta.tcode} · ${cleanTitle}`;
    const codeSpan=el("span","erp-win-tab-code",meta.tcode||key);
    const titleSpan=el("span","erp-win-tab-title",cleanTitle);
    mainBtn.append(codeSpan,titleSpan);
    mainBtn.onclick=()=>focus(key);

    const closeBtn=el("button","erp-win-tab-close","×");
    closeBtn.type="button";
    closeBtn.setAttribute("aria-label",`Close ${meta.title||key}`);
    closeBtn.dataset.tip=`Close ${meta.tcode||key} tab`;
    closeBtn.onclick=ev=>{ev.stopPropagation();close(key);};

    tab.append(mainBtn,closeBtn);
    tabsEl.appendChild(tab);
   });
  }

  if(splitBtn){
   splitBtn.classList.toggle("is-active",showSplit);
   splitBtn.setAttribute("aria-pressed",String(showSplit));
   splitBtn.dataset.tip=showSplit?"Split-Screen Active (click to return to Single View)":"Open Side-by-Side Split Screen";
  }

  const activeMeta=activeKey?panes.get(activeKey):null;
  if(activeMeta){
   document.documentElement.dataset.activeScreenCode=activeMeta.tcode||activeKey;
   document.documentElement.dataset.activeModule=activeMeta.module||"ERP";
   const titleEl=$("erpModuleTitle"),codeEl=$("erpActiveScreenCode");
   if(titleEl)titleEl.textContent=activeMeta.title||activeKey;
   if(codeEl)codeEl.textContent=activeMeta.tcode||activeKey;
   if(popout){
    const t=activeMeta.tcode||activeKey;
    popout.href=window.erpBuildTcodeUrl?window.erpBuildTcodeUrl(t):("/?tcode="+encodeURIComponent(t));
    popout.dataset.tip=`Open ${t} in a separate browser tab`;
   }
  }
  syncExplorerBadge();
 }

 function mount(winKey,opts={}){
  wireControls();
  showScreenShell();
  const vp=getViewport();
  if(!vp)return null;

  if(opts.inSplit){
   splitMode=true;
  }else if(getLaunchMode()==="split"&&panes.size>=1&&!panes.has(winKey)&&!window.__erpBranchBeforeFY){
   splitMode=true;
  }

  const existing=panes.get(winKey);
  if(existing){
   if(opts.title)existing.title=opts.title;
   if(opts.tcode)existing.tcode=opts.tcode;
   if(opts.module)existing.module=opts.module;
   if(typeof opts.onClose==="function")existing.onClose=opts.onClose;
   if(opts.fresh){
    existing.body.replaceChildren();
   }
   focus(winKey);
   return existing.body;
  }

  rememberNavigation(activeKey,winKey);
  const pane=el("div","erp-win-pane");
  pane.dataset.winKey=winKey;

  const paneBar=el("div","erp-win-pane-bar");
  paneBar.hidden=true;
  const slotLabel=el("span","erp-win-pane-slot",(opts.tcode||winKey));
  const titleLabel=el("span","erp-win-pane-title",opts.title||winKey);
  const paneActions=el("div","erp-win-pane-actions");

  const swapBtn=el("button","erp-win-pane-btn","⇄ SWAP");
  swapBtn.type="button";
  swapBtn.dataset.tip="Swap Left & Right split panes";
  swapBtn.onclick=ev=>{ev.stopPropagation();swapPanes();};

  const popBtn=el("a","erp-win-pane-btn","↗ TAB");
  popBtn.target="_blank";
  popBtn.rel="noopener noreferrer";
  popBtn.href=window.erpBuildTcodeUrl?window.erpBuildTcodeUrl(opts.tcode||winKey):("/?tcode="+encodeURIComponent(opts.tcode||winKey));
  popBtn.dataset.tip=`Pop ${opts.tcode||winKey} out into a new browser tab`;
  popBtn.onclick=ev=>{
   ev.stopPropagation();
   popBtn.href=window.erpBuildTcodeUrl?window.erpBuildTcodeUrl(opts.tcode||winKey):("/?tcode="+encodeURIComponent(opts.tcode||winKey));
  };

  const fullBtn=el("button","erp-win-pane-btn","⤢ FULL");
  fullBtn.type="button";
  fullBtn.dataset.tip="Expand this pane to single full view";
  fullBtn.onclick=ev=>{
   ev.stopPropagation();
   splitMode=false;
   activeKey=winKey;
   renderLayout();
  };

  const closePaneBtn=el("button","erp-win-pane-btn is-close","×");
  closePaneBtn.type="button";
  closePaneBtn.dataset.tip=`Close ${opts.tcode||winKey}`;
  closePaneBtn.onclick=ev=>{ev.stopPropagation();close(winKey);};

  paneActions.append(swapBtn,popBtn,fullBtn,closePaneBtn);
  paneBar.append(slotLabel,titleLabel,paneActions);

  pane.addEventListener("mousedown",()=>{
   if(activeKey!==winKey){
    if(splitMode&&activeKey&&activeKey!==winKey&&!secondaryKey)secondaryKey=activeKey;
    renderLayout();
   }
  });
  const body=el("div","erp-win-pane-body");
  pane.append(paneBar,body);
  vp.appendChild(pane);

  panes.set(winKey,{
   key:winKey,
   title:opts.title||winKey,
   tcode:opts.tcode||winKey,
   module:opts.module||"ERP",
   pane,
   paneBar,
   slotLabel,
   swapBtn,
   popBtn,
   body,
   onClose:opts.onClose||null
  });
  if(splitMode&&activeKey&&activeKey!==winKey){
   secondaryKey=activeKey;
  }
  order.push(winKey);
  activeKey=winKey;
  renderLayout();
  return body;
 }

 function focus(winKey){
  if(!panes.has(winKey))return false;
  if(activeKey!==winKey)rememberNavigation(activeKey,winKey);
  showScreenShell();
  if(splitMode&&activeKey&&activeKey!==winKey){
   if(winKey===secondaryKey){
    const prev=activeKey;
    activeKey=winKey;
    secondaryKey=prev;
   }else{
    secondaryKey=activeKey;
    activeKey=winKey;
   }
  }else{
   activeKey=winKey;
  }
  renderLayout();
  return true;
 }

 function close(winKey){
  const meta=panes.get(winKey);
  if(!meta)return;
  const customOnClose=meta.onClose;
  let closedMasterDetail=null;
  try{
   const saved=JSON.parse(sessionStorage.getItem("raja_erp_last_master")||"null");
   if(saved && (saved.code===winKey || saved.code===meta.tcode)){
    saved.closedAt=Date.now();
    sessionStorage.setItem("raja_erp_last_master",JSON.stringify(saved));
    closedMasterDetail=saved;
   }
  }catch{}
  meta.pane.remove();
  panes.delete(winKey);
  order=order.filter(k=>k!==winKey);
  if(secondaryKey===winKey)secondaryKey=null;
  if(activeKey===winKey){
   activeKey=secondaryKey&&panes.has(secondaryKey)?secondaryKey:(order[order.length-1]||null);
   if(activeKey===secondaryKey)secondaryKey=order.find(k=>k!==activeKey)||null;
  }
  renderLayout();
  if(typeof customOnClose==="function"){
   customOnClose();
  }else if(panes.size===0){
   showExplorerShell();
  }
  if(closedMasterDetail){
   try{window.dispatchEvent(new CustomEvent("erp:master-closed",{detail:closedMasterDetail}));}catch{}
  }
 }

 function clearAll(){
  const container=$("companyModuleContainer");
  panes.forEach(meta=>meta.pane.remove());
  panes.clear();
  order=[];
  navigationHistory.length=0;
  activeKey=null;
  secondaryKey=null;
  splitMode=false;
  if(splitPickerPane){splitPickerPane.remove();splitPickerPane=null;}
  if(container){
   container.classList.remove("ef-fullscreen-host");
   container.replaceChildren();
  }
  document.body.classList.remove("erp-fullscreen-lock");
  const tabsEl=$("erpWinTabs");
  if(tabsEl)tabsEl.replaceChildren();
  syncExplorerBadge();
 }

 return{
  mount,
  focus,
  back,
  close,
  clearAll,
  showExplorerShell,
  showScreenShell,
  getLaunchMode,
  setLaunchMode,
  shouldAutoNewTab,
  setSplitMode:val=>{splitMode=Boolean(val);if(splitMode&&!secondaryKey)secondaryKey=order.find(k=>k!==activeKey)||null;if(panes.size)renderLayout();},
  has:key=>panes.has(key),
  getBody:key=>panes.get(key)?.body||null,
  openCount:()=>panes.size,
  getActiveKey:()=>activeKey,
  toggleSplit:()=>{splitMode=!splitMode;if(splitMode&&!secondaryKey)secondaryKey=order.find(k=>k!==activeKey)||null;renderLayout();}
 };
})();

window.erpWindowManager=erpWindowManager;
window.erpWinMount=(winKey,opts={})=>erpWindowManager.mount(winKey,opts);
if(document.readyState==="loading"){
 document.addEventListener("DOMContentLoaded",()=>{erpWindowManager.setLaunchMode(erpWindowManager.getLaunchMode());});
}else{
 erpWindowManager.setLaunchMode(erpWindowManager.getLaunchMode());
}


/* Refresh feedback: visible, accessible state for async register reloads. */
(function(){
 const style=document.createElement("style");
 style.textContent=`
.ef-refresh-note{display:inline-flex;align-items:center;gap:6px;margin-left:8px;font-size:11px;font-weight:700;line-height:1.35;vertical-align:middle;color:#64748b}
.ef-refresh-note.is-loading{color:#2563eb}.ef-refresh-note.is-success{color:#15803d}.ef-refresh-note.is-error{color:#b91c1c;max-width:min(260px,55vw);white-space:normal}
.ef-refresh-spinner{display:inline-block;width:13px;height:13px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:efRefreshSpin .7s linear infinite;vertical-align:middle}
.erp-btn.is-refreshing,.ldm-btn-secondary.is-refreshing,.ef-icon-btn.is-refreshing{opacity:.85;cursor:wait}
@keyframes efRefreshSpin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.ef-refresh-spinner{animation-duration:1.8s}}
`;
 (document.head||document.documentElement).appendChild(style);
})();

/* ========================================================
   BUTTON LOCK HELPER (single-click responsiveness)
   ======================================================== */
async function withBtnLock(btn,busyText,fn){
 if(!btn)return fn();
 if(btn.dataset.busy==="1")return;
 const prevHtml=btn.innerHTML,prevDis=btn.disabled;
 let note=btn.parentElement?.querySelector(`[data-refresh-note-for="${btn.id}"]`);
 if(!note){note=document.createElement("span");note.className="ef-refresh-note";note.dataset.refreshNoteFor=btn.id||"refresh";note.setAttribute("role","status");note.setAttribute("aria-live","polite");btn.insertAdjacentElement("afterend",note);}
 btn.dataset.busy="1";btn.disabled=true;btn.setAttribute("aria-busy","true");btn.classList.add("is-refreshing");
 if(busyText)btn.innerHTML='<span class="ef-refresh-spinner" aria-hidden="true"></span><span>'+busyText+'</span>';
 note.className="ef-refresh-note is-loading";note.textContent="Please wait…";
 try{
  const result=await fn();if(result===false)throw Error("One or more records could not be loaded");
  note.className="ef-refresh-note is-success";note.textContent="✓ Updated just now";
  clearTimeout(note._hideTimer);note._hideTimer=setTimeout(()=>{if(note?.isConnected){note.textContent="";note.className="ef-refresh-note";}},5000);return result;
 }catch(error){note.className="ef-refresh-note is-error";note.textContent="⚠ Refresh failed · "+String(error?.message||"Please retry").slice(0,110);clearTimeout(note._hideTimer);return false;}
 finally{btn.dataset.busy="";btn.disabled=prevDis;btn.removeAttribute("aria-busy");btn.classList.remove("is-refreshing");btn.innerHTML=prevHtml;}
}

window.runWithButtonRefresh = function(button, action) {
 return withBtnLock(button, "Refreshing…", action);
};

function setBanner(box,msg,type="error"){
 if(!box)return;
 box.replaceChildren();
 if(!msg)return;
 const b=el("div","cst-alert-banner "+(type==="error"?"is-error":(type==="warn"?"is-request":"is-override")));
 const symbol=type==="error"?"⚠":(type==="warn"?"!":(type==="info"?"i":"✓"));
 b.append(el("span","cst-alert-symbol",symbol),el("span","cst-alert-message",String(msg)));
 box.append(b);
}

function enhanceSearchableSelect(select){
 if(!select||select.dataset.searchableEnhanced==="1")return;
 const scope=select.closest("#efCrmHub, #efEnqHub, #efCstHub, #efLeadMaster");
 if(!scope)return;
 select.dataset.searchableEnhanced="1";
 select.dataset.searchableCombo="1";
 const wrapper=document.createElement("div");
 wrapper.className="ef-searchable-select";
 const input=document.createElement("input");
 const baseSelId=select.id||select.name||("erpSelect_"+Math.random().toString(36).slice(2,8));
 input.type="search";
 input.id=baseSelId+"SearchInput";
 input.name=baseSelId+"_search";
 input.className="ef-searchable-input";
 input.autocomplete="off";
 input.placeholder=select.dataset.searchPlaceholder||select.options[0]?.textContent||"Type to search...";
 input.setAttribute("role","combobox");
 input.setAttribute("aria-autocomplete","list");
 input.setAttribute("aria-expanded","false");
 if(select.getAttribute("aria-label"))input.setAttribute("aria-label",select.getAttribute("aria-label"));
 const list=document.createElement("div");
 list.className="ef-searchable-options";
 list.id=(select.id||"erpSelect")+"Options";
 list.setAttribute("role","listbox");
 list.hidden=true;
 input.setAttribute("aria-controls",list.id);
 select.parentNode.insertBefore(wrapper,select);
 wrapper.append(input,list,select);
 select.classList.add("ef-searchable-native");
 select.tabIndex=-1;
 const wasRequired=select.required;
 if(wasRequired){input.required=true;select.required=false;}
 let timer=null;
 let remoteController=null;
 let lastQuery="";
 const sync=()=>{
  const option=select.selectedOptions?.[0];
  if(option&&option.value)input.value=option.textContent;
  else if(document.activeElement!==input)input.value="";
  input.disabled=select.disabled;
  input.placeholder=select.dataset.searchPlaceholder||select.options[0]?.textContent||"Type to search...";
  input.required=wasRequired&&!select.disabled;
  input.setCustomValidity(wasRequired&&!select.disabled&&!select.value?"Choose a saved option from the suggestions.":"");
  wrapper.classList.toggle("is-disabled",select.disabled);
 };
 const optionsFromSelect=()=>{
  return Array.from(select.options).filter(o=>o.value&&!o.disabled&&!o.hidden)
   .map(o=>({value:o.value,label:o.textContent}));
 };
 const render=(items,query)=>{
  list.replaceChildren();
  const q=String(query||"").trim().toLowerCase();
  const matches=items.filter(x=>!q||x.label.toLowerCase().includes(q)).slice(0,40);
  if(!matches.length){
   list.append(el("div","ef-searchable-empty","No saved match found"));
  }else{
   matches.forEach(item=>{
    const option=el("button","ef-searchable-option",item.label);
    option.type="button";
    option.setAttribute("role","option");
    option.addEventListener("pointerdown",ev=>ev.preventDefault());
    option.addEventListener("click",()=>{
     select.value=String(item.value);
     input.value=item.label;
     list.hidden=true;
     input.setAttribute("aria-expanded","false");
     select.dispatchEvent(new Event("change",{bubbles:true}));
     input.focus();
    });
    list.append(option);
   });
  }
  list.hidden=false;
  input.setAttribute("aria-expanded","true");
 };
 const remoteSearch=async query=>{
  const endpoint=select.dataset.searchApi;
  const kind=select.dataset.searchKind;
  if(!endpoint||!kind||query.length<2)return;
  const customerSelector=select.dataset.filterCustomer;
  const customerId=customerSelector?document.querySelector(customerSelector)?.value:"";
  if(customerSelector&&!customerId)return;
  let url=endpoint+(endpoint.includes("?")?"&":"?")+"q="+encodeURIComponent(query);
  if(customerId)url+="&customer_id="+encodeURIComponent(customerId);
  try{
   if(remoteController)remoteController.abort();
   remoteController=typeof AbortController==="function"?new AbortController():null;
   const result=await api(url,undefined,undefined,{signal:remoteController?.signal});
   if(input.value.trim()!==query)return;
   const rows=kind==="customers"?(result.customers||[]):(result.enquiries||[]);
   const mapped=rows.map(row=>kind==="customers"
    ?{value:row.customer_id,label:[row.customer_code||"CST",row.customer_name,row.city].filter(Boolean).join(" · ")}
    :{value:row.enquiry_id,label:[row.enquiry_number||("ENQ-"+row.enquiry_id),row.customer_name,row.commodity_name||row.enquiry_status].filter(Boolean).join(" · ")});
   const current=select.value;
   const currentOption=select.selectedOptions?.[0];
   select.replaceChildren(new Option(select.dataset.searchPlaceholder||"Select a saved record",""));
   mapped.forEach(item=>select.append(new Option(item.label,String(item.value))));
   if(current&&currentOption&&!mapped.some(x=>String(x.value)===current))select.append(new Option(currentOption.textContent,current));
   if(current)select.value=current;
   render(optionsFromSelect(),query);
  }catch(err){
   console.error("[ERP SEARCHABLE SELECT]",select.id,err);
   if(input.value.trim()===query){
    list.replaceChildren(el("div","ef-searchable-empty","Search unavailable. Please try again."));
    list.hidden=false;
    input.setAttribute("aria-expanded","true");
   }
  }
 };
 input.addEventListener("focus",()=>{
  sync();
  render(optionsFromSelect(),input.value);
  if(select.dataset.searchApi&&input.value.trim().length>=2)remoteSearch(input.value.trim());
 });
 input.addEventListener("input",()=>{
  const query=input.value.trim();
  if(select.value){
   select.value="";
   select.dispatchEvent(new Event("change",{bubbles:true}));
  }
  render(optionsFromSelect(),query);
  if(timer)clearTimeout(timer);
  if(select.dataset.searchApi&&query.length>=2){
   timer=setTimeout(()=>remoteSearch(query),260);
  }
 });
 input.addEventListener("keydown",ev=>{
  if(ev.key==="Escape"){list.hidden=true;input.setAttribute("aria-expanded","false");}
  if(ev.key==="Enter"&&!list.hidden){
   ev.preventDefault();
   list.querySelector(".ef-searchable-option")?.click();
  }
 });
 select._syncSearchCombo=sync;
 select.addEventListener("change",()=>{
  sync();
  if(!list.hidden)render(optionsFromSelect(),input.value);
 });
 const optionObserver=new MutationObserver(()=>{
  sync();
  if(!list.hidden)render(optionsFromSelect(),input.value);
 });
 optionObserver.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled"]});
 select.form?.addEventListener("reset",()=>setTimeout(()=>{input.value="";sync();},0));
 wrapper.addEventListener("focusout",()=>{
  setTimeout(()=>{
   if(!wrapper.contains(document.activeElement)){
    list.hidden=true;
    input.setAttribute("aria-expanded","false");
   }
  },0);
 });
 sync();
}

function initErpSearchableSelects(root=document){
 const scan=node=>{
  if(!node||node.nodeType!==1)return;
  if(node.matches?.("select"))enhanceSearchableSelect(node);
  node.querySelectorAll?.("select").forEach(enhanceSearchableSelect);
 };
 scan(root);
 if(!window.__erpSearchableSelectObserver&&document.body&&typeof MutationObserver!=="undefined"){
  const pendingNodes=new Set();
  let scanRaf=0;
  window.__erpSearchableSelectObserver=new MutationObserver(records=>{
   records.forEach(record=>record.addedNodes.forEach(node=>{
    if(node.nodeType===1&&(node.matches?.("select")||node.querySelector?.("select")))pendingNodes.add(node);
   }));
   if(scanRaf)return;
   scanRaf=requestAnimationFrame(()=>{
    scanRaf=0;
    const nodes=[...pendingNodes];pendingNodes.clear();
    nodes.forEach(scan);
   });
  });
  const observeRoot=document.getElementById("companyModuleContainer")||document.getElementById("erpWorkspace")||document.body;
  window.__erpSearchableSelectObserver.observe(observeRoot,{childList:true,subtree:true});
 }
 if(!window.__erpSearchableComboCloseBound){
  window.__erpSearchableComboCloseBound=true;
  let activeWrapper=null;
  document.addEventListener("focusin",ev=>{
   const wrapper=ev.target?.closest?.(".ef-searchable-select");
   if(wrapper)activeWrapper=wrapper;
  },true);
  document.addEventListener("pointerdown",ev=>{
   const wrapper=ev.target?.closest?.(".ef-searchable-select");
   if(wrapper){activeWrapper=wrapper;return;}
   if(!activeWrapper)return;
   const list=activeWrapper.querySelector(".ef-searchable-options");
   const input=activeWrapper.querySelector(".ef-searchable-input");
   if(list)list.hidden=true;
   if(input)input.setAttribute("aria-expanded","false");
   activeWrapper=null;
  });
 }
}
window.erpEnableSearchableSelects=initErpSearchableSelects;
window.erpRefreshSearchableSelects=(root=document)=>{
 const scope=root?.querySelectorAll?root:document;
 scope.querySelectorAll("select[data-searchable-combo='1']").forEach(sel=>sel._syncSearchCombo?.());
};
initErpSearchableSelects(document);
if(!document.body)document.addEventListener("DOMContentLoaded",()=>initErpSearchableSelects(document),{once:true});

/* ========================================================
   02 · CRM WORKSPACE (3 CLEAR GROUPS: LEAD, ENQUIRY, CUSTOMER FOLLOW-UP)
   Uses real DB APIs (/api/crm/customer-followups*) — NO localStorage primary save.
   ======================================================== */
/* ========================================================
   06 · REPORT WORKSPACE (RPT-01 — ALL SUMMARY CALCULATIONS & ANALYTICS)
   ======================================================== */
function renderReportWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-rpt-hub" id="efRptHub" data-form-code="RPT-01">
  <header class="ef-title">
   <span>REPORT · EXECUTIVE ANALYTICS &amp; SUMMARY CALCULATIONS</span>
   <div class="ef-header-actions">
    <button type="button" id="rptRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Refresh Report Data" data-tip="Recalculate all KPIs &amp; summaries from live ERP data">${ic("refresh")}</button>
    <button type="button" id="rptExportCsvBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-tip="Download current report tab summary as CSV">${ic("doc")}<span>EXPORT CSV</span></button>
    <button type="button" id="efRptTcodeJump" class="ef-tcode-jump-btn erp-icon-btn is-dark" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>

  <nav class="ef-tabs ef-branch-section-tabs ef-rpt-tabs" id="rptTabBar" role="tablist">
   <button type="button" class="active" data-rpt-tab="kpi">01 · EXECUTIVE KPIs &amp; PIPELINE FUNNEL</button>
   <button type="button" data-rpt-tab="customers">02 · CUSTOMER &amp; CREDIT SUMMARY</button>
   <button type="button" data-rpt-tab="channels">03 · LEAD CHANNEL &amp; BUDGET PLAN</button>
   <button type="button" data-rpt-tab="workload">04 · BRANCH &amp; EMPLOYEE WORKLOAD</button>
  </nav>

  <div class="ef-rpt-body">
   <section class="ef-rpt-panel" data-rpt-panel="kpi">
    <div class="ef-crm-kpi-grid" id="rptKpiGrid">
     <div class="ef-crm-kpi is-blue"><span>REGISTERED CUSTOMERS</span><strong id="rptStatCustomers">0</strong><small>Saved Records</small></div>
     <div class="ef-crm-kpi is-amber"><span>ACTIVE ENQUIRIES</span><strong id="rptStatOpenEnq">0</strong><small>Draft &amp; Open Leads</small></div>
     <div class="ef-crm-kpi is-purple"><span>QUOTATIONS SENT</span><strong id="rptStatQuoted">0</strong><small>Quoted Pipeline</small></div>
     <div class="ef-crm-kpi is-green"><span>WON / PO / SALES ORDER</span><strong id="rptStatWon">0</strong><small>Converted for Operations</small></div>
     <div class="ef-crm-kpi is-rose"><span>LOST / CLOSED</span><strong id="rptStatLost">0</strong><small>Closed Opportunities</small></div>
     <div class="ef-crm-kpi is-teal"><span>FEEDBACK &amp; FOLLOW-UPS</span><strong id="rptStatFollowups">0</strong><small>Logged CRM Interactions</small></div>
    </div>

    <div class="ef-crm-pipeline-strip">
     <div class="ef-pipe-step is-enq"><span>STAGE 01</span><strong>Enquiry Intake</strong><b id="rptPipeStageEnq">0 Active</b></div>
     <div class="ef-pipe-arrow">→</div>
     <div class="ef-pipe-step is-quo"><span>STAGE 02</span><strong>Quotation &amp; Follow-up</strong><b id="rptPipeStageQuoted">0 Quoted</b></div>
     <div class="ef-pipe-arrow">→</div>
     <div class="ef-pipe-step is-po"><span>STAGE 03</span><strong>PO / Sales Order</strong><b id="rptPipeStageWon">0 Confirmed</b></div>
     <div class="ef-pipe-arrow">→</div>
     <div class="ef-pipe-step is-ops"><span>STAGE 04</span><strong>Operation Execution</strong><b>Handover to OPS</b></div>
    </div>

    <div class="ef-rpt-calc-grid">
     <div class="ef-rpt-calc-card"><span>ENQUIRY CONVERSION RATE</span><strong id="rptWinRate">0%</strong><small id="rptWinRateSub">Won / Total Enquiries</small></div>
     <div class="ef-rpt-calc-card"><span>TOTAL APPROVED CREDIT LIMIT</span><strong id="rptTotalCredit">₹0</strong><small id="rptActiveCustomersSub">Active Accounts</small></div>
     <div class="ef-rpt-calc-card"><span>MONTHLY LEAD CHANNEL BUDGET</span><strong id="rptChannelBudget">₹0</strong><small id="rptChannelExpectedSub">Expected Monthly Enquiries</small></div>
     <div class="ef-rpt-calc-card"><span>ACTIVE STAFF &amp; BRANCHES</span><strong id="rptOrgCount">0 Staff · 0 Branches</strong><small>Staff &amp; BRN-01 Coverage</small></div>
    </div>
   </section>

   <section class="ef-rpt-panel" data-rpt-panel="customers" hidden>
    <div class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>CUSTOMER SUMMARY &amp; CREDIT EXPOSURE</strong><small>Consolidated customer accounts, credit days, limits &amp; enquiry volume</small></div>
      <span class="ef-section-pill" id="rptCustomerPill">0 Accounts</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>CODE</th><th>CUSTOMER NAME</th><th>TYPE / CITY</th><th>PAYMENT TERMS</th><th>CREDIT LIMIT</th><th>ENQUIRIES</th><th>WON</th><th>LATEST STAGE</th></tr></thead>
       <tbody id="rptCustomerRows"></tbody>
      </table>
     </div>
    </div>
   </section>

   <section class="ef-rpt-panel" data-rpt-panel="channels" hidden>
    <div class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>LEAD CHANNEL BUDGET &amp; ROI SUMMARY</strong><small>Budget allocation, expected enquiry targets &amp; actual conversion</small></div>
      <span class="ef-section-pill" id="rptChannelPill">0 Channels</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>CODE</th><th>CHANNEL NAME</th><th>SOURCE TYPE</th><th>BUDGET</th><th>EXPECTED LEADS</th><th>ACTUAL ENQUIRIES</th><th>EST. COST / LEAD</th><th>STATUS</th></tr></thead>
       <tbody id="rptChannelRows"></tbody>
      </table>
     </div>
    </div>
   </section>

   <section class="ef-rpt-panel" data-rpt-panel="workload" hidden>
    <div class="ef-crm-split-grid">
     <div class="ef-crm-card">
      <div class="ef-crm-card-head">
       <div><strong>EMPLOYEE ENQUIRY OWNERSHIP</strong><small>Leads handled &amp; conversion by team member</small></div>
       <span class="ef-section-pill" id="rptEmpPill">0 Employees</span>
      </div>
      <div class="ef-table-wrap">
       <table class="ef-table ef-crm-table">
        <thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>HANDLED</th><th>WON</th><th>CONVERSION</th></tr></thead>
        <tbody id="rptEmpRows"></tbody>
       </table>
      </div>
     </div>
     <div class="ef-crm-card">
      <div class="ef-crm-card-head">
       <div><strong>BRANCH ENQUIRY SUMMARY (BRN-01)</strong><small>Branch-wise lead distribution &amp; confirmed orders</small></div>
       <span class="ef-section-pill" id="rptBranchPill">0 Branches</span>
      </div>
      <div class="ef-table-wrap">
       <table class="ef-table ef-crm-table">
        <thead><tr><th>BRANCH</th><th>CITY / TYPE</th><th>TOTAL ENQUIRIES</th><th>QUOTED</th><th>WON</th></tr></thead>
        <tbody id="rptBranchRows"></tbody>
       </table>
      </div>
     </div>
    </div>
   </section>
  </div>
 </section>`;

 let activeRptTab="kpi";
 let dataset={customers:[],enquiries:[],channels:[],employees:[],branches:[],followups:[]};

 function switchRptTab(tab){
  activeRptTab=tab;
  host.querySelectorAll("[data-rpt-tab]").forEach(b=>b.classList.toggle("active",b.dataset.rptTab===tab));
  host.querySelectorAll("[data-rpt-panel]").forEach(p=>{p.hidden=p.dataset.rptPanel!==tab;});
 }
 host.querySelectorAll("[data-rpt-tab]").forEach(btn=>btn.addEventListener("click",()=>switchRptTab(btn.dataset.rptTab)));

 function renderAllCalculations(){
  const {customers,enquiries,channels,employees,branches,followups}=dataset;

  const draftOpen=enquiries.filter(e=>["draft","open"].includes(String(e.enquiry_status||"Open").toLowerCase())).length;
  const quoted=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="quoted").length;
  const won=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
  const lost=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="lost").length;
  const winRate=enquiries.length?Math.round((won/enquiries.length)*100):0;

  const totalCredit=customers.reduce((acc,c)=>acc+(Number(c.credit_limit)||0),0);
  const activeCustCount=customers.filter(c=>String(c.customer_status||"Active").toLowerCase()==="active").length;
  const totalBudget=channels.reduce((acc,ch)=>acc+(Number(ch.amount_to_be_paid)||0),0);
  const totalExpected=channels.reduce((acc,ch)=>acc+(Number(ch.expected_enquiries)||0),0);

  $("rptStatCustomers").textContent=String(customers.length);
  $("rptStatOpenEnq").textContent=String(draftOpen);
  $("rptStatQuoted").textContent=String(quoted);
  $("rptStatWon").textContent=String(won);
  $("rptStatLost").textContent=String(lost);
  $("rptStatFollowups").textContent=String(followups.length);
  $("rptPipeStageEnq").textContent=`${draftOpen} Active`;
  $("rptPipeStageQuoted").textContent=`${quoted} Quoted`;
  $("rptPipeStageWon").textContent=`${won} Confirmed`;
  $("rptWinRate").textContent=`${winRate}%`;
  $("rptWinRateSub").textContent=`${won} Won out of ${enquiries.length} Total Enquiries`;
  $("rptTotalCredit").textContent=fmtINR(totalCredit);
  $("rptActiveCustomersSub").textContent=`${activeCustCount} Active / ${customers.length} Total Accounts`;
  $("rptChannelBudget").textContent=fmtINR(totalBudget);
  $("rptChannelExpectedSub").textContent=`Target: ${totalExpected} Expected Enquiries`;
  $("rptOrgCount").textContent=`${employees.length} Staff · ${branches.length} Branches`;

  // Tab 2: Customers Summary
  $("rptCustomerPill").textContent=`${customers.length} Accounts`;
  const cBody=$("rptCustomerRows");
  cBody.replaceChildren();
  if(!customers.length){
   const tr=el("tr"),td=el("td","","NO CUSTOMER DATA AVAILABLE.");
   td.colSpan=8;tr.append(td);cBody.append(tr);
  }else{
   customers.forEach(c=>{
    const cEnqs=enquiries.filter(e=>Number(e.customer_id)===Number(c.customer_id));
    const cWon=cEnqs.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
    const latest=cEnqs[0]?.enquiry_status||(cEnqs.length?"Open":"No Enquiry");
    const tr=el("tr");
    const stBadge=el("span","ef-status-badge is-"+String(latest).toLowerCase().replace(/\s+/g,"-"),latest);
    const lTd=el("td");lTd.append(stBadge);
    tr.append(
     el("td","ef-mono",c.customer_code||"—"),
     el("td","ef-strong-cell",c.customer_name||"—"),
     el("td","",`${c.customer_type||"—"} · ${c.city||"—"}`),
     el("td","",`${c.payment_terms||"Credit"} (${c.credit_days??0}d)`),
     el("td","ef-mono",fmtINR(c.credit_limit||0)),
     el("td","ef-mono",String(cEnqs.length)),
     el("td","ef-mono",String(cWon)),
     lTd
    );
    cBody.append(tr);
   });
  }

  // Tab 3: Lead Channel & Budget Plan
  $("rptChannelPill").textContent=`${channels.length} Channels`;
  const chBody=$("rptChannelRows");
  chBody.replaceChildren();
  if(!channels.length){
   const tr=el("tr"),td=el("td","","NO LEAD CHANNEL DATA AVAILABLE.");
   td.colSpan=8;tr.append(td);chBody.append(tr);
  }else{
   channels.forEach(ch=>{
    const actual=enquiries.filter(e=>Number(e.lead_channel_id)===Number(ch.channel_id)).length;
    const budget=Number(ch.amount_to_be_paid)||0;
    const cpl=actual>0?fmtINR(Math.round(budget/actual)):"—";
    const st=ch.status||"Active";
    const tr=el("tr");
    const sTd=el("td");sTd.append(el("span","ef-status-badge is-"+st.toLowerCase(),st));
    tr.append(
     el("td","ef-mono",ch.channel_code||"—"),
     el("td","ef-strong-cell",ch.channel_name||"—"),
     el("td","",ch.lead_source_type||"—"),
     el("td","ef-mono",fmtINR(budget)),
     el("td","ef-mono",String(ch.expected_enquiries||0)),
     el("td","ef-mono",String(actual)),
     el("td","ef-mono",cpl),
     sTd
    );
    chBody.append(tr);
   });
  }

  // Tab 4: Workload by Employee & Branch
  $("rptEmpPill").textContent=`${employees.length} Staff`;
  const eBody=$("rptEmpRows");
  eBody.replaceChildren();
  if(!employees.length){
   const tr=el("tr"),td=el("td","","NO EMPLOYEE DATA AVAILABLE.");
   td.colSpan=5;tr.append(td);eBody.append(tr);
  }else{
   employees.forEach(emp=>{
    const handled=enquiries.filter(e=>Number(e.handled_by_employee_id)===Number(emp.employee_id)||Number(e.received_by_employee_id)===Number(emp.employee_id));
    const eWon=handled.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
    const conv=handled.length?Math.round((eWon/handled.length)*100)+"%":"0%";
    const tr=el("tr");
    tr.append(
     el("td","ef-strong-cell",`${emp.employee_code||""} · ${emp.employee_name||""}`),
     el("td","",emp.department||"—"),
     el("td","ef-mono",String(handled.length)),
     el("td","ef-mono",String(eWon)),
     el("td","ef-mono",conv)
    );
    eBody.append(tr);
   });
  }

  $("rptBranchPill").textContent=`${branches.length} Branches`;
  const bBody=$("rptBranchRows");
  bBody.replaceChildren();
  if(!branches.length){
   const tr=el("tr"),td=el("td","","NO BRANCHES FOUND.");
   td.colSpan=5;tr.append(td);bBody.append(tr);
  }else{
   branches.forEach(b=>{
    const bEnqs=enquiries.filter(e=>Number(e.assigned_branch_id)===Number(b.branch_id));
    const bQuoted=bEnqs.filter(e=>String(e.enquiry_status||"").toLowerCase()==="quoted").length;
    const bWon=bEnqs.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
    const tr=el("tr");
    tr.append(
     el("td","ef-strong-cell",`${b.branch_code||""} · ${b.branch_name||""}`),
     el("td","",b.city||(b.is_default?"HEAD OFFICE":"BRANCH")),
     el("td","ef-mono",String(bEnqs.length)),
     el("td","ef-mono",String(bQuoted)),
     el("td","ef-mono",String(bWon))
    );
    bBody.append(tr);
   });
  }
 }

 async function loadReportData(){
  const [cRes,eRes,chRes,empRes,brRes,fuRes]=await Promise.allSettled([
   api("/api/cst/customers"),
   api("/api/enq/enquiries"),
   api("/api/lead-channels"),
   api("/api/employees"),
   api("/api/branches"),
   api("/api/crm/customer-followups")
  ]);
  dataset={
   customers:cRes.status==="fulfilled"?(cRes.value.customers||[]):[],
   enquiries:eRes.status==="fulfilled"?(eRes.value.enquiries||[]):[],
   channels:chRes.status==="fulfilled"?(chRes.value.channels||[]):[],
   employees:empRes.status==="fulfilled"?(empRes.value.employees||[]):[],
   branches:brRes.status==="fulfilled"?(brRes.value.branches||[]):[],
   followups:fuRes.status==="fulfilled"?(fuRes.value.followups||[]):[]
  };
  renderAllCalculations();
  const failed=[cRes,eRes,chRes,empRes,brRes,fuRes].filter(x=>x.status==="rejected").length;
  if(failed)throw Error(`${failed} of 6 report data sources could not be refreshed`);
 }

 $("rptRefreshBtn").onclick=()=>window.runWithButtonRefresh($("rptRefreshBtn"),loadReportData);
 $("efRptTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("rptExportCsvBtn").onclick=()=>{
  let rows=[["Metric","Value"]];
  if(activeRptTab==="customers"){
   rows=[["Code","Customer Name","Type","City","Payment Terms","Credit Limit","Enquiries"]];
   dataset.customers.forEach(c=>{
    const cnt=dataset.enquiries.filter(e=>Number(e.customer_id)===Number(c.customer_id)).length;
    rows.push([c.customer_code||"",c.customer_name||"",c.customer_type||"",c.city||"",c.payment_terms||"",String(c.credit_limit||0),String(cnt)]);
   });
  }else if(activeRptTab==="channels"){
   rows=[["Code","Channel Name","Source Type","Budget","Expected Leads","Status"]];
   dataset.channels.forEach(ch=>rows.push([ch.channel_code||"",ch.channel_name||"",ch.lead_source_type||"",String(ch.amount_to_be_paid||0),String(ch.expected_enquiries||0),ch.status||""]));
  }else if(activeRptTab==="workload"){
   rows=[["Employee Code","Employee Name","Department","Handled Enquiries"]];
   dataset.employees.forEach(emp=>{
    const cnt=dataset.enquiries.filter(e=>Number(e.handled_by_employee_id)===Number(emp.employee_id)).length;
    rows.push([emp.employee_code||"",emp.employee_name||"",emp.department||"",String(cnt)]);
   });
  }else{
   rows=[
    ["Registered Customers",String(dataset.customers.length)],
    ["Total Enquiries",String(dataset.enquiries.length)],
    ["Won / Confirmed",String(dataset.enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length)],
    ["Lead Channels",String(dataset.channels.length)],
    ["Employees",String(dataset.employees.length)],
    ["Branches",String(dataset.branches.length)]
   ];
  }
  const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  a.download=`RAJA-ERP-RPT01-${activeRptTab}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };

 loadReportData();
}

/* ========================================================
   04 · OPERATION EXECUTION WORKSPACE
   ======================================================== */
function renderOpsWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub ef-ops-workspace" id="efOpsHub" data-form-code="OPS-HUB">
  <header class="ef-title">
   <span>OPERATION · FLEET DISPATCH &amp; TRIP EXECUTION</span>
   <span class="erp-form-id-badge">MODULE: OPS</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efOpsTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div>
     <strong>OPERATIONS EXECUTION WORKSPACE</strong>
     <p>Operation handles vehicle placement, LR / Bilty, live transit tracking, and POD execution.</p>
    </div>
   </div>
   <div class="ef-ops-grid">
    <div class="ef-ops-card is-blue">
     <span>01 · DISPATCH</span>
     <h3>Vehicle Placement &amp; Indent</h3>
     <p>Assign market / own fleet, verify driver license &amp; match loading point gate slots for confirmed CRM orders.</p>
     <strong id="opsConfirmedOrders">0 Confirmed Orders Ready</strong>
    </div>
    <div class="ef-ops-card is-teal">
     <span>02 · CONSIGNMENT</span>
     <h3>Lorry Receipt (LR / Bilty)</h3>
     <p>Generate consignment notes, attach E-Way Bill numbers, cargo weight &amp; consignor/consignee tax particulars.</p>
     <strong>Branch-Locked LR Series</strong>
    </div>
    <div class="ef-ops-card is-amber">
     <span>03 · TRANSIT</span>
     <h3>Fleet Tracking &amp; Detention</h3>
     <p>Monitor loaded trips, border check-posts, unloading slot delays &amp; multi-point delivery progress.</p>
     <strong>Live Route Supervision</strong>
    </div>
    <div class="ef-ops-card is-purple">
     <span>04 · CLOSURE</span>
     <h3>POD &amp; Billing Handover</h3>
     <p>Upload clean signed POD copies, record shortage/damage remarks &amp; push verified trips to Finance billing.</p>
     <strong>Audit-Ready POD Desk</strong>
    </div>
   </div>
  </div>
 </section>`;

 $("efOpsTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
}

/* ========================================================
   07 · HRA WORKSPACE
   ======================================================== */
function renderHraWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub" id="efHraHub" data-form-code="HRA-HUB">
  <header class="ef-title">
   <span>HRA · HUMAN RESOURCES &amp; ADMINISTRATION</span>
   <span class="erp-form-id-badge">MODULE: HRA</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efHraTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice ef-hra-notice">
    <div>
     <strong>HR ADMINISTRATION DESK (ATTENDANCE, PAYROLL &amp; STATUTORY COMPLIANCE)</strong>
     <p>Attendance, leave management, payroll &amp; statutory compliance desk.</p>
    </div>
   </div>
   <div class="ef-ops-grid">
    <div class="ef-ops-card is-blue">
     <span>01 · ATTENDANCE</span>
     <h3>Daily Attendance &amp; Shift Roster</h3>
     <p>Track branch check-ins, field executive attendance logs, overtime shifts &amp; holiday schedules per branch.</p>
     <strong>Branch Shift Control</strong>
    </div>
    <div class="ef-ops-card is-teal">
     <span>02 · LEAVE DESK</span>
     <h3>Leave &amp; Travel Expense Claims</h3>
     <p>Approve employee casual/earned leave applications, driver TA/DA allowances &amp; field visit reimbursements.</p>
     <strong>Approval Workflow Ready</strong>
    </div>
    <div class="ef-ops-card is-amber">
     <span>03 · PAYROLL</span>
     <h3>Monthly Salary &amp; Payslip Run</h3>
     <p>Calculate basic pay, HRA, conveyance, advances &amp; generate branch-wise monthly salary registers.</p>
     <strong>FY Locked Payroll</strong>
    </div>
    <div class="ef-ops-card is-purple">
     <span>04 · STATUTORY</span>
     <h3>PF, ESIC &amp; Professional Tax</h3>
     <p>Maintain monthly EPFO ECR challans, ESIC employer contributions &amp; statutory compliance filings.</p>
     <strong>Audit Compliance Desk</strong>
    </div>
   </div>
  </div>
 </section>`;

 $("efHraTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
}

/* ========================================================
   01 · DASHBOARD & 05 · FINANCE WORKSPACES
   ======================================================== */
function renderDashboardWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 const compName=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
 const branchName=window.erpBranch?.activeName()||"HEAD OFFICE";
 const fy=document.documentElement.dataset.financialYear||"CURRENT FY";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub" id="efDbHub" data-form-code="DB-HUB">
  <header class="ef-title">
   <span>DASHBOARD · COMPANY OVERVIEW WORKSPACE</span>
   <span class="erp-form-id-badge">MODULE: DB</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efDbTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div>
     <strong>${compName}</strong>
     <p>Active Branch: <b>${branchName}</b> · Financial Year: <b>${fy}</b>. Use the quick launchers below or <b>SPLIT VIEW</b> in the window bar to work across multiple screens simultaneously.</p>
    </div>
    <button type="button" id="efDbOpenReportBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill" data-tip="Open Summary Calculations &amp; KPIs (RPT-01)">${ic("doc")}<span>OPEN REPORTS (RPT-01)</span></button>
   </div>
   <div class="ef-ops-grid">
    <div class="ef-ops-card is-blue"><span>MODULE · CRM</span><h3>CRM Workspace</h3><p>Lead Management (LDM-01), verification and prospect activity capture.</p><button type="button" class="erp-btn erp-btn-primary ef-btn-xs" id="dbQuickCrm">OPEN CRM →</button></div>
    <div class="ef-ops-card is-teal"><span>MODULE · MASTER</span><h3>Centralized Masters</h3><p>Party Master, Lead Source, Employee &amp; Branch registers.</p><button type="button" class="erp-btn erp-btn-secondary ef-btn-xs" id="dbQuickMst">OPEN MASTER →</button></div>
    <div class="ef-ops-card is-amber"><span>MODULE · REPORT</span><h3>Reports</h3><p>Summary calculations and company-level reporting workspace.</p><button type="button" class="erp-btn erp-btn-secondary ef-btn-xs" id="dbQuickRpt">OPEN REPORTS →</button></div>
   </div>
  </div>
 </section>`;
 $("efDbTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("efDbOpenReportBtn").onclick=()=>reportWorkspace();
 $("dbQuickCrm").onclick=()=>home("CRM");
 $("dbQuickMst").onclick=()=>home("MST");
 $("dbQuickRpt").onclick=()=>reportWorkspace();
}

function openTaxComplianceMaster(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("TCM-01")){erpWindowManager.focus("TCM-01");return;}
 const host=erpWindowManager.mount("TCM-01",{title:"MASTER · TAX CLASSIFICATION (TCM-01)",tcode:"TCM-01",module:"MST",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpTaxClassification?.render)window.erpTaxClassification.render(host,opts);
  else host.textContent="Tax Classification module is unavailable. Reload the ERP page.";
 }
}
function openGstDisplayRegister(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("GST-REG")){erpWindowManager.focus("GST-REG");return;}
 const host=erpWindowManager.mount("GST-REG",{title:"TAX & REGULATORY · GST DISPLAY REGISTER (GST-REG)",tcode:"GST-REG",module:"TAX",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpGstDisplayRegister?.render)window.erpGstDisplayRegister.render(host);
  else host.textContent="GST Display Register module is unavailable. Reload the ERP page.";
 }
}
function openGlMaster(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("GL-01")){erpWindowManager.focus("GL-01");return;}
 const host=erpWindowManager.mount("GL-01",{title:"FINANCE · CHART OF ACCOUNTS (GL-01)",tcode:"GL-01",module:"FIN",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpGlMaster?.render)window.erpGlMaster.render(host);
  else host.textContent="Chart of Accounts module is unavailable. Reload the ERP page.";
 }
}
function openTaxMaster(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("TAX-01")){erpWindowManager.focus("TAX-01");return;}
 const host=erpWindowManager.mount("TAX-01",{title:"MASTER · INCOME TAX CLASSIFICATION (TAX-01)",tcode:"TAX-01",module:"MST",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpTaxMaster?.render)window.erpTaxMaster.render(host);
  else host.textContent="TDS & TCS Master module is unavailable. Reload the ERP page.";
 }
}
function openGstMaster(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("GST-001")){erpWindowManager.focus("GST-001");return;}
 const host=erpWindowManager.mount("GST-001",{title:"MASTER · GST RATE CLASSIFICATION (EXCEL)",tcode:"GST-001",module:"MST",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpTaxClassification?.renderGstRateSheet)window.erpTaxClassification.renderGstRateSheet(host,{});
  else if(window.erpGstMaster?.render)window.erpGstMaster.render(host);
  else host.textContent="GST Rate Classification module is unavailable. Reload the ERP page.";
 }
}
function openPurchaseVoucher(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("VCH-PUR")){erpWindowManager.focus("VCH-PUR");return;}
 const host=erpWindowManager.mount("VCH-PUR",{title:"FINANCE · PURCHASE VOUCHER (VCH-PUR)",tcode:"VCH-PUR",module:"FIN",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpVoucherModule?.render)window.erpVoucherModule.render(host,"PURCHASE");
  else host.textContent="Purchase Voucher module is unavailable. Reload the ERP page.";
 }
}
function openSalesVoucher(opts={}) {
 if(!cid())return;
 if(!opts.forceReload&&erpWindowManager.has("VCH-SAL")){erpWindowManager.focus("VCH-SAL");return;}
 const host=erpWindowManager.mount("VCH-SAL",{title:"FINANCE · SALES VOUCHER (VCH-SAL)",tcode:"VCH-SAL",module:"FIN",fresh:true,onClose:opts.onClose});
 if(host){
  if(window.erpVoucherModule?.render)window.erpVoucherModule.render(host,"SALES");
  else host.textContent="Sales Voucher module is unavailable. Reload the ERP page.";
 }
}
function renderFinanceWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub ef-finance-workspace" id="efFinHub" data-form-code="FIN-HUB">
  <header class="ef-title">
   <span>FINANCE · ACCOUNTING &amp; VOUCHERS</span>
   <span class="erp-form-id-badge">MODULE: 05 · FINANCE (FIN)</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efFinTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div><strong>FINANCE</strong><p>No form cards are listed in this workspace. Tax rules remain in <b>03 · MASTER → Tax Classification (TCM-01)</b>.</p></div>
   </div>
  </div>
 </section>`;
 $("efFinTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
}

function renderTaxRegulatoryWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub" id="efTaxHub" data-form-code="TAX-HUB">
  <header class="ef-title">
   <span>TAX &amp; REGULATORY</span>
   <span class="erp-form-id-badge">MODULE: 06 · TAX &amp; REGULATORY (TAX)</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efTaxTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div><strong>06 · TAX &amp; REGULATORY</strong><p>No form cards are listed in this workspace. Tax masters &amp; classifications remain in <b>03 · MASTER → Tax Classification</b>.</p></div>
   </div>
  </div>
 </section>`;
 $("efTaxTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
}

/* ========================================================
   MASTER · CENTRALIZED MASTER DATA DIRECTORY
   Re-enable a future master by setting enabled:true in this registry.
   ======================================================== */
function renderCentralizedMasterWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 const compName=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
 const branchName=window.erpBranch?.activeName()||"HEAD OFFICE";
 const branchCode=document.documentElement.dataset.activeBranchCode||"";
 const escHtml=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");

 const openTcode=code=>window.erpTcodeRouter?.open?.(code,{forceSameTab:true});
 const actions={
  "CMP-01":()=>openTcode("CMP-01"),
  "ADM-01":()=>openTcode("ADM-01"),
  "BRN-01":()=>branchMaster(),
  "DEP-01":()=>window.erpDepartmentMaster?.open({forceSameTab:true}),
  "EMP-01":()=>employeeMaster(),
  "GL-01":()=>openGlMaster({forceReload:true}),
  "TCM-01":()=>openTaxComplianceMaster({forceReload:true}),
  "GST-001":()=>openGstMaster({forceReload:true}),
  "TAX-01":()=>openTaxMaster({forceReload:true}),
  "PRT-01":()=>partyMaster({forceSameTab:true}),
  "LSM-01":()=>leadSourceMaster(),
  "VHC-01":()=>vehicleMasterV2({forceReload:true}),
  "VHC-REG":()=>vehicleMasterRegister({forceReload:true})
 };
 (window.erpStdMasterSchemas?.SCHEMAS||[]).forEach(sc=>{
  if(!actions[sc.code]){
   actions[sc.code]=()=>window.erpStdMasters?.open(sc.slug,{forceSameTab:true});
  }
 });

 // Tuple: [name, activeCodeOrNull, optionalNote]
 const standardMasterGroups=[
  {
   id:"ORG_ADMIN",num:"01",title:"Organization & Administration",tone:"#1d4ed8",defaultOpen:true,
   subtitle:"Company, branch, department, designation, shift, approval workflow, users, roles & FY.",
   items:[
    ["Company Master","CMP-01"],
    ["Branch Master","BRN-01"],
    ["Business Unit Master","BU-01","Linked with Employee Head + Division / Holiday / Cost & Profit Center"],
    ["Department Master","DEP-01"],
    ["Division Master","DIV-01","Linked with Business Unit Master & Employee Head"],
    ["Employee Master","EMP-01"],
    ["Designation Master","DES-01","Linked with Department Master"],
    ["User Master","ADM-01","Opens Administration (System Admin login required)"],
    ["Role Master","ADM-01","Opens Administration (System Admin login required)"],
    ["Permission Master","ADM-01","Opens Administration (System Admin login required)"],
    ["Financial Year Master","FY-01","Linked with Budget Head & Open/Closed period tracking"],
    ["Holiday Calendar Master","HOL-01","Linked with Business Unit, Division & Location Masters"],
    ["Shift Master","SHF-01","Linked with Business Unit & Branch Masters"],
    ["Approval Workflow Master","APW-01","Linked with Business Unit, Division, Department & Designation"],
    ["Numbering Series Master","NUM-01","Linked with Voucher Type Master"],
    ["Vehicle Usage Type Master","VHC-USG","Controlled lookup relocated under Advanced Configuration"]
   ]
  },
  {
   id:"ACCT_FIN",num:"02",title:"Accounting & Finance",tone:"#0f766e",defaultOpen:true,
   subtitle:"GL Chart of Accounts, Account Groups, Cost/Profit Centers, Banks, Cash, Vouchers, Tax & Credit Control.",
   items:[
    ["Chart of Accounts (GL) Master","GL-01"],
    ["Account Group Master","ACG-01"],
    ["Account Sub-Group Master","ACS-01"],
    ["Cost Center Master","CST-CTR"],
    ["Profit Center Master","PRF-CTR"],
    ["Bank Master","BNK-01"],
    ["Cash Account Master","CSH-01"],
    ["Payment Terms Master","PTR-01"],
    ["Payment Mode Master","PMD-01"],
    ["Voucher Type Master","VTY-01"],
    ["Tax Master","TCM-01","Tax Classification hub (GST, Income Tax, Com Act, PTAX, EPFO, ESIC)"],
    ["GST Rate Master","GST-001"],
    ["TDS Section Master","TAX-01"],
    ["TCS Master","TAX-01"],
    ["HSN / SAC Master","GST-001","Maintained inside GST Rate Classification sheet"],
    ["Currency Master","CUR-01"],
    ["Budget Head Master","BHD-01"],
    ["Credit Control Master","CRL-01"]
   ]
  },
  {
   id:"CUST_PARTNER",num:"03",title:"Customer & Business Partner",tone:"#0d9488",defaultOpen:true,
   subtitle:"Customers, groups/types/addresses/contacts, credit terms, rate contracts, brokers, agents & lead sources.",
   items:[
    ["Customer Master","PRT-01","Mapped to reusable Party Master (Customer role)"],
    ["Customer Group Master","CGR-01"],
    ["Customer Category Master","CCT-01"],
    ["Customer Type Master","CTY-01"],
    ["Customer Address Master","CAD-01"],
    ["Customer Contact Master","CCN-01"],
    ["Customer Credit Terms Master","CCR-01"],
    ["Customer Rate Contract Master","CRC-01"],
    ["Consignor Master","PRT-01","Mapped to reusable Party Master (Consignor role)"],
    ["Consignee Master","PRT-01","Mapped to reusable Party Master (Consignee role)"],
    ["Broker Master","BRK-01"],
    ["Business Agent Master","AGT-01"],
    ["Lead Source Master","LSM-01","Existing CRM approved lead source list"],
    ["Enquiry Type Master","ETP-01","Active enquiry types linked to CRM LDM-01 Lead Entry & Excel Import"]
   ]
  },
  {
   id:"VENDOR_SUP",num:"04",title:"Vendor & Supplier",tone:"#2563eb",defaultOpen:true,
   subtitle:"Vendors, groups/categories/types, contacts/addresses, workshops, fuel/tyre/spare suppliers & insurers.",
   items:[
    ["Vendor Master","PRT-01","Mapped to reusable Party Master (Supplier role)"],
    ["Vendor Group Master","VGR-01"],
    ["Vendor Category Master","VCT-01"],
    ["Vendor Type Master","VTY-V"],
    ["Vendor Payment Terms Master","VPT-01"],
    ["Vendor Contact Master","VCN-01"],
    ["Vendor Address Master","VAD-01"],
    ["Workshop Master","WRK-01"],
    ["Fuel Supplier Master","FSP-01"],
    ["Tyre Supplier Master","TSP-01"],
    ["Spare Parts Supplier Master","SPP-01"],
    ["Insurance Provider Master","INP-01"],
    ["Transport Contractor Master","PRT-01","Mapped to reusable Party Master (Transporter role)"]
   ]
  },
  {
   id:"VEHICLE_FLEET",num:"05",title:"Vehicle & Fleet",tone:"#047857",defaultOpen:true,
   subtitle:"Vehicle Master (45-Field, 6-Section + Doc Register + 7-Sheet Excel) & 11 core fleet masters (12 total).",
   items:[
    ["Vehicle Master","VHC-01","45-field · 6 sections · Doc Register · Completion Tracker · 7-sheet Excel"],
    ["Vehicle Category Master","VHC-CAT"],
    ["Vehicle Type Master","VHC-TYP","Filtered by Vehicle Category"],
    ["Vehicle Make Master","VHC-MAK"],
    ["Vehicle Model Master","VHC-MOD","Includes Variants (VHC-VAR) & Technical Specs (VHC-ENG / VHC-TRN)"],
    ["Vehicle Body Type Master","VHC-BDY"],
    ["Vehicle Goods Type Master","VHC-GDS"],
    ["Vehicle Ownership Type Master","VHC-OWN"],
    ["Fuel Type Master","VHC-FUL"],
    ["Axle Configuration Master","VHC-AXL"],
    ["Vehicle Status Master","VHC-STS"],
    ["Vehicle Attachment Type Master","VHC-ATT"]
   ]
  },
  {
   id:"VEHICLE_COMP",num:"06",title:"Vehicle Compliance",tone:"#4338ca",defaultOpen:false,
   subtitle:"Insurance, RC, FC, National/State Permits, PUC & tax types (live entry stays in Operation → VHC-02).",
   items:[
    ["Compliance Type Master","CMT-01"],
    ["Insurance Type Master","INS-01"],
    ["Insurance Provider Master","INP-01"],
    ["Registration Certificate (RC) Type Master","RCT-01"],
    ["Fitness Certificate (FC) Type Master","FCT-01"],
    ["National Permit Type Master","NPT-01"],
    ["State Permit Type Master","SPT-01"],
    ["Goods Carriage Permit Type Master","GCP-01"],
    ["Pollution Certificate (PUC) Type Master","PUC-01"],
    ["Road Tax Type Master","RDT-01"],
    ["Green Tax Type Master","GRT-01"],
    ["Hazardous Goods Authorization Master","HGA-01"],
    ["All India Permit Type Master","AIP-01"],
    ["Issuing Authority Master","ISA-01"],
    ["Compliance Applicability Master","CPA-01"],
    ["Document Expiry Alert Master","DEA-01"]
   ]
  },
  {
   id:"DRIVER_HR",num:"07",title:"Driver & Manpower",tone:"#6d28d9",defaultOpen:false,
   subtitle:"Drivers, helpers, licences, salary/allowances, advances, training & medical fitness.",
   items:[
    ["Driver Master","DRV-01"],
    ["Helper Master","HLP-01"],
    ["Driver Category Master","DRC-01"],
    ["Driving Licence Class Master","DLC-01"],
    ["Driving Licence Type Master","DLT-01"],
    ["Driver Employment Type Master","DET-01"],
    ["Driver Salary Type Master","DST-01"],
    ["Driver Allowance Type Master","DAT-01"],
    ["Driver Advance Type Master","DAV-01"],
    ["Driver Training Type Master","DTR-01"],
    ["Driver Document Type Master","DDT-01"],
    ["Driver Status Master","DRS-01"],
    ["Medical Fitness Type Master","MFT-01"]
   ]
  },
  {
   id:"TRANSPORT_TRIP",num:"08",title:"Transport & Trip",tone:"#0369a1",defaultOpen:false,
   subtitle:"Routes, PIN-01 live geography (auto-fetched City/State/District/Country/Currency), trip types, freight, load, LR & status reasons.",
   items:[
    ["Route Master","RTE-01"],
    ["Route Category Master","RTC-01"],
    ["Location Master","LOC-01"],
    ["PIN Code Master","PIN-01"],
    ["Trip Type Master","TTY-01"],
    ["Trip Category Master","TCT-01"],
    ["Freight Type Master","FRT-01"],
    ["Load Type Master","LDT-01"],
    ["Goods / Material Master","GDS-01"],
    ["Packaging Type Master","PKG-01"],
    ["Delivery Type Master","DLV-01"],
    ["Delivery Terms Master","DLM-01"],
    ["LR Type Master","LRT-01"],
    ["Trip Status Master","TRS-01"],
    ["Delay Reason Master","DLY-01"],
    ["Cancellation Reason Master","CNL-01"],
    ["Loading Type Master","LDG-01"],
    ["Unloading Type Master","ULG-01"]
   ]
  },
  {
   id:"FUEL_MGMT",num:"09",title:"Fuel Management",tone:"#b45309",defaultOpen:false,
   subtitle:"Fuel products, stations, rates, cards, tank capacity, issue types & mileage standards.",
   items:[
    ["Fuel Product Master","FLP-01"],
    ["Fuel Type Master","VHC-FUL"],
    ["Fuel Station Master","FLS-01"],
    ["Fuel Rate Master","FLR-01"],
    ["Fuel Card Master","FLC-01"],
    ["Fuel Tank Capacity Master","FLT-01"],
    ["Fuel Issue Type Master","FLI-01"],
    ["Fuel Consumption Standard Master","FCS-01"],
    ["Fuel Payment Mode Master","FPM-01"]
   ]
  },
  {
   id:"MAINT_REPAIR",num:"10",title:"Maintenance & Repair",tone:"#c2410c",defaultOpen:false,
   subtitle:"Engine, Transmission, Brake, Electrical, Cooling, Suspension, Chassis, Body, Trailer & Hydraulic (live entry in Operation → VHC-03).",
   items:[
    ["Maintenance Category Master","MNC-01"],
    ["Maintenance Type Master","MNT-01"],
    ["Maintenance Item Master","MNI-01"],
    ["Maintenance Checklist Master","MNK-01"],
    ["Preventive Maintenance Master","PVM-01"],
    ["Breakdown Type Master","BDT-01"],
    ["Breakdown Reason Master","BDR-01"],
    ["Repair Type Master","RTP-01"],
    ["Service Interval Master","SVI-01"],
    ["Workshop Category Master","WSC-01"],
    ["Labour Type Master","LBT-01"],
    ["Maintenance Priority Master","MNP-01"],
    ["Maintenance Status Master","MNS-01"],
    ["Maintenance Expense Ledger Mapping Master","MEM-01"]
   ]
  },
  {
   id:"TYRE_MGMT",num:"11",title:"Tyre Management",tone:"#334155",defaultOpen:false,
   subtitle:"Tyre brands, models, sizes, patterns, positions, retreading & disposal reasons.",
   items:[
    ["Tyre Brand Master","TYB-01"],
    ["Tyre Model Master","TYM-01"],
    ["Tyre Size Master","TYS-01"],
    ["Tyre Pattern Master","TYP-01"],
    ["Tyre Type Master","TYT-01"],
    ["Tyre Position Master","TYO-01"],
    ["Tyre Category Master","TYC-01"],
    ["Retreading Type Master","RTT-01"],
    ["Tyre Replacement Reason Master","TRR-01"],
    ["Tyre Status Master","TYS-02"],
    ["Tyre Disposal Reason Master","TDR-01"],
    ["Tyre Specification Master","VHC-TYR","Relocated from Group 05 · Shared Tyre Catalogue"]
   ]
  },
  {
   id:"INV_STORES",num:"12",title:"Inventory & Stores",tone:"#0f766e",defaultOpen:false,
   subtitle:"Items, groups, brands, warehouses, stores, racks/bins, UOM & valuation methods.",
   items:[
    ["Item Master","ITM-01"],
    ["Item Group Master","ITG-01"],
    ["Item Category Master","ITC-01"],
    ["Item Subcategory Master","ITS-01"],
    ["Brand Master","BRD-01"],
    ["Manufacturer Master","MFG-01"],
    ["Warehouse Master","WHS-01"],
    ["Store Master","STR-01"],
    ["Rack / Bin Master","RKB-01"],
    ["Unit of Measurement (UOM) Master","UOM-01"],
    ["Item Conversion Master","ICV-01"],
    ["Stock Valuation Method Master","SVM-01"],
    ["Reorder Level Master","ROL-01"],
    ["Stock Adjustment Reason Master","SAR-01"],
    ["Stock Issue Type Master","SIT-01"],
    ["Battery Specification Master","VHC-BAT","Relocated from Group 05 · Inventory & Model Compatibility"]
   ]
  },
  {
   id:"TOLL_EXPENSE",num:"13",title:"Toll & Expense",tone:"#7c3aed",defaultOpen:false,
   subtitle:"Toll plazas, FASTag banks/accounts, expense hierarchy & GL allocation mapping.",
   items:[
    ["Toll Plaza Master","TPL-01"],
    ["Toll Category Master","TLC-01"],
    ["FASTag Bank Master","FTB-01"],
    ["FASTag Account Master","FTA-01"],
    ["Expense Category Master","EXC-01"],
    ["Expense Type Master","EXT-01"],
    ["Expense Subcategory Master","EXS-01"],
    ["Expense Approval Type Master","EXA-01"],
    ["Expense Ledger Mapping Master","ELM-01"],
    ["Expense Allocation Type Master","EAL-01"]
   ]
  },
  {
   id:"LOC_INFRA",num:"14",title:"Location & Infrastructure",tone:"#0284c7",defaultOpen:false,
   subtitle:"Warehouses, godowns, parking, loading/unloading points, check posts & transit hubs.",
   items:[
    ["Warehouse Master","WHS-01"],
    ["Godown Master","GDN-01"],
    ["Parking Location Master","PRK-01"],
    ["Loading Point Master","LDP-01"],
    ["Unloading Point Master","ULP-01"],
    ["Workshop Location Master","WKL-01"],
    ["Fuel Station Location Master","FSL-01"],
    ["Check Post Master","CKP-01"],
    ["Border Check Post Master","BCP-01"],
    ["Transit Point Master","TPT-01"]
   ]
  },
  {
   id:"RISK_CLAIMS",num:"15",title:"Accident, Claims & Risk",tone:"#be123c",defaultOpen:false,
   subtitle:"Accident/incident classification, damages, insurance claims, police & recovery agencies.",
   items:[
    ["Accident Type Master","ACT-01"],
    ["Accident Reason Master","ACR-01"],
    ["Incident Category Master","INC-01"],
    ["Damage Type Master","DMG-01"],
    ["Insurance Claim Type Master","ICT-01"],
    ["Insurance Claim Status Master","ICS-01"],
    ["Police Station Master","PLS-01"],
    ["Recovery Agency Master","RCV-01"],
    ["Claim Settlement Type Master","CST-02"],
    ["Breakdown Assistance Type Master","BAT-01"]
   ]
  },
  {
   id:"DOC_NOTIFY",num:"16",title:"Document & Notification",tone:"#475569",defaultOpen:false,
   subtitle:"Document types, attachment rules, alerts, reminders, email & SMS templates.",
   items:[
    ["Document Type Master","DCT-01"],
    ["Document Category Master","DCC-01"],
    ["Document Subcategory Master","DCS-01"],
    ["Attachment Type Master","ATT-01"],
    ["Notification Type Master","NFT-01"],
    ["Alert Type Master","ALT-01"],
    ["Reminder Frequency Master","RMF-01"],
    ["Email Template Master","EMT-01"],
    ["SMS Template Master","SMT-01"],
    ["Notification Template Master","NTM-01"]
   ]
  }
 ];

 const allItems=[];
 standardMasterGroups.forEach(g=>{
  g.items.forEach((raw,idx)=>{
   const [name,activeCode,note]=raw;
   const code=`${g.num}-${String(idx+1).padStart(2,"0")}`;
   const ready=Boolean(activeCode&&actions[activeCode]);
   allItems.push({
    key:`${g.id}_${idx}`,
    groupId:g.id,
    groupNum:g.num,
    groupTitle:g.title,
    tone:g.tone,
    subCode:activeCode||code,
    seqCode:code,
    name,
    ready,
    activeCode:activeCode||"",
    note:note||""
   });
  });
 });

 const totalGroups=standardMasterGroups.length;
 const totalFolders=allItems.length;
 const activeFolders=allItems.filter(x=>x.ready).length;
 const reservedFolders=totalFolders-activeFolders;

 if(typeof window.__efMstKeyCleanup==="function"){
  try{window.__efMstKeyCleanup();}catch{}
  window.__efMstKeyCleanup=null;
 }

 const LAST_MASTER_KEY="raja_erp_last_master";
 const readLastMaster=()=>{
  try{
   const raw=JSON.parse(sessionStorage.getItem(LAST_MASTER_KEY)||"null");
   return raw && (raw.code||raw.slug||raw.title)?raw:null;
  }catch{return null;}
 };
 const saveLastMaster=entry=>{
  try{sessionStorage.setItem(LAST_MASTER_KEY,JSON.stringify(entry));}catch{}
 };
 const resolveLastMasterItem=last=>{
  if(!last)return null;
  const codeU=String(last.code||"").toUpperCase();
  return allItems.find(it=>codeU && (String(it.activeCode||"").toUpperCase()===codeU || String(it.seqCode||"").toUpperCase()===codeU))
   || (last.title?allItems.find(it=>String(it.name||"").toLowerCase()===String(last.title).toLowerCase()):null)
   || null;
 };

 const firstActiveGroup=standardMasterGroups.find(g=>allItems.some(x=>x.groupId===g.id&&x.ready))||standardMasterGroups[0];
 const initialLast=readLastMaster();
 const initialLastItem=resolveLastMasterItem(initialLast);
 const initialLastGroup=initialLastItem
  ?standardMasterGroups.find(g=>g.id===initialLastItem.groupId)
  :(initialLast?.group?standardMasterGroups.find(g=>g.id===initialLast.group||g.num===String(initialLast.group).padStart(2,"0")):null);
 const DIR_MODE_KEY="raja_erp_mst_dir_mode";
 const readDirMode=()=>{try{return localStorage.getItem(DIR_MODE_KEY)==="advanced"?"advanced":"simple";}catch{return "simple";}};
 const saveDirMode=m=>{try{localStorage.setItem(DIR_MODE_KEY,m);}catch{}};
 let dirMode=readDirMode(); // "simple" (default) | "advanced"

 const CORE_MASTER_CODES=new Set([
  "CMP-01","BRN-01","BU-01","DEP-01","DIV-01","EMP-01",
  "GL-01","ACG-01","BNK-01","CSH-01","CST-CTR","PRF-CTR",
  "PRT-01","CRC-01","WRK-01",
  "VHC-01","VHC-CAT","VHC-TYP","VHC-MAK","VHC-MOD",
  "CMT-01","INS-01","INP-01",
  "DRV-01","HLP-01",
  "RTE-01","LOC-01","GDS-01","PIN-01",
  "FLP-01","VHC-FUL","FLS-01","FLC-01",
  "MNC-01","MNT-01","TYB-01","TYM-01","TYS-01",
  "ITM-01","WHS-01","STR-01","UOM-01",
  "TPL-01","FTA-01","EXC-01",
  "LDP-01","ULP-01","TPT-01","PRK-01",
  "ACT-01","ICT-01","DCT-01","DCC-01","DDT-01"
 ]);
 const CONFIG_MASTER_CODES=new Set([
  "ADM-01","FY-01","HOL-01","SHF-01","APW-01","NUM-01",
  "TCM-01","GST-001","TAX-01","VTY-01","CRL-01","BHD-01","PTR-01","PMD-01","CUR-01",
  "VPT-01","CCR-01","LSM-01","ETP-01",
  "CPA-01","DEA-01","ISA-01",
  "FLR-01","FCS-01","FLT-01","FPM-01","FLI-01",
  "PVM-01","SVI-01","MEM-01",
  "ICV-01","SVM-01","ROL-01","SIT-01","SAR-01",
  "EXA-01","ELM-01","EAL-01","FTB-01","TLC-01",
  "ATT-01","NFT-01","ALT-01","RMF-01","EMT-01","SMT-01","NTM-01",
  "VHC-USG"
 ]);
 const classifyMasterItem=it=>{
  const c=String(it.activeCode||it.seqCode||"").toUpperCase();
  if(CORE_MASTER_CODES.has(c))return "core";
  if(CONFIG_MASTER_CODES.has(c))return "config";
  return "supporting";
 };
 const SHARED_BADGE_MAP={
  "CAD-01":{label:"In PRT-01",cls:"is-party",tip:"Address is managed inside Party Profile (PRT-01) — click to view legacy std entries"},
  "CCN-01":{label:"In PRT-01",cls:"is-party",tip:"Contact is managed inside Party Profile (PRT-01) — click to view legacy std entries"},
  "VAD-01":{label:"In PRT-01",cls:"is-party",tip:"Address is managed inside Party Profile (PRT-01) — click to view legacy std entries"},
  "VCN-01":{label:"In PRT-01",cls:"is-party",tip:"Contact is managed inside Party Profile (PRT-01) — click to view legacy std entries"},
  "DDT-01":{label:"Driver Docs",cls:"is-doc",tip:"Strictly for Driver Document Types (separate from Vehicle Compliance & central DCT-01)"},
  "DCT-01":{label:"Central Docs",cls:"is-doc",tip:"Central Document Type catalog across ERP modules"},
  "VHC-MOD":{label:"Models + Specs",cls:"is-doc",tip:"Includes Variants (VHC-VAR), Engine Types (VHC-ENG) & Transmission Types (VHC-TRN)"},
  "VHC-TYR":{label:"Tyre Catalogue",cls:"is-doc",tip:"Shared Tyre Catalogue (relocated from Group 05)"},
  "VHC-BAT":{label:"Inv. & Compat.",cls:"is-doc",tip:"Battery specs relocated from Group 05 to Inventory & Model Compatibility"},
  "VHC-USG":{label:"Adv. Config",cls:"is-doc",tip:"Controlled Vehicle Usage lookup under Advanced Configuration"}
 };
 const PARTY_ROLE_BY_NAME={
  "customer master":"CUSTOMER",
  "consignor master":"CONSIGNOR",
  "consignee master":"CONSIGNEE",
  "vendor master":"SUPPLIER",
  "transport contractor master":"TRANSPORTER"
 };
 const sharedCodesSet=new Set(["ADM-01","GST-001","TAX-01","PRT-01","INP-01","VHC-FUL","WHS-01"]);

 let selectedGroupId=(initialLastGroup||firstActiveGroup)?(initialLastGroup||firstActiveGroup).id:"";
 let activeFilter="ALL"; // "ALL" | "ACTIVE" | "PLANNED"
 let searchQuery="";
 let focusedActiveKey=initialLastItem?.key||"";

 host.innerHTML=`
  <section class="ef-window mst2-shell ${dirMode==="simple"?"is-simple-mode":""}" id="efMstHub" data-form-code="MST-HUB" data-dir-mode="${dirMode}" aria-label="Master Directory">
   <header class="mst2-topbar">
    <div class="mst2-brand">
     <span class="mst2-brand-main">RAJA LOGISTICS ERP</span>
     <span class="mst2-brand-sep" aria-hidden="true">|</span>
     <span class="mst2-brand-sub">MASTER DIRECTORY</span>
    </div>
    <div class="mst2-search-wrap">
     <input type="text" id="efMstSearch" name="master_folder_search" aria-label="Jump to any master" class="mst2-search" autocomplete="off" placeholder="Jump to any master (Ctrl+K), e.g. GST Rate, Vehicle, Party...">
    </div>
    <div class="mst2-mode-seg" role="tablist" aria-label="Directory display mode">
     <button type="button" role="tab" aria-selected="${dirMode==="simple"?"true":"false"}" class="mst2-mode-btn ${dirMode==="simple"?"is-on":""}" data-mst-mode="simple" title="Simplified view showing Core, Supporting &amp; Config sections cleanly">Simple</button>
     <button type="button" role="tab" aria-selected="${dirMode==="advanced"?"true":"false"}" class="mst2-mode-btn ${dirMode==="advanced"?"is-on":""}" data-mst-mode="advanced" title="Full view with all ${totalFolders} entries, technical codes, organogram &amp; dependency tools">Advanced</button>
    </div>
    <div class="mst2-seg mst2-adv-only" role="tablist" aria-label="Master visibility filter">
     <button type="button" role="tab" aria-selected="false" class="mst2-seg-btn" data-mst-filter="ACTIVE">Active (${activeFolders})</button>
     <button type="button" role="tab" aria-selected="true" class="mst2-seg-btn is-on" data-mst-filter="ALL">All (${totalFolders})</button>
     <button type="button" role="tab" aria-selected="false" class="mst2-seg-btn" data-mst-filter="PLANNED">Reserved (${reservedFolders})</button>
    </div>
    <button type="button" id="efMstGuideBtn" class="mst2-seg-btn mst2-adv-only" style="border:1px solid #38bdf8;border-radius:2px;background:#0f2232;color:#bae6fd;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;font-weight:700;" title="Open Master Form Guide &amp; Connection Analyzer (DOC-01)">? Form Guide (${totalFolders})</button>
    <button type="button" id="efMstRelMapBtn" class="mst2-seg-btn mst2-adv-only" style="border:1px solid #38bdf8;border-radius:2px;background:#0284c7;color:#ffffff;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;font-weight:700;" title="Open interactive Master Relationship Map (MRM-01)">⇄ Relationship Map</button>
    <button type="button" id="efMstDepMapBtn" class="mst2-seg-btn mst2-adv-only" style="border:1px solid #486680;border-radius:2px;background:#0f2232;color:#bae6fd;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;" title="Download full 16-Module Master Dependency Map as Excel">↓ Dependency Map</button>
   </header>

   <div class="mst2-body">
    <aside class="mst2-sidebar" aria-label="Standard master groups">
     <div class="mst2-side-head">
      <span>MASTER GROUPS (${totalGroups})</span>
      <span>ACT / TOT</span>
     </div>
     <div class="mst2-side-list" id="efMstSideList" role="listbox" aria-label="16 standard master groups"></div>
    </aside>

    <main class="mst2-main" id="efMstMainPane" aria-live="polite">
     <div class="mst2-group-header" id="efMstGroupHeader"></div>

     <div class="mst2-notice" id="efMstInfoBar" hidden role="status">
      <span id="efMstInfoText"></span>
      <button type="button" class="mst2-notice-x" id="efMstInfoX" aria-label="Dismiss notice">&times;</button>
     </div>

     <div id="efMstContent"></div>
    </main>
   </div>

   <footer class="mst2-footer" aria-label="Keyboard shortcuts">
    <button type="button" class="mst2-sc-btn" data-mst-sc="search"><kbd>Ctrl+K</kbd> Quick Jump</button>
    <span class="mst2-sc-sep" aria-hidden="true">|</span>
    <button type="button" class="mst2-sc-btn" data-mst-sc="next-group"><kbd>Up/Down</kbd> Group</button>
    <span class="mst2-sc-sep" aria-hidden="true">|</span>
    <button type="button" class="mst2-sc-btn" data-mst-sc="open-first"><kbd>Enter</kbd> Open Master</button>
    <span class="mst2-sc-sep" aria-hidden="true">|</span>
    <button type="button" class="mst2-sc-btn" data-mst-sc="toggle-active"><kbd>Alt+A</kbd> Toggle Active Only</button>
    <span class="mst2-footer-ctx">${escHtml(compName)} · ${escHtml(branchName)}${branchCode?" ("+escHtml(branchCode)+")":""}</span>
   </footer>
  </section>`;

 const hub=document.getElementById("efMstHub");
 const sideList=document.getElementById("efMstSideList");
 const groupHeader=document.getElementById("efMstGroupHeader");
 const content=document.getElementById("efMstContent");
 const searchEl=document.getElementById("efMstSearch");
 const infoBar=document.getElementById("efMstInfoBar");
 const infoText=document.getElementById("efMstInfoText");
 document.getElementById("efMstInfoX").onclick=()=>{infoBar.hidden=true;};

 function showNotice(msg){
  infoText.textContent=msg;
  infoBar.hidden=false;
 }

 function syncFilterButtons(){
  host.querySelectorAll("[data-mst-filter]").forEach(btn=>{
   const on=btn.dataset.mstFilter===activeFilter;
   btn.classList.toggle("is-on",on);
   btn.setAttribute("aria-selected",on?"true":"false");
  });
 }

 function openMasterItem(item){
  if(!item)return;
  const upperAct=String(item.activeCode||"").toUpperCase();
  if(["CTR-01","STE-01","DST-02","CTY-02"].includes(upperAct)){
   const pinNotice=window.erpStdMasterSchemas?.RETIRED_GEO_NOTICE||"Country, State, District, City & Currency are now auto-fetched from PIN-01 (PIN Code Master).";
   showNotice(pinNotice);
   window.erpPinAutofill?.showRetiredNotice?.(pinNotice);
   if(actions["PIN-01"]) actions["PIN-01"]();
   return;
  }
  if(item.ready&&actions[item.activeCode]){
   infoBar.hidden=true;
   const stdSchema=window.erpStdMasterSchemas?.BY_CODE?.[String(item.activeCode||"").toUpperCase()]||null;
   saveLastMaster({
    code:item.activeCode||item.seqCode,
    slug:stdSchema?.slug||String(item.activeCode||item.seqCode||"").toLowerCase(),
    group:item.groupId,
    title:stdSchema?.title||item.name,
    closedAt:null
   });
   focusedActiveKey=item.key;
   window.erpTrackFormVisit?.(item.activeCode||item.seqCode,stdSchema?.title||item.name);
   if(String(item.activeCode||"").toUpperCase()==="PRT-01"){
    const initRole=PARTY_ROLE_BY_NAME[String(item.name||"").trim().toLowerCase()]||"";
    partyMaster({forceSameTab:true,initialRole:initRole});
    return;
   }
   actions[item.activeCode]();
   return;
  }
  showNotice(`[${item.seqCode}] ${item.name} (${item.groupNum} · ${item.groupTitle}) — Reserved slot in Standard Master Register.`);
 }

 function getVisibleItems(){
  const q=searchQuery.trim().toLowerCase();
  let pool=q
   ? allItems.filter(it=>(`${it.groupNum} ${it.groupTitle} ${it.name} ${it.subCode} ${it.seqCode} ${it.note}`).toLowerCase().includes(q))
   : allItems.filter(it=>it.groupId===selectedGroupId);
  if(activeFilter==="ACTIVE")pool=pool.filter(it=>it.ready);
  else if(activeFilter==="PLANNED")pool=pool.filter(it=>!it.ready);
  return pool;
 }

 function getSidebarGroups(){
  if(activeFilter==="ACTIVE")return standardMasterGroups.filter(g=>allItems.some(x=>x.groupId===g.id&&x.ready));
  if(activeFilter==="PLANNED")return standardMasterGroups.filter(g=>allItems.some(x=>x.groupId===g.id&&!x.ready));
  return standardMasterGroups;
 }

 const mstClusterDefs=[
  {key:"core",label:"Core & Finance",nums:["01","02"]},
  {key:"partner",label:"Partners",nums:["03","04"]},
  {key:"fleet",label:"Fleet & Operations",nums:["05","06","07","08"]},
  {key:"maint",label:"Fuel, Maint & Stores",nums:["09","10","11","12"]},
  {key:"infra",label:"Infra, Risk & Docs",nums:["13","14","15","16"]}
 ];
 const mstClusterByNum={};
 mstClusterDefs.forEach(c=>c.nums.forEach(n=>{mstClusterByNum[n]=c;}));

 function renderSidebar(){
  const q=searchQuery.trim().toLowerCase();
  let lastClusterKey="";
  sideList.innerHTML=standardMasterGroups.map(grp=>{
   const grpAll=allItems.filter(x=>x.groupId===grp.id);
   const grpAct=grpAll.filter(x=>x.ready).length;
   const isSelected=!q&&grp.id===selectedGroupId;
   const hasMatches=q?grpAll.some(it=>(`${grp.num} ${grp.title} ${it.name} ${it.subCode} ${it.seqCode} ${it.note}`).toLowerCase().includes(q)):true;
   const isMuted=(activeFilter==="ACTIVE"&&grpAct===0)||(activeFilter==="PLANNED"&&grpAct===grpAll.length)||(q&&!hasMatches);
   const numStr=String(grp.num||"").padStart(2,"0");
   const cl=mstClusterByNum[numStr]||{key:"core",label:"Other"};
   const clusterHead=cl.key!==lastClusterKey
    ?`<div class="mst2-side-cluster" data-cluster="${cl.key}">${escHtml(cl.label)}</div>`
    :"";
   lastClusterKey=cl.key;
   const isFull=grpAll.length>0&&grpAct===grpAll.length;
   return `${clusterHead}
    <button type="button" role="option" aria-selected="${isSelected?"true":"false"}" class="mst2-side-item ${isSelected?"is-selected":""} ${isMuted?"is-muted":""}" data-grp-id="${grp.id}" data-mst-cluster="${cl.key}">
     <span class="mst2-side-num">${grp.num}</span>
     <span class="mst2-side-name">${escHtml(grp.title)}</span>
     <span class="mst2-side-count ${grpAct>0?"has-act":""} ${isFull?"is-full":""}">${grpAct}/${grpAll.length}</span>
    </button>`;
  }).join("");

  sideList.querySelectorAll("[data-grp-id]").forEach(btn=>{
   btn.addEventListener("click",()=>{
    selectedGroupId=btn.dataset.grpId;
    if(searchQuery){
     searchQuery="";
     searchEl.value="";
    }
    focusedActiveKey="";
    renderAll();
    document.getElementById("efMstMainPane")?.scrollTo({top:0,behavior:"auto"});
   });
  });

  const selEl=sideList.querySelector(".mst2-side-item.is-selected");
  if(selEl&&typeof selEl.scrollIntoView==="function"){
   selEl.scrollIntoView({block:"nearest"});
  }
 }

 function renderMain(){
  const q=searchQuery.trim();
  const visible=getVisibleItems();
  const activeList=visible.filter(x=>x.ready);
  const reservedList=visible.filter(x=>!x.ready);
  const showGroupTag=Boolean(q);

  const lastMaster=readLastMaster();
  const lastMasterItem=resolveLastMasterItem(lastMaster);
  const lastPillHtml=lastMasterItem?`
   <button type="button" class="mst2-last-pill" id="efMstLastPill" title="Re-open last visited master">
    Last: ${escHtml(lastMasterItem.activeCode||lastMasterItem.seqCode)} · ${escHtml(lastMasterItem.name)}
   </button>`:"";

  if(q){
   groupHeader.innerHTML=`
    <div class="mst2-gh-left">
     <span class="mst2-gh-num">SEARCH</span>
     <div>
      <h2>Results for &ldquo;${escHtml(q)}&rdquo;</h2>
      <p>Instant spotlight filter across all ${totalGroups} groups and ${totalFolders} masters.</p>
     </div>
    </div>
    <div class="mst2-gh-right">
     ${lastPillHtml}
     <strong>${activeList.length} Active / ${visible.length} Matched</strong>
     <span>${escHtml(branchName)}${branchCode?" · "+escHtml(branchCode):""}</span>
    </div>`;
  }else{
   const grp=standardMasterGroups.find(g=>g.id===selectedGroupId)||standardMasterGroups[0];
   const grpAll=allItems.filter(x=>x.groupId===grp.id);
   const grpAct=grpAll.filter(x=>x.ready).length;
    groupHeader.innerHTML=`
     <div class="mst2-gh-left">
      <span class="mst2-gh-num">${grp.num}</span>
      <div>
       <h2>${escHtml(grp.title)}</h2>
       <p>${escHtml(grp.subtitle)}</p>
      </div>
     </div>
     <div class="mst2-gh-right">
      <div class="mst2-gh-actions">
       ${lastPillHtml}
       <button type="button" class="mst2-grp-xlsx-btn mst2-adv-only" id="efMstGrpExcelBtn" data-grp-num="${escHtml(grp.num)}" title="Download Selective Excel Data &amp; Guide Workbook for Group ${escHtml(grp.num)} (${escHtml(grp.title)})">Group Excel &amp; Guide</button>
      </div>
      <strong>${grpAct} Active / ${grpAll.length} Total</strong>
      <span>${escHtml(branchName)}${branchCode?" · "+escHtml(branchCode):""}</span>
     </div>`;
   }
   // All header/content click events are delegated on `host` so re-renders never detach them.

  let bodyHtml="";
  if(dirMode==="simple"){
   bodyHtml+=`<div class="mst2-mode-banner"><span><strong>Simple Mode</strong> · All 16 Master Groups organized into Core, Supporting &amp; Configuration Masters. Duplicate navigation &amp; technical diagrams are tucked into Advanced Mode.</span><button type="button" data-mst-mode="advanced">Switch to Advanced Mode (${totalFolders})</button></div>`;
  }
  let activeHier=null;
  let activeGraph=null;
  const tierNames=["Tier 1 · Roots","Tier 2 · Mid","Tier 3 · Downstream","Tier 4 · Leaf","Tier 5 · Ext"];
  const tierHints=["Independent / create first","Links to Tier 1","Links to Tier 1–2","Deepest dependent masters","Extended / unified views"];
  if(dirMode==="advanced" && !q && window.erpMasterRelEngine?.buildGraph && window.erpMasterRelEngine?.computeGroupHierarchy){
   const grp=standardMasterGroups.find(g=>g.id===selectedGroupId)||standardMasterGroups[0];
   activeGraph=window.erpMasterRelEngine.buildGraph();
   activeHier=window.erpMasterRelEngine.computeGroupHierarchy(activeGraph,grp.num);
   if(activeHier.tiers.length){
    const tiersHtml=activeHier.tiers.map((list,tIdx)=>{
     const rowHtml=`<div class="mst-org-tier-row">
      <div class="mst-org-tier-lbl t-${tIdx}"><span>${escHtml(tierNames[tIdx]||`Tier ${tIdx+1}`)}</span><small>${list.length} master${list.length===1?"":"s"}</small></div>
      <div class="mst-org-nodes">${list.map(m=>`<button type="button" class="mst-org-node t-${tIdx}" data-org-code="${escHtml(m.code)}" data-org-grp="${escHtml(grp.num)}" title="Open Ego Organogram for ${escHtml(m.title)}"><span class="mst-org-code">${escHtml(m.code)}</span><span>${escHtml(m.title.replace(/ Master$/i,""))}</span></button>`).join("")}</div>
     </div>`;
     return tIdx<activeHier.tiers.length-1?rowHtml+`<div class="mst-org-arrow" aria-hidden="true">▼</div>`:rowHtml;
    }).join("");
    bodyHtml+=`
     <section class="mst-org-preview mst2-adv-only" aria-label="Group hierarchy organogram preview">
      <div class="mst-org-head">
       <div><span class="mst-org-title">Group ${escHtml(grp.num)} Hierarchy Organogram</span><span class="mst-org-sub">${activeHier.members.length} masters · ${activeHier.intraEdges.length} intra-group links · Click any box to inspect</span></div>
       <button type="button" class="mst-org-open-btn" id="efMstMiniOrgOpenBtn" data-org-grp="${escHtml(grp.num)}">Open Full Organogram →</button>
      </div>
      <div class="mst-org-tiers">${tiersHtml}</div>
     </section>`;
   }
  }
  if(activeList.length){
   const renderActiveCard=(it,idx,tIdx,parentLabels,codeLabel)=>{
    const isFocused=focusedActiveKey?it.key===focusedActiveKey:idx===0;
    const isLastOpened=Boolean(lastMasterItem && it.key===lastMasterItem.key);
    const codeU=String(it.activeCode||it.seqCode||"").toUpperCase();
    const special=SHARED_BADGE_MAP[codeU]||null;
    const isSharedAlias=sharedCodesSet.has(codeU) && !special;
    const pillHtml=special
     ?`<span class="mst2-shared-pill ${special.cls}" title="${escHtml(special.tip)}">${escHtml(special.label)}</span>`
     :(isSharedAlias&&dirMode==="advanced"?`<span class="mst2-shared-pill" title="Shared master view backed by ${escHtml(codeU)}">Shared View</span>`:"");
    const depText=parentLabels&&parentLabels.length
     ?`Needs: ${parentLabels.slice(0,2).join(", ")}${parentLabels.length>2?` +${parentLabels.length-2}`:""}`
     :(tIdx===0?"Independent / Create first":"");
    const tip=`${it.name} [${codeLabel||it.activeCode}]${parentLabels?.length?" · Requires: "+parentLabels.join(", "):""}${it.note?" — "+it.note:""}`;
    return `
     <button type="button" class="mst2-row is-active ${tIdx!==null?`t-${tIdx}`:""} ${isFocused?"is-enter-target":""} ${isLastOpened?"is-last-opened":""}" data-mst-key="${it.key}" title="${escHtml(tip)}">
      <span class="mst2-row-main">
       <span class="mst2-row-name">${codeLabel?`<span class="mst2-row-code">${escHtml(codeLabel)}</span>`:""}${escHtml(it.name)}${pillHtml}${isLastOpened?`<span class="mst2-last-badge">LAST OPENED</span>`:""}${showGroupTag?`<span class="mst2-row-grp"> · ${it.groupNum}</span>`:""}</span>
       ${depText?`<small class="mst2-row-meta">${escHtml(depText)}</small>`:""}
      </span>
      <span class="mst2-row-action">Open [Enter]</span>
     </button>`;
   };

   const catDefs=[
    {key:"core",label:"Core Masters",hint:"Primary day-to-day business records",cls:"cat-core"},
    {key:"supporting",label:"Supporting Masters",hint:"Dropdown lookups & classifications",cls:"cat-supporting"},
    {key:"config",label:"Configuration Masters",hint:"Rules, tax, numbering & templates",cls:"cat-config"}
   ];
   const buckets={core:[],supporting:[],config:[]};
   activeList.forEach(it=>{
    buckets[classifyMasterItem(it)].push(it);
   });
   let globalIdx=0;
   const renderCatSections=()=>{
    return catDefs.map(cd=>{
     const items=buckets[cd.key];
     if(!items.length)return "";
     const cards=items.map(it=>renderActiveCard(it,globalIdx++,null,[],it.activeCode)).join("");
     return `
      <div class="mst2-cat-block" data-cat-block="${cd.key}">
       <div class="mst2-cat-head ${cd.cls}">
        <span>${escHtml(cd.label)}</span>
        <span class="mst2-cat-count">(${items.length})</span>
        <span class="mst2-cat-hint">${escHtml(cd.hint)}</span>
       </div>
       <div class="mst2-grid">${cards}</div>
      </div>`;
    }).join("");
   };

   if(dirMode==="simple" || q || !(activeHier && activeHier.tiers.length)){
    bodyHtml+=`
     <section class="mst2-section" aria-label="Masters grouped into Core, Supporting and Configuration">
      ${renderCatSections()}
     </section>`;
   }else{
    const normTitle=s=>String(s||"").toLowerCase().replace(/\([^)]*\)/g,"").replace(/\bmaster\b/g,"").replace(/[^a-z0-9]+/g," ").trim();
    const bySlug=new Map();
    const byTitle=new Map();
    const byCode=new Map();
    const parentsBySlug=new Map();
    activeHier.members.forEach(m=>{
     bySlug.set(m.slug,m);
     const nt=normTitle(m.title);
     if(nt && !byTitle.has(nt)) byTitle.set(nt,m);
     if(m.code && !byCode.has(m.code)) byCode.set(m.code,m);
     parentsBySlug.set(m.slug,[]);
    });
    (activeHier.intraEdges||[]).forEach(e=>{
     if(e.selfRef||e.optionalCycleSafe) return;
     const src=bySlug.get(e.sourceSlug);
     const tgt=bySlug.get(e.targetSlug);
     if(src && tgt){
      const arr=parentsBySlug.get(src.slug)||[];
      const lbl=tgt.title.replace(/\s*\([^)]*\)/g,"").replace(/ Master$/i,"");
      if(!arr.includes(lbl)) arr.push(lbl);
      parentsBySlug.set(src.slug,arr);
     }
    });

    const tierBuckets=new Map();
    activeList.forEach(it=>{
     const nt=normTitle(it.name);
     const matched=byTitle.get(nt)||byCode.get(it.activeCode)||byCode.get(it.seqCode)||null;
     const tIdx=matched?(activeHier.depth?.get(matched.slug)??0):0;
     const parents=matched?(parentsBySlug.get(matched.slug)||[]):[];
     const codeLbl=matched?.code||it.activeCode||it.seqCode||"";
     if(!tierBuckets.has(tIdx)) tierBuckets.set(tIdx,[]);
     tierBuckets.get(tIdx).push({it,tIdx,parents,codeLbl,cat:classifyMasterItem(it)});
    });

    const sortedTiers=[...tierBuckets.keys()].sort((a,b)=>a-b);
    const groupedHtml=sortedTiers.map(tIdx=>{
     const entries=tierBuckets.get(tIdx);
     entries.sort((a,b)=>a.codeLbl.localeCompare(b.codeLbl)||a.it.name.localeCompare(b.it.name));
     const tLabel=tierNames[tIdx]||`Tier ${tIdx+1}`;
     const tSub=tierHints[tIdx]||"";
     const catOrder=["core","supporting","config"];
     const catLabels={core:"Core",supporting:"Supporting",config:"Configuration"};
     const innerHtml=catOrder.map(ck=>{
      const sub=entries.filter(e=>e.cat===ck);
      if(!sub.length)return "";
      return `
       <div class="mst2-cat-head cat-${ck}" style="margin:6px 0 4px;">
        <span>${catLabels[ck]} Masters</span><span class="mst2-cat-count">(${sub.length})</span>
       </div>
       <div class="mst2-grid">${sub.map(e=>renderActiveCard(e.it,globalIdx++,tIdx,e.parents,e.codeLbl)).join("")}</div>`;
     }).join("");
     return `
      <div class="mst2-tier-group t-${tIdx}">
       <div class="mst2-tier-head t-${tIdx}">
        <span class="mst2-tier-badge t-${tIdx}">${escHtml(tLabel)}</span>
        <span class="mst2-tier-count">${entries.length} master${entries.length===1?"":"s"}</span>
        ${tSub?`<span class="mst2-tier-hint">${escHtml(tSub)}</span>`:""}
       </div>
       ${innerHtml}
      </div>`;
    }).join("");

    bodyHtml+=`
     <section class="mst2-section" aria-label="Active masters grouped by tier and category">
      <div class="mst2-sec-label is-active">ACTIVE MASTERS (${activeList.length}) · TIER &amp; CATEGORY VIEW (${sortedTiers.length} TIER${sortedTiers.length===1?"":"S"})</div>
      <div class="mst2-tier-stack">${groupedHtml}</div>
     </section>`;
   }
  }else if(activeFilter==="ACTIVE"){
   bodyHtml+=`<div class="mst2-empty">${q?`No active masters match &ldquo;${escHtml(q)}&rdquo;.`:`No active masters linked in this group yet.`}</div>`;
  }

  if(activeFilter!=="ACTIVE"&&reservedList.length){
   bodyHtml+=`
    <section class="mst2-section" aria-label="Reserved slots">
     <div class="mst2-divider"><span>RESERVED SLOTS (${reservedList.length})</span></div>
     <div class="mst2-grid">
      ${reservedList.map(it=>`
       <button type="button" class="mst2-row is-reserved" data-mst-key="${it.key}" title="${escHtml(`${it.name} [${it.seqCode}] — Reserved in ${it.groupNum} ${it.groupTitle}`)}">
        <span class="mst2-row-name">${escHtml(it.name)}${showGroupTag?`<span class="mst2-row-grp"> · ${it.groupNum}</span>`:""}</span>
        <span class="mst2-row-res-code">${escHtml(it.seqCode)}</span>
       </button>`).join("")}
     </div>
    </section>`;
  }else if(activeFilter==="PLANNED"&&!reservedList.length){
   bodyHtml+=`<div class="mst2-empty">No reserved slots match &ldquo;${escHtml(q||selectedGroupId)}&rdquo;.</div>`;
  }

  if(!activeList.length&&!reservedList.length&&activeFilter==="ALL"){
   bodyHtml=`<div class="mst2-empty">No masters match &ldquo;${escHtml(q)}&rdquo;. Try searching GST Rate, Vehicle, Party, Driver, or Tyre.</div>`;
  }

  content.innerHTML=bodyHtml;
  content.querySelectorAll("[data-mst-key]").forEach(btn=>{
   btn.addEventListener("focus",()=>{
    const item=allItems.find(x=>x.key===btn.dataset.mstKey);
    if(item?.ready)focusedActiveKey=item.key;
   });
  });
 }

  function getGroupExportBaseForms(grp){
   const gNum=String(grp?.num||"").padStart(2,"0");
   const byCode=new Map();
   const addEntry=(raw)=>{
    const code=String(raw?.code||raw?.slug||"").trim();
    if(!code)return;
    const key=code.toUpperCase();
    if(byCode.has(key))return;
    byCode.set(key,{
     code,
     slug:String(raw?.slug||code).toLowerCase(),
     title:String(raw?.title||code),
     total:Number(raw?.total||0),
     active:Number(raw?.active||0),
     missingParent:Boolean(raw?.missingParent),
     missingNames:Array.isArray(raw?.missingNames)?raw.missingNames:[]
    });
   };
   // 1. Relationship graph (if loaded)
   try{
    if(window.erpMasterRelEngine?.buildGraph){
     const g=window.erpMasterRelEngine.buildGraph();
     (g.masters||[])
      .filter(m=>String(m.group||"").padStart(2,"0")===gNum)
      .forEach(m=>addEntry({code:m.code||m.slug,slug:m.slug,title:m.title||m.code}));
    }
   }catch{}
   // 2. Standard master schemas fallback/merge
   try{
    (window.erpStdMasterSchemas?.SCHEMAS||[]).forEach(sc=>{
     const sg=String(sc.group||sc.groupNum||sc.groupNumber||"").replace(/^G/i,"").padStart(2,"0");
     if(sg===gNum||String(sc.groupId||"")===String(grp?.id||"")){
      addEntry({code:sc.code||sc.slug,slug:sc.slug,title:sc.title||sc.code});
     }
    });
   }catch{}
   // 3. Core masters registered in Master Directory
   allItems.filter(x=>x.groupId===grp.id&&x.ready).forEach(x=>{
    addEntry({code:x.activeCode||x.seqCode,slug:String(x.activeCode||x.seqCode||"").toLowerCase(),title:x.name});
   });
   return [...byCode.values()];
  }

  function isElVisiblyShown(el){
   if(!el||el.hidden)return false;
   try{
    const cs=window.getComputedStyle?window.getComputedStyle(el):null;
    if(cs&&(cs.display==="none"||cs.visibility==="hidden"))return false;
   }catch{}
   return true;
  }

  function resolveActiveCompanyId(){
   const ds=cid();
   if(/^\d+$/.test(ds)&&Number(ds)>0)return ds;
   try{
    const saved=JSON.parse(localStorage.getItem("activeCompany")||"null");
    const sc=String(saved?.company_id||"");
    if(/^\d+$/.test(sc)&&Number(sc)>0)return sc;
   }catch{}
   return "";
  }

  function isGatewayOrLoginVisible(){
   const gw=document.getElementById("erpGateway");
   const lp=document.getElementById("erpLoginPanel");
   const cp=document.getElementById("companyAccessPanel");
   if(isElVisiblyShown(gw))return true;
   if(isElVisiblyShown(lp))return true;
   if(isElVisiblyShown(cp))return true;
   return false;
  }

  function isMasterWorkspaceActive(){
   if(isGatewayOrLoginVisible())return false;
   const ws=document.getElementById("erpWorkspace");
   const ms=document.getElementById("erpModuleScreen");
   if(ws&&ws.hidden&&(!ms||ms.hidden))return false;
   const activeCid=resolveActiveCompanyId();
   if(!activeCid)return false;
   return true;
  }

  function closeActiveGroupExcelModal(){
   document.getElementById("efGroupExcelModal")?.remove();
   document.getElementById("erpBulkPrintOverlay")?.remove();
  }
  window.erpCloseGroupExcelModal=closeActiveGroupExcelModal;

  if(!window.__efGxmObserverAttached){
   window.__efGxmObserverAttached=true;
   const checkUnmount=()=>{
    if(document.getElementById("efGroupExcelModal")&&(isGatewayOrLoginVisible()||!resolveActiveCompanyId())){
     closeActiveGroupExcelModal();
    }
   };
   const obs=new MutationObserver(checkUnmount);
   const startObs=()=>{
    ["erpGateway","erpLoginPanel","companyAccessPanel","erpWorkspace"].forEach(id=>{
     const el=document.getElementById(id);
     if(el)obs.observe(el,{attributes:true,attributeFilter:["hidden","class"]});
    });
    obs.observe(document.documentElement,{attributes:true,attributeFilter:["data-active-company-id"]});
   };
   if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",startObs,{once:true});
   else startObs();
  }

  async function openGroupExcelModal(grp){
   if(!grp)return;
   if(isGatewayOrLoginVisible()){
    closeActiveGroupExcelModal();
    return;
   }
   const activeCidCheck=resolveActiveCompanyId();
   if(!activeCidCheck){
    if(typeof showInfo==="function")showInfo("Please select an active company before opening Group Excel & Guide.");
    else window.alert?.("Please select an active company before opening Group Excel & Guide.");
    return;
   }
   const gNum=String(grp.num||"").padStart(2,"0");
   closeActiveGroupExcelModal();
   const backdrop=document.createElement("div");
   backdrop.id="efGroupExcelModal";
   backdrop.className="ef-gxm-backdrop";
   backdrop.style.zIndex="210000";
   backdrop.setAttribute("role","dialog");
   backdrop.setAttribute("aria-modal","true");
   backdrop.setAttribute("aria-labelledby","efGxmTitle");

   let forms=getGroupExportBaseForms(grp);
   const selected=new Set(forms.map(f=>f.code));
   let exportScope="group"; // "group" (Entire Active Group) | "selected" (Only Selected Checkboxes)
   let includeEmpty=true;
   let busy=false;

   const relHeaders=(extra={})=>{
    const h={...extra};
    const activeCid=resolveActiveCompanyId();
    if(/^\d+$/.test(activeCid)&&Number(activeCid)>0)h["x-company-id"]=activeCid;
    const activeBid=document.documentElement.dataset.activeBranchId||document.getElementById("activeBranchSelect")?.value||"";
    if(/^\d+$/.test(String(activeBid))&&Number(activeBid)>0)h["x-branch-id"]=String(activeBid);
    return h;
   };

   backdrop.innerHTML=`
    <div class="ef-gxm-modal">
     <div class="ef-gxm-head">
      <div>
       <h3 id="efGxmTitle">Group ${escHtml(gNum)} · ${escHtml(grp.title)} — Group Excel &amp; Guide</h3>
       <small>Two-way linked Data (.xlsx) and Form Guide (.xlsx / .docx / Print PDF) for all 16 groups.</small>
      </div>
      <button type="button" class="ef-gxm-x" id="efGxmClose" aria-label="Close modal">&times;</button>
     </div>
     <div class="ef-gxm-body">
      <div class="ef-gxm-err" id="efGxmErr" role="alert" hidden></div>
      <div class="ef-gxm-toolbar">
       <div class="ef-gxm-tb-btns">
        <button type="button" class="ef-gxm-btn-sm" id="efGxmSelAll">Select All in Group</button>
        <button type="button" class="ef-gxm-btn-sm" id="efGxmSelWithData">Select Only With Data</button>
        <button type="button" class="ef-gxm-btn-sm" id="efGxmClearAll">Clear</button>
       </div>
       <span class="ef-gxm-count" id="efGxmCount">${selected.size} of ${forms.length} selected</span>
      </div>
      <div class="ef-gxm-list">
       <table class="ef-gxm-table">
        <thead>
         <tr>
          <th style="width:34px;"><input type="checkbox" id="efGxmMasterChk" aria-label="Toggle all forms in group" checked></th>
          <th style="width:94px;">Form Code</th>
          <th>Full Form Name</th>
          <th style="width:138px;text-align:right;">DB Records</th>
          <th style="width:118px;">Parent Status</th>
         </tr>
        </thead>
        <tbody id="efGxmRows"></tbody>
       </table>
      </div>
      <div class="ef-gxm-scope-switch" role="radiogroup" aria-label="Export scope">
       <label class="ef-gxm-radio">
        <input type="radio" name="efGxmScope" value="group" checked>
        <span><strong>Entire Active Group</strong><small>Export all ${forms.length} form(s) in Group ${escHtml(gNum)} in one click.</small></span>
       </label>
       <label class="ef-gxm-radio">
        <input type="radio" name="efGxmScope" value="selected">
        <span><strong>Only Selected Checkboxes</strong><small>Export only the ticked form(s) above.</small></span>
       </label>
      </div>
      <div class="ef-gxm-dl-grid">
       <div class="ef-gxm-dl-box is-data">
        <div>
         <h4>Data Workbook (.xlsx)</h4>
         <p>INDEX + per-form &lt;CODE&gt;_&lt;ShortName&gt; tabs, Row 1 banner + Back to INDEX link, Row 2 exact Register headers, Row 3+ saved DB records.</p>
        </div>
        <label class="ef-gxm-chk-empty" id="efGxmIncEmptyWrap">
         <input type="checkbox" id="efGxmIncEmpty" checked>
         <span>Include empty forms (headers only + EMPTY status)</span>
        </label>
        <button type="button" class="ef-gxm-data-btn" id="efGxmDlData">Download Data (.xlsx)</button>
       </div>
       <div class="ef-gxm-dl-box is-guide">
        <div>
         <h4>Form Guide Export</h4>
         <p>GUIDE_INDEX / TOC with two-way links, Field Criteria, Upstream/Downstream Connections, How to Fill &amp; Common Errors.</p>
        </div>
        <div class="ef-gxm-dl-ctrl">
         <select id="efGxmGuideFmt" name="efGxmGuideFmt" aria-label="Guide format">
          <option value="xlsx" selected>Excel (.xlsx)</option>
          <option value="docx">Word (.docx)</option>
          <option value="print">Print / PDF</option>
         </select>
         <button type="button" class="ef-gxm-primary" id="efGxmDlGuide">Download Guide</button>
        </div>
       </div>
      </div>
     </div>
     <div class="ef-gxm-foot">
      <span class="ef-gxm-count" id="efGxmScopeNote">Active scope: Entire Group ${escHtml(gNum)} (${forms.length} forms)</span>
      <button type="button" class="ef-gxm-btn-sm" id="efGxmCancel">Close</button>
     </div>
    </div>`;

   document.body.appendChild(backdrop);

   const errEl=backdrop.querySelector("#efGxmErr");
   const rowsEl=backdrop.querySelector("#efGxmRows");
   const countEl=backdrop.querySelector("#efGxmCount");
   const scopeNoteEl=backdrop.querySelector("#efGxmScopeNote");
   const masterChk=backdrop.querySelector("#efGxmMasterChk");
   const fmtSel=backdrop.querySelector("#efGxmGuideFmt");
   const incEmptyChk=backdrop.querySelector("#efGxmIncEmpty");
   const dlDataBtn=backdrop.querySelector("#efGxmDlData");
   const dlGuideBtn=backdrop.querySelector("#efGxmDlGuide");

   const showErr=(msg)=>{
    if(!msg){errEl.hidden=true;errEl.textContent="";return;}
    errEl.hidden=false;
    errEl.textContent=msg;
   };

   const syncControls=()=>{
    const isGroup=exportScope==="group";
    const effCount=isGroup?forms.length:selected.size;
    countEl.textContent=`${selected.size} of ${forms.length} selected`;
    scopeNoteEl.textContent=isGroup
     ?`Active scope: Entire Group ${gNum} (${forms.length} form${forms.length===1?"":"s"})`
     :`Active scope: Selected Checkboxes (${selected.size} form${selected.size===1?"":"s"})`;
    masterChk.checked=forms.length>0&&selected.size===forms.length;
    masterChk.indeterminate=selected.size>0&&selected.size<forms.length;
    dlDataBtn.disabled=busy||effCount===0;
    dlGuideBtn.disabled=busy||effCount===0;
   };

   const renderRows=()=>{
    if(!forms.length){
     rowsEl.innerHTML=`<tr><td colspan="5" style="text-align:center;color:#64748b;padding:14px;">No active forms registered in Group ${escHtml(gNum)}.</td></tr>`;
     syncControls();
     return;
    }
    rowsEl.innerHTML=forms.map(f=>{
     const checked=selected.has(f.code)?"checked":"";
     const cnt=Number(f.total||0);
     const cntHtml=cnt>0
      ?`<span class="ef-gxm-cnt-pill has-data">${cnt} row${cnt===1?"":"s"}</span>`
      :`<span class="ef-gxm-cnt-pill no-data">0 rows — Empty</span>`;
     const badge=f.missingParent
      ?`<span class="ef-gxm-badge is-missing" title="Missing: ${escHtml(f.missingNames.join(", "))}">Missing Parent</span>`
      :`<span class="ef-gxm-badge is-ready">Ready</span>`;
     return `
      <tr>
       <td><input type="checkbox" data-gxm-code="${escHtml(f.code)}" aria-label="Select ${escHtml(f.code)} ${escHtml(f.title)}" ${checked}></td>
       <td style="font-family:'Roboto Mono',monospace;font-weight:700;color:#0f172a;">${escHtml(f.code)}</td>
       <td style="color:#1e293b;font-weight:600;">${escHtml(f.title)}</td>
       <td style="text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${cntHtml}</td>
       <td>${badge}</td>
      </tr>`;
    }).join("");
    rowsEl.querySelectorAll("[data-gxm-code]").forEach(chk=>{
     chk.addEventListener("change",()=>{
      const c=chk.dataset.gxmCode;
      if(chk.checked)selected.add(c);else selected.delete(c);
      syncControls();
     });
    });
    syncControls();
   };

   renderRows();

   const closeModal=()=>{backdrop.remove();document.removeEventListener("keydown",onEsc);};
   const onEsc=(e)=>{if(e.key==="Escape")closeModal();};
   document.addEventListener("keydown",onEsc);
   backdrop.addEventListener("click",(e)=>{if(e.target===backdrop)closeModal();});
   backdrop.querySelector("#efGxmClose").onclick=closeModal;
   backdrop.querySelector("#efGxmCancel").onclick=closeModal;
   backdrop.querySelector("#efGxmSelAll").onclick=()=>{forms.forEach(f=>selected.add(f.code));showErr("");renderRows();};
   backdrop.querySelector("#efGxmSelWithData").onclick=()=>{
    selected.clear();
    const withData=forms.filter(f=>Number(f.total||0)>0);
    withData.forEach(f=>selected.add(f.code));
    if(!withData.length)showErr("No forms in this group currently have saved DB rows.");
    else showErr("");
    renderRows();
   };
   backdrop.querySelector("#efGxmClearAll").onclick=()=>{selected.clear();showErr("");renderRows();};
   masterChk.onchange=()=>{
    if(masterChk.checked)forms.forEach(f=>selected.add(f.code));else selected.clear();
    renderRows();
   };
   backdrop.querySelectorAll("input[name='efGxmScope']").forEach(r=>{
    r.addEventListener("change",()=>{
     if(r.checked)exportScope=r.value;
     syncControls();
    });
   });
   incEmptyChk.onchange=()=>{includeEmpty=incEmptyChk.checked;};

   // Non-blocking background hydration of live DB counts & parent status
   (async()=>{
    const ac=new AbortController();
    const tid=setTimeout(()=>ac.abort(),60000);
    try{
     const resp=await fetch("/api/master-relationships/graph",{cache:"no-store",credentials:"same-origin",headers:relHeaders(),signal:ac.signal});
     if(resp.status===401){
      if(backdrop.isConnected)showErr("Session expired or ERP login required to load live DB counts. Please sign in again and retry.");
      return;
     }
     if(!resp.ok){
      let errMsg=`Could not load live DB row counts (HTTP ${resp.status}).`;
      try{const ej=await resp.json();if(ej?.message||ej?.error)errMsg=ej.message||ej.error;}catch{}
      if(backdrop.isConnected)showErr(errMsg);
      return;
     }
     if(!backdrop.isConnected)return;
     const data=await resp.json();
     const nodes=(data.masters||[]).filter(m=>String(m.group||"").padStart(2,"0")===gNum);
     if(!nodes.length||!backdrop.isConnected)return;
     const countsMap=new Map();
     (data.masters||[]).forEach(m=>{
      countsMap.set(m.slug,m.counts||{total:0,active:0,draft:0,inactive:0});
     });
     const prevSel=new Set(selected);
     const allPrev=forms.length>0&&forms.length===prevSel.size;
     forms=nodes.map(m=>{
      const cnt=m.counts||countsMap.get(m.slug)||{total:0,active:0,draft:0,inactive:0};
      const missEdges=(m.parents||[]).filter(e=>{
       if(e.selfRef||e.optionalCycleSafe)return false;
       const pc=countsMap.get(e.targetSlug)||{active:0,draft:0};
       return (Number(pc.active||0)+Number(pc.draft||0))===0;
      });
      return{
       code:m.code||m.slug,
       slug:m.slug,
       title:m.title||m.code,
       total:Number(cnt.total||0),
       active:Number(cnt.active||0),
       missingParent:Boolean(m.missingParentWarning)||missEdges.length>0,
       missingNames:missEdges.map(e=>`${e.targetCode} ${e.targetTitle}`)
      };
     });
     selected.clear();
     forms.forEach(f=>{if(allPrev||prevSel.has(f.code))selected.add(f.code);});
     const grpLbl=backdrop.querySelector("input[name='efGxmScope'][value='group']+span small");
     if(grpLbl)grpLbl.textContent=`Export all ${forms.length} form(s) in Group ${gNum} in one click.`;
     renderRows();
    }catch{}
    finally{clearTimeout(tid);}
   })();

   const runAction=async(kind)=>{
    if(busy)return;
    showErr("");
    const isGroup=exportScope==="group";
    const formCodes=isGroup?["ALL"]:[...selected];
    if(!isGroup&&!formCodes.length){
     showErr("Please tick at least one form or switch to Entire Active Group.");
     return;
    }
    busy=true;
    const triggerBtn=kind==="data"?dlDataBtn:dlGuideBtn;
    const prevText=triggerBtn.textContent;
    dlDataBtn.disabled=true;
    dlGuideBtn.disabled=true;
    triggerBtn.textContent="Generating…";
    const ac=new AbortController();
    const tid=setTimeout(()=>ac.abort(),60000);
    try{
     if(kind==="guide"){
      const guideFmt=fmtSel.value||"xlsx";
      const apiFmt=guideFmt==="print"?"json":guideFmt;
      const resp=await fetch("/api/master-relationships/bulk-guide-export",{
       method:"POST",
       credentials:"same-origin",
       cache:"no-store",
       headers:relHeaders({"Content-Type":"application/json"}),
       signal:ac.signal,
       body:JSON.stringify({groupNumber:gNum,formCodes,format:apiFmt})
      });
      if(!resp.ok){
       let msg=`Guide export failed (HTTP ${resp.status})`;
       try{const j=await resp.json();if(j?.error||j?.message)msg=j.error||j.message;}catch{}
       throw new Error(msg);
      }
      if(guideFmt==="print"){
       const payload=await resp.json();
       closeModal();
       window.erpPrintBulkGuides?.(payload);
       return;
      }
      const blob=await resp.blob();
      const scopeTag=isGroup?`Group_${gNum}`:`Group_${gNum}_Selected`;
      const fname=`RAJA_ERP_Form_Guides_${scopeTag}.${apiFmt}`;
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");
      a.href=url;a.download=fname;document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),4000);
      closeModal();
      return;
     }

     const resp=await fetch("/api/master-relationships/group-export",{
      method:"POST",
      credentials:"same-origin",
      cache:"no-store",
      headers:relHeaders({"Content-Type":"application/json"}),
      signal:ac.signal,
      body:JSON.stringify({
       groupNumber:gNum,
       formCodes,
       mode:"data",
       dataScope:"existing",
       includeEmpty:Boolean(includeEmpty)
      })
     });
     if(!resp.ok){
      let msg=`Export failed (HTTP ${resp.status})`;
      try{
       const j=await resp.json();
       if(j?.error||j?.message)msg=j.error||j.message;
      }catch{}
      throw new Error(msg);
     }
     const blob=await resp.blob();
     const fname=isGroup?`Group_${gNum}_data.xlsx`:`Group_${gNum}_selected_data.xlsx`;
     const url=URL.createObjectURL(blob);
     const a=document.createElement("a");
     a.href=url;
     a.download=fname;
     document.body.appendChild(a);
     a.click();
     a.remove();
     setTimeout(()=>URL.revokeObjectURL(url),4000);
     closeModal();
    }catch(err){
     if(err&&(err.name==="AbortError"||/abort/i.test(String(err.message||"")))){
      showErr("Export request timed out. Select fewer forms or retry.");
     }else{
      showErr(err?.message||"Could not generate export.");
     }
    }finally{
     clearTimeout(tid);
     busy=false;
     if(triggerBtn.isConnected){
      triggerBtn.textContent=prevText;
      syncControls();
     }
    }
   };

   dlDataBtn.onclick=()=>runAction("data");
   dlGuideBtn.onclick=()=>runAction("guide");
  }

  window.erpPrintBulkGuides=function(payload){
   const guides=Array.isArray(payload?.guides)?payload.guides:[];
   if(!guides.length)return;
   document.getElementById("erpBulkPrintOverlay")?.remove();
   const wrap=document.createElement("div");
   wrap.id="erpBulkPrintOverlay";
   wrap.className="erp-bp-overlay";
   wrap.style.zIndex="210020";
   const tocRows=guides.map(g=>`
    <tr>
     <td><a class="erp-bp-toc-link" href="#erp-bp-sec-${g.sectionNumber}">Sec ${g.sectionNumber}</a></td>
     <td><a class="erp-bp-toc-link" href="#erp-bp-sec-${g.sectionNumber}">${escHtml(g.code)}</a></td>
     <td><a class="erp-bp-toc-link" href="#erp-bp-sec-${g.sectionNumber}">${escHtml(g.title)}</a></td>
     <td>${escHtml(g.group)} · ${escHtml(g.groupName)}</td>
     <td style="text-align:right;">${(g.fields||[]).length}</td>
     <td><a class="erp-bp-toc-link" href="#erp-bp-sec-${g.sectionNumber}">Sec ${g.sectionNumber}</a></td>
    </tr>`).join("");
   const sectionsHtml=guides.map(g=>`
    <section class="erp-bp-section" id="erp-bp-sec-${g.sectionNumber}">
     <div class="erp-bp-sec-head">
      <a class="erp-bp-back-link no-print" href="#erpBpTocTop">↑ Back to TOC</a>
      <h2>Section ${g.sectionNumber}: ${escHtml(g.code)} — ${escHtml(g.title)}</h2>
      <p>Group ${escHtml(g.group)} · ${escHtml(g.groupName)} | Table: ${escHtml(g.dbTable||"Standard")} | Sheet: ${escHtml(g.excelDataSheet||"")} | Live Records: ${Number(g.counts?.total||0)} | Status: ${escHtml(g.status||"Ready")}</p>
     </div>
     <h3>1. Field Criteria</h3>
     <table class="erp-bp-table">
      <thead><tr><th>#</th><th>Field Label / Key</th><th>Type</th><th>Mandatory</th><th>Validation Rules</th><th>Lookup / Sample</th></tr></thead>
      <tbody>${(g.fields||[]).map(fl=>`<tr><td>${fl.order}</td><td><strong>${escHtml(fl.label)}</strong><br><small>${escHtml(fl.key)}</small></td><td>${escHtml(fl.type)}</td><td>${fl.required?"<b style='color:#b91c1c;'>YES *</b>":"Opt"}</td><td>${escHtml(fl.rules)}</td><td>${escHtml(fl.lookupMeta?`FK → ${fl.lookupMeta.code}`:(fl.sampleVal||(fl.options||[]).join(", ")))}</td></tr>`).join("")}</tbody>
     </table>
     <h3>2. Connections</h3>
     <p><strong>Upstream Parents:</strong> ${escHtml((g.upstreamParents||[]).map(p=>`${p.code} ${p.title} (${p.status})`).join(" · ")||"None (Independent root master)")}</p>
     <p><strong>Downstream Children:</strong> ${escHtml((g.downstreamChildren||[]).slice(0,18).map(c=>`${c.code} ${c.title}`).join(" · ")||"None (Leaf / transaction reference)")}</p>
     <h3>3. How to Fill &amp; Common Errors</h3>
     <ol>${(g.checklist||[]).map(st=>`<li><strong>${escHtml(st.title)}:</strong> ${escHtml(st.detail)}</li>`).join("")}</ol>
     <table class="erp-bp-table">
      <thead><tr><th>Error</th><th>Cause</th><th>Fix</th></tr></thead>
      <tbody>${(g.commonErrors||[]).map(er=>`<tr><td><strong>${escHtml(er.title)}</strong></td><td>${escHtml(er.cause)}</td><td>${escHtml(er.fix)}</td></tr>`).join("")}</tbody>
     </table>
    </section>`).join("");
   wrap.innerHTML=`
    <div class="erp-bp-toolbar no-print">
     <strong>Print / PDF Preview — ${guides.length} Form Guide${guides.length===1?"":"s"} (${escHtml(payload?.scopeLabel||"Selected")})</strong>
     <div>
      <button type="button" class="ef-gxm-primary" id="erpBpPrintBtn">Print / Save PDF (A4)</button>
      <button type="button" class="ef-gxm-btn-sm" id="erpBpCloseBtn">Close</button>
     </div>
    </div>
    <div class="erp-bp-sheet">
     <div class="erp-bp-cover" id="erpBpTocTop">
      <h1>RAJA LOGISTICS ERP</h1>
      <p>Bulk Form Guide &amp; Connection Specification — ${escHtml(payload?.scopeLabel||"Selected Forms")} (${guides.length} Forms)</p>
      <h3>Table of Contents</h3>
      <table class="erp-bp-table">
       <thead><tr><th>#</th><th>Form Code</th><th>Full Form Name</th><th>Group</th><th>Fields</th><th>Page / Sec</th></tr></thead>
       <tbody>${tocRows}</tbody>
      </table>
     </div>
     ${sectionsHtml}
    </div>`;
   document.body.appendChild(wrap);
   wrap.querySelector("#erpBpPrintBtn").onclick=()=>window.print();
   wrap.querySelector("#erpBpCloseBtn").onclick=()=>wrap.remove();
  };

 function renderAll(){
  syncFilterButtons();
  renderSidebar();
  renderMain();
 }

 function stepGroup(delta){
  const list=getSidebarGroups();
  const pool=list.length?list:standardMasterGroups;
  let idx=pool.findIndex(g=>g.id===selectedGroupId);
  if(idx<0)idx=0;
  const next=pool[(idx+delta+pool.length)%pool.length];
  if(!next)return;
  selectedGroupId=next.id;
  if(searchQuery){
   searchQuery="";
   searchEl.value="";
  }
  focusedActiveKey="";
  renderAll();
  document.getElementById("efMstMainPane")?.scrollTo({top:0,behavior:"auto"});
 }

 function openTargetActive(){
  const actives=getVisibleItems().filter(x=>x.ready);
  if(!actives.length)return false;
  const target=actives.find(x=>x.key===focusedActiveKey)||actives[0];
  openMasterItem(target);
  return true;
 }

 function toggleActiveOnly(){
  activeFilter=activeFilter==="ACTIVE"?"ALL":"ACTIVE";
  if(activeFilter==="ACTIVE"&&!allItems.some(x=>x.groupId===selectedGroupId&&x.ready)){
   const firstAct=standardMasterGroups.find(g=>allItems.some(x=>x.groupId===g.id&&x.ready));
   if(firstAct)selectedGroupId=firstAct.id;
  }
  focusedActiveKey="";
  renderAll();
 }

 window.erpOpenGroupExcelForNum=(reqNumRaw)=>{
  const reqNum=String(reqNumRaw||"").padStart(2,"0");
  const grp=standardMasterGroups.find(g=>String(g.num||"").padStart(2,"0")===reqNum)
   ||standardMasterGroups.find(g=>g.id===selectedGroupId)
   ||standardMasterGroups[0];
  if(grp)openGroupExcelModal(grp);
 };
 if(!window.__efGxmDocClickBound){
  window.__efGxmDocClickBound=true;
  document.addEventListener("click",(ev)=>{
   if(ev.__efGrpExcelHandled)return;
   const t=ev.target;
   if(!t||typeof t.closest!=="function")return;
   const btn=t.closest("#efMstGrpExcelBtn, .mst2-grp-xlsx-btn");
   if(!btn)return;
   if(isGatewayOrLoginVisible())return;
   ev.preventDefault();
   ev.__efGrpExcelHandled=true;
   window.erpOpenGroupExcelForNum?.(btn.dataset.grpNum||"");
  });
 }
 // Container-level delegated click handler (survives group switches 01-16 & any DOM re-render)
 if(host._efMstClickHandler){
  host.removeEventListener("click",host._efMstClickHandler);
 }
 host._efMstClickHandler=(ev)=>{
  const t=ev.target;
  if(!t||typeof t.closest!=="function")return;
  const modeBtn=t.closest("[data-mst-mode]");
  if(modeBtn&&host.contains(modeBtn)){
   const nextMode=modeBtn.dataset.mstMode==="advanced"?"advanced":"simple";
   dirMode=nextMode;
   saveDirMode(nextMode);
   hub?.classList.toggle("is-simple-mode",nextMode==="simple");
   hub?.setAttribute("data-dir-mode",nextMode);
   host.querySelectorAll(".mst2-mode-btn[data-mst-mode]").forEach(b=>{
    const on=b.dataset.mstMode===nextMode;
    b.classList.toggle("is-on",on);
    b.setAttribute("aria-selected",on?"true":"false");
   });
   renderAll();
   return;
  }
  const grpExcelBtn=t.closest("#efMstGrpExcelBtn, .mst2-grp-xlsx-btn");
  if(grpExcelBtn&&host.contains(grpExcelBtn)){
   if(ev.__efGrpExcelHandled)return;
   ev.preventDefault();
   ev.__efGrpExcelHandled=true;
   if(isGatewayOrLoginVisible()){
    closeActiveGroupExcelModal();
    return;
   }
   window.erpOpenGroupExcelForNum?.(grpExcelBtn.dataset.grpNum||"");
   return;
  }
  const lastBtn=t.closest("#efMstLastPill");
  if(lastBtn&&host.contains(lastBtn)){
   const lm=resolveLastMasterItem(readLastMaster());
   if(lm)openMasterItem(lm);
   return;
  }
  const miniOrgBtn=t.closest("#efMstMiniOrgOpenBtn");
  if(miniOrgBtn&&host.contains(miniOrgBtn)){
   window.erpMasterRelMap?.open?.({focusGroup:miniOrgBtn.dataset.orgGrp});
   return;
  }
  const orgNode=t.closest("[data-org-code]");
  if(orgNode&&host.contains(orgNode)){
   window.erpMasterRelMap?.open?.({focusCode:orgNode.dataset.orgCode,focusGroup:orgNode.dataset.orgGrp});
   return;
  }
  const mstBtn=t.closest("[data-mst-key]");
  if(mstBtn&&host.contains(mstBtn)){
   const item=allItems.find(x=>x.key===mstBtn.dataset.mstKey);
   openMasterItem(item);
   return;
  }
  const guideBtn=t.closest("#efMstGuideBtn");
  if(guideBtn&&host.contains(guideBtn)){
   window.erpMasterGuide?.open?.();
   return;
  }
  const relMapBtn=t.closest("#efMstRelMapBtn");
  if(relMapBtn&&host.contains(relMapBtn)){
   window.erpMasterRelMap?.open?.();
   return;
  }
  const depMapBtn=t.closest("#efMstDepMapBtn");
  if(depMapBtn&&host.contains(depMapBtn)){
   window.erpMasterLookup?.downloadDependencyMap?.().catch(e=>showInfo?.(e.message));
  }
 };
 host.addEventListener("click",host._efMstClickHandler);
 host.querySelectorAll("[data-mst-filter]").forEach(btn=>{
  btn.addEventListener("click",()=>{
   activeFilter=btn.dataset.mstFilter;
   if(activeFilter==="ACTIVE"&&!searchQuery&&!allItems.some(x=>x.groupId===selectedGroupId&&x.ready)){
    const firstAct=standardMasterGroups.find(g=>allItems.some(x=>x.groupId===g.id&&x.ready));
    if(firstAct)selectedGroupId=firstAct.id;
   }
   focusedActiveKey="";
   renderAll();
  });
 });

 searchEl.addEventListener("input",()=>{
  searchQuery=searchEl.value;
  focusedActiveKey="";
  renderAll();
 });

 host.querySelectorAll("[data-mst-sc]").forEach(btn=>{
  btn.addEventListener("click",()=>{
   const act=btn.dataset.mstSc;
   if(act==="search"){searchEl.focus();searchEl.select();}
   else if(act==="next-group"){stepGroup(1);}
   else if(act==="open-first"){openTargetActive();}
   else if(act==="toggle-active"){toggleActiveOnly();}
  });
 });

 const onKeyDown=e=>{
  if(!hub.isConnected){
   window.removeEventListener("keydown",onKeyDown,true);
   if(window.__efMstKeyCleanup===cleanup)window.__efMstKeyCleanup=null;
   return;
  }
  if(hub.offsetParent===null||hub.closest("[hidden]"))return;
  if(document.querySelector(".erp-tcode-palette:not([hidden]), .erp-modal:not([hidden]), .vx-modal-bg:not([hidden])"))return;

  const key=String(e.key||"");
  const lower=key.toLowerCase();
  const inSearch=document.activeElement===searchEl;

  if((e.ctrlKey||e.metaKey)&&lower==="k"){
   e.preventDefault();
   e.stopPropagation();
   searchEl.focus();
   searchEl.select();
   return;
  }
  if(e.altKey&&!e.ctrlKey&&!e.metaKey&&lower==="a"){
   e.preventDefault();
   toggleActiveOnly();
   return;
  }
  if(key==="Escape"&&inSearch&&searchEl.value){
   e.preventDefault();
   searchQuery="";
   searchEl.value="";
   focusedActiveKey="";
   renderAll();
   return;
  }
  if((key==="ArrowDown"||key==="ArrowUp")&&!inSearch&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
   e.preventDefault();
   stepGroup(key==="ArrowDown"?1:-1);
   return;
  }
  if(key==="Enter"&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
   if(inSearch||document.activeElement===document.body||document.activeElement===hub){
    if(openTargetActive())e.preventDefault();
   }
  }
 };
 const scrollToLastOpenedCard=()=>{
  requestAnimationFrame(()=>{
   requestAnimationFrame(()=>{
    const card=content.querySelector(".mst2-row.is-last-opened");
    if(card && typeof card.scrollIntoView==="function"){
     card.scrollIntoView({block:"center",behavior:"smooth"});
    }
   });
  });
 };
 const onMasterClosed=()=>{
  if(!hub.isConnected){
   window.removeEventListener("erp:master-closed",onMasterClosed);
   return;
  }
  const latest=readLastMaster();
  const matched=resolveLastMasterItem(latest);
  if(!matched)return;
  selectedGroupId=matched.groupId;
  focusedActiveKey=matched.key;
  if(searchQuery){searchQuery="";searchEl.value="";}
  renderAll();
  scrollToLastOpenedCard();
 };
 const cleanup=()=>{
  window.removeEventListener("keydown",onKeyDown,true);
  window.removeEventListener("erp:master-closed",onMasterClosed);
 };
 window.addEventListener("keydown",onKeyDown,true);
 window.addEventListener("erp:master-closed",onMasterClosed);
 window.__efMstKeyCleanup=cleanup;

 renderAll();
 if(initialLastItem && initialLast?.closedAt){
  scrollToLastOpenedCard();
 }
}

function renderNewCrmWorkspace(host){
 const escHtml=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const compName=document.documentElement.dataset.activeCompanyName||"RAJA LOGISTICS ERP";
 const branchName=document.documentElement.dataset.activeBranchName||"HEAD OFFICE";
 const branchCode=document.documentElement.dataset.activeBranchCode||"";

 const crmGroups=[
  {
   id:"CRM_DASH",num:"01",title:"CRM Dashboard",
   subtitle:"KPI overview, funnel summary & executive analytics (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-dash-home",code:"CRM-DB",name:"CRM Dashboard Overview",note:"Reserved · Future CRM Phase",active:false}
   ]
  },
  {
   id:"CRM_LEAD",num:"02",title:"Lead Management",
   subtitle:"12-field Lead Entry, Excel Upload, Lead Register, Duplicate Leads & Red Flag Leads (LDM-01).",
   reserved:false,
   items:[
    {key:"ldm-entry",code:"LDM-01",name:"Lead Entry",tab:"entry",note:"12-field form linked to LSM-01 & ETP-01",active:true},
    {key:"ldm-upload",code:"LDM-01",name:"Excel Upload",tab:"upload",note:"Live VLOOKUP template & auto-classification",active:true},
    {key:"ldm-register",code:"LDM-01",name:"Lead Register",tab:"register",note:"Active clean leads with multi-delete & export",active:true},
    {key:"ldm-duplicates",code:"LDM-01",name:"Duplicate Leads",tab:"duplicates",note:"Auto-separated duplicate leads tab",active:true},
    {key:"ldm-rejected",code:"LDM-01",name:"Red Flag Leads",tab:"rejected",note:"Missing contact, invalid master & blocked rows",active:true}
   ]
  },
  {
   id:"CRM_ACTIVITY",num:"03",title:"Activity & Follow-up",
   subtitle:"Call logs, follow-up scheduler & field visit plans (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-act-slot",code:"CRM-ACT",name:"Activity & Follow-up",note:"Reserved · Future CRM Phase",active:false}
   ]
  },
  {
   id:"CRM_ENQ",num:"04",title:"Enquiry & Opportunity",
   subtitle:"Qualified opportunity pipeline & requirement capture (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-enq-slot",code:"CRM-ENQ",name:"Enquiry & Opportunity",note:"Reserved · Future CRM Phase",active:false}
   ]
  },
  {
   id:"CRM_QUOTE",num:"05",title:"Quotation & Negotiation",
   subtitle:"Customer proposals, rate quotes & approval cycles (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-qtn-slot",code:"CRM-QTN",name:"Quotation & Negotiation",note:"Reserved · Future CRM Phase",active:false}
   ]
  },
  {
   id:"CRM_ONBOARD",num:"06",title:"Customer Onboarding",
   subtitle:"KYC verification & conversion into Party Master (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-onb-slot",code:"CRM-ONB",name:"Customer Onboarding",note:"Reserved · Future CRM Phase",active:false}
   ]
  },
  {
   id:"CRM_REPORTS",num:"07",title:"CRM Reports",
   subtitle:"Source effectiveness, lead aging & conversion reports (reserved for upcoming phase).",
   reserved:true,
   items:[
    {key:"crm-rpt-slot",code:"CRM-RPT",name:"CRM Reports",note:"Reserved · Future CRM Phase",active:false}
   ]
  }
 ];

 const allCrmItems=crmGroups.flatMap(g=>g.items.map(it=>({...it,groupId:g.id,groupNum:g.num,groupTitle:g.title})));
 const totalActive=allCrmItems.filter(x=>x.active).length;
 let selectedGroupId="CRM_LEAD";
 let searchQuery="";

 host.innerHTML=`
  <section class="ef-window mst2-shell" id="efCrmNewHub" data-form-code="CRM-HUB" aria-label="CRM Workspace Directory">
   <header class="mst2-topbar">
    <div class="mst2-brand">
     <span class="mst2-brand-main">RAJA LOGISTICS ERP</span>
     <span class="mst2-brand-sep" aria-hidden="true">|</span>
     <span class="mst2-brand-sub">CRM WORKSPACE</span>
    </div>
    <div class="mst2-search-wrap">
     <input type="text" id="efCrmSearch" name="crm_folder_search" aria-label="Jump to any CRM form" class="mst2-search" autocomplete="off" placeholder="Jump to any CRM form (Ctrl+K), e.g. Lead Entry, Excel Upload, Red Flag...">
    </div>
    <button type="button" id="efCrmOpenLsmBtn" class="mst2-seg-btn" style="border:1px solid #486680;border-radius:2px;background:#0f2232;color:#bae6fd;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;" title="Open Lead Source Master (LSM-01)">LSM-01 Sources</button>
    <button type="button" id="efCrmOpenEtpBtn" class="mst2-seg-btn" style="border:1px solid #486680;border-radius:2px;background:#0f2232;color:#bae6fd;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;" title="Open Enquiry Type Master (ETP-01)">ETP-01 Enquiry Types</button>
    <button type="button" id="efCrmNewTcode" class="mst2-seg-btn" style="border:1px solid #38bdf8;border-radius:2px;background:#0284c7;color:#ffffff;padding:0 10px;height:28px;margin-left:6px;white-space:nowrap;cursor:pointer;font-weight:700;" title="Open T-Code Quick Jump (Ctrl+K)">T-Code</button>
   </header>

   <div class="mst2-body">
    <aside class="mst2-sidebar" aria-label="CRM workspace groups">
     <div class="mst2-side-head">
      <span>CRM GROUPS (${crmGroups.length})</span>
      <span>ACT / TOT</span>
     </div>
     <div class="mst2-side-list" id="efCrmSideList" role="listbox" aria-label="7 CRM workspace groups"></div>
    </aside>

    <main class="mst2-main" id="efCrmMainPane" aria-live="polite">
     <div class="mst2-group-header" id="efCrmGroupHeader"></div>
     <div class="mst2-notice" id="efCrmInfoBar" hidden role="status">
      <span id="efCrmInfoText"></span>
      <button type="button" class="mst2-notice-x" id="efCrmInfoX" aria-label="Dismiss notice">&times;</button>
     </div>
     <div id="efCrmContent"></div>
    </main>
   </div>

   <footer class="mst2-footer" aria-label="Keyboard shortcuts">
    <button type="button" class="mst2-sc-btn" data-crm-sc="search"><kbd>Ctrl+K</kbd> Quick Jump</button>
    <span class="mst2-sc-sep" aria-hidden="true">|</span>
    <button type="button" class="mst2-sc-btn" data-crm-sc="next-group"><kbd>Up/Down</kbd> Group</button>
    <span class="mst2-sc-sep" aria-hidden="true">|</span>
    <button type="button" class="mst2-sc-btn" data-crm-sc="open-first"><kbd>Enter</kbd> Open Form</button>
    <span class="mst2-footer-ctx">${escHtml(compName)} · ${escHtml(branchName)}${branchCode?" ("+escHtml(branchCode)+")":""}</span>
   </footer>
  </section>`;

 const sideList=host.querySelector("#efCrmSideList");
 const groupHeader=host.querySelector("#efCrmGroupHeader");
 const content=host.querySelector("#efCrmContent");
 const searchEl=host.querySelector("#efCrmSearch");
 const infoBar=host.querySelector("#efCrmInfoBar");
 const infoText=host.querySelector("#efCrmInfoText");
 host.querySelector("#efCrmInfoX").onclick=()=>{infoBar.hidden=true;};
 host.querySelector("#efCrmNewTcode").onclick=()=>window.erpTcodeRouter?.openPalette();
 host.querySelector("#efCrmOpenLsmBtn").onclick=()=>window.erpTcodeRouter?.open("LSM-01",{forceSameTab:true});
 host.querySelector("#efCrmOpenEtpBtn").onclick=()=>window.erpTcodeRouter?.open("ETP-01",{forceSameTab:true});

 function showNotice(msg){infoText.textContent=msg;infoBar.hidden=false;}

 function openCrmItem(item){
  if(!item)return;
  if(item.active&&item.tab){
   infoBar.hidden=true;
   window.erpTrackFormVisit?.(item.code,`${item.name} (${item.code})`);
   leadMaster({initialTab:item.tab,forceSameTab:true});
   return;
  }
  showNotice(`[${item.code}] ${item.name} (${item.groupNum} · ${item.groupTitle}) — Reserved for a future CRM phase. No form is created yet.`);
 }

 function renderSidebar(){
  const q=searchQuery.trim().toLowerCase();
  sideList.innerHTML=crmGroups.map(grp=>{
   const grpAct=grp.items.filter(x=>x.active).length;
   const isSelected=!q&&grp.id===selectedGroupId;
   const isFull=grp.items.length>0&&grpAct===grp.items.length;
   const hasMatches=q?grp.items.some(it=>(`${grp.num} ${grp.title} ${it.name} ${it.code} ${it.note}`).toLowerCase().includes(q)):true;
   return `
    <button type="button" role="option" aria-selected="${isSelected?"true":"false"}" class="mst2-side-item ${isSelected?"is-selected":""} ${q&&!hasMatches?"is-muted":""}" data-crm-grp="${grp.id}">
     <span class="mst2-side-num">${grp.num}</span>
     <span class="mst2-side-name">${escHtml(grp.title)}</span>
     <span class="mst2-side-count ${grpAct>0?"has-act":""} ${isFull?"is-full":""}">${grpAct}/${grp.items.length}</span>
    </button>`;
  }).join("");
  sideList.querySelectorAll("[data-crm-grp]").forEach(btn=>{
   btn.addEventListener("click",()=>{
    selectedGroupId=btn.dataset.crmGrp;
    if(searchQuery){searchQuery="";searchEl.value="";}
    infoBar.hidden=true;
    renderAll();
   });
  });
 }

 function renderMain(){
  const q=searchQuery.trim();
  const visible=q
   ? allCrmItems.filter(it=>(`${it.groupNum} ${it.groupTitle} ${it.name} ${it.code} ${it.note}`).toLowerCase().includes(q.toLowerCase()))
   : allCrmItems.filter(it=>it.groupId===selectedGroupId);
  const activeList=visible.filter(x=>x.active);
  const reservedList=visible.filter(x=>!x.active);

  if(q){
   groupHeader.innerHTML=`
    <div class="mst2-gh-left">
     <span class="mst2-gh-num">SEARCH</span>
     <div><h2>Results for &ldquo;${escHtml(q)}&rdquo;</h2><p>Instant spotlight filter across all ${crmGroups.length} CRM groups.</p></div>
    </div>
    <div class="mst2-gh-right"><strong>${activeList.length} Active / ${visible.length} Matched</strong><span>${escHtml(branchName)}</span></div>`;
  }else{
   const grp=crmGroups.find(g=>g.id===selectedGroupId)||crmGroups[0];
   const grpAct=grp.items.filter(x=>x.active).length;
   groupHeader.innerHTML=`
    <div class="mst2-gh-left">
     <span class="mst2-gh-num">${grp.num}</span>
     <div><h2>${escHtml(grp.title)}</h2><p>${escHtml(grp.subtitle)}</p></div>
    </div>
    <div class="mst2-gh-right"><strong>${grpAct} Active / ${grp.items.length} Total</strong><span>${escHtml(branchName)}</span></div>`;
  }

  let bodyHtml="";
  if(activeList.length){
   bodyHtml+=`
    <section class="mst2-section" aria-label="Active CRM forms">
     <div class="mst2-cat-head cat-core"><span>Active Forms</span><span class="mst2-cat-count">(${activeList.length})</span><span class="mst2-cat-hint">Click any card to open inside LDM-01</span></div>
     <div class="mst2-grid">
      ${activeList.map((it,i)=>`
       <button type="button" class="mst2-row is-active t-0 ${i===0?"is-enter-target":""}" data-crm-key="${it.key}" title="${escHtml(it.name+" — "+it.note)}">
        <span class="mst2-row-main">
         <span class="mst2-row-name"><span class="mst2-row-code">${escHtml(it.code)}</span>${escHtml(it.name)}${q?`<span class="mst2-row-grp"> · ${it.groupNum}</span>`:""}</span>
         <small class="mst2-row-meta">${escHtml(it.note)}</small>
        </span>
        <span class="mst2-row-action">Open [Enter]</span>
       </button>`).join("")}
     </div>
    </section>`;
  }
  if(reservedList.length){
   bodyHtml+=`
    <section class="mst2-section" aria-label="Reserved CRM groups">
     <div class="mst2-divider"><span>RESERVED FOR FUTURE PHASE (${reservedList.length})</span></div>
     <div class="mst2-grid">
      ${reservedList.map(it=>`
       <button type="button" class="mst2-row is-reserved" data-crm-key="${it.key}" title="${escHtml(it.name+" — Reserved")}">
        <span class="mst2-row-name">${escHtml(it.name)}${q?`<span class="mst2-row-grp"> · ${it.groupNum}</span>`:""}</span>
        <span class="mst2-row-res-code">RESERVED</span>
       </button>`).join("")}
     </div>
    </section>`;
  }
  if(!activeList.length&&!reservedList.length){
   bodyHtml=`<div class="mst2-empty">No CRM forms match &ldquo;${escHtml(q)}&rdquo;.</div>`;
  }
  content.innerHTML=bodyHtml;
  content.querySelectorAll("[data-crm-key]").forEach(btn=>{
   btn.addEventListener("click",()=>openCrmItem(allCrmItems.find(x=>x.key===btn.dataset.crmKey)));
  });
 }

 function renderAll(){renderSidebar();renderMain();}

 searchEl.addEventListener("input",()=>{searchQuery=searchEl.value;renderAll();});
 host.querySelectorAll("[data-crm-sc]").forEach(btn=>{
  btn.addEventListener("click",()=>{
   const sc=btn.dataset.crmSc;
   if(sc==="search")searchEl.focus();
   else if(sc==="next-group"){
    const idx=crmGroups.findIndex(g=>g.id===selectedGroupId);
    selectedGroupId=crmGroups[(idx+1)%crmGroups.length].id;
    searchQuery="";searchEl.value="";renderAll();
   }else if(sc==="open-first"){
    const first=content.querySelector(".mst2-row.is-active");
    if(first)first.click();
   }
  });
 });
 const hub=host.querySelector("#efCrmNewHub");
 hub.addEventListener("keydown",e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();searchEl.focus();return;}
  if(document.activeElement?.tagName==="INPUT"&&e.key!=="Escape"&&e.key!=="Enter")return;
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){
   e.preventDefault();
   const idx=crmGroups.findIndex(g=>g.id===selectedGroupId);
   const next=e.key==="ArrowDown"?(idx+1)%crmGroups.length:(idx-1+crmGroups.length)%crmGroups.length;
   selectedGroupId=crmGroups[next].id;searchQuery="";searchEl.value="";renderAll();
  }else if(e.key==="Enter"&&document.activeElement===searchEl){
   const first=content.querySelector(".mst2-row.is-active");
   if(first){e.preventDefault();first.click();}
  }
 });

 renderAll();
}

function home(code,opts={}){
 if (!window.erpRequireFinancialPeriod?.()) return;
 const map={
  DB:{title:"DASHBOARD",tcode:"DB",module:"DB",render:renderDashboardWorkspace},
  CRM:{title:"CRM WORKSPACE",tcode:"CRM",module:"CRM",render:renderNewCrmWorkspace},
  MST:{title:"MASTER DATA",tcode:"MST",module:"MST",render:renderCentralizedMasterWorkspace},
  OPS:{title:"OPERATION",tcode:"OPS",module:"OPS",render:renderOpsWorkspace},
  FIN:{title:"Finance",tcode:"FIN",module:"FIN",render:renderFinanceWorkspace},
  TAX:{title:"Tax & Regulatory",tcode:"TAX",module:"TAX",render:renderTaxRegulatoryWorkspace},
  RPT:{title:"REPORT (RPT-01)",tcode:"RPT-01",module:"RPT",render:renderReportWorkspace},
  HRA:{title:"HRA",tcode:"HRA",module:"HRA",render:renderHraWorkspace},
  BUD:{title:"BUDGET & PERFORMANCE (BUD-01)",tcode:"BUD-01",module:"BUD",render:host=>window.erpBudgetModule?.render(host)}
 };
 if(code==="LDM"){leadMaster(opts);return;}
 const cfg=map[code];
 if(!cfg)return;
 if(erpWindowManager.shouldAutoNewTab(code,opts)){
  window.erpLaunchInNewTab?.(cfg.tcode);
  return;
 }
 if(erpWindowManager.has(code)){
  erpWindowManager.focus(code);
  return;
 }
 const host=erpWindowManager.mount(code,{title:cfg.title,tcode:cfg.tcode,module:cfg.module,fresh:true,inSplit:Boolean(opts.inSplit)});
 if(host)cfg.render(host);
}

document.addEventListener("click",event=>{
 const card=event.target.closest?.(".erp-module-card[data-module-code]");
 if(card)home(card.dataset.moduleCode);
});

function reportWorkspace(opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("RPT",opts)){
  window.erpLaunchInNewTab?.("RPT-01");
  return;
 }
 if(erpWindowManager.has("RPT")&&!opts.forceReload){
  erpWindowManager.focus("RPT");
  return;
 }
 const host=erpWindowManager.mount("RPT",{title:"REPORT (RPT-01)",tcode:"RPT-01",module:"RPT",fresh:true,inSplit:Boolean(opts.inSplit)});
 if(host)renderReportWorkspace(host);
}

function branchMaster(opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("BRN-01",opts)){
  window.erpLaunchInNewTab?.("BRN-01");
  return;
 }
 if(erpWindowManager.has("BRN-01")&&!opts.forceReload&&!window.__erpBranchBeforeFY&&!window.__erpBranchFromFY){
  erpWindowManager.focus("BRN-01");
  return;
 }
 const ic=k=>window.erpIcons?.[k]||"";
 const returnToFYScreen=()=>{
  window.__erpBranchFromFY=false;
  window.__erpBranchBeforeFY=false;
  erpWindowManager.clearAll();
  const ws=$("erpModuleWorkspace"),detail=$("erpModuleScreen"),period=$("financialPeriodScreen");
  if(ws)ws.hidden=true;
  if(detail)detail.hidden=true;
  if(period)period.hidden=false;
  const cChip=$("fyActiveCompanyChip"),bChip=$("fyActiveBranchChip");
  if(cChip)cChip.textContent=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
  if(bChip)bChip.textContent=window.erpBranch?.activeName?.()||"HEAD OFFICE";
  document.documentElement.dataset.erpCurrentScreen="financial-period";
 };
 const host=erpWindowManager.mount("BRN-01",{
  title:"BRANCH MASTER",
  tcode:"BRN-01",
  module:"CMP",
  fresh:true,
  onClose:()=>{
   if(window.__erpBranchFromFY || !window.erpHasActiveFinancialPeriod?.()){
    returnToFYScreen();
   }else if(window.__erpBranchBeforeFY){
    window.__erpBranchBeforeFY=false;
    const erp=$("erpWorkspace");if(erp)erp.hidden=true;
    const gateway=$("erpGateway");if(gateway)gateway.hidden=true;
    const companyPanel=$("companyAccessPanel");if(companyPanel)companyPanel.hidden=false;
   }
  }
 });
 if(!host)return;
 host.innerHTML=`<section class="ef-window" id="efBranchMaster" data-resource-code="MST_BRANCH" data-form-code="BRN-01" data-screen-code="MST-BRANCH-001">
  <header class="ef-title">
   <span>BRANCH MASTER</span>
   <span class="ef-branch-stamp" id="efBranchActiveStamp">ACTIVE BRANCH</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efBranchTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
    <button type="button" id="efBackToMaster" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Back" data-tip="Close Branch Master">${ic("back")}</button>
   </div>
  </header>
  <div class="ef-company-context">
   <div><span>SELECTED COMPANY</span><strong id="efBranchCompanyName"></strong><small id="efBranchCompanyCode"></small></div>
   <button type="button" id="efChangeSelectedCompany" class="ef-change-company erp-icon-btn" aria-label="Change Company" data-tip="Switch active company">${ic("switchCo")}</button>
  </div>
  <nav class="ef-tabs ef-branch-main-tabs" role="tablist">
   <button type="button" class="active" data-branch-main-tab="register">BRANCH REGISTER</button>
   <button type="button" id="efBranchFormMainTab" data-branch-main-tab="form">CREATE / EDIT BRANCH</button>
  </nav>
  <div id="efBranchRegisterView" class="ef-branch-register-view">
   <div class="ef-toolbar">
    <button id="efBranchNew" class="erp-icon-btn is-pill is-save" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-action-code="MST-BRANCH-CREATE-001" data-tip="Create a new Branch location (BRN-01)">${ic("plus")}<span>NEW BRANCH</span></button>
    <button id="efBranchRefresh" class="erp-icon-btn" aria-label="Refresh Branch Register" data-tip="Reload Branch Register from server">${ic("refresh")}</button>
   </div>
   <div class="ef-register ef-register-full">
    <h3>BRANCH REGISTER</h3>
    <input id="efBranchSearch" type="search" placeholder="Search branch code, name or city">
    <div class="ef-table-wrap ef-branch-register-wrap">
     <table class="ef-table ef-branch-register" id="efBranchTable">
      <thead><tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all branches"></th><th>BRANCH CODE</th><th>BRANCH NAME</th><th>LOCATION</th><th>TYPE</th><th>ACTIONS</th></tr></thead>
      <tbody id="efBranchRows"></tbody>
     </table>
    </div>
   </div>
   <div data-status class="ef-status"></div>
  </div>
  <div id="efBranchFormView" class="ef-branch-form-view" hidden>
   <div class="ef-branch-form-toolbar">
    <div>
     <span>BRANCH MASTER</span>
     <strong id="efBranchFormModeTitle">CREATE BRANCH</strong>
     <small class="ef-code">BRANCH ID: <b id="efBranchCode">NEW BRANCH</b></small>
    </div>
    <div class="ef-form-toolbar-actions erp-act-dock">
     <div data-status class="ef-status ef-toolbar-status"></div>
     <button type="button" id="efBackToBranchRegister" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Back to Register" data-tip="Back to Branch Register list">${ic("list")}</button>
     <button type="button" id="efBranchCancel" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Cancel" data-tip="Cancel &amp; return to Branch Register">${ic("cancel")}</button>
     <button type="button" id="efBranchReset" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Reset" data-tip="Reset branch fields to last saved state">${ic("reset")}</button>
     <button type="submit" form="efBranchForm" id="efBranchSave" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-tip="Save branch details &amp; user assignments">${ic("save")}<span>SAVE</span></button>
    </div>
   </div>
   <form id="efBranchForm" data-resource-code="MST_BRANCH" data-form-code="MST_BRANCH" novalidate>
    <section class="company-form-progress ef-branch-progress" id="efBranchFormProgress" aria-label="Branch form completion">
     <div class="company-progress-header">
      <div class="company-progress-title-group">
       <span class="company-progress-eyebrow">BRANCH REGISTRATION</span>
       <strong class="company-progress-title">OVERALL FORM COMPLETION</strong>
      </div>
      <div class="company-progress-meter-group">
       <div class="company-progress-meta">
        <span class="company-progress-counts" id="efBranchOverallCounts">0 / 0 Filled</span>
        <span class="company-progress-percent" id="efBranchOverallPercent">0%</span>
       </div>
       <div class="company-progress-track" id="efBranchProgressTrack" role="progressbar" aria-label="Overall branch form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <span id="efBranchOverallFill"></span>
       </div>
      </div>
     </div>
    </section>
    <nav class="ef-tabs ef-branch-section-tabs" role="tablist">
     <button type="button" class="active" data-branch-tab="ident"><span>01 · BRANCH IDENTIFICATION</span><span class="ef-tab-verified-dot" data-brn-dot="ident" hidden>🔒</span></button>
     <button type="button" data-branch-tab="address"><span>02 · BRANCH ADDRESS</span><span class="ef-tab-verified-dot" data-brn-dot="address" hidden>🔒</span></button>
     <button type="button" id="efBranchAccessTabBtn" data-branch-tab="access"><span>03 · USER BRANCH ACCESS</span><span class="ef-tab-verified-dot" data-brn-dot="access" hidden>🔒</span></button>
    </nav>
    <section class="ef-page ef-section-card" data-branch-page="ident">
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">01</span><div class="ef-section-head-copy"><h3>BRANCH IDENTIFICATION</h3><p>Official branch name, billing identity, and contact information</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="ident">0 / 4 Filled</span>
     </div>
     <div class="ef-section-card-body">
      <div class="ef-grid">
       <label class="ef-field"><span>BRANCH NAME *</span><input id="efBranchName" data-field-code="MST_BRANCH_BRANCH_NAME" maxlength="120" placeholder="Enter branch name" required></label>
       <label class="ef-field"><span>BILLING DISPLAY NAME (OPTIONAL)</span><input id="efBranchBilling" data-field-code="MST_BRANCH_BILLING_NAME" maxlength="160" placeholder="Blank = company display name"></label>
       <label class="ef-field"><span>CONTACT NUMBER</span><input id="efBranchPhone" data-field-code="MST_BRANCH_CONTACT_NUMBER" maxlength="30" placeholder="Enter contact number"></label>
       <label class="ef-field"><span>EMAIL</span><input id="efBranchEmail" data-field-code="MST_BRANCH_EMAIL" type="email" maxlength="160" placeholder="branch@company.com"></label>
      </div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_ident"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_ident" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_ident" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="ident" hidden>← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="ident">NEXT →</button>
      </div>
     </div>
    </section>
    <section class="ef-page ef-section-card" data-branch-page="address" hidden>
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">02</span><div class="ef-section-head-copy"><h3>BRANCH ADDRESS</h3><p>Inherit registered company address or specify a separate branch location</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="address">1 / 1 Filled</span>
     </div>
     <div class="ef-section-card-body">
      <label class="ef-field ef-full ef-checkbox-card"><span><input type="checkbox" id="efBranchUseCompanyAddress" data-field-code="MST_BRANCH_USES_COMPANY_ADDRESS" checked> USE COMPANY REGISTERED ADDRESS</span><small class="ef-hint">Checked rahega toh Company Master ka registered address use hoga. Uncheck karke branch ka alag address bhar sakte ho.</small></label>
      <div class="ef-grid ef-grid-branch-addr" id="efBranchAddressFields" hidden>
       <label class="ef-field ef-full"><span>ADDRESS LINE 1 *</span><input id="efBranchAddress1" data-field-code="MST_BRANCH_ADDRESS_LINE1" maxlength="250" placeholder="Building / House / Office"></label>
       <label class="ef-field ef-full"><span>ADDRESS LINE 2</span><input id="efBranchAddress2" data-field-code="MST_BRANCH_ADDRESS_LINE2" maxlength="250" placeholder="Street / Area / Locality"></label>
       <label class="ef-field"><span>PIN CODE (AUTO-FETCH)</span><input id="efBranchPin" data-field-code="MST_BRANCH_PINCODE" maxlength="6" placeholder="6-digit PIN code"><small id="efBranchPinStatus" class="ef-pin-hint"></small></label>
       <label class="ef-field"><span>CITY *</span><input id="efBranchCity" data-field-code="MST_BRANCH_CITY" maxlength="100" placeholder="Enter city"></label>
       <label class="ef-field"><span>STATE *</span><input id="efBranchState" data-field-code="MST_BRANCH_STATE" maxlength="100" placeholder="Enter state"></label>
       <label class="ef-field"><span>COUNTRY</span><input id="efBranchCountry" data-field-code="MST_BRANCH_COUNTRY" value="India" maxlength="100" placeholder="Enter country"></label>
      </div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_address"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_address" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_address" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="address">← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="address">NEXT →</button>
      </div>
     </div>
    </section>
    <section class="ef-page ef-section-card" id="efBranchAssignmentSection" data-branch-page="access" hidden>
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">03</span><div class="ef-section-head-copy"><h3>USER BRANCH ACCESS</h3><p>Assign authorized ERP users permitted to operate from this branch</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="access">0 Assigned</span>
     </div>
     <div class="ef-section-card-body">
      <p class="ef-hint">Selected users will be allowed to work from this branch. Branch access can be changed later through security administration.</p>
      <div id="efBranchUsers" class="ef-branch-users"></div>
      <div class="ef-toolbar ef-access-save-bar"><button type="button" id="efBranchAssignSave" class="erp-btn erp-btn-secondary" data-security-resource="MST_BRANCH" data-security-action="ASSIGN">SAVE ACCESS FOR SELECTED BRANCH</button></div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_access"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_access" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_access" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="access">← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="access" hidden>NEXT →</button>
      </div>
     </div>
    </section>
   </form>
  </div>
 </section>`;

 const root=$("efBranchMaster"),userBox=$("efBranchUsers"),branchStamp=$("efBranchActiveStamp");
 const registerView=$("efBranchRegisterView"),formView=$("efBranchFormView");
 const modeTitle=$("efBranchFormModeTitle"),formMainTab=$("efBranchFormMainTab");
 const tabOrder=["ident","address","access"];
 let activeSectionTab="ident",formOpenMode="new",editingBranchSnapshot=null;
 let selectedBranchId=null,editingBranchId=null,selectedIsDefault=false,userAccess=[],allBranches=[];
 let branchTabLocks={ident:{verified:false,verifiedBy:"",verifiedAt:""},address:{verified:false,verifiedBy:"",verifiedAt:""},access:{verified:false,verifiedBy:"",verifiedAt:""}};
 const canCreate=()=>!!window.erpSecurity?.can("MST_BRANCH","CREATE");
 const canEdit=()=>!!window.erpSecurity?.can("MST_BRANCH","EDIT");
 const canAssign=()=>!!window.erpSecurity?.can("MST_BRANCH","ASSIGN");
 const canDelete=()=>!window.erpSecurity||!!window.erpSecurity.can("MST_BRANCH","DELETE");
 const branchBulk=window.erpBulkSelect?.create({
  unit:"branch",
  title:"Delete Selected Branches",
  note:"Default Head Office branch is protected and will be automatically skipped. Other selected branches will be deactivated.",
  onDelete:async ids=>{
   try{
    const res=await api("/api/branches/bulk-delete",{ids},"POST");
    const del=res?.deletedCount??res?.deleted_count??0;
    const skp=Array.isArray(res?.skipped)?res.skipped.length:0;
    const msg=skp?`Deactivated ${del} branch(es). Skipped ${skp} protected branch(es).`:(res?.message||`Deactivated ${del} branch(es).`);
    status(root,msg,del>0?"success":"warning");
    await load(true);
    return del>0;
   }catch(err){status(root,err.message||"Bulk delete failed.","error");return false;}
  }
 });
 function visibleTabs(){return canAssign()?tabOrder:["ident","address"];}

 function branchLockStorageKey(bId){return `raja_brn_tab_locks_${cid()}_${bId||"new"}`;}
 function loadBranchLocks(bId){
  const fresh={ident:{verified:false,verifiedBy:"",verifiedAt:""},address:{verified:false,verifiedBy:"",verifiedAt:""},access:{verified:false,verifiedBy:"",verifiedAt:""}};
  if(!bId)return fresh;
  try{
   const raw=localStorage.getItem(branchLockStorageKey(bId));
   if(raw){
    const parsed=JSON.parse(raw);
    tabOrder.forEach(t=>{if(parsed[t])fresh[t]={...fresh[t],...parsed[t]};});
   }
  }catch{}
  return fresh;
 }
 function saveBranchLocks(){
  if(!editingBranchId)return;
  try{localStorage.setItem(branchLockStorageKey(editingBranchId),JSON.stringify(branchTabLocks));}catch{}
 }

 function applyBranchTabLock(tabKey){
  const page=root.querySelector(`[data-branch-page="${tabKey}"]`);
  if(!page)return;
  const info=branchTabLocks[tabKey]||{verified:false};
  const locked=Boolean(info.verified);
  const readOnly=formOpenMode==="view";
  const body=page.querySelector(".ef-section-card-body");
  if(body){
   body.querySelectorAll("input, select, textarea, button").forEach(ctrl=>{
    const isDefaultLockedName=selectedIsDefault&&ctrl.id==="efBranchName";
    ctrl.disabled=readOnly||locked||isDefaultLockedName;
   });
  }
  page.classList.toggle("is-tab-locked",locked);
  const cb=$("efBranchVerify_"+tabKey);
  if(cb){
   cb.checked=locked;
   cb.disabled=readOnly||locked;
  }
  const badge=$("efBranchLockBadge_"+tabKey);
  if(badge){
   badge.hidden=!locked;
   if(locked){
    const when=fmtShortTime(info.verifiedAt);
    badge.textContent=`🔒 LOCKED · Verified by ${info.verifiedBy||"ERP-USER"}${when?" · "+when:""}`;
   }else badge.textContent="";
  }
  const unlockBtn=$("efBranchUnlock_"+tabKey);
  if(unlockBtn)unlockBtn.hidden=readOnly||!locked;
  const dot=root.querySelector(`[data-brn-dot="${tabKey}"]`);
  if(dot)dot.hidden=!locked;
 }

 tabOrder.forEach((tabKey,idx)=>{
  const cb=$("efBranchVerify_"+tabKey);
  if(cb){
   cb.addEventListener("change",()=>{
    if(cb.checked){
     branchTabLocks[tabKey]={verified:true,verifiedBy:getUserStamp().label,verifiedAt:new Date().toISOString()};
     saveBranchLocks();
     applyBranchTabLock(tabKey);
     refreshBranchProgress();
     status(root,`TAB ${idx+1} VERIFIED & LOCKED BY ${branchTabLocks[tabKey].verifiedBy}`,"success");
    }
   });
  }
  const unlockBtn=$("efBranchUnlock_"+tabKey);
  if(unlockBtn){
   unlockBtn.addEventListener("click",()=>{
    if(formOpenMode==="view")return;
    branchTabLocks[tabKey]={verified:false,verifiedBy:"",verifiedAt:""};
    saveBranchLocks();
    applyBranchTabLock(tabKey);
    syncAddressMode();
    refreshBranchProgress();
    status(root,`TAB ${idx+1} UNLOCKED FOR EDITING`);
   });
  }
  root.querySelector(`[data-brn-prev="${tabKey}"]`)?.addEventListener("click",()=>{
   const allowed=visibleTabs();const i=allowed.indexOf(tabKey);if(i>0)setSectionTab(allowed[i-1]);
  });
  root.querySelector(`[data-brn-next="${tabKey}"]`)?.addEventListener("click",()=>{
   const allowed=visibleTabs();const i=allowed.indexOf(tabKey);if(i>=0&&i<allowed.length-1)setSectionTab(allowed[i+1]);
  });
 });

 function refreshBranchProgress(){
  const identFields=["efBranchName","efBranchBilling","efBranchPhone","efBranchEmail"].map(id=>$(id)).filter(Boolean);
  const identFilled=identFields.filter(f=>String(f.value||"").trim()!=="").length;
  const identCountEl=root.querySelector('[data-branch-section-count="ident"]');
  if(identCountEl){
   identCountEl.textContent=`${identFilled} / ${identFields.length} Filled`;
   identCountEl.classList.toggle("is-complete",identFields.length>0&&identFilled===identFields.length);
  }
  const useComp=$("efBranchUseCompanyAddress")?.checked;
  let addrFilled=1,addrTotal=1;
  if(!useComp){
   const addrFields=["efBranchAddress1","efBranchAddress2","efBranchPin","efBranchCity","efBranchState","efBranchCountry"].map(id=>$(id)).filter(Boolean);
   addrTotal=addrFields.length;
   addrFilled=addrFields.filter(f=>String(f.value||"").trim()!=="").length;
  }
  const addrCountEl=root.querySelector('[data-branch-section-count="address"]');
  if(addrCountEl){
   addrCountEl.textContent=useComp?"1 / 1 Inherited":`${addrFilled} / ${addrTotal} Filled`;
   addrCountEl.classList.toggle("is-complete",addrTotal>0&&addrFilled===addrTotal);
  }
  const userInputs=[...userBox.querySelectorAll("input[type=checkbox]")];
  const checkedUsers=userInputs.filter(i=>i.checked).length;
  const accessCountEl=root.querySelector('[data-branch-section-count="access"]');
  if(accessCountEl){
   accessCountEl.textContent=userInputs.length?`${checkedUsers} / ${userInputs.length} Assigned`:"0 Users";
   accessCountEl.classList.toggle("is-complete",userInputs.length>0&&checkedUsers>0);
  }
  const hasAccessPart=canAssign()&&userInputs.length>0;
  const total=identFields.length+addrTotal+(hasAccessPart?1:0);
  const filled=identFilled+addrFilled+(hasAccessPart?(checkedUsers>0?1:0):0);
  const pct=total?Math.round((filled/total)*100):0;
  const fill=$("efBranchOverallFill"),pctEl=$("efBranchOverallPercent"),cntEl=$("efBranchOverallCounts"),track=$("efBranchProgressTrack"),card=$("efBranchFormProgress");
  if(fill)fill.style.width=pct+"%";
  if(pctEl)pctEl.textContent=pct+"%";
  if(cntEl)cntEl.textContent=`${filled} / ${total} Filled · ${total-filled} Remaining`;
  if(track)track.setAttribute("aria-valuenow",String(pct));
  if(card)card.classList.toggle("is-complete",total>0&&filled===total);
 }

 function setMainTab(tab){
  const isReg=tab==="register";
  registerView.hidden=!isReg;formView.hidden=isReg;
  const ctx=root.querySelector(".ef-company-context");
  const mainTabs=root.querySelector(".ef-branch-main-tabs");
  if(ctx)ctx.hidden=!isReg;
  if(mainTabs)mainTabs.hidden=!isReg;
  root.querySelectorAll("[data-branch-main-tab]").forEach(btn=>btn.classList.toggle("active",btn.dataset.branchMainTab===tab));
  host.scrollTo?.(0,0);
 }
 function setSectionTab(name){
  const allowed=visibleTabs();
  const target=allowed.includes(name)?name:allowed[0];
  activeSectionTab=target;
  root.querySelectorAll("[data-branch-page]").forEach(sec=>{sec.hidden=sec.dataset.branchPage!==target;});
  root.querySelectorAll("[data-branch-tab]").forEach(btn=>{btn.classList.toggle("active",btn.dataset.branchTab===target);});
  const idx=allowed.indexOf(target);
  const prev=root.querySelector(`[data-brn-prev="${target}"]`);
  const next=root.querySelector(`[data-brn-next="${target}"]`);
  if(prev)prev.hidden=idx<=0;
  if(next)next.hidden=idx<0||idx>=allowed.length-1;
 }
 const showRegister=()=>{
  setMainTab("register");
  if(formMainTab)formMainTab.textContent="CREATE / EDIT BRANCH";
 };
 const showForm=(title,section="ident")=>{
  setMainTab("form");
  if(modeTitle&&title)modeTitle.textContent=title;
  if(formMainTab&&title)formMainTab.textContent=title;
  setSectionTab(section);
  refreshBranchProgress();
 };
 root.querySelectorAll("[data-branch-tab]").forEach(btn=>btn.addEventListener("click",()=>setSectionTab(btn.dataset.branchTab)));
 root.querySelectorAll("[data-branch-main-tab]").forEach(btn=>btn.addEventListener("click",()=>{
  if(btn.dataset.branchMainTab==="register"){editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();}
  else if(formView.hidden){reset();}
  else{setMainTab("form");}
 }));
 $("efBackToBranchRegister").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 $("efBranchCancel").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 root.dataset.screenCode=window.__erpBranchBeforeFY?"MST-BRANCH-SELECT-001":"MST-BRANCH-001";
 const showBranch=()=>{if(branchStamp&&root.isConnected)branchStamp.textContent="ACTIVE BRANCH: "+(window.erpBranch?.activeName()||"NOT SELECTED")+" · "+(document.documentElement.dataset.activeBranchCode||"");};
 showBranch();document.addEventListener("erp:branchchange",showBranch);
 const companyName=$("efBranchCompanyName"),companyCode=$("efBranchCompanyCode");
 if(companyName)companyName.textContent=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
 if(companyCode)companyCode.textContent="COMPANY CODE: RJ-CMP-"+String(cid()).padStart(4,"0");
 $("efChangeSelectedCompany").onclick=()=>{const change=$("changeCompanyBtn");if(change)change.click();};

 // Live PIN Auto-Fetch for Branch Address
 const pinInput=$("efBranchPin"),pinStatus=$("efBranchPinStatus");
 let branchPinReq=0;
 if(pinInput){
  pinInput.addEventListener("input",async()=>{
   const pin=pinInput.value.replace(/\D/g,"").slice(0,6);
   pinInput.value=pin;
   branchPinReq++;
   const req=branchPinReq;
   if(pin.length!==6){if(pinStatus)pinStatus.textContent="";return;}
   if(pinStatus)pinStatus.textContent="Checking PIN Code...";
   try{
    const res=window.erpLookupPincode?await window.erpLookupPincode(pin):{ok:false};
    if(req!==branchPinReq)return;
    if(res.ok){
     if(res.city)$("efBranchCity").value=res.city;
     if(res.state)$("efBranchState").value=res.state;
     if(res.country)$("efBranchCountry").value=res.country;
     if(pinStatus)pinStatus.textContent=res.city?`Found: ${res.city}, ${res.state}`:`State detected: ${res.state} (Enter City)`;
     refreshBranchProgress();
    }else if(pinStatus){
     pinStatus.textContent="PIN not found — enter City & State manually";
    }
   }catch{
    if(req===branchPinReq&&pinStatus)pinStatus.textContent="Lookup failed — enter manually";
   }
  });
 }

 function renderBranches(){
  const query=$("efBranchSearch").value.trim().toLowerCase();const rows=allBranches.filter(b=>[b.branch_code,b.branch_name,b.billing_name,b.city,b.state].some(v=>String(v||"").toLowerCase().includes(query)));const body=$("efBranchRows"),tbl=$("efBranchTable"),wrap=tbl?.closest(".ef-table-wrap");body.replaceChildren();
  const allowBulk=canDelete()&&!!branchBulk;
  const allChk=tbl?.querySelector("thead th.bs-check-col");if(allChk)allChk.hidden=!allowBulk;
  if(!rows.length){const tr=el("tr");const td=el("td","","NO BRANCH RECORDS FOUND");td.colSpan=allowBulk?6:5;tr.append(td);body.append(tr);branchBulk?.bindTable(tbl,{anchorEl:wrap,validIds:[]});return;}
  rows.forEach(b=>{const tr=el("tr","ef-branch-row");if(allowBulk){const cTd=el("td","bs-check-col"),cb=el("input","bs-check bs-check-row");cb.type="checkbox";cb.dataset.bsId=String(b.branch_id);cb.setAttribute("aria-label",`Select branch ${b.branch_code||b.branch_name||b.branch_id}`);cTd.append(cb);tr.append(cTd);}tr.append(el("td","",b.branch_code||""),el("td","",b.branch_name||""),el("td","",[b.city,b.state].filter(Boolean).join(", ")||"Company address"),el("td","",b.is_default?"HEAD OFFICE":"BRANCH"));const td=el("td","ef-branch-actions");const view=el("button","erp-mini-icon-btn");view.type="button";view.dataset.securityResource="MST_BRANCH";view.dataset.securityAction="VIEW";view.dataset.actionCode="MST-BRANCH-VIEW-003";view.disabled=!window.erpSecurity?.can("MST_BRANCH","VIEW");window.erpSetBtn?.(view,"eye","","View branch details");view.onclick=()=>openBranch(b,"view");const edit=el("button","erp-mini-icon-btn");edit.type="button";edit.dataset.securityResource="MST_BRANCH";edit.dataset.securityAction="EDIT";edit.dataset.actionCode="MST-BRANCH-EDIT-002";edit.disabled=!canEdit();window.erpSetBtn?.(edit,"edit","","Edit branch details");edit.onclick=()=>openBranch(b,"edit");const select=el("button","erp-mini-icon-btn");select.type="button";select.dataset.actionCode="MST-BRANCH-SELECT-004";window.erpSetBtn?.(select,"select","","Set as active working branch");select.onclick=()=>selectBranch(b,select);const access=el("button","erp-mini-icon-btn");access.type="button";access.dataset.securityResource="MST_BRANCH";access.dataset.securityAction="ASSIGN";access.hidden=!canAssign();window.erpSetBtn?.(access,"key","","Manage branch user access");access.onclick=()=>openBranch(b,canEdit()?"edit":"view","access");td.append(view,edit,select,access);tr.append(td);tr.addEventListener("click",ev=>{if(ev.target.closest("button,input,.bs-check-col"))return;if(!window.erpSecurity?.can("MST_BRANCH","VIEW")&&!canEdit())return;openBranch(b,canEdit()?"edit":"view");});body.append(tr);});
  if(allowBulk)branchBulk.bindTable(tbl,{anchorEl:wrap,validIds:rows.map(b=>b.branch_id)});
 }
 function syncAddressMode(){const use=$("efBranchUseCompanyAddress").checked;$("efBranchAddressFields").hidden=use;["efBranchAddress1","efBranchCity","efBranchState"].forEach(id=>$(id).required=!use);refreshBranchProgress();}
 $("efBranchUseCompanyAddress").addEventListener("change",syncAddressMode);
 $("efBranchForm").addEventListener("input",refreshBranchProgress);
 $("efBranchForm").addEventListener("change",refreshBranchProgress);
 function setFormMode(mode,branch){
  formOpenMode=mode;
  const readOnly=mode==="view";
  $("efBranchSave").hidden=readOnly||!(mode==="new"?canCreate():canEdit());
  $("efBranchSave").dataset.securityAction=mode==="new"?"CREATE":"EDIT";$("efBranchSave").dataset.actionCode=mode==="new"?"MST-BRANCH-CREATE-001":"MST-BRANCH-EDIT-002";
  window.erpSetBtn?.($("efBranchSave"),"save",mode==="new"?"SAVE":"UPDATE",mode==="new"?"Save new branch":"Save branch changes");
  $("efBranchReset").hidden=readOnly;
  window.erpSetBtn?.($("efBranchCancel"),readOnly?"back":"cancel","",readOnly?"Back to Branch Register":"Cancel & return to Branch Register");
  $("efBranchAssignSave").hidden=readOnly||!canAssign()||!userBox.querySelector("input");
  $("efBranchAccessTabBtn").hidden=!canAssign();
  if(!canAssign()&&activeSectionTab==="access")setSectionTab("ident");
  if(branch&&branch.is_default)$("efBranchName").title="Head Office name is fixed. Update its legal identity in Company Master.";
  else $("efBranchName").title="";
  tabOrder.forEach(applyBranchTabLock);
 }
 function applyBranchValues(b){
  $("efBranchName").value=b.branch_name||"";$("efBranchBilling").value=b.uses_company_billing_name?"":(b.billing_name||"");
  $("efBranchPhone").value=b.uses_company_contact?"":(b.contact_number||"");$("efBranchEmail").value=b.uses_company_contact?"":(b.email||"");
  $("efBranchUseCompanyAddress").checked=!!b.uses_company_address;
  $("efBranchAddress1").value=b.uses_company_address?"":(b.address_line1||"");$("efBranchAddress2").value=b.uses_company_address?"":(b.address_line2||"");
  $("efBranchPin").value=b.uses_company_address?"":(b.pincode||"");$("efBranchCity").value=b.uses_company_address?"":(b.city||"");
  $("efBranchState").value=b.uses_company_address?"":(b.state||"");$("efBranchCountry").value=b.uses_company_address?"India":(b.country||"India");
  if(pinStatus)pinStatus.textContent="";
 }
 function reset(){
  showForm("CREATE BRANCH","ident");editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;selectedBranchId=null;
  branchTabLocks=loadBranchLocks(null);
  root.querySelectorAll("#efBranchForm input").forEach(x=>{x.disabled=false;if(x.type==="checkbox")x.checked=x.id==="efBranchUseCompanyAddress";else if(x.id!=="efBranchCountry")x.value="";});
  $("efBranchCountry").value="India";$("efBranchCode").textContent="AUTO ON SAVE · STD: BR-0001";
  if(pinStatus)pinStatus.textContent="";
  syncAddressMode();setFormMode("new");
  $("efBranchSave").hidden=!canCreate();refreshBranchProgress();status(root,"NEW BRANCH ENTRY");
 }
 async function load(preserveStatus=false){
  try{
   const data=await api("/api/branches");allBranches=data.branches||[];
   const users=data.assignableUsers||[];userAccess=data.userAccess||[];
   renderBranches();showRegister();
   userBox.replaceChildren();
   users.forEach(u=>{const label=el("label","ef-branch-user"),input=el("input");input.type="checkbox";input.value=u.user_id;label.append(input,el("span","",u.full_name+" ("+u.username+")"));userBox.append(label);});
   if(!users.length)userBox.append(el("p","ef-hint","NO ACTIVE COMPANY USERS AVAILABLE FOR BRANCH ASSIGNMENT."));
   $("efBranchAssignSave").hidden=!canAssign()||!users.length;
   const active=allBranches.find(b=>String(b.branch_id)===String(window.erpBranch?.activeId()))||allBranches.find(b=>b.is_default)||allBranches[0];
   if(active)selectBranchForAccess(active);
   refreshBranchProgress();
   if(!preserveStatus)status(root,"BRANCH REGISTER LOADED","success");
  }catch(error){status(root,error.message,"error");throw error;}
 }
 async function selectBranch(branch,button){
  try{button.disabled=true;await api("/api/branch/select",{branchId:Number(branch.branch_id)});if(window.erpBranch)await window.erpBranch.refresh();
   if(window.__erpBranchBeforeFY||window.__erpBranchFromFY||!window.erpHasActiveFinancialPeriod?.()){returnToFYScreen();}
   else{erpWindowManager.close("BRN-01");if(!erpWindowManager.openCount())home("DB");}
  }catch(error){status(root,error.message,"error");button.disabled=false;}
 }
 function selectBranchForAccess(branch){
  selectedBranchId=String(branch.branch_id);
  $("efBranchCode").textContent=(branch.branch_code||"")+" · "+branch.branch_name;
  const assigned=new Set(userAccess.filter(x=>String(x.branch_id)===selectedBranchId).map(x=>String(x.user_id)));
  userBox.querySelectorAll("input[type=checkbox]").forEach(input=>input.checked=assigned.has(String(input.value)));
  refreshBranchProgress();
 }
 async function openBranch(branch,mode,section="ident"){
  showForm(mode==="view"?"VIEW BRANCH":"EDIT BRANCH",section);
  try{
   const data=await api("/api/branches/"+branch.branch_id),b=data.branch;
   editingBranchId=String(b.branch_id);selectedBranchId=editingBranchId;selectedIsDefault=!!b.is_default;editingBranchSnapshot=b;
   branchTabLocks=loadBranchLocks(editingBranchId);
   $("efBranchCode").textContent=(b.branch_code||"")+" · "+b.branch_name;
   applyBranchValues(b);
   syncAddressMode();selectBranchForAccess(b);setFormMode(mode,b);setSectionTab(section);refreshBranchProgress();
   status(root,mode==="view"?"BRANCH DETAILS LOADED":"EDITING BRANCH","success");
  }catch(error){status(root,error.message,"error");}
 }
 $("efBranchSearch").oninput=renderBranches;
 $("efBranchEmail").addEventListener("blur",()=>{$("efBranchEmail").value=$("efBranchEmail").value.trim().toLowerCase();});
 $("efBranchAssignSave").onclick=async()=>{
  if(!selectedBranchId){status(root,"SELECT A BRANCH FIRST","error");return;}
  const btn=$("efBranchAssignSave");btn.disabled=true;
  try{const userIds=[...userBox.querySelectorAll("input:checked")].map(x=>x.value);await api("/api/branches/assign",{branchId:Number(selectedBranchId),userIds});status(root,"BRANCH USER ACCESS UPDATED","success");await load(true);showRegister();}
  catch(error){status(root,error.message,"error");}finally{btn.disabled=false;}
 };
 $("efBranchForm").onsubmit=async event=>{
  event.preventDefault();
  if(formOpenMode==="view")return;
  const branchName=$("efBranchName").value.trim();
  const branchEmail=$("efBranchEmail").value.trim();
  if(!branchName){setSectionTab("ident");$("efBranchName").focus();status(root,"BRANCH NAME IS REQUIRED","error");return;}
  if(branchEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(branchEmail)){setSectionTab("ident");$("efBranchEmail").focus();status(root,"ENTER A VALID EMAIL ADDRESS","error");return;}
  const useCompAddr=$("efBranchUseCompanyAddress").checked;
  if(!useCompAddr){
   if(!$("efBranchAddress1").value.trim()){setSectionTab("address");$("efBranchAddress1").focus();status(root,"ADDRESS LINE 1 IS REQUIRED","error");return;}
   if(!$("efBranchCity").value.trim()){setSectionTab("address");$("efBranchCity").focus();status(root,"CITY IS REQUIRED","error");return;}
   if(!$("efBranchState").value.trim()){setSectionTab("address");$("efBranchState").focus();status(root,"STATE IS REQUIRED","error");return;}
  }
  const btn=$("efBranchSave");btn.disabled=true;
  const payload={branchId:editingBranchId?Number(editingBranchId):undefined,branchName,billingName:$("efBranchBilling").value.trim(),useCompanyAddress:useCompAddr,contactNumber:$("efBranchPhone").value.trim(),email:branchEmail,addressLine1:$("efBranchAddress1").value.trim(),addressLine2:$("efBranchAddress2").value.trim(),pincode:$("efBranchPin").value.trim(),city:$("efBranchCity").value.trim(),state:$("efBranchState").value.trim(),country:$("efBranchCountry").value.trim(),userIds:[...userBox.querySelectorAll("input:checked")].map(x=>x.value)};
  try{
   const wasEditing=!!editingBranchId;
   const saved=await api(wasEditing?"/api/branches/update":"/api/branches/create",payload);
   selectedBranchId=String(saved.branch.branch_id);$("efBranchCode").textContent=saved.branch.branch_code+" · "+saved.branch.branch_name;
   if(!wasEditing){editingBranchId=selectedBranchId;saveBranchLocks();await api("/api/branch/select",{branchId:saved.branch.branch_id});if(window.erpBranch)await window.erpBranch.refresh();}
   else{saveBranchLocks();}
   editingBranchId=null;editingBranchSnapshot=null;
   status(root,wasEditing?"BRANCH UPDATED SUCCESSFULLY":"BRANCH CREATED SUCCESSFULLY","success");
   await load(true);showRegister();
  }catch(error){status(root,error.message,"error");}
  finally{btn.disabled=false;}
 };
 $("efBranchNew").onclick=reset;
 $("efBranchReset").onclick=()=>{
  if(formOpenMode==="edit"&&editingBranchSnapshot){
   branchTabLocks=loadBranchLocks(editingBranchSnapshot.branch_id);
   applyBranchValues(editingBranchSnapshot);syncAddressMode();selectBranchForAccess(editingBranchSnapshot);tabOrder.forEach(applyBranchTabLock);refreshBranchProgress();status(root,"RESTORED SAVED BRANCH DETAILS");
  }else{reset();}
 };
 $("efBranchRefresh").onclick=()=>window.runWithButtonRefresh($("efBranchRefresh"),()=>load());
 $("efBranchTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("efBackToMaster").onclick=()=>{erpWindowManager.close("BRN-01");};
 load();
}

function leadMaster(opts={}){
 if(erpWindowManager.shouldAutoNewTab("LDM-01",opts)){
  window.erpLaunchInNewTab?.("LDM-01");
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has("LDM-01")){
  erpWindowManager.focus("LDM-01");
  if(opts.initialTab&&typeof window.erpLdmLeads?.switchTab==="function"){
   window.erpLdmLeads.switchTab(opts.initialTab);
  }
  return;
 }
 if(typeof window.erpLeadModule==="function") return window.erpLeadModule({api,cid,home,...opts});
}

function leadSourceMaster(opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("LSM-01",opts)){
  window.erpLaunchInNewTab?.("LSM-01");
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has("LSM-01")){
  erpWindowManager.focus("LSM-01");
  return;
 }
 const adaptStatus=(msg,isErr)=>{
  const paneBody=erpWindowManager.getBody("LSM-01");
  if(paneBody)status(paneBody,msg,isErr?"error":"success");
 };
 if(typeof window.erpLeadSourceMaster==="function")return window.erpLeadSourceMaster({api,cid,home,status:adaptStatus,...opts});
}

/* ========================================================
   MASTER -> CUSTOMER MASTER (CST-01, CENTRALIZED, CLEAN TAB 04 TABLE)
   ======================================================== */

function partyMaster(opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("PRT-01",opts)){window.erpLaunchInNewTab?.("PRT-01");return;}
 if(!opts.forceReload&&erpWindowManager.has("PRT-01")){erpWindowManager.focus("PRT-01");return;}
 const host=erpWindowManager.mount("PRT-01",{title:"MASTER · PARTY MASTER",tcode:"PRT-01",module:"MST",fresh:true,onClose:opts.onClose});
 if(!host)return;
 host.innerHTML='<section class="ef-window ef-saas-module" id="efPartyMaster" data-form-code="PRT-01"><header class="ef-title"><span>MASTER · PARTY MASTER (PRT-01)</span><span class="erp-form-id-badge">COMPANY-WIDE PARTY REGISTER</span><div class="ef-header-actions"><button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="partyTcodeJump">T-CODE</button><button type="button" class="ef-back-to-fy erp-icon-btn is-dark" id="partyCloseBtn">×</button></div></header><div class="ef-company-context ldm-context-bar"><div class="ldm-company-meta"><span>MASTER &gt; PARTY MASTER GROUP</span><strong>'+ (document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY") +'</strong><small>ONE BUSINESS PARTY · MULTIPLE BUSINESS ROLES</small></div><div class="ldm-top-cta-wrap"><button type="button" id="partyRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button><button type="button" id="partyNewBtn" class="ldm-new-lead-btn">+ NEW PARTY</button></div></div><div id="partyStatus" class="ldm-status-wrap" aria-live="polite"></div><div id="partyRegisterView" class="ef-saas-register-view"><div class="ef-register-card"><div class="ef-register-card-head"><div><h3>PARTY REGISTER</h3><p>Reusable Customer, Supplier, Transporter, Consignor and Consignee identity register.</p></div><span class="ef-section-pill" id="partyCount">0 Parties</span></div><div class="ef-table-wrap"><table class="ef-table ef-saas-table" id="partyTable"><thead><tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all parties"></th><th>Party Code</th><th>Legal / Trade Name</th><th>Business Roles</th><th>Industry</th><th>Phone</th><th>Status</th><th>Action</th></tr></thead><tbody id="partyRows"></tbody></table></div></div></div><div id="partyFormView" class="ef-saas-form-view" hidden><div class="ef-branch-form-toolbar"><div><span>PRT-01 · PARTY MASTER</span><strong id="partyFormTitle">ADD NEW PARTY</strong><small class="ef-code">PARTY CODE: <b id="partyCode">AUTO ON SAVE</b></small></div><div class="ef-form-toolbar-actions"><button type="button" id="partyBackBtn" class="ldm-btn-toolbar-back">Back to Register</button><button type="submit" form="partyMainForm" class="ldm-btn-toolbar-save">Save Party</button></div></div><form id="partyMainForm" class="ldm-card-body" novalidate><nav class="ef-tabs ef-branch-section-tabs" role="tablist"><button type="button" class="active" data-party-tab="identity">01 · IDENTITY & ROLES</button><button type="button" data-party-tab="contact">02 · CONTACT & ADDRESS</button><button type="button" data-party-tab="statutory">03 · TAX REGISTRATION</button><button type="button" data-party-tab="commercial">04 · ACCOUNTING & SUPPLIER</button></nav><section class="ef-register-card ldm-section-card" data-party-page="identity"><div class="ldm-grid-3"><label class="ef-field"><span>LEGAL / REGISTERED NAME *</span><input id="partyLegalName" maxlength="240" required></label><label class="ef-field"><span>TRADE NAME</span><input id="partyTradeName" maxlength="240"></label><label class="ef-field"><span>CONSTITUTION</span><input id="partyConstitution" maxlength="80" placeholder="Private Limited / Partnership"></label><label class="ef-field"><span>INDUSTRY / SECTOR</span><input id="partyIndustry" maxlength="160"></label><label class="ef-field"><span>NATURE OF BUSINESS</span><input id="partyNature" maxlength="500"></label><label class="ef-field"><span>PAN</span><input id="partyPan" maxlength="10" placeholder="ABCDE1234F"></label><label class="ef-field"><span>CIN / LLPIN</span><input id="partyCin" maxlength="32"></label><label class="ef-field"><span>UDYAM NUMBER</span><input id="partyUdyam" maxlength="32"></label><label class="ef-field"><span>TAN</span><input id="partyTan" maxlength="10"></label><label class="ef-field"><span>PRIMARY EMAIL</span><input id="partyEmail" type="email" maxlength="180"></label><label class="ef-field"><span>PRIMARY PHONE</span><input id="partyPhone" maxlength="30"></label><label class="ef-field"><span>WEBSITE</span><input id="partyWebsite" maxlength="240"></label><label class="ef-field"><span>PARTY STATUS</span><select id="partyStatusSelect"><option>Active</option><option>On Hold</option><option>Blocked</option><option>Inactive</option></select></label></div><div class="ef-register-card-head"><div><h3>BUSINESS ROLES</h3><p>One party can have more than one role.</p></div></div><div class="ldm-grid-3" id="partyRoleChoices"><label><input type="checkbox" name="partyRole" value="CUSTOMER"> CUSTOMER</label><label><input type="checkbox" name="partyRole" value="SUPPLIER"> SUPPLIER</label><label><input type="checkbox" name="partyRole" value="TRANSPORTER"> TRANSPORTER</label><label><input type="checkbox" name="partyRole" value="CONSIGNOR"> CONSIGNOR</label><label><input type="checkbox" name="partyRole" value="CONSIGNEE"> CONSIGNEE</label><label><input type="checkbox" name="partyRole" value="OTHER"> OTHER</label></div><label class="ef-field"><span>REMARKS</span><textarea id="partyRemarks" rows="2" maxlength="2000"></textarea></label></section><section class="ef-register-card ldm-section-card" data-party-page="contact" hidden><h3>PRIMARY CONTACT</h3><div class="ldm-grid-3"><label class="ef-field"><span>CONTACT PERSON</span><input id="partyContactName" maxlength="180"></label><label class="ef-field"><span>DESIGNATION</span><input id="partyContactDesignation" maxlength="120"></label><label class="ef-field"><span>DEPARTMENT</span><input id="partyContactDepartment" maxlength="120"></label><label class="ef-field"><span>CONTACT PHONE</span><input id="partyContactPhone" maxlength="30"></label><label class="ef-field"><span>ALTERNATE PHONE</span><input id="partyContactAltPhone" maxlength="30"></label><label class="ef-field"><span>CONTACT EMAIL</span><input id="partyContactEmail" type="email" maxlength="180"></label></div><h3>REGISTERED / PRIMARY ADDRESS</h3><div class="ldm-grid-3"><label class="ef-field"><span>ADDRESS LINE 1</span><input id="partyAddress1" maxlength="240"></label><label class="ef-field"><span>ADDRESS LINE 2</span><input id="partyAddress2" maxlength="240"></label><label class="ef-field"><span>LANDMARK</span><input id="partyLandmark" maxlength="180"></label><label class="ef-field"><span>CITY</span><input id="partyCity" maxlength="120"></label><label class="ef-field"><span>DISTRICT</span><input id="partyDistrict" maxlength="120"></label><label class="ef-field"><span>STATE</span><input id="partyState" maxlength="120"></label><label class="ef-field"><span>STATE CODE</span><input id="partyStateCode" maxlength="4"></label><label class="ef-field"><span>PIN CODE</span><input id="partyPincode" maxlength="10"></label><label class="ef-field"><span>COUNTRY</span><input id="partyCountry" maxlength="80" value="India"></label></div></section><section class="ef-register-card ldm-section-card" data-party-page="statutory" hidden><h3>TAX REGISTRATION</h3><div class="ldm-grid-3"><label class="ef-field"><span>REGISTRATION TYPE</span><select id="partyTaxType"><option value="GSTIN">GSTIN</option><option value="TAN">TAN</option><option value="IEC">IEC</option><option value="OTHER">OTHER</option></select></label><label class="ef-field"><span>REGISTRATION NUMBER</span><input id="partyTaxNumber" maxlength="40"></label><label class="ef-field"><span>STATE CODE</span><input id="partyTaxStateCode" maxlength="4"></label></div><p>More than one registration can be added in the full register workflow; this entry captures the primary registration.</p></section><section class="ef-register-card ldm-section-card" data-party-page="commercial" hidden><h3>ACCOUNTING PROFILE</h3><div class="ldm-grid-3"><label class="ef-field"><span>LEDGER NAME</span><input id="partyLedgerName" maxlength="180"></label><label class="ef-field"><span>ACCOUNTING GROUP</span><input id="partyAccountingGroup" maxlength="120" placeholder="Trade Receivable / Trade Payable"></label><label class="ef-field"><span>PAYMENT TERMS</span><input id="partyPaymentTerms" maxlength="40" placeholder="Advance / To-Pay / Credit"></label><label class="ef-field"><span>CREDIT LIMIT</span><input id="partyCreditLimit" type="number" min="0" step="0.01" value="0"></label><label class="ef-field"><span>CREDIT DAYS</span><input id="partyCreditDays" type="number" min="0" step="1" value="0"></label><label class="ef-field"><span>BILLING CURRENCY</span><input id="partyCurrency" maxlength="8" value="INR"></label></div><h3>SUPPLIER DETAILS</h3><div class="ldm-grid-3"><label class="ef-field"><span>SUPPLY CATEGORIES (COMMA SEPARATED)</span><input id="partySupplyCategories" placeholder="Fuel, Vehicle Parts, Repairing"></label><label class="ef-field"><span>GOODS / SERVICES SUPPLIED</span><input id="partySupplyDescription" maxlength="1000"></label><label class="ef-field"><span>SUPPLIER PAYMENT TERMS</span><input id="partySupplierTerms" maxlength="40"></label><label class="ef-field"><span>BANK NAME</span><input id="partyBankName" maxlength="160"></label><label class="ef-field"><span>ACCOUNT HOLDER NAME</span><input id="partyBankHolder" maxlength="180"></label><label class="ef-field"><span>BANK IFSC</span><input id="partyBankIfsc" maxlength="11"></label></div><p>Bank account number is intentionally not collected in this first screen. Supplier verification is controlled separately.</p></section></form></div></section>';
 const $=s=>host.querySelector(s), all=s=>Array.from(host.querySelectorAll(s)), val=id=>$(id)?.value?.trim()||"";
 const defaultInitialRole=String(opts?.initialRole||"").trim().toUpperCase();
 let editingId=null,currentProfile=null;
 const message=(msg,error=false)=>{const n=$("#partyStatus");if(n){n.textContent=msg||"";n.className="ldm-status-wrap "+(error?"is-error":"is-success");}};
 const switchTab=key=>{all("[data-party-page]").forEach(n=>n.hidden=n.dataset.partyPage!==key);all("[data-party-tab]").forEach(n=>n.classList.toggle("active",n.dataset.partyTab===key));};
 const $$=s=>Array.from(host.querySelectorAll(s));
 const setValue=(id,v)=>{const n=$(id);if(n)n.value=v??"";};
 if(!host.querySelector(".party-unified-note")){
  const noteBar=document.createElement("div");
  noteBar.className="party-unified-note";
  noteBar.innerHTML='<span><strong>Unified Party Profile:</strong> Customer, Vendor, Consignor, Consignee &amp; Transporter <strong>Contacts, Addresses, GST/Tax &amp; Accounting</strong> are managed together in one place.'+(defaultInitialRole?' · Active View: <b>'+defaultInitialRole+'</b>':'')+'</span>';
  const formView=$("#partyFormView");
  if(formView&&formView.parentNode)formView.parentNode.insertBefore(noteBar,formView);
 }
 const showForm=async id=>{
  editingId=id||null;let p=null;
  if(id){try{p=await api("/api/party-master/"+id);}catch(e){message(e.message,true);return;}}
  currentProfile=p;
  const party=p?.party||{},contact=p?.contacts?.[0]||{},address=p?.addresses?.[0]||{},tax=p?.taxRegistrations?.[0]||{},account=p?.accountingProfile||{},supplier=p?.supplierProfile||{};
  const map={partyLegalName:party.legal_name,partyTradeName:party.trade_name,partyConstitution:party.constitution,partyIndustry:party.industry_sector,partyNature:party.nature_of_business,partyPan:party.pan,partyCin:party.cin_llpin,partyUdyam:party.udyam_number,partyTan:party.tan_number,partyEmail:party.primary_email,partyPhone:party.primary_phone,partyWebsite:party.website,partyStatusSelect:party.party_status||"Active",partyRemarks:party.remarks,partyContactName:contact.contact_name,partyContactDesignation:contact.designation,partyContactDepartment:contact.department,partyContactPhone:contact.phone,partyContactAltPhone:contact.alternate_phone,partyContactEmail:contact.email,partyAddress1:address.address_line1,partyAddress2:address.address_line2,partyLandmark:address.landmark,partyCity:address.city,partyDistrict:address.district,partyState:address.state,partyStateCode:address.state_code,partyPincode:address.pincode,partyCountry:address.country||"India",partyTaxType:tax.registration_type||"GSTIN",partyTaxNumber:tax.registration_number,partyTaxStateCode:tax.state_code,partyLedgerName:account.ledger_name,partyAccountingGroup:account.accounting_group,partyPaymentTerms:account.payment_terms,partyCreditLimit:account.credit_limit??0,partyCreditDays:account.credit_days??0,partyCurrency:account.billing_currency||"INR",partySupplyCategories:Array.isArray(supplier.supply_categories)?supplier.supply_categories.join(", "):"",partySupplyDescription:supplier.goods_or_services_description,partySupplierTerms:supplier.payment_terms,partyBankName:supplier.bank_name,partyBankHolder:supplier.bank_account_name,partyBankIfsc:supplier.bank_ifsc};
  Object.entries(map).forEach(([k,v])=>setValue("#"+k,v));
  $("#partyCode").textContent=party.party_code||"AUTO ON SAVE";$("#partyFormTitle").textContent=id?"EDIT PARTY":(defaultInitialRole?`ADD NEW ${defaultInitialRole}`:"ADD NEW PARTY");
  const selected=new Set((p?.roles||[]).map(x=>x.role_code));
  if(!id&&defaultInitialRole)selected.add(defaultInitialRole);
  all('input[name="partyRole"]').forEach(n=>n.checked=selected.has(n.value));
  $("#partyRegisterView").hidden=true;$("#partyFormView").hidden=false;switchTab("identity");message("");
 };
 const partyBulk=window.erpBulkSelect?.create({
  unit:"party",
  title:"Delete Selected Parties",
  note:"Selected parties will be marked Inactive in the Party Master register.",
  onDelete:async ids=>{
   try{
    const res=await api("/api/party-master/bulk-delete",{ids},"POST");
    message(res?.message||`Marked ${res?.deletedCount??res?.deleted_count??ids.length} party record(s) Inactive.`);
    await load();
    return true;
   }catch(e){message(e.message||"Bulk delete failed.",true);return false;}
  }
 });
 const load=async()=>{
  try{const q=val("#partySearch");const d=await api("/api/party-master?q="+encodeURIComponent(q));const body=$("#partyRows"),tbl=$("#partyTable"),wrap=tbl?.closest(".ef-table-wrap");body.replaceChildren();const parties=d.parties||[];$("#partyCount").textContent=parties.length+" Parties";
   for(const party of parties){const tr=document.createElement("tr");const cTd=el("td","bs-check-col"),cb=el("input","bs-check bs-check-row");cb.type="checkbox";cb.dataset.bsId=String(party.party_id);cb.setAttribute("aria-label",`Select party ${party.party_code||party.legal_name||party.party_id}`);cTd.appendChild(cb);tr.appendChild(cTd);const values=[party.party_code||"",party.legal_name||party.trade_name||"",Array.isArray(party.roles)?party.roles.join(", "):"",party.industry_sector||"",party.primary_phone||"",party.party_status||""];values.forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.appendChild(td);});const td=document.createElement("td"),btn=el("button","ldm-btn-secondary","Open");btn.type="button";btn.addEventListener("click",()=>showForm(party.party_id));td.appendChild(btn);tr.appendChild(td);body.appendChild(tr);}
   if(!body.children.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=8;td.textContent="No parties found. Use NEW PARTY to create the first record.";tr.appendChild(td);body.appendChild(tr);}
   partyBulk?.bindTable(tbl,{anchorEl:wrap,validIds:parties.map(p=>p.party_id)});
   message("PARTY REGISTER LOADED");
  }catch(e){message(e.message,true);throw e;}
 };
 $("#partyMainForm").addEventListener("submit",async ev=>{
  ev.preventDefault();
  const roles=all('input[name="partyRole"]:checked').map(n=>n.value);
  const identity={legalName:val("#partyLegalName"),tradeName:val("#partyTradeName"),constitution:val("#partyConstitution"),industrySector:val("#partyIndustry"),natureOfBusiness:val("#partyNature"),pan:val("#partyPan"),cinLlpin:val("#partyCin"),udyamNumber:val("#partyUdyam"),tanNumber:val("#partyTan"),primaryEmail:val("#partyEmail"),primaryPhone:val("#partyPhone"),website:val("#partyWebsite"),partyStatus:val("#partyStatusSelect"),remarks:val("#partyRemarks")};
  const contacts=(currentProfile?.contacts||[]).map(x=>({contactName:x.contact_name,designation:x.designation,department:x.department,phone:x.phone,alternatePhone:x.alternate_phone,email:x.email,isPrimary:x.is_primary}));
  const contactEntry={contactName:val("#partyContactName"),designation:val("#partyContactDesignation"),department:val("#partyContactDepartment"),phone:val("#partyContactPhone"),alternatePhone:val("#partyContactAltPhone"),email:val("#partyContactEmail"),isPrimary:true};
  if(val("#partyContactName")){if(contacts.length)contacts[0]=contactEntry;else contacts.push(contactEntry);}
  const addresses=(currentProfile?.addresses||[]).map(x=>({addressType:x.address_type,addressLabel:x.address_label,addressLine1:x.address_line1,addressLine2:x.address_line2,landmark:x.landmark,city:x.city,district:x.district,state:x.state,stateCode:x.state_code,pincode:x.pincode,country:x.country,isPrimary:x.is_primary}));
  const addressEntry={addressType:"REGISTERED",addressLine1:val("#partyAddress1"),addressLine2:val("#partyAddress2"),landmark:val("#partyLandmark"),city:val("#partyCity"),district:val("#partyDistrict"),state:val("#partyState"),stateCode:val("#partyStateCode"),pincode:val("#partyPincode"),country:val("#partyCountry")||"India",isPrimary:true};
  if(val("#partyAddress1")){if(addresses.length)addresses[0]=addressEntry;else addresses.push(addressEntry);}
  const taxRegistrations=(currentProfile?.taxRegistrations||[]).map(x=>({registrationType:x.registration_type,registrationNumber:x.registration_number,stateCode:x.state_code,effectiveFrom:x.effective_from,effectiveTo:x.effective_to,isPrimary:x.is_primary}));
  const taxEntry={registrationType:val("#partyTaxType"),registrationNumber:val("#partyTaxNumber"),stateCode:val("#partyTaxStateCode"),isPrimary:true};
  if(val("#partyTaxNumber")){if(taxRegistrations.length)taxRegistrations[0]=taxEntry;else taxRegistrations.push(taxEntry);}
  const payload={partyId:editingId,identity,roles,contacts,addresses,taxRegistrations};
  if(val("#partyLedgerName")||val("#partyAccountingGroup")||val("#partyPaymentTerms")||Number(val("#partyCreditLimit"))||Number(val("#partyCreditDays")))payload.accountingProfile={ledgerName:val("#partyLedgerName"),accountingGroup:val("#partyAccountingGroup"),paymentTerms:val("#partyPaymentTerms"),creditLimit:val("#partyCreditLimit")||"0",creditDays:val("#partyCreditDays")||"0",billingCurrency:val("#partyCurrency")||"INR"};
  if(roles.includes("SUPPLIER"))payload.supplierProfile={supplyCategories:val("#partySupplyCategories").split(",").map(x=>x.trim()).filter(Boolean),goodsOrServicesDescription:val("#partySupplyDescription"),paymentTerms:val("#partySupplierTerms"),bankName:val("#partyBankName"),bankAccountName:val("#partyBankHolder"),bankIfsc:val("#partyBankIfsc")};
  try{const d=await api("/api/party-master/save",payload);message("PARTY SAVED SUCCESSFULLY · "+(d.party?.party_code||""));$("#partyFormView").hidden=true;$("#partyRegisterView").hidden=false;await load();}catch(e){message(e.message,true);}
 });
 all("[data-party-tab]").forEach(n=>n.addEventListener("click",()=>switchTab(n.dataset.partyTab)));
 $("#partyNewBtn").onclick=()=>showForm(null);$("#partyRefreshBtn").onclick=()=>window.runWithButtonRefresh($("#partyRefreshBtn"),load);$("#partyBackBtn").onclick=()=>{$("#partyFormView").hidden=true;$("#partyRegisterView").hidden=false;load();};$("#partyCloseBtn").onclick=()=>erpWindowManager.close("PRT-01");$("#partyTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 const search=document.createElement("input");search.type="search";search.id="partySearch";search.placeholder="Search party name, PAN, GSTIN, phone...";search.className="ef-search-input";$("#partyRegisterView .ef-register-card-head").appendChild(search);search.addEventListener("input",()=>load());
 if(window.erpShortcuts){
  const rootEl=$("#efPartyMaster")||host;
  const tabKeys=["identity","contact","statutory","commercial"];
  window.erpShortcuts.register("PRT-01",rootEl,{
   showStrip:true,
   meta:"PRT-01",
   items:[
    {combo:"F4",label:"Entry",run:()=>{if($("#partyFormView").hidden)showForm(editingId);}},
    {combo:"F5",label:"Register",run:()=>{$("#partyFormView").hidden=true;$("#partyRegisterView").hidden=false;load();}},
    {combo:"Ctrl+S",label:"Save",when:()=>!$("#partyFormView").hidden,run:()=>$("#partyMainForm")?.requestSubmit()},
    {combo:"Alt+1",inStrip:false,when:()=>!$("#partyFormView").hidden,run:()=>switchTab(tabKeys[0])},
    {combo:"Alt+2",inStrip:false,when:()=>!$("#partyFormView").hidden,run:()=>switchTab(tabKeys[1])},
    {combo:"Alt+3",inStrip:false,when:()=>!$("#partyFormView").hidden,run:()=>switchTab(tabKeys[2])},
    {combo:"Alt+4",inStrip:false,when:()=>!$("#partyFormView").hidden,run:()=>switchTab(tabKeys[3])}
   ]
  });
 }
 load();
}

function customerMaster(opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("CST-01",opts)){
  window.erpLaunchInNewTab?.("CST-01");
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has("CST-01")){
  erpWindowManager.focus("CST-01");
  return;
 }
 const ic=k=>window.erpIcons?.[k]||"";
 const host=erpWindowManager.mount("CST-01",{title:"MASTER · CUSTOMER MASTER",tcode:"CST-01",module:"MST",fresh:true,onClose:opts.onClose});
 if(!host)return;
 const KYC_LIST=[
  ["pan","PAN Card","ABCDE1234F"],
  ["gstin","GSTIN","27ABCDE1234F1Z5"],
  ["tan","TAN","MUMB12345A"],
  ["cin_llpin","CIN / LLPIN","Optional"],
  ["address_proof","Address Proof","Optional"],
  ["udyam","Udyam Registration","Optional"]
 ];
 host.innerHTML=`
 <section class="ef-window ef-saas-module" id="efCstHub" data-form-code="CST-01">
  <header class="ef-title">
   <span>MASTER · CUSTOMER MASTER (CST-01)</span>
   <span class="erp-form-id-badge">MODULE: MASTER</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="cstTcodeJump" aria-label="T-Code Quick Jump">${ic("tcode")}</button>
    <button type="button" id="cstCloseBtn" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close">${ic("back")}</button>
   </div>
  </header>
  <div class="ef-company-context ldm-context-bar">
   <div class="ldm-company-meta">
    <span>MASTER &gt; CUSTOMER MASTER (CENTRALIZED)</span>
    <strong>${document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY"}</strong>
   </div>
   <div class="ldm-top-cta-wrap">
    <button type="button" id="cstRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
    <button type="button" id="cstNewBtn" class="ldm-new-lead-btn">+ NEW CUSTOMER</button>
   </div>
  </div>
  <div id="cstStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>

  <div id="cstRegView" class="ef-saas-register-view">
   <div class="ef-register-card">
    <div class="ef-register-card-head">
     <div><h3>CUSTOMER REGISTER</h3><p>Central customer master shared across CRM, Enquiries, Follow-ups, Sales &amp; Finance.</p></div>
     <span class="ef-section-pill" id="cstCountPill">0 Customers</span>
    </div>
    <div class="ef-table-wrap">
     <table class="ef-table ef-saas-table" id="cstRegTable">
      <thead><tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all customers"></th><th>Code</th><th>Customer Name</th><th>Contact Person</th><th>Mobile</th><th>City</th><th>PAN / GSTIN</th><th>Terms</th><th>Status</th><th>Action</th></tr></thead>
      <tbody id="cstRegRows"></tbody>
     </table>
    </div>
   </div>
  </div>

  <div id="cstFormView" class="ef-saas-form-view" hidden>
   <div class="ef-branch-form-toolbar">
    <div>
     <span>CST-01 · CUSTOMER MASTER</span>
     <strong id="cstFormTitle">ADD NEW CUSTOMER</strong>
     <small class="ef-code">CUSTOMER CODE: <b id="cstFormCode">AUTO ON SAVE</b></small>
    </div>
    <div class="ef-form-toolbar-actions">
     <button type="button" id="cstBackBtn" class="ldm-btn-toolbar-back">Back to Register</button>
     <button type="submit" form="cstMainForm" id="cstSaveBtn" class="ldm-btn-toolbar-save">Save Customer</button>
    </div>
   </div>
   <form id="cstMainForm" class="ldm-card-body" novalidate>
    <nav class="ef-tabs ef-branch-section-tabs" role="tablist">
     <button type="button" class="active" data-cst-tab="t1">01 · BASIC IDENTITY</button>
     <button type="button" data-cst-tab="t2">02 · CONTACT DETAILS</button>
     <button type="button" data-cst-tab="t3">03 · ADDRESS</button>
     <button type="button" data-cst-tab="t4">04 · STATUTORY KYC &amp; BANK</button>
     <button type="button" data-cst-tab="t5">05 · CREDIT &amp; TERMS</button>
    </nav>
    <section class="ef-register-card ldm-section-card" data-cst-page="t1">
     <div class="ldm-grid-3">
      <label class="ef-field"><span>CUSTOMER NAME *</span><input id="cst_name" type="text" maxlength="250"></label>
      <label class="ef-field"><span>TRADE NAME</span><input id="cst_trade" type="text" maxlength="250"></label>
      <label class="ef-field"><span>CUSTOMER STATUS</span><select id="cst_status"><option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Blocked">Blocked</option></select></label>
     </div>
    </section>
    <section class="ef-register-card ldm-section-card" data-cst-page="t2" hidden>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>PRIMARY CONTACT PERSON *</span><input id="cst_contact" type="text" maxlength="160"></label>
      <label class="ef-field"><span>MOBILE NUMBER *</span><input id="cst_mobile" type="tel" maxlength="30"></label>
      <label class="ef-field"><span>EMAIL ADDRESS *</span><input id="cst_email" type="email" maxlength="180"></label>
     </div>
    </section>
    <section class="ef-register-card ldm-section-card" data-cst-page="t3" hidden>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>PIN CODE (6-DIGIT)</span><input id="cst_pin" type="text" maxlength="6"></label>
      <label class="ef-field"><span>CITY</span><input id="cst_city" type="text" maxlength="100"></label>
      <label class="ef-field"><span>STATE</span><input id="cst_state" type="text" maxlength="100"></label>
      <label class="ef-field ldm-span-full"><span>REGISTERED ADDRESS</span><textarea id="cst_addr" rows="2" maxlength="600"></textarea></label>
     </div>
    </section>
    <section class="ef-register-card ldm-section-card" data-cst-page="t4" hidden>
     <div class="ef-register-card-head"><div><h3>TAB 04 · STATUTORY KYC &amp; BANK COMPLIANCE MATRIX</h3><p>Clean structured tabular layout — toggle Applicable (YES/NO) and enter document numbers neatly.</p></div></div>
     <div class="ef-table-wrap">
      <table class="ef-table cst-kyc-matrix-table">
       <thead><tr><th>Document Type</th><th>Applicable</th><th>Document Number</th></tr></thead>
       <tbody id="cstKycTableBody"></tbody>
      </table>
     </div>
     <div class="ldm-grid-3" style="margin-top:12px">
      <label class="ef-field"><span>BANK NAME</span><input id="cst_bank_name" type="text" maxlength="160"></label>
      <label class="ef-field"><span>ACCOUNT NUMBER</span><input id="cst_bank_acc" type="text" maxlength="60"></label>
      <label class="ef-field"><span>IFSC CODE</span><input id="cst_bank_ifsc" type="text" maxlength="20"></label>
     </div>
    </section>
    <section class="ef-register-card ldm-section-card" data-cst-page="t5" hidden>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>PAYMENT TERMS</span><select id="cst_terms"><option value="Credit">Credit</option><option value="Advance">Advance</option><option value="COD">COD</option></select></label>
      <label class="ef-field"><span>CREDIT DAYS</span><input id="cst_days" type="number" min="0" value="0"></label>
      <label class="ef-field"><span>CREDIT LIMIT (INR)</span><input id="cst_limit" type="number" min="0" value="0"></label>
     </div>
    </section>
   </form>
  </div>
 </section>`;

 const root=$("efCstHub"),banner=$("cstStatusBanner"),regView=$("cstRegView"),formView=$("cstFormView");
 let editId=null,customers=[];

 const kycTbody=$("cstKycTableBody");
 KYC_LIST.forEach(([key,lbl,ph])=>{
  const tr=el("tr");
  const ynTd=el("td");const sel=el("select","cst-yn-select");sel.id="cst_kyc_app_"+key;
  sel.append(new Option("NO","NO"),new Option("YES","YES"));
  ynTd.append(sel);
  const numTd=el("td");const inp=el("input");inp.type="text";inp.id="cst_kyc_num_"+key;inp.placeholder=ph;inp.disabled=true;
  sel.onchange=()=>{inp.disabled=sel.value!=="YES";};
  numTd.append(inp);
  tr.append(el("td","ldm-strong",lbl),ynTd,numTd);
  kycTbody.append(tr);
 });

 root.querySelectorAll("[data-cst-tab]").forEach(btn=>btn.onclick=()=>{
  const t=btn.dataset.cstTab;
  root.querySelectorAll("[data-cst-tab]").forEach(b=>b.classList.toggle("active",b.dataset.cstTab===t));
  root.querySelectorAll("[data-cst-page]").forEach(p=>{p.hidden=p.dataset.cstPage!==t;});
 });

 $("cstTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("cstCloseBtn").onclick=()=>{if(typeof opts.onClose==="function")opts.onClose();else erpWindowManager.close("CST-01");};
 $("cstBackBtn").onclick=()=>{formView.hidden=true;regView.hidden=false;setBanner(banner,"");};
 $("cstRefreshBtn").onclick=()=>window.runWithButtonRefresh($("cstRefreshBtn"),loadCst);

 function openCstForm(c){
  editId=c?.customer_id||null;
  $("cstFormTitle").textContent=editId?"EDIT CUSTOMER":"ADD NEW CUSTOMER";
  $("cstFormCode").textContent=c?.customer_code||"AUTO ON SAVE";
  $("cst_name").value=c?.customer_name||"";
  $("cst_trade").value=c?.trade_name||"";
  $("cst_status").value=c?.customer_status||"Active";
  $("cst_contact").value=c?.primary_contact_person||"";
  $("cst_mobile").value=c?.mobile_number||"";
  $("cst_email").value=c?.email_address||"";
  $("cst_pin").value=c?.pin_code||"";
  $("cst_city").value=c?.city||"";
  $("cst_state").value=c?.state||"";
  $("cst_addr").value=c?.registered_address||"";
  $("cst_terms").value=c?.payment_terms||"Credit";
  $("cst_days").value=String(c?.credit_days??0);
  $("cst_limit").value=String(c?.credit_limit??0);
  const kDocs=c?.kyc_documents||{};
  KYC_LIST.forEach(([key])=>{
   const app=Boolean(kDocs[key]?.applicable||(key==="pan"&&c?.pan_number)||(key==="gstin"&&c?.gstin_number));
   const sel=$("cst_kyc_app_"+key),inp=$("cst_kyc_num_"+key);
   sel.value=app?"YES":"NO";inp.disabled=!app;
   inp.value=kDocs[key]?.docNumber||(key==="pan"?c?.pan_number:key==="gstin"?c?.gstin_number:"")||"";
  });
  const bd=c?.bank_details||{};
  $("cst_bank_name").value=bd.bankName||"";
  $("cst_bank_acc").value=bd.accountNumber||"";
  $("cst_bank_ifsc").value=bd.ifscCode||"";
  regView.hidden=true;formView.hidden=false;setBanner(banner,"");
 }
 $("cstNewBtn").onclick=()=>openCstForm(null);

 const cstBulk=window.erpBulkSelect?.create({
  unit:"customer",
  title:"Delete Selected Customers",
  note:"Selected customers will be marked Inactive in the central Customer Master register.",
  onDelete:async ids=>{
   try{
    const res=await api("/api/cst/customers/bulk-delete",{ids},"POST");
    setBanner(banner,res?.message||`Marked ${res?.deletedCount??res?.deleted_count??ids.length} customer(s) Inactive.`,"info");
    await loadCst();
    return true;
   }catch(err){setBanner(banner,err.message||"Bulk delete failed.","error");return false;}
  }
 });

 async function loadCst(){
  try{
   const res=await api("/api/cst/customers");
   customers=res.customers||[];
   $("cstCountPill").textContent=`${customers.length} Customer${customers.length===1?"":"s"}`;
   const tb=$("cstRegRows"),tbl=$("cstRegTable"),wrap=tbl?.closest(".ef-table-wrap");tb.replaceChildren();
   if(!customers.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No customers registered yet.");td.colSpan=10;tr.append(td);tb.append(tr);cstBulk?.bindTable(tbl,{anchorEl:wrap,validIds:[]});return;}
   customers.forEach(c=>{
    const tr=el("tr");
    const cTd=el("td","bs-check-col"),cb=el("input","bs-check bs-check-row");cb.type="checkbox";cb.dataset.bsId=String(c.customer_id);cb.setAttribute("aria-label",`Select customer ${c.customer_code||c.customer_name||c.customer_id}`);cTd.append(cb);
    const stTd=el("td");stTd.append(el("span","ef-status-badge is-"+String(c.customer_status||"Active").toLowerCase(),c.customer_status||"Active"));
    const aTd=el("td");const ed=el("button","ldm-act-btn is-edit","Edit");ed.type="button";ed.onclick=()=>openCstForm(c);aTd.append(ed);
    tr.append(
     cTd,
     el("td","ldm-mono",c.customer_code||"—"),
     el("td","ldm-strong",c.customer_name||"—"),
     el("td","",c.primary_contact_person||"—"),
     el("td","ldm-mono",c.mobile_number||"—"),
     el("td","",c.city||"—"),
     el("td","ldm-mono",[c.pan_number,c.gstin_number].filter(Boolean).join(" / ")||"—"),
     el("td","",`${c.payment_terms||"Credit"} (${c.credit_days??0}d)`),
     stTd,aTd
    );
    tb.append(tr);
   });
   cstBulk?.bindTable(tbl,{anchorEl:wrap,validIds:customers.map(c=>c.customer_id)});
  }catch(err){setBanner(banner,err.message||"Failed to load Customer Master.","error");}
 }

 $("cstMainForm").addEventListener("submit",ev=>{
  ev.preventDefault();
  const btn=$("cstSaveBtn");
  const kyc_documents={};
  KYC_LIST.forEach(([key])=>{
   const app=$("cst_kyc_app_"+key).value==="YES";
   kyc_documents[key]={applicable:app,docNumber:app?$("cst_kyc_num_"+key).value.trim().toUpperCase():""};
  });
  const bankName=$("cst_bank_name").value.trim(),accountNumber=$("cst_bank_acc").value.trim(),ifscCode=$("cst_bank_ifsc").value.trim().toUpperCase();
  withBtnLock(btn,"Saving...",async()=>{
   try{
    const res=await api("/api/cst/customers/save",{
     customer_id:editId||undefined,
     customer_name:$("cst_name").value.trim(),
     trade_name:$("cst_trade").value.trim(),
     customer_status:$("cst_status").value,
     primary_contact_person:$("cst_contact").value.trim(),
     mobile_number:$("cst_mobile").value.trim(),
     email_address:$("cst_email").value.trim(),
     pin_code:$("cst_pin").value.trim(),
     city:$("cst_city").value.trim(),
     state:$("cst_state").value.trim(),
     registered_address:$("cst_addr").value.trim(),
     payment_terms:$("cst_terms").value,
     credit_days:Number($("cst_days").value||0),
     credit_limit:Number($("cst_limit").value||0),
     kyc_documents,
     bank_details:{applicable:Boolean(bankName||accountNumber||ifscCode),bankName,accountNumber,ifscCode}
    });
    if(!res?.success)return;
    setBanner(banner,`Customer ${res.customer?.customer_code||""} saved.`,"info");
    formView.hidden=true;regView.hidden=false;
    await loadCst();
   }catch(err){setBanner(banner,err.message||"Failed to save customer.","error");}
  });
 });

 if(window.erpShortcuts){
  const switchCstTab=idx=>{
   const tabs=Array.from(root.querySelectorAll("[data-cst-tab]"));
   const target=tabs[idx];
   if(target)target.click();
  };
  window.erpShortcuts.register("CST-01",root,{
   showStrip:true,
   meta:"CST-01",
   items:[
    {combo:"F4",label:"Entry",run:()=>{if(formView.hidden)openCstForm(null);}},
    {combo:"F5",label:"Register",run:()=>{formView.hidden=true;regView.hidden=false;loadCst();}},
    {combo:"Ctrl+S",label:"Save",when:()=>!formView.hidden,run:()=>$("cstMainForm")?.requestSubmit()},
    {combo:"Alt+1",inStrip:false,when:()=>!formView.hidden,run:()=>switchCstTab(0)},
    {combo:"Alt+2",inStrip:false,when:()=>!formView.hidden,run:()=>switchCstTab(1)},
    {combo:"Alt+3",inStrip:false,when:()=>!formView.hidden,run:()=>switchCstTab(2)},
    {combo:"Alt+4",inStrip:false,when:()=>!formView.hidden,run:()=>switchCstTab(3)},
    {combo:"Alt+5",inStrip:false,when:()=>!formView.hidden,run:()=>switchCstTab(4)}
   ]
  });
 }
 loadCst();
}

/* ========================================================
   MASTER -> EMPLOYEE MASTER (EMP-01)
   ======================================================== */
function employeeMaster(opts={}){
 if(window.erpEmployeeMaster&&typeof window.erpEmployeeMaster.open==="function"){
  return window.erpEmployeeMaster.open(opts);
 }
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab("EMP-01",opts)){
  window.erpLaunchInNewTab?.("EMP-01");
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has("EMP-01")){
  erpWindowManager.focus("EMP-01");
  return;
 }
 const ic=k=>window.erpIcons?.[k]||"";
 const host=erpWindowManager.mount("EMP-01",{title:"MASTER · EMPLOYEE MASTER",tcode:"EMP-01",module:"MST",fresh:true,onClose:opts.onClose});
 if(!host)return;
 host.innerHTML=`
 <section class="ef-window ef-saas-module" id="efEmpHub" data-form-code="EMP-01">
  <header class="ef-title">
   <span>MASTER · EMPLOYEE MASTER (EMP-01)</span>
   <span class="erp-form-id-badge">MODULE: MASTER</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="empTcodeJump" aria-label="T-Code Quick Jump">${ic("tcode")}</button>
    <button type="button" id="empCloseBtn" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close">${ic("back")}</button>
   </div>
  </header>
  <div id="empStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>
  <div class="ef-saas-register-view">
   <div class="ef-register-card ldm-section-card">
    <div class="ef-register-card-head"><div><h3 id="empFormTitle">ADD EMPLOYEE</h3></div><button type="button" id="empResetBtn" class="ldm-btn-secondary">Clear</button></div>
    <form id="empForm" novalidate>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>EMPLOYEE NAME *</span><input id="emp_name" type="text" maxlength="180"></label>
      <label class="ef-field"><span>DEPARTMENT *</span><input id="emp_dept" type="text" maxlength="120" placeholder="Sales, Operations, Finance..."></label>
      <label class="ef-field"><span>DESIGNATION</span><input id="emp_desig" type="text" maxlength="120"></label>
      <label class="ef-field"><span>MOBILE NUMBER</span><input id="emp_mobile" type="tel" maxlength="30"></label>
      <label class="ef-field"><span>EMAIL</span><input id="emp_email" type="email" maxlength="180"></label>
      <label class="ef-field"><span>STATUS</span><select id="emp_status"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></label>
     </div>
     <div class="ldm-inline-actions ldm-source-actions"><button type="submit" id="empSaveBtn" class="ldm-btn-primary">Save Employee</button></div>
    </form>
   </div>
   <div class="ef-register-card">
    <div class="ef-register-card-head"><div><h3>EMPLOYEE REGISTER</h3></div><span class="ef-section-pill" id="empCountPill">0 Employees</span></div>
    <div class="ef-table-wrap">
     <table class="ef-table ef-saas-table" id="empTable">
      <thead><tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all employees"></th><th>Code</th><th>Name</th><th>Department</th><th>Designation</th><th>Mobile</th><th>Branch</th><th>Status</th><th>Action</th></tr></thead>
      <tbody id="empRows"></tbody>
     </table>
    </div>
   </div>
  </div>
 </section>`;

 const banner=$("empStatusBanner");
 let editId=null;
 $("empTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("empCloseBtn").onclick=()=>{if(typeof opts.onClose==="function")opts.onClose();else erpWindowManager.close("EMP-01");};
 function clearEmp(){editId=null;$("empFormTitle").textContent="ADD EMPLOYEE";$("empForm").reset();}
 $("empResetBtn").onclick=clearEmp;

 const empBulk=window.erpBulkSelect?.create({
  unit:"employee",
  title:"Delete Selected Employees",
  note:"Selected employees will be marked Inactive in the Employee Master register.",
  onDelete:async ids=>{
   try{
    const res=await api("/api/employees/bulk-delete",{ids},"POST");
    setBanner(banner,res?.message||`Marked ${res?.deletedCount??res?.deleted_count??ids.length} employee(s) Inactive.`,"info");
    if(editId&&ids.map(String).includes(String(editId)))clearEmp();
    await loadEmp();
    return true;
   }catch(err){setBanner(banner,err.message||"Bulk delete failed.","error");return false;}
  }
 });

 async function loadEmp(){
  try{
   const res=await api("/api/employees");
   const list=res.employees||[];
   $("empCountPill").textContent=`${list.length} Employee${list.length===1?"":"s"}`;
   const tb=$("empRows"),tbl=$("empTable"),wrap=tbl?.closest(".ef-table-wrap");tb.replaceChildren();
   if(!list.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No employees recorded yet.");td.colSpan=9;tr.append(td);tb.append(tr);empBulk?.bindTable(tbl,{anchorEl:wrap,validIds:[]});return;}
   list.forEach(emp=>{
    const tr=el("tr");
    const cTd=el("td","bs-check-col"),cb=el("input","bs-check bs-check-row");cb.type="checkbox";cb.dataset.bsId=String(emp.employee_id);cb.setAttribute("aria-label",`Select employee ${emp.employee_code||emp.employee_name||emp.employee_id}`);cTd.append(cb);
    const stTd=el("td");stTd.append(el("span","ef-status-badge is-"+String(emp.status||"Active").toLowerCase(),emp.status||"Active"));
    const aTd=el("td");const ed=el("button","ldm-act-btn is-edit","Edit");ed.type="button";
    ed.onclick=()=>{
     editId=emp.employee_id;$("empFormTitle").textContent=`EDIT EMPLOYEE (${emp.employee_code})`;
     $("emp_name").value=emp.employee_name||"";$("emp_dept").value=emp.department||"";$("emp_desig").value=emp.designation||"";
     $("emp_mobile").value=emp.mobile_number||"";$("emp_email").value=emp.email||"";$("emp_status").value=emp.status||"Active";
    };
    aTd.append(ed);
    tr.append(cTd,el("td","ldm-mono",emp.employee_code||"—"),el("td","ldm-strong",emp.employee_name||"—"),el("td","",emp.department||"—"),el("td","",emp.designation||"—"),el("td","ldm-mono",emp.mobile_number||"—"),el("td","",emp.branch_name||"—"),stTd,aTd);
    tb.append(tr);
   });
   empBulk?.bindTable(tbl,{anchorEl:wrap,validIds:list.map(e=>e.employee_id)});
  }catch(err){setBanner(banner,err.message||"Failed to load Employee Master.","error");}
 }

 $("empForm").addEventListener("submit",ev=>{
  ev.preventDefault();
  const btn=$("empSaveBtn");
  withBtnLock(btn,"Saving...",async()=>{
   try{
    const res=await api("/api/employees/save",{
     employee_id:editId||undefined,
     employee_name:$("emp_name").value.trim(),
     department:$("emp_dept").value.trim(),
     designation:$("emp_desig").value.trim(),
     mobile_number:$("emp_mobile").value.trim(),
     email:$("emp_email").value.trim(),
     status:$("emp_status").value
    });
    if(!res?.success)return;
    clearEmp();
    setBanner(banner,`Employee ${res.employee?.employee_code||""} saved.`,"info");
    await loadEmp();
   }catch(err){setBanner(banner,err.message||"Failed to save employee.","error");}
  });
 });

 loadEmp();
}

function openVehicleSubForm(code,title,fnName,opts={}){
 if(!cid())return;
 if(erpWindowManager.shouldAutoNewTab(code,opts)){
  window.erpLaunchInNewTab?.(code);
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has(code)){
  erpWindowManager.focus(code);
  return;
 }
 const modCode=opts.module||"MST";
 const host=erpWindowManager.mount(code,{title,tcode:code,module:modCode,fresh:true,onClose:opts.onClose});
 if(!host)return;
 const fn=window[fnName];
 if(typeof fn!=="function"){
  host.textContent=`${title} module is unavailable. Reload the ERP page.`;
  return;
 }
 fn({host,api,cid,home,onClose:opts.onClose||(()=>erpWindowManager.close(code)),...opts});
}

function vehicleMasterV2(opts={}){return window.erpVehicleMasterV2?.open?.({forceSameTab:true,...opts});}
function vehicleComplianceMaster(opts={}){return openVehicleSubForm("VHC-02","OPERATION · VHC-02 VEHICLE COMPLIANCE","erpVehicleComplianceForm",{forceSameTab:true,module:"OPS",...opts});}
function vehicleMaintenanceMaster(opts={}){return openVehicleSubForm("VHC-03","OPERATION · VHC-03 VEHICLE MAINTENANCE","erpVehicleMaintenanceForm",{forceSameTab:true,module:"OPS",...opts});}
function vehicleAccountingMaster(opts={}){return openVehicleSubForm("VHC-04","FINANCE · VHC-04 VEHICLE ACCOUNTING","erpVehicleAccountingForm",{forceSameTab:true,module:"FIN",...opts});}
function vehicleMasterRegister(opts={}){return openVehicleSubForm("VHC-REG","MASTER · VHC-REG VEHICLE REGISTER","erpVehicleMasterRegister",{forceSameTab:true,module:"MST",...opts});}

window.erpForms={
 openVehicleMaster:vehicleMasterV2,
 openVehicleCompliance:vehicleComplianceMaster,
 openVehicleMaintenance:vehicleMaintenanceMaster,
 openVehicleAccounting:vehicleAccountingMaster,
 openVehicleRegister:vehicleMasterRegister,
 openBranchMaster:branchMaster,
 openLeadMaster:leadMaster,
 openLeadSourceMaster:leadSourceMaster,
 openCustomerMaster:customerMaster,
 openPartyMaster:partyMaster,
 openEmployeeMaster:employeeMaster,
 openReportWorkspace:reportWorkspace,
 openModuleHome:home,
 openGlMaster:openGlMaster,
 openTaxMaster:openTaxMaster,
 openGstMaster:openGstMaster,
 openTaxComplianceMaster:openTaxComplianceMaster,
 openGstDisplayRegister:openGstDisplayRegister,
 openPurchaseVoucher:openPurchaseVoucher,
 openSalesVoucher:openSalesVoucher
};
 function lookup(inputId,type,addButton){
 let timer;
 const input=$(inputId),box=$(inputId+"Box");
 input.addEventListener("input",()=>{
  clearTimeout(timer);const query=input.value.trim();
  timer=setTimeout(async()=>{
   if(!query){box.hidden=true;return;}
   try{
    const data=await api("/api/lookup-master?type="+type+"&q="+encodeURIComponent(query));
    box.replaceChildren();
    data.values.forEach(value=>{
     const button=el("button","ef-suggestion",value.lookup_value);button.type="button";
     button.onclick=()=>{input.value=value.lookup_value;box.hidden=true;};
     box.append(button);
    });
    box.hidden=!data.values.length;
   }catch{box.hidden=true;}
  },180);
 });
 if(addButton){
  addButton.onclick=async()=>{
   const value=input.value.trim();if(!value){input.focus();return;}
   try{const data=await api("/api/lookup-master",{type,value});input.value=data.value.lookup_value;box.hidden=true;}
   catch(error){console.warn(error.message);}
  };
 }
}
})();