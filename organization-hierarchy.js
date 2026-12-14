"use strict";
(() => {
    const $ = id => document.getElementById(id);
    const KEY = "rajaERP_organizationHierarchy_preview_v1";
    const TYPES_KEY = "rajaERP_organizationNodeTypes_v1";
    const defaults = [
        {value:"DEPARTMENT",label:"Department",prefix:"DEPT"},
        {value:"ROLE_GROUP",label:"Role Group",prefix:"RGP"},
        {value:"ROLE",label:"Role",prefix:"ROLE"},
        {value:"RANK",label:"Rank",prefix:"RNK"},
        {value:"DESIGNATION",label:"Designation",prefix:"DSG"},
        {value:"POSITION",label:"Position",prefix:"POS"},
        {value:"CUSTOM",label:"Custom Level",prefix:"ORG"}
    ];
    let nodes = read(KEY, []);
    let types = read(TYPES_KEY, defaults);
    const form=$("orgNodeForm"), type=$("orgNodeType"), parent=$("orgParent");
    const name=$("orgNodeName"), code=$("orgNodeCode"), desc=$("orgNodeDescription");
    const message=$("orgMessage"), tree=$("orgTree"), search=$("orgSearch");
    if (!form || !type || !parent || !tree) return;

    function read(key, fallback) {
        try { const value=JSON.parse(localStorage.getItem(key)||"null"); return Array.isArray(value)?value:fallback; }
        catch { return fallback; }
    }
    function save() { localStorage.setItem(KEY,JSON.stringify(nodes)); }
    function typeInfo(value) { return types.find(item=>item.value===value)||{value,label:value,prefix:"ORG"}; }
    function safeText(value) { return String(value??""); }
    function setMessage(text,kind="") { message.textContent=text; message.className=kind; }
    function nextCode(value) {
        const prefix=typeInfo(value).prefix;
        const used=nodes.map(n=>n.code).filter(v=>v.startsWith(prefix+"-"));
        let max=0;
        used.forEach(v=>{const n=Number(v.slice(prefix.length+1));if(Number.isFinite(n))max=Math.max(max,n);});
        return prefix+"-"+String(max+1).padStart(4,"0");
    }
    function refreshTypeOptions() {
        const selected=type.value;
        type.replaceChildren();
        types.forEach(item=>{const o=document.createElement("option");o.value=item.value;o.textContent=item.label;type.append(o);});
        type.value=types.some(t=>t.value===selected)?selected:types[0].value;
    }
    function refreshParentOptions() {
        const selected=parent.value;
        parent.replaceChildren();
        const root=document.createElement("option");root.value="";root.textContent="Company Root";parent.append(root);
        nodes.filter(n=>n.active).forEach(n=>{
            const o=document.createElement("option");o.value=n.id;o.textContent=n.code+" — "+n.name;parent.append(o);
        });
        if(nodes.some(n=>n.id===selected&&n.active)) parent.value=selected;
    }
    function makeNodeCard(node,depth,needle) {
        const children=nodes.filter(n=>n.parentId===node.id);
        const matches=(node.name+" "+node.code+" "+typeInfo(node.type).label).toLowerCase().includes(needle);
        const childCards=children.map(child=>makeNodeCard(child,depth+1,needle)).filter(Boolean);
        if(needle && !matches && !childCards.length) return null;
        const wrap=document.createElement("div");wrap.className="org-node-wrap";wrap.style.setProperty("--org-depth",Math.min(depth,8));
        const card=document.createElement("div");card.className="org-node"+(!node.active?" is-inactive":"");
        const main=document.createElement("div");main.className="org-node-main";
        const title=document.createElement("strong");title.textContent=node.name;
        const meta=document.createElement("small");meta.textContent=typeInfo(node.type).label+" · "+node.code+(node.active?"":" · INACTIVE");
        const details=document.createElement("p");details.textContent=node.description||"No description added.";
        main.append(title,meta,details);
        const actions=document.createElement("div");actions.className="org-node-actions";
        const add=document.createElement("button");add.type="button";add.textContent="ADD CHILD";add.addEventListener("click",()=>{parent.value=node.id;name.focus();});
        const toggle=document.createElement("button");toggle.type="button";toggle.textContent=node.active?"DEACTIVATE":"ACTIVATE";toggle.addEventListener("click",()=>{node.active=!node.active;save();render();refreshParentOptions();});
        const remove=document.createElement("button");remove.type="button";remove.textContent="DELETE";remove.disabled=children.length>0;remove.title=children.length?"Delete or move child nodes first":"Delete node";remove.addEventListener("click",()=>{if(!confirm("Delete "+node.code+" — "+node.name+"?"))return;nodes=nodes.filter(n=>n.id!==node.id);save();render();refreshParentOptions();});
        actions.append(add,toggle,remove);card.append(main,actions);wrap.append(card);
        if(childCards.length){const branch=document.createElement("div");branch.className="org-children";childCards.forEach(el=>branch.append(el));wrap.append(branch);}
        return wrap;
    }
    function render() {
        const needle=search.value.trim().toLowerCase();tree.replaceChildren();
        const roots=nodes.filter(n=>!n.parentId);
        const rendered=roots.map(n=>makeNodeCard(n,0,needle)).filter(Boolean);
        rendered.forEach(el=>tree.append(el));
        if(!rendered.length){const empty=document.createElement("div");empty.className="org-empty";empty.textContent=nodes.length?"No matching organization nodes.":"No organization structure yet. Add your first department or level.";tree.append(empty);}
        $("orgSummary").textContent=nodes.length+" node"+(nodes.length===1?"":"s")+" · "+nodes.filter(n=>n.active).length+" active";
    }
    type.addEventListener("change",()=>{code.value=nextCode(type.value);});
    $("addOrgType").addEventListener("click",()=>{
        const label=prompt("Enter a new organization node type name (e.g. Business Unit):");
        if(!label||!label.trim())return;
        const clean=label.trim().replace(/[^a-z0-9 ]/gi,"").replace(/\s+/g," ");
        const value="CUSTOM_"+clean.toUpperCase().replace(/\s+/g,"_");
        if(types.some(t=>t.value===value)){setMessage("This node type already exists.","error");return;}
        const prefix=clean.toUpperCase().replace(/[^A-Z0-9]+/g,"").slice(0,6)||"ORG";
        types.push({value,label:clean,prefix});localStorage.setItem(TYPES_KEY,JSON.stringify(types));
        refreshTypeOptions();type.value=value;code.value=nextCode(value);setMessage("New node type added.","success");
    });
    form.addEventListener("submit",event=>{
        event.preventDefault();
        const nodeName=name.value.trim(),nodeCode=code.value.trim().toUpperCase();
        if(!nodeName||!nodeCode){setMessage("Name and code are required.","error");return;}
        if(nodes.some(n=>n.code.toLowerCase()===nodeCode.toLowerCase())){setMessage("This code already exists. Use a unique code.","error");return;}
        const parentId=parent.value||null;
        if(parentId&&!nodes.some(n=>n.id===parentId&&n.active)){setMessage("Select a valid active parent node.","error");return;}
        nodes.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now())+"-"+Math.random().toString(16).slice(2),type:type.value,parentId,name:nodeName,code:nodeCode,description:desc.value.trim(),active:$("orgNodeActive").checked,createdAt:new Date().toISOString()});
        save();form.reset();code.dataset.touched="";$("orgNodeActive").checked=true;code.value=nextCode(type.value);refreshParentOptions();render();setMessage("Node added to this browser preview.","success");
    });
    $("resetOrgNode").addEventListener("click",()=>{form.reset();code.dataset.touched="";$("orgNodeActive").checked=true;code.value=nextCode(type.value);setMessage("");});
    name.addEventListener("input",()=>{if(!code.dataset.touched)code.value=nextCode(type.value);});
    code.addEventListener("input",()=>{code.dataset.touched="true";});
    search.addEventListener("input",render);
    refreshTypeOptions();refreshParentOptions();code.value=nextCode(type.value);render();
})();