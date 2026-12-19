"use strict";
(()=>{
const $=id=>document.getElementById(id);
const cid=()=>document.documentElement.dataset.activeCompanyId||"";
async function api(url,body,methodOverride){
 const options={cache:"no-store",credentials:"same-origin"};
 const m=methodOverride||(body!==undefined?"POST":"GET");
 if(m!=="GET"&&m!=="HEAD"){
  options.method=m;
  if(body!==undefined){
   options.headers={"Content-Type":"application/json"};
   options.body=JSON.stringify(body);
  }
 }
 const response=await (window.erpPreviewDemo?.fetch||window.fetch)(url,options);
 const ct=(response.headers.get("content-type")||"").toLowerCase();
 if(!ct.includes("application/json")){
  const snippet=await response.text().catch(()=>"");
  const isHtml=/^\s*<!doctype|^\s*<html/i.test(snippet);
  throw Error(
   isHtml
    ? `Server returned an unexpected HTML response (HTTP ${response.status}) for ${url}. Please check backend logs and database connectivity.`
    : (snippet.slice(0,180)||`Invalid non-JSON response (HTTP ${response.status})`)
  );
 }
 const data=await response.json();
 if(!response.ok||!data.success)throw Error(data.message||`REQUEST FAILED (HTTP ${response.status})`);
 return data;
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
 const LAUNCH_MODE_KEY="raja_erp_launch_mode";
 const panes=new Map();
 let order=[];
 let activeKey=null;
 let secondaryKey=null;
 let splitMode=false;
 let wired=false;
 let splitPickerPane=null;

 function getLaunchMode(){
  try{
   const v=localStorage.getItem(LAUNCH_MODE_KEY);
   if(v==="newtab"||v==="split"||v==="tab")return v;
  }catch{}
  return "newtab";
 }

 function setLaunchMode(mode){
  wireControls();
  const m=(mode==="newtab"||mode==="split"||mode==="tab")?mode:"newtab";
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
  {code:"ENQ-01",label:"Enquiry Management",mod:"CRM",tone:"sky"},
  {code:"MST",label:"Master Hub",mod:"MST",tone:"emerald"},
  {code:"CST-01",label:"Customer Master",mod:"MST",tone:"teal"},
  {code:"LSM-01",label:"Lead Source Master",mod:"MST",tone:"amber"},
  {code:"EMP-01",label:"Employee Master",mod:"MST",tone:"violet"},
  {code:"BRN-01",label:"Branch Master",mod:"MST",tone:"teal"},
  {code:"RPT-01",label:"Summary Reports",mod:"RPT",tone:"rose"},
  {code:"OPS",label:"Operations",mod:"OPS",tone:"sky"},
  {code:"FIN",label:"Finance",mod:"FIN",tone:"violet"},
  {code:"HRA",label:"HRA Desk",mod:"HRA",tone:"purple"},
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
    mainBtn.dataset.tip=`Switch to ${meta.tcode} · ${meta.title}`;
    const codeSpan=el("span","erp-win-tab-code",meta.tcode||key);
    const titleSpan=el("span","erp-win-tab-title",meta.title||key);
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
 }

 function clearAll(){
  const container=$("companyModuleContainer");
  panes.forEach(meta=>meta.pane.remove());
  panes.clear();
  order=[];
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


/* ========================================================
   BUTTON LOCK HELPER (single-click responsiveness)
   ======================================================== */
async function withBtnLock(btn,busyText,fn){
 if(!btn)return fn();
 if(btn.dataset.busy==="1")return;
 const prevHtml=btn.innerHTML;
 const prevDis=btn.disabled;
 btn.dataset.busy="1";
 btn.disabled=true;
 if(busyText)btn.textContent=busyText;
 try{return await fn();}
 finally{
  btn.dataset.busy="";
  btn.disabled=prevDis;
  if(busyText)btn.innerHTML=prevHtml;
 }
}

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
 input.type="search";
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
   const result=await api(url);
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
  window.__erpSearchableSelectObserver=new MutationObserver(records=>{
   records.forEach(record=>record.addedNodes.forEach(scan));
  });
  window.__erpSearchableSelectObserver.observe(document.body,{childList:true,subtree:true});
 }
 if(!window.__erpSearchableComboCloseBound){
  window.__erpSearchableComboCloseBound=true;
  document.addEventListener("pointerdown",ev=>{
   document.querySelectorAll(".ef-searchable-select").forEach(wrapper=>{
    if(!wrapper.contains(ev.target)){
     const list=wrapper.querySelector(".ef-searchable-options");
     const input=wrapper.querySelector(".ef-searchable-input");
     if(list)list.hidden=true;
     if(input)input.setAttribute("aria-expanded","false");
    }
   });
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
function renderCrmWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-crm-hub" id="efCrmHub" data-form-code="CRM-HUB">
  <header class="ef-title">
   <span>CRM · CUSTOMER RELATIONSHIP MANAGEMENT</span>
   <span class="erp-form-id-badge">MODULE: CRM</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efCrmTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>

  <nav class="ef-crm-section-nav" aria-label="CRM Sections">
   <button type="button" class="ef-crm-nav-btn" id="crmNavLeadsBtn"><strong>1. Lead Management</strong><small>Entry, Register, Follow-up, Field Visit, Import</small></button>
   <button type="button" class="ef-crm-nav-btn" id="crmNavEnquiryBtn"><strong>2. Enquiry Management</strong><small>Separate Enquiry Entry, Register &amp; Follow-up</small></button>
   <button type="button" class="ef-crm-nav-btn is-active" id="crmNavCustFuBtn"><strong>3. Customer Follow-up</strong><small>Customer account feedback and service history; Lead calling is handled in LDM-01</small></button>
  </nav>

  <div class="ef-toolbar ef-crm-toolbar">
   <button type="button" id="crmAddFollowupBtn" class="ef-crm-followup-btn" data-tip="Log a customer follow-up or feedback remark">+ LOG CUSTOMER FOLLOW-UP</button>
   <button type="button" id="crmRefreshBtn" class="ef-crm-report-link">REFRESH DATA</button>
   <button type="button" id="crmGoReportBtn" class="ef-crm-report-link" data-tip="Open Summary Calculations &amp; Analytics in RPT-01">SUMMARY REPORTS →</button>
  </div>

  <div id="crmFuStatus" class="ldm-status-wrap" aria-live="polite"></div>

  <div class="ef-crm-body ef-crm-compact">
   <section class="ef-crm-card" id="crmFollowupFormCard" hidden>
    <div class="ef-crm-card-head">
     <div><strong>LOG CUSTOMER FOLLOW-UP</strong><small>Select an existing Customer Master account. Lead calling is handled only in Lead Management → Call Verification.</small></div>
    </div>
    <div class="ef-crm-form-grid ef-crm-form-4col">
     <label class="ef-field"><span>CUSTOMER *</span>
      <select id="crmFuSubject" aria-label="Lead or Customer" data-searchable-combo="1">
       <option value="">Search and select an existing Customer...</option>
      </select>
     </label>
     <label class="ef-field"><span>LINKED ENQUIRY NO.</span>
      <select id="crmFuEnquiry" aria-label="Linked Enquiry" data-searchable-combo="1">
       <option value="">General Account / No Specific Enquiry</option>
      </select>
     </label>
     <label class="ef-field"><span>FOLLOW-UP ACTIVITY *</span>
      <select id="crmFuStage" aria-label="Follow-up Activity">
       <option value="">Loading activities...</option>
      </select>
     </label>
     <label class="ef-field"><span>NEXT FOLLOW-UP DATE</span>
      <input id="crmFuDate" type="date">
     </label>
     <label class="ef-field ef-full"><span>CUSTOMER FEEDBACK / FOLLOW-UP NOTE *</span>
      <textarea id="crmFuRemark" rows="2" maxlength="2000" placeholder="Enter call summary, enquiry update, or customer feedback..."></textarea>
     </label>
    </div>
    <div class="ef-crm-form-actions">
     <button type="button" id="crmFuCancelBtn" class="ldm-btn-secondary erp-btn-cancel-clear">CANCEL</button>
     <button type="button" id="crmFuSaveBtn" class="ldm-btn-primary erp-btn-save-clear">SAVE FOLLOW-UP</button>
    </div>
   </section>

   <div class="ef-crm-split-grid">
    <section class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>ACTIVE ENQUIRY &amp; ACCOUNT DESK</strong><small>Active Leads alongside registered Customer Master accounts</small></div>
      <span class="ef-section-pill" id="crmSummaryPill">0 Accounts</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>LEAD / CUSTOMER</th><th>RECORD TYPE / STATUS</th><th>ENQUIRIES</th><th>LATEST ENQUIRY</th><th>ACTION</th></tr></thead>
       <tbody id="crmSummaryRows"></tbody>
      </table>
     </div>
    </section>

    <section class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>FOLLOW-UPS &amp; CUSTOMER FEEDBACK LOG</strong><small>Combined immutable Lead and Customer activity history</small></div>
      <span class="ef-section-pill" id="crmFollowupPill">0 Entries</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>LEAD / CUSTOMER / ENQUIRY</th><th>ACTIVITY &amp; FEEDBACK</th><th>DUE / BY</th><th>ACTION</th></tr></thead>
       <tbody id="crmFollowupRows"></tbody>
      </table>
     </div>
    </section>
   </div>
  </div>
 </section>`;

 $("efCrmTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("crmNavLeadsBtn").onclick=()=>leadMaster();
 $("crmNavEnquiryBtn").onclick=()=>enquiryWorkspace();
 $("crmGoReportBtn").onclick=()=>reportWorkspace();

 const fuCard=$("crmFollowupFormCard");
 const statusBox=$("crmFuStatus");
 let followups=[],customers=[],leads=[],enquiries=[],activities=[];

 function resetFuForm(){
  $("crmFuSubject").value="";
  $("crmFuSubject").dispatchEvent(new Event("change",{bubbles:true}));
  populateEnquiryOptions("");
  $("crmFuRemark").value="";
  $("crmFuDate").value="";
  if(activities.length)$("crmFuStage").value=activities[0];
 }

 $("crmAddFollowupBtn").onclick=()=>{
  fuCard.hidden=!fuCard.hidden;
  setBanner(statusBox,"");
  if(!fuCard.hidden)$("crmFuSubject").focus();
 };
 $("crmFuCancelBtn").onclick=()=>{resetFuForm();fuCard.hidden=true;setBanner(statusBox,"");};

 function populateEnquiryOptions(subjectValue,selectedEnqId){
  const eqSel=$("crmFuEnquiry");
  if(!eqSel)return;
  eqSel.replaceChildren(new Option("General Account / No Specific Enquiry",""));
  if(!subjectValue){eqSel.disabled=true;eqSel.title="Select a Lead or Customer first.";return;}
  const [type,id]=String(subjectValue).split(":");
  const key=Number(id);
  const owned=enquiries.filter(e=>type==="lead"?Number(e.lead_id)===key:Number(e.customer_id)===key);
  eqSel.disabled=false;eqSel.title="";
  if(!owned.length){eqSel.append(new Option("No linked enquiries yet",""));return;}
  owned.forEach(e=>eqSel.append(new Option(`${e.enquiry_number||"ENQ-"+e.enquiry_id} · ${e.commodity_name||e.enquiry_status||"Enquiry"}`,String(e.enquiry_id))));
  if(selectedEnqId)eqSel.value=String(selectedEnqId);
  window.erpRefreshSearchableSelects?.(document.getElementById("efCrmHub"));
 }
 $("crmFuSubject").addEventListener("change",()=>populateEnquiryOptions($("crmFuSubject").value));

 function populateActivityOptions(){
  const sel=$("crmFuStage");
  if(!sel)return;
  const prev=sel.value;
  sel.replaceChildren();
  activities.forEach(a=>sel.append(new Option(a,a)));
  if(prev&&activities.includes(prev))sel.value=prev;
 }

 function renderFollowups(){
  const tbody=$("crmFollowupRows");
  const pill=$("crmFollowupPill");
  if(pill)pill.textContent=`${followups.length} ${followups.length===1?"Entry":"Entries"}`;
  if(!tbody)return;
  tbody.replaceChildren();
  if(!followups.length){
   const tr=el("tr"),td=el("td","","NO CUSTOMER FOLLOW-UPS LOGGED YET. CLICK '+ LOG CUSTOMER FOLLOW-UP' TO ADD ONE.");
   td.colSpan=4;tr.append(td);tbody.append(tr);return;
  }
  followups.forEach(f=>{
   const tr=el("tr");
   const cTd=el("td");
   const cName=f.customer_name||`Customer #${f.customer_id}`;
   const cCode=f.customer_code?`${f.customer_code} · `:"";
   cTd.append(el("strong","",cCode+cName),el("small","ef-crm-sub",f.enquiry_number||"General Account"));
   const rTd=el("td");
   const badge=el("span","ef-status-badge "+(f.is_done?"is-won":"is-open"),f.is_done?`${f.activity_type} · Done`:f.activity_type);
   rTd.append(badge,el("div","ef-crm-remark",f.remarks||""));
   const mTd=el("td");
   mTd.append(el("div","ef-crm-sub",f.next_followup_date?`Due: ${f.next_followup_date}`:"No reminder"),el("small","ef-crm-sub",f.logged_by||""));
   const aTd=el("td","ef-branch-actions");
   if(f.subject_type==="lead"){
    const linkedLead=leads.find(l=>Number(l.lead_id)===Number(f.lead_id));
    const convert=el("button","ldm-act-btn is-view","↗ ENQ");
    convert.type="button";
    convert.title="Convert this followed-up Lead to an Enquiry";
    convert.setAttribute("aria-label",convert.title);
    convert.disabled=!linkedLead||Boolean(linkedLead.is_archived)||["Merged","Duplicate Hold","Duplicate Rejected"].includes(linkedLead.verification_status);
    convert.onclick=()=>{if(!convert.disabled)enquiryWorkspace({initialLead:linkedLead});};
    aTd.append(convert,el("small","ef-crm-sub","Lead history · retained"));
   }else{
    const tog=el("button","ldm-act-btn "+(f.is_done?"is-edit":"is-activate"),f.is_done?"Reopen":"Done");
    tog.type="button";tog.title=f.is_done?"Reopen follow-up":"Mark follow-up done";
    tog.onclick=()=>withBtnLock(tog,"...",async()=>{
     try{await api(`/api/crm/customer-followups/${f.followup_id}/toggle`,{});await loadAllCrm();}
     catch(err){setBanner(statusBox,err.message||"Unable to update follow-up status.","error");}
    });
    const arch=el("button","ldm-act-btn is-delete","Archive");arch.type="button";
    arch.onclick=()=>withBtnLock(arch,"...",async()=>{
     try{await api(`/api/crm/customer-followups/${f.followup_id}/archive`,{});setBanner(statusBox,"Customer follow-up archived (history retained).","info");await loadAllCrm();}
     catch(err){setBanner(statusBox,err.message||"Unable to archive follow-up.","error");}
    });
    aTd.append(tog,arch);
   }
   tr.append(cTd,rTd,mTd,aTd);
   tbody.append(tr);
  });
 }

 function renderCrmDeskRows(){
  const pill=$("crmSummaryPill");
  const records=[
   ...leads.filter(l=>!l.is_archived&&!["Merged","Duplicate Hold","Duplicate Rejected"].includes(l.verification_status)).map(l=>({type:"lead",id:l.lead_id,code:l.lead_code,name:l.company_name||l.contact_person_name||l.lead_code,contact:l.contact_person_name,phone:l.contact_number,address:l.address,status:l.verification_status||"Unverified",record:l})),
   ...customers.filter(c=>!["inactive","blocked"].includes(String(c.customer_status||"").toLowerCase())).map(c=>({type:"customer",id:c.customer_id,code:c.customer_code,name:c.customer_name,contact:c.primary_contact_person,phone:c.mobile_number,address:c.registered_address||c.city,status:c.customer_status||"Active",record:c}))
  ];
  if(pill)pill.textContent=`${records.length} Active Records`;
  const sub=$("crmFuSubject"),prev=sub.value;
  sub.replaceChildren(new Option("Search and select an existing Customer...",""));
  customers.filter(c=>!["inactive","blocked"].includes(String(c.customer_status||"").toLowerCase()))
   .forEach(c=>sub.append(new Option(`CUSTOMER · ${c.customer_code||("CST-"+c.customer_id)} · ${c.customer_name}`,`customer:${c.customer_id}`)));
  sub.value=prev;
  populateEnquiryOptions(sub.value);

  const sBody=$("crmSummaryRows");sBody.replaceChildren();
  if(!records.length){const tr=el("tr"),td=el("td","","NO ACTIVE LEADS OR CUSTOMER ACCOUNTS FOUND.");td.colSpan=5;tr.append(td);sBody.append(tr);return;}
  records.slice(0,100).forEach(r=>{
   const related=enquiries.filter(e=>r.type==="lead"?Number(e.lead_id)===Number(r.id):Number(e.customer_id)===Number(r.id));
   const latest=related[0]?.enquiry_status||(related.length?"Open":"No Enquiry");
   const tr=el("tr"),nameTd=el("td");
   nameTd.append(el("strong","",r.name||"—"),el("small","ef-crm-sub",`${r.code||""} · ${r.contact||"Contact not recorded"} · ${r.phone||"No mobile"}`));
   const typeTd=el("td");
   typeTd.append(el("span","ef-status-badge "+(r.type==="lead"?"is-open":"is-won"),r.type==="lead"?"ACTIVE LEAD":"CUSTOMER ACCOUNT"),el("small","ef-crm-sub",r.status));
   const countTd=el("td","ef-mono",String(related.length));
   const statusTd=el("td");statusTd.append(el("span","ef-status-badge is-"+String(latest).toLowerCase().replace(/\s+/g,"-"),latest));
   const actionTd=el("td","ef-branch-actions");
   const logBtn=el("button","ldm-act-btn is-followup",r.type==="lead"?"☎ CALL":"＋ LOG");logBtn.type="button";
   if(r.type==="lead"){
    logBtn.title="Open the two-level Lead Call Verification workspace";
    logBtn.onclick=()=>leadMaster();
   }else{
    logBtn.title="Log customer follow-up";
    logBtn.onclick=()=>{fuCard.hidden=false;setBanner(statusBox,"");sub.value=`customer:${r.id}`;sub.dispatchEvent(new Event("change",{bubbles:true}));if(related[0])populateEnquiryOptions(sub.value,related[0].enquiry_id);$("crmFuRemark").focus();};
   }
   actionTd.append(logBtn);
   if(r.type==="lead"){
    const convert=el("button","ldm-act-btn is-view","↗ ENQ");convert.type="button";convert.title="Convert this Lead to an Enquiry";
    convert.onclick=()=>enquiryWorkspace({initialLead:r.record});
    actionTd.append(convert);
   }
   tr.append(nameTd,typeTd,countTd,statusTd,actionTd);sBody.append(tr);
  });
 }

 $("crmFuSaveBtn").onclick=()=>{
  const btn=$("crmFuSaveBtn"),subject=$("crmFuSubject").value;
  const [subjectType,subjectId]=String(subject||"").split(":");
  const enquiryId=$("crmFuEnquiry").value?Number($("crmFuEnquiry").value):null;
  const activityType=$("crmFuStage").value,nextDate=$("crmFuDate").value||null,remarks=$("crmFuRemark").value.trim();
  if(subjectType!=="customer"||!Number(subjectId)){setBanner(statusBox,"Select an existing Customer Master account first.","error");$("crmFuSubject").focus();return;}
  if(!activityType){setBanner(statusBox,"Select a valid Follow-up Activity.","error");$("crmFuStage").focus();return;}
  if(!remarks){setBanner(statusBox,"Enter the customer feedback before saving.","error");$("crmFuRemark").focus();return;}
  withBtnLock(btn,"SAVING...",async()=>{
   try{
    const payload={subject_type:"customer",customer_id:Number(subjectId),enquiry_id:enquiryId,activity_type:activityType,next_followup_date:nextDate,remarks};
    const out=await api("/api/crm/customer-followups/save",payload);
    if(!out?.success)return;
    resetFuForm();fuCard.hidden=true;
    setBanner(statusBox,"Customer follow-up saved to database.","info");
    await loadAllCrm();
   }catch(err){setBanner(statusBox,err.message||"Failed to save customer follow-up.","error");}
  });
 };


 async function loadAllCrm(){
  const errors=[];
  const [mRes,cRes,lRes,eRes,fRes]=await Promise.allSettled([
   api("/api/crm/customer-followups/meta"),api("/api/cst/customers"),
   api("/api/leads"),api("/api/enq/enquiries"),api("/api/crm/customer-followups")
  ]);
  if(mRes.status==="fulfilled")activities=mRes.value.activities||[];
  else errors.push("Follow-up Meta: "+(mRes.reason?.message||"unavailable"));
  if(cRes.status==="fulfilled")customers=cRes.value.customers||[];
  else errors.push("Customer Master: "+(cRes.reason?.message||"unavailable"));
  if(lRes.status==="fulfilled")leads=lRes.value.leads||[];
  else errors.push("Lead Management: "+(lRes.reason?.message||"unavailable"));
  if(eRes.status==="fulfilled")enquiries=eRes.value.enquiries||[];
  else errors.push("Enquiries: "+(eRes.reason?.message||"unavailable"));
  if(fRes.status==="fulfilled"){
   followups=fRes.value.followups||[];
   if(!activities.length&&Array.isArray(fRes.value.activities))activities=fRes.value.activities;
  }else errors.push("Follow-ups: "+(fRes.reason?.message||"unavailable"));
  populateActivityOptions();renderCrmDeskRows();renderFollowups();
  window.erpRefreshSearchableSelects?.(document.getElementById("efCrmHub"));
  if(errors.length){console.error("[CRM DATA LOAD]",errors);setBanner(statusBox,errors.map(x=>x.split(":")[0]).join(" · ")+" could not load. Refresh after the server issue is corrected.","error");}
  else setBanner(statusBox,"");
 }

 $("crmRefreshBtn").onclick=()=>withBtnLock($("crmRefreshBtn"),"LOADING...",loadAllCrm);
 loadAllCrm();
}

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
 }

 $("rptRefreshBtn").onclick=loadReportData;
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
 <section class="ef-window ef-ops-hub" id="efOpsHub" data-form-code="OPS-HUB">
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
     <p>Operation handles vehicle placement, Lorry Receipt (LR), live transit tracking &amp; POD execution for confirmed orders.</p>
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
    <div class="ef-ops-card is-blue"><span>MODULE · CRM</span><h3>CRM Workspace</h3><p>Lead Management, Enquiry Management, and Customer Follow-ups &amp; Feedback.</p><button type="button" class="erp-btn erp-btn-primary ef-btn-xs" id="dbQuickCrm">OPEN CRM →</button></div>
    <div class="ef-ops-card is-teal"><span>MODULE · MASTER</span><h3>Centralized Masters</h3><p>Customer Master, Lead Source Master, Employee Master, Branch Master &amp; Supplier status.</p><button type="button" class="erp-btn erp-btn-secondary ef-btn-xs" id="dbQuickMst">OPEN MASTER →</button></div>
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

function renderFinanceWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub" id="efFinHub" data-form-code="FIN-HUB">
  <header class="ef-title">
   <span>FINANCE · BILLING, LEDGERS &amp; CREDIT CONTROL</span>
   <span class="erp-form-id-badge">MODULE: FIN</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efFinTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div>
     <strong>FINANCIAL ACCOUNTING &amp; CREDIT CONTROL</strong>
     <p>Manage freight invoicing, GST tax ledgers, TDS deductions &amp; financial period rules.</p>
    </div>
   </div>
   <div class="ef-ops-grid">
    <div class="ef-ops-card is-blue"><span>01 · RECEIVABLES</span><h3>Freight Tax Invoicing</h3><p>Generate GST-compliant freight bills from POD-verified trips.</p><strong>GST Ready Ledger</strong></div>
    <div class="ef-ops-card is-teal"><span>02 · PAYABLES</span><h3>Vendor &amp; Market Fleet Settlement</h3><p>Track lorry advance, balance hire &amp; TDS deductions for market vehicles.</p><strong>TDS Compliance Active</strong></div>
    <div class="ef-ops-card is-amber"><span>03 · CREDIT</span><h3>Customer Credit Limit Watch</h3><p>Monitor overdue bills and approved credit terms.</p><strong>Credit Exposure Ready</strong></div>
    <div class="ef-ops-card is-purple"><span>04 · RECONCILIATION</span><h3>Bank &amp; Cash Voucher Desk</h3><p>Reconcile NEFT/RTGS receipts, trip advances &amp; branch petty cash.</p><strong>FY Period Locked</strong></div>
   </div>
  </div>
 </section>`;
 $("efFinTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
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

 const masterModuleRegistry=[
  {
   code:"CST-01",title:"Customer Master",
   description:"Central customer register and statutory customer records.",
   tone:"teal",enabled:false,open:()=>customerMaster()
  },
  {
   code:"LSM-01",title:"Lead Source Master",
   description:"Maintain the approved active and inactive lead sources used by CRM Lead Management.",
   tone:"blue",enabled:true,open:()=>leadSourceMaster()
  },
  {
   code:"EMP-01",title:"Employee Master",
   description:"Company employee, department, designation and branch assignment records.",
   tone:"purple",enabled:false,open:()=>employeeMaster()
  },
  {
   code:"BRN-01",title:"Branch Master",
   description:"Company branch offices, addresses and branch access records.",
   tone:"teal",enabled:false,open:()=>branchMaster()
  },
  {
   code:"SUP-01",title:"Supplier Master",
   description:"Supplier requirements and data structure are awaiting final approval.",
   tone:"slate",enabled:false,open:null
  }
 ];

 const moduleCards=masterModuleRegistry.filter(module=>module.enabled).map(module=>`
  <article class="ef-ops-card ef-mst-module-card is-${module.tone}" data-master-code="${module.code}">
   <div class="ef-mst-card-topline">
    <span class="ef-mst-module-code">${module.code}</span>
    <span class="ef-mst-ready-pill"><span aria-hidden="true"></span> READY · ACTIVE</span>
   </div>
   <div class="ef-mst-card-content">
    <h3>${module.title}</h3>
    <p>${module.description}</p>
   </div>
   <button type="button" class="erp-btn erp-btn-primary ef-mst-open-btn" data-master-open="${module.code}">
    <span>OPEN ${module.title.toUpperCase()}</span><span class="ef-mst-open-arrow" aria-hidden="true">↗</span>
   </button>
  </article>
 `).join("");

 host.innerHTML=`
  <section class="ef-window ef-ops-hub ef-mst-hub" id="efMstHub" data-form-code="MST-HUB">
   <header class="ef-title ef-mst-title">
    <div class="ef-mst-title-mark" aria-hidden="true">
     <svg viewBox="0 0 24 24" focusable="false">
      <path d="M4 7.2 12 3l8 4.2v9.6L12 21l-8-4.2z"></path>
      <path d="m4.3 7.3 7.7 4 7.7-4M12 11.3V21M8 5.1l8 4.2"></path>
     </svg>
    </div>
    <span>MASTER <i>•</i> CENTRALIZED MASTER DATA</span>
    <span class="erp-form-id-badge ef-mst-header-badge">MASTER CONTROL</span>
    <div class="ef-header-actions">
     <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efMstTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
    </div>
   </header>

   <div class="ef-crm-body ef-mst-body">
    <section class="ef-mst-executive-banner" aria-label="Centralized master register company context">
     <div class="ef-mst-banner-main">
      <span class="ef-mst-company-icon" aria-hidden="true">
       <svg viewBox="0 0 32 32" focusable="false">
        <path d="M5 26V9l11-5 11 5v17M3 26h26M10 12h3m6 0h3M10 17h3m6 0h3M14 26v-5h4v5"></path>
       </svg>
      </span>
      <div class="ef-mst-banner-copy">
       <span class="ef-mst-eyebrow">MASTER DATA GOVERNANCE</span>
       <strong>${compName} <i>•</i> CENTRALIZED MASTER REGISTERS</strong>
       <p>One controlled register layer for approved company master data, referenced consistently across ERP functions.</p>
      </div>
     </div>
     <div class="ef-mst-banner-context">
      <span class="ef-mst-context-label">ACTIVE WORKING BRANCH</span>
      <strong>${branchName}${branchCode?" · "+branchCode:""}</strong>
      <small>COMPANY-WIDE MASTER CONTROL</small>
     </div>
    </section>

    <div class="ef-mst-section-head">
     <div>
      <span class="ef-mst-section-kicker">MASTER REGISTER DIRECTORY</span>
      <h2>Available Master Modules</h2>
      <p>Only finalized and operational master registers are displayed.</p>
     </div>
     <span class="ef-mst-count-pill"><b>${masterModuleRegistry.filter(module=>module.enabled).length.toString().padStart(2,"0")}</b> ACTIVE REGISTER</span>
    </div>

    <div class="ef-ops-grid ef-mst-grid">
     ${moduleCards}
    </div>
   </div>
  </section>`;

 host.querySelectorAll("[data-master-open]").forEach(button=>{
  button.addEventListener("click",()=>{
   const module=masterModuleRegistry.find(item=>item.code===button.dataset.masterOpen);
   if(module?.enabled&&typeof module.open==="function")module.open();
  });
 });
 $("efMstTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
}

function renderNewCrmWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub ef-crm-clean" id="efCrmNewHub" data-form-code="CRM-HUB">
  <header class="ef-title">
   <span>CRM · BUSINESS DEVELOPMENT WORKSPACE</span>
   <span class="erp-form-id-badge">CRM</span>
   <div class="ef-header-actions"><button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efCrmNewTcode" aria-label="T-Code Quick Jump">${ic("tcode")}</button></div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div><strong>LEAD &amp; ENQUIRY CONTROL CENTER</strong><p>Capture new business, verify calls and move qualified requirements into Enquiry Management.</p></div>
   </div>
   <div class="ef-ops-grid">
    <article class="ef-ops-card is-blue">
     <span>01 · LEAD MANAGEMENT</span><h3>Lead Management</h3>
     <p>New lead entry, Excel import, exact duplicate review, call verification and lead history.</p>
     <button type="button" class="erp-btn erp-btn-primary ef-btn-xs" id="efCrmOpenLeads">OPEN LEAD WORKSPACE →</button>
    </article>
    <article class="ef-ops-card is-teal">
     <span>02 · ENQUIRY MANAGEMENT</span><h3>Enquiry Management</h3>
     <p>Create and manage transport enquiries linked to an existing Lead or Customer.</p>
     <button type="button" class="erp-btn erp-btn-secondary ef-btn-xs" id="efCrmOpenEnquiries">OPEN ENQUIRIES →</button>
    </article>
   </div>
  </div>
 </section>`;
 const t=$("efCrmNewTcode");if(t)t.onclick=()=>window.erpTcodeRouter?.openPalette();
 const l=$("efCrmOpenLeads");if(l)l.onclick=()=>leadMaster({forceReload:true});
 const q=$("efCrmOpenEnquiries");if(q)q.onclick=()=>enquiryWorkspace({forceReload:true});
}

function home(code,opts={}){
 if (!window.erpRequireFinancialPeriod?.()) return;
 const map={
  DB:{title:"DASHBOARD",tcode:"DB",module:"DB",render:renderDashboardWorkspace},
  CRM:{title:"CRM WORKSPACE",tcode:"CRM",module:"CRM",render:renderNewCrmWorkspace},
  MST:{title:"MASTER DATA",tcode:"MST",module:"MST",render:renderCentralizedMasterWorkspace},
  OPS:{title:"OPERATION",tcode:"OPS",module:"OPS",render:renderOpsWorkspace},
  FIN:{title:"FINANCE",tcode:"FIN",module:"FIN",render:renderFinanceWorkspace},
  RPT:{title:"REPORT (RPT-01)",tcode:"RPT-01",module:"RPT",render:renderReportWorkspace},
  HRA:{title:"HRA",tcode:"HRA",module:"HRA",render:renderHraWorkspace}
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
     <table class="ef-table ef-branch-register">
      <thead><tr><th>BRANCH CODE</th><th>BRANCH NAME</th><th>LOCATION</th><th>TYPE</th><th>ACTIONS</th></tr></thead>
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
  const query=$("efBranchSearch").value.trim().toLowerCase();const rows=allBranches.filter(b=>[b.branch_code,b.branch_name,b.billing_name,b.city,b.state].some(v=>String(v||"").toLowerCase().includes(query)));const body=$("efBranchRows");body.replaceChildren();
  if(!rows.length){const tr=el("tr");const td=el("td","","NO BRANCH RECORDS FOUND");td.colSpan=5;tr.append(td);body.append(tr);return;}
  rows.forEach(b=>{const tr=el("tr","ef-branch-row");tr.append(el("td","",b.branch_code||""),el("td","",b.branch_name||""),el("td","",[b.city,b.state].filter(Boolean).join(", ")||"Company address"),el("td","",b.is_default?"HEAD OFFICE":"BRANCH"));const td=el("td","ef-branch-actions");const view=el("button","erp-mini-icon-btn");view.type="button";view.dataset.securityResource="MST_BRANCH";view.dataset.securityAction="VIEW";view.dataset.actionCode="MST-BRANCH-VIEW-003";view.disabled=!window.erpSecurity?.can("MST_BRANCH","VIEW");window.erpSetBtn?.(view,"eye","","View branch details");view.onclick=()=>openBranch(b,"view");const edit=el("button","erp-mini-icon-btn");edit.type="button";edit.dataset.securityResource="MST_BRANCH";edit.dataset.securityAction="EDIT";edit.dataset.actionCode="MST-BRANCH-EDIT-002";edit.disabled=!canEdit();window.erpSetBtn?.(edit,"edit","","Edit branch details");edit.onclick=()=>openBranch(b,"edit");const select=el("button","erp-mini-icon-btn");select.type="button";select.dataset.actionCode="MST-BRANCH-SELECT-004";window.erpSetBtn?.(select,"select","","Set as active working branch");select.onclick=()=>selectBranch(b,select);const access=el("button","erp-mini-icon-btn");access.type="button";access.dataset.securityResource="MST_BRANCH";access.dataset.securityAction="ASSIGN";access.hidden=!canAssign();window.erpSetBtn?.(access,"key","","Manage branch user access");access.onclick=()=>openBranch(b,canEdit()?"edit":"view","access");td.append(view,edit,select,access);tr.append(td);tr.addEventListener("click",ev=>{if(ev.target.closest("button"))return;if(!window.erpSecurity?.can("MST_BRANCH","VIEW")&&!canEdit())return;openBranch(b,canEdit()?"edit":"view");});body.append(tr);});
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
  }catch(error){status(root,error.message,"error");}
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
 $("efBranchRefresh").onclick=()=>load();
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
  return;
 }
 const adaptStatus=(msg,isErr)=>{
  const paneBody=erpWindowManager.getBody("LDM-01");
  if(paneBody)status(paneBody,msg,isErr?"error":"success");
 };
 if(typeof window.erpLeadModule==="function") return window.erpLeadModule({
  api,cid,home,status:adaptStatus,
  onConvertToEnquiry:lead=>enquiryWorkspace({initialLead:lead}),
  ...opts
 });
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
   CRM -> ENQUIRY MANAGEMENT (ENQ-01 — SEPARATE FROM LEAD MANAGEMENT)
   ======================================================== */
function enquiryWorkspace(opts={}){
 if(!cid())return;
 if(!opts.initialLead&&erpWindowManager.shouldAutoNewTab("ENQ-01",opts)){
  window.erpLaunchInNewTab?.("ENQ-01");
  return;
 }
 if(!opts.forceReload&&erpWindowManager.has("ENQ-01")){
  erpWindowManager.focus("ENQ-01");
  if(opts.initialLead)window.erpEnquiryPrefill?.(opts.initialLead);
  return;
 }
 const ic=k=>window.erpIcons?.[k]||"";
 const host=erpWindowManager.mount("ENQ-01",{title:"CRM · ENQUIRY MANAGEMENT",tcode:"ENQ-01",module:"CRM",fresh:true,onClose:opts.onClose});
 if(!host)return;
 host.innerHTML=`
 <section class="ef-window ef-saas-module" id="efEnqHub" data-form-code="ENQ-01">
  <header class="ef-title">
   <span>CRM · ENQUIRY MANAGEMENT (ENQ-01)</span>
   <span class="erp-form-id-badge">MODULE: CRM</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="enqTcodeJump" aria-label="T-Code Quick Jump">${ic("tcode")}</button>
    <button type="button" id="enqCloseBtn" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close">${ic("back")}</button>
   </div>
  </header>
  <div class="ef-company-context ldm-context-bar">
   <div class="ldm-company-meta">
    <span>CRM &gt; ENQUIRY MANAGEMENT · LEADS &amp; CUSTOMERS</span>
    <strong>${document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY"}</strong>
   </div>
   <div class="cst-mode-switch" role="tablist">
    <button type="button" class="cst-mode-btn active" data-enq-view="register">ENQUIRY REGISTER</button>
    <button type="button" class="cst-mode-btn" data-enq-view="entry">ENQUIRY ENTRY</button>
    <button type="button" class="cst-mode-btn" data-enq-view="followups">ENQUIRY FOLLOW-UP</button>
    <button type="button" class="cst-mode-btn" data-enq-view="status">ENQUIRY STATUS</button>
   </div>
   <div class="ldm-top-cta-wrap">
    <button type="button" id="enqNewTopBtn" class="ldm-new-lead-btn">+ NEW ENQUIRY</button>
   </div>
  </div>
  <div id="enqStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>

  <div id="enqRegisterView" class="ef-saas-register-view">
   <div class="ef-register-card">
    <div class="ef-register-card-head">
     <div><h3>ENQUIRY REGISTER</h3><p>Linked to either an active Lead or an existing Customer. Lead conversions retain their original Lead ID and source.</p></div>
     <div class="ldm-inline-actions"><span class="ef-section-pill" id="enqTotalPill">0 Enquiries</span><button type="button" id="enqRefreshBtn" class="ldm-btn-secondary">Refresh</button></div>
    </div>
    <div class="ef-table-wrap">
     <table class="ef-table ef-saas-table">
      <thead><tr><th>Enquiry No.</th><th>Lead / Customer</th><th>Commodity</th><th>Route (Load → Unload)</th><th>Status</th><th>Action</th></tr></thead>
      <tbody id="enqRegRows"></tbody>
     </table>
    </div>
   </div>
  </div>

  <div id="enqEntryView" class="ef-saas-form-view" hidden>
   <form id="enqMiniForm" class="ldm-card-body" novalidate>
    <div class="ef-register-card ldm-section-card">
     <div class="ef-register-card-head">
      <div><h3>NEW ENQUIRY ENTRY</h3><p>Select an active Lead or Customer. Contact details and Lead Source are prefilled from the selected record; use 6-digit PIN codes for loading and unloading points.</p></div>
      <div class="ldm-inline-actions">
       <button type="button" id="enqEntryCancelBtn" class="ldm-btn-secondary">Cancel</button>
       <button type="submit" id="enqEntrySaveBtn" class="ldm-btn-primary">Save Enquiry</button>
      </div>
     </div>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>RECORD TYPE *</span><select id="enq_subject_type"><option value="customer">Existing Customer</option><option value="lead">Active Lead</option></select></label>
      <label class="ef-field"><span>SEARCH LEAD / CUSTOMER *</span><select id="enq_party_id" data-searchable-combo="1"><option value="">Search by ID, company or contact...</option></select></label>
      <label class="ef-field"><span>LEAD SOURCE (AUTO-LINKED)</span><select id="enq_lead_source_id"><option value="">No Lead Source linked</option></select></label>
      <label class="ef-field"><span>COMPANY / CUSTOMER NAME</span><input id="enq_party_name" type="text" readonly></label>
      <label class="ef-field"><span>CONTACT PERSON</span><input id="enq_contact_person" type="text" maxlength="160"></label>
      <label class="ef-field"><span>MOBILE NUMBER</span><input id="enq_mobile" type="tel" maxlength="30"></label>
      <label class="ef-field"><span>EMAIL ADDRESS</span><input id="enq_email" type="email" maxlength="180"></label>
      <label class="ef-field ldm-span-full"><span>ADDRESS / LOCATION</span><textarea id="enq_party_address" rows="2" maxlength="1200"></textarea></label>
      <label class="ef-field"><span>COMMODITY / MATERIAL *</span><input id="enq_commodity" type="text" maxlength="200" placeholder="Enter material / commodity"></label>
      <label class="ef-field"><span>QTY (TONS)</span><input id="enq_qty" type="number" min="0" step="0.01" placeholder="Optional"></label>
      <label class="ef-field"><span>LOADING PIN CODE (6-DIGIT) *</span><input id="enq_lp_pin" type="text" maxlength="6" placeholder="e.g. 411001"></label>
      <label class="ef-field"><span>LOADING CITY</span><input id="enq_lp_city" type="text" maxlength="100" placeholder="Optional"></label>
      <label class="ef-field"><span>LOADING STATE</span><input id="enq_lp_state" type="text" maxlength="100" placeholder="Optional"></label>
      <label class="ef-field"><span>UNLOADING PIN CODE (6-DIGIT) *</span><input id="enq_up_pin" type="text" maxlength="6" placeholder="e.g. 380001"></label>
      <label class="ef-field"><span>UNLOADING CITY</span><input id="enq_up_city" type="text" maxlength="100" placeholder="Optional"></label>
      <label class="ef-field"><span>UNLOADING STATE</span><input id="enq_up_state" type="text" maxlength="100" placeholder="Optional"></label>
     </div>
    </div>
   </form>
  </div>

  <div id="enqFollowupsView" class="ef-saas-register-view" hidden>
   <div class="ef-register-card ldm-section-card">
    <div class="ef-register-card-head">
     <div><h3>LOG ENQUIRY FOLLOW-UP (LINKED TO ENQUIRY ID)</h3><p>Separate from Lead Follow-up and Customer Follow-up.</p></div>
    </div>
    <form id="enqFuForm" novalidate>
     <div class="ldm-grid-3">
      <label class="ef-field"><span>SELECT ENQUIRY *</span><select id="enq_fu_enquiry" data-search-api="/api/enq/enquiries" data-search-kind="enquiries" data-search-placeholder="Type enquiry number or customer..."><option value="">Select Enquiry</option></select></label>
      <label class="ef-field"><span>ACTIVITY *</span><select id="enq_fu_activity"><option value="">Loading...</option></select></label>
      <label class="ef-field"><span>UPDATE STATUS (OPTIONAL)</span>
       <select id="enq_fu_status">
        <option value="">Keep current status</option>
        <option value="Open">Open</option>
        <option value="In Progress">In Progress</option>
        <option value="Quoted">Quoted</option>
        <option value="Won">Won</option>
        <option value="Lost">Lost</option>
        <option value="Closed">Closed</option>
       </select>
      </label>
      <label class="ef-field"><span>FOLLOW-UP DATE</span><input id="enq_fu_date" type="date"></label>
      <label class="ef-field"><span>NEXT FOLLOW-UP DATE</span><input id="enq_fu_next" type="date"></label>
      <label class="ef-field ldm-span-full"><span>REMARKS *</span><textarea id="enq_fu_remarks" rows="2" maxlength="2000" placeholder="Enter enquiry discussion / rate update..."></textarea></label>
     </div>
     <div class="ldm-inline-actions ldm-source-actions">
      <button type="submit" id="enqFuSaveBtn" class="ldm-btn-primary">Save Enquiry Follow-up</button>
     </div>
    </form>
   </div>
   <div class="ef-register-card">
    <div class="ef-register-card-head"><div><h3>ENQUIRY FOLLOW-UP HISTORY</h3></div><span class="ef-section-pill" id="enqFuPill">0 Entries</span></div>
    <div class="ef-table-wrap">
     <table class="ef-table ef-saas-table">
      <thead><tr><th>Enquiry No.</th><th>Customer</th><th>Date</th><th>Activity</th><th>Remarks</th><th>Next Date</th><th>By</th></tr></thead>
      <tbody id="enqFuRows"></tbody>
     </table>
    </div>
   </div>
  </div>

  <div id="enqStatusView" class="ef-saas-register-view" hidden>
   <div class="ef-register-card ldm-section-card">
    <div class="ef-register-card-head"><div><h3>ENQUIRY STATUS OVERVIEW</h3><p>Live distribution of saved enquiries by status.</p></div></div>
    <div id="enqStatusGrid" class="ldm-status-cards"></div>
   </div>
  </div>
 </section>`;

 const root=$("efEnqHub"),banner=$("enqStatusBanner");
 const views={register:$("enqRegisterView"),entry:$("enqEntryView"),followups:$("enqFollowupsView"),status:$("enqStatusView")};
 let enquiries=[],customers=[],leads=[],leadSources=[],enqActivities=[];

 function sw(name){
  Object.entries(views).forEach(([k,v])=>{if(v)v.hidden=k!==name;});
  root.querySelectorAll("[data-enq-view]").forEach(b=>b.classList.toggle("active",b.dataset.enqView===name));
  setBanner(banner,"");
  if(name==="followups")loadEnqFollowups();
  if(name==="status")renderStatusGrid();
 }
 root.querySelectorAll("[data-enq-view]").forEach(b=>b.onclick=()=>sw(b.dataset.enqView));
 $("enqTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("enqCloseBtn").onclick=()=>{if(typeof opts.onClose==="function")opts.onClose();else erpWindowManager.close("ENQ-01");};
 $("enqNewTopBtn").onclick=()=>sw("entry");
 $("enqEntryCancelBtn").onclick=()=>sw("register");
 $("enqRefreshBtn").onclick=()=>withBtnLock($("enqRefreshBtn"),"Loading...",loadEnqAll);

 function renderStatusGrid(){
  const g=$("enqStatusGrid");g.replaceChildren();
  const buckets={};
  enquiries.forEach(e=>{const s=e.enquiry_status||"Open";buckets[s]=(buckets[s]||0)+1;});
  const keys=Object.keys(buckets);
  if(!keys.length){g.append(el("div","ldm-empty-cell","No enquiries recorded yet."));return;}
  keys.forEach(k=>{
   const c=el("div","ldm-kpi is-open ldm-status-card");
   c.append(el("span","",k),el("strong","",String(buckets[k])));
   g.append(c);
  });
 }

 async function loadEnqFollowups(){
  $("enq_fu_date").value=new Date().toISOString().slice(0,10);
  try{
   const res=await api("/api/crm/enquiry-followups");
   enqActivities=res.activities||[];
   const actSel=$("enq_fu_activity");
   actSel.replaceChildren(new Option("Select Activity",""));
   enqActivities.forEach(a=>actSel.append(new Option(a,a)));
   const eqSel=$("enq_fu_enquiry");
   const prev=eqSel.value;
   eqSel.replaceChildren(new Option("Select Enquiry",""));
   enquiries.forEach(e=>eqSel.append(new Option(`${e.enquiry_number||"ENQ-"+e.enquiry_id} · ${e.customer_name||""}`,String(e.enquiry_id))));
   eqSel.value=prev;
   const rows=res.followups||[];
   $("enqFuPill").textContent=`${rows.length} Entries`;
   const tb=$("enqFuRows");tb.replaceChildren();
   if(!rows.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No enquiry follow-ups recorded yet.");td.colSpan=7;tr.append(td);tb.append(tr);return;}
   rows.forEach(f=>{
    const tr=el("tr");
    tr.append(
     el("td","ldm-mono",f.enquiry_number||`#${f.enquiry_id}`),
     el("td","ldm-strong",f.customer_name||"—"),
     el("td","ldm-mono",f.followup_date||"—"),
     el("td","",f.activity_type||"—"),
     el("td","",f.remarks||"—"),
     el("td","ldm-mono",f.next_followup_date||"—"),
     el("td","",f.logged_by||"—")
    );
    tb.append(tr);
   });
  }catch(err){console.error("[ENQUIRY FOLLOW-UP LOAD]",err);setBanner(banner,"Enquiry follow-up history could not be loaded. Please refresh and try again.","error");}
 }

 function populatePartyOptions(selectedId){
  const type=$("enq_subject_type").value,sel=$("enq_party_id"),prev=selectedId!==undefined?String(selectedId||""):sel.value;
  sel.replaceChildren(new Option(type==="lead"?"Select Active Lead":"Select Existing Customer",""));
  const records=type==="lead"?leads.filter(l=>!l.is_archived&&!["Merged","Duplicate Hold","Duplicate Rejected"].includes(l.verification_status)):customers.filter(c=>!["inactive","blocked"].includes(String(c.customer_status||"").toLowerCase()));
  records.forEach(r=>{
   const id=type==="lead"?r.lead_id:r.customer_id,code=type==="lead"?r.lead_code:r.customer_code;
   const name=type==="lead"?(r.company_name||r.contact_person_name):(r.customer_name);
   const contact=type==="lead"?r.contact_person_name:r.primary_contact_person;
   sel.append(new Option(`${code||""} · ${name||""}${contact?" · "+contact:""}`,String(id)));
  });
  sel.value=prev;
  window.erpRefreshSearchableSelects?.(document.getElementById("efEnqHub"));
 }
 function applySelectedParty(){
  const type=$("enq_subject_type").value,id=Number($("enq_party_id").value||0);
  const list=type==="lead"?leads:customers;
  const r=list.find(x=>Number(type==="lead"?x.lead_id:x.customer_id)===id);
  if(!r)return;
  $("enq_party_name").value=type==="lead"?(r.company_name||r.contact_person_name||""):(r.customer_name||"");
  $("enq_contact_person").value=type==="lead"?(r.contact_person_name||""):(r.primary_contact_person||"");
  $("enq_mobile").value=type==="lead"?(r.contact_number||""):(r.mobile_number||"");
  $("enq_email").value=type==="lead"?"":(r.email_address||"");
  $("enq_party_address").value=type==="lead"?(r.address||""):(r.registered_address||"");
  const sourceSel=$("enq_lead_source_id"),sourceId=type==="lead"?Number(r.source_id||0):0;
  sourceSel.disabled=type==="lead";
  if(sourceId&&!Array.from(sourceSel.options).some(o=>Number(o.value)===sourceId)){
   const linkedSource=leadSources.find(x=>Number(x.source_id)===sourceId);
   sourceSel.append(new Option(`${linkedSource?.source_name||r.source_name||r.lead_source||"Linked Lead Source"} · Existing Lead Link`,String(sourceId)));
  }
  sourceSel.value=sourceId?String(sourceId):"";
  sourceSel.dispatchEvent(new Event("change",{bubbles:true}));
 }
 $("enq_subject_type").addEventListener("change",()=>{populatePartyOptions("");$("enq_party_name").value="";$("enq_contact_person").value="";$("enq_mobile").value="";$("enq_email").value="";$("enq_party_address").value="";$("enq_lead_source_id").value="";$("enq_lead_source_id").disabled=$("enq_subject_type").value==="lead";$("enq_lead_source_id").dispatchEvent(new Event("change",{bubbles:true}));});
 $("enq_party_id").addEventListener("change",applySelectedParty);

 async function loadEnqAll(){
  const errs=[];
  const [eRes,cRes,lRes,sRes]=await Promise.allSettled([api("/api/enq/enquiries"),api("/api/cst/customers"),api("/api/leads"),api("/api/lead-sources")]);
  if(eRes.status==="fulfilled")enquiries=eRes.value.enquiries||[];else errs.push("Enquiries: "+(eRes.reason?.message||"error"));
  if(cRes.status==="fulfilled")customers=cRes.value.customers||[];else errs.push("Customers: "+(cRes.reason?.message||"error"));
  if(lRes.status==="fulfilled")leads=lRes.value.leads||[];else errs.push("Leads: "+(lRes.reason?.message||"error"));
  if(sRes.status==="fulfilled")leadSources=sRes.value.sources||[];else errs.push("Lead Sources: "+(sRes.reason?.message||"error"));
  const sourceSel=$("enq_lead_source_id"),oldSource=sourceSel.value;
  sourceSel.replaceChildren(new Option("No Lead Source linked",""));
  leadSources.filter(x=>String(x.status||"Active").toLowerCase()==="active").forEach(x=>sourceSel.append(new Option(`${x.source_name} · ${x.source_code}`,String(x.source_id))));
  sourceSel.value=oldSource;
  populatePartyOptions();
  $("enqTotalPill").textContent=`${enquiries.length} Enquir${enquiries.length===1?"y":"ies"}`;
  const tb=$("enqRegRows");tb.replaceChildren();
  if(!enquiries.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No enquiries found.");td.colSpan=6;tr.append(td);tb.append(tr);}
  else enquiries.forEach(e=>{
   const tr=el("tr"),lp=(e.loading_points&&e.loading_points[0])||{},up=(e.unloading_points&&e.unloading_points[0])||{};
   const route=`${lp.city||lp.pinCode||"—"} → ${up.city||up.pinCode||"—"}`;
   const stTd=el("td");stTd.append(el("span","ef-status-badge is-"+String(e.enquiry_status||"Open").toLowerCase().replace(/\s+/g,"-"),e.enquiry_status||"Open"));
   const aTd=el("td"),fBtn=el("button","ldm-act-btn is-followup","Follow-up");fBtn.type="button";
   fBtn.onclick=()=>{sw("followups");setTimeout(()=>{const x=$("enq_fu_enquiry");if(x){x.value=String(e.enquiry_id);x.dispatchEvent(new Event("change",{bubbles:true}));}},120);};
   aTd.append(fBtn);
   tr.append(el("td","ldm-mono",e.enquiry_number||`ENQ-${e.enquiry_id}`),el("td","ldm-strong",`${e.source_type==="lead"?"LEAD · ":"CUSTOMER · "}${e.customer_name||"—"}`),el("td","",e.commodity_name||"—"),el("td","",route),stTd,aTd);tb.append(tr);
  });
  renderStatusGrid();window.erpRefreshSearchableSelects?.(document.getElementById("efEnqHub"));
  if(errs.length){console.error("[ENQUIRY DATA LOAD]",errs);setBanner(banner,errs.join(" · ")+" could not load. Please refresh after the server issue is corrected.","error");}
  else setBanner(banner,"");
 }
 window.erpEnquiryPrefill=async lead=>{
  if(!lead)return;
  if(!leads.length)await loadEnqAll();
  sw("entry");$("enq_subject_type").value="lead";populatePartyOptions(String(lead.lead_id));
  $("enq_party_id").value=String(lead.lead_id);applySelectedParty();
  if(lead.source_id)$("enq_lead_source_id").value=String(lead.source_id);
  if(lead.company_name)$("enq_party_name").value=lead.company_name;
  if(lead.contact_person_name)$("enq_contact_person").value=lead.contact_person_name;
  if(lead.contact_number)$("enq_mobile").value=lead.contact_number;
  if(lead.address)$("enq_party_address").value=lead.address;
  window.erpRefreshSearchableSelects?.(document.getElementById("efEnqHub"));
  $("enq_commodity").focus();
 };

 $("enqMiniForm").addEventListener("submit",ev=>{
  ev.preventDefault();
  const btn=$("enqEntrySaveBtn");
  const subject_type=$("enq_subject_type").value,party_id=Number($("enq_party_id").value||0);
  const commodity_name=$("enq_commodity").value.trim();
  const lpPin=$("enq_lp_pin").value.trim(),upPin=$("enq_up_pin").value.trim();
  if(!party_id){setBanner(banner,"Select an active Lead or an existing Customer.","error");return;}
  if(!commodity_name){setBanner(banner,"Commodity / Material name is required.","error");return;}
  if(!/^\d{6}$/.test(lpPin)||!/^\d{6}$/.test(upPin)){setBanner(banner,"Valid 6-digit PIN codes are required for both Loading and Unloading points.","error");return;}
  withBtnLock(btn,"Saving...",async()=>{
   try{
    const res=await api("/api/enq/enquiries/save",{
     subject_type,
     customer_id:subject_type==="customer"?party_id:null,
     lead_id:subject_type==="lead"?party_id:null,
     lead_source_id:$("enq_lead_source_id").value||null,
     contact_person:$("enq_contact_person").value.trim(),
     mobile:$("enq_mobile").value.trim(),
     email:$("enq_email").value.trim(),
     party_address:$("enq_party_address").value.trim(),
     commodity_name,
     total_quantity_tons:$("enq_qty").value||null,
     loading_points:[{pinCode:lpPin,city:$("enq_lp_city").value.trim(),state:$("enq_lp_state").value.trim()}],
     unloading_points:[{pinCode:upPin,city:$("enq_up_city").value.trim(),state:$("enq_up_state").value.trim()}]
    });
    if(!res?.success)return;
    $("enqMiniForm").reset();
    $("enq_subject_type").value="customer";populatePartyOptions("");$("enq_party_name").value="";$("enq_contact_person").value="";$("enq_mobile").value="";$("enq_email").value="";$("enq_party_address").value="";$("enq_lead_source_id").value="";$("enq_lead_source_id").disabled=false;
    setBanner(banner,`Enquiry ${res.enquiry?.enquiry_number||"saved"} created.`,"info");
    await loadEnqAll();
    sw("register");
   }catch(err){setBanner(banner,err.message||"Failed to save enquiry.","error");}
  });
 });

 $("enqFuForm").addEventListener("submit",ev=>{
  ev.preventDefault();
  const btn=$("enqFuSaveBtn");
  const enquiry_id=Number($("enq_fu_enquiry").value||0);
  const activity_type=$("enq_fu_activity").value;
  const remarks=$("enq_fu_remarks").value.trim();
  if(!enquiry_id){setBanner(banner,"Select an Enquiry.","error");return;}
  if(!activity_type){setBanner(banner,"Select an Activity.","error");return;}
  if(!remarks){setBanner(banner,"Enter follow-up remarks.","error");return;}
  withBtnLock(btn,"Saving...",async()=>{
   try{
    await api("/api/crm/enquiry-followups/save",{
     enquiry_id,
     activity_type,
     followup_date:$("enq_fu_date").value||undefined,
     next_followup_date:$("enq_fu_next").value||null,
     remarks,
     enquiry_status:$("enq_fu_status").value||undefined
    });
    $("enq_fu_remarks").value="";
    $("enq_fu_next").value="";
    $("enq_fu_status").value="";
    setBanner(banner,"Enquiry follow-up saved.","info");
    await loadEnqAll();
    await loadEnqFollowups();
   }catch(err){setBanner(banner,err.message||"Failed to save enquiry follow-up.","error");}
  });
 });

 loadEnqAll().then(()=>{if(opts.initialLead)window.erpEnquiryPrefill?.(opts.initialLead);});
}

/* ========================================================
   MASTER -> CUSTOMER MASTER (CST-01, CENTRALIZED, CLEAN TAB 04 TABLE)
   ======================================================== */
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
    <button type="button" id="cstRefreshBtn" class="ldm-btn-secondary">Refresh</button>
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
     <table class="ef-table ef-saas-table">
      <thead><tr><th>Code</th><th>Customer Name</th><th>Contact Person</th><th>Mobile</th><th>City</th><th>PAN / GSTIN</th><th>Terms</th><th>Status</th><th>Action</th></tr></thead>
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
 $("cstRefreshBtn").onclick=()=>withBtnLock($("cstRefreshBtn"),"Loading...",loadCst);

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

 async function loadCst(){
  try{
   const res=await api("/api/cst/customers");
   customers=res.customers||[];
   $("cstCountPill").textContent=`${customers.length} Customer${customers.length===1?"":"s"}`;
   const tb=$("cstRegRows");tb.replaceChildren();
   if(!customers.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No customers registered yet.");td.colSpan=9;tr.append(td);tb.append(tr);return;}
   customers.forEach(c=>{
    const tr=el("tr");
    const stTd=el("td");stTd.append(el("span","ef-status-badge is-"+String(c.customer_status||"Active").toLowerCase(),c.customer_status||"Active"));
    const aTd=el("td");const ed=el("button","ldm-act-btn is-edit","Edit");ed.type="button";ed.onclick=()=>openCstForm(c);aTd.append(ed);
    tr.append(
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

 loadCst();
}

/* ========================================================
   MASTER -> EMPLOYEE MASTER (EMP-01)
   ======================================================== */
function employeeMaster(opts={}){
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
     <table class="ef-table ef-saas-table">
      <thead><tr><th>Code</th><th>Name</th><th>Department</th><th>Designation</th><th>Mobile</th><th>Branch</th><th>Status</th><th>Action</th></tr></thead>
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

 async function loadEmp(){
  try{
   const res=await api("/api/employees");
   const list=res.employees||[];
   $("empCountPill").textContent=`${list.length} Employee${list.length===1?"":"s"}`;
   const tb=$("empRows");tb.replaceChildren();
   if(!list.length){const tr=el("tr"),td=el("td","ldm-empty-cell","No employees recorded yet.");td.colSpan=8;tr.append(td);tb.append(tr);return;}
   list.forEach(emp=>{
    const tr=el("tr");
    const stTd=el("td");stTd.append(el("span","ef-status-badge is-"+String(emp.status||"Active").toLowerCase(),emp.status||"Active"));
    const aTd=el("td");const ed=el("button","ldm-act-btn is-edit","Edit");ed.type="button";
    ed.onclick=()=>{
     editId=emp.employee_id;$("empFormTitle").textContent=`EDIT EMPLOYEE (${emp.employee_code})`;
     $("emp_name").value=emp.employee_name||"";$("emp_dept").value=emp.department||"";$("emp_desig").value=emp.designation||"";
     $("emp_mobile").value=emp.mobile_number||"";$("emp_email").value=emp.email||"";$("emp_status").value=emp.status||"Active";
    };
    aTd.append(ed);
    tr.append(el("td","ldm-mono",emp.employee_code||"—"),el("td","ldm-strong",emp.employee_name||"—"),el("td","",emp.department||"—"),el("td","",emp.designation||"—"),el("td","ldm-mono",emp.mobile_number||"—"),el("td","",emp.branch_name||"—"),stTd,aTd);
    tb.append(tr);
   });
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

window.erpForms={
 openBranchMaster:branchMaster,
 openLeadMaster:leadMaster,
 openLeadSourceMaster:leadSourceMaster,
 openEnquiryWorkspace:enquiryWorkspace,
 openCustomerMaster:customerMaster,
 openEmployeeMaster:employeeMaster,
 openReportWorkspace:reportWorkspace,
 openModuleHome:home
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