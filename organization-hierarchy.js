"use strict";
(() => {
    const $ = id => document.getElementById(id);
    const companySelect=$("orgCompanySelect"), form=$("orgNodeForm"), typeSelect=$("orgNodeType");
    const parentSelect=$("orgParent"), nodeName=$("orgNodeName"), nodeCode=$("orgNodeCode");
    const nodeDesc=$("orgNodeDescription"), tree=$("orgTree"), search=$("orgSearch");
    const personForm=$("orgPersonForm"), employeeName=$("orgEmployeeName"), employeeCode=$("orgEmployeeCode");
    const employeeNode=$("orgEmployeeNode"), managerSelect=$("orgManager"), linkedUser=$("orgLinkedUser");
    let types=[],nodes=[],people=[],users=[],editingNodeId=null,editingEmployeeId=null,busy=false;

    async function api(url,body) {
        const response=await fetch(url,body===undefined?{cache:"no-store"}:{
            method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"
        });
        let result;try{result=await response.json();}catch{throw new Error("SERVER RESPONSE INVALID");}
        if(!response.ok||!result.success)throw new Error(result.message||"REQUEST FAILED");
        return result;
    }
    function msg(id,text,kind=""){const n=$(id);n.textContent=text;n.className=kind;}
    function cid(){return Number(companySelect.value);}
    function selectedType(){return types.find(t=>t.node_type_id===typeSelect.value);}
    function makeCode(prefix,collection,field){
        const used=collection.map(x=>String(x[field]||"")).filter(x=>x.startsWith(prefix+"-"));
        const max=used.reduce((m,x)=>Math.max(m,Number(x.slice(prefix.length+1))||0),0);
        return prefix+"-"+String(max+1).padStart(4,"0");
    }
    function refreshTypes(){
        const prev=typeSelect.value;typeSelect.replaceChildren();
        types.filter(t=>t.is_active).forEach(t=>{const o=document.createElement("option");o.value=t.node_type_id;o.textContent=t.type_label;typeSelect.append(o);});
        if(types.some(t=>t.node_type_id===prev&&t.is_active))typeSelect.value=prev;
        if(!typeSelect.value&&typeSelect.options.length)typeSelect.selectedIndex=0;
        const t=selectedType();if(t&&!editingNodeId)nodeCode.value=makeCode(t.code_prefix,nodes,"node_code");
    }
    function refreshSelectors(){
        const currentParent=parentSelect.value,currentNode=employeeNode.value,currentManager=managerSelect.value,currentUser=linkedUser.value;
        parentSelect.replaceChildren();const root=document.createElement("option");root.value="";root.textContent="Company Root";parentSelect.append(root);
        nodes.filter(n=>n.is_active&&n.node_id!==editingNodeId).forEach(n=>{const o=document.createElement("option");o.value=n.node_id;o.textContent=n.node_code+" — "+n.node_name;parentSelect.append(o);});
        if([...parentSelect.options].some(o=>o.value===currentParent))parentSelect.value=currentParent;
        employeeNode.replaceChildren();const empty=document.createElement("option");empty.value="";empty.textContent="Select a node";employeeNode.append(empty);
        nodes.filter(n=>n.is_active).forEach(n=>{const o=document.createElement("option");o.value=n.node_id;o.textContent=n.node_code+" — "+n.node_name;employeeNode.append(o);});
        if([...employeeNode.options].some(o=>o.value===currentNode))employeeNode.value=currentNode;
        managerSelect.replaceChildren();const noManager=document.createElement("option");noManager.value="";noManager.textContent="No reporting manager";managerSelect.append(noManager);
        people.filter(p=>p.is_active&&p.employee_id!==editingEmployeeId).forEach(p=>{const o=document.createElement("option");o.value=p.employee_id;o.textContent=p.employee_code+" — "+p.full_name;managerSelect.append(o);});
        if([...managerSelect.options].some(o=>o.value===currentManager))managerSelect.value=currentManager;
        linkedUser.replaceChildren();const noUser=document.createElement("option");noUser.value="";noUser.textContent="Not linked";linkedUser.append(noUser);
        users.forEach(u=>{const o=document.createElement("option");o.value=u.user_id;o.textContent=u.full_name+" ("+u.username+")";linkedUser.append(o);});
        if([...linkedUser.options].some(o=>o.value===currentUser))linkedUser.value=currentUser;
    }
    function renderNode(node,needle){
        const children=nodes.filter(n=>n.parent_node_id===node.node_id);
        const match=(node.node_name+" "+node.node_code+" "+node.type_label).toLowerCase().includes(needle);
        const childEls=children.map(n=>renderNode(n,needle)).filter(Boolean);
        if(needle&&!match&&!childEls.length)return null;
        const wrap=document.createElement("div"),card=document.createElement("div");wrap.className="org-node-wrap";card.className="org-node"+(!node.is_active?" is-inactive":"");
        const main=document.createElement("div");main.className="org-node-main";
        const title=document.createElement("strong");title.textContent=node.node_name;
        const meta=document.createElement("small");meta.textContent=node.type_label+" · "+node.node_code+(node.is_active?"":" · INACTIVE");
        const description=document.createElement("p");description.textContent=node.description||"No description added.";
        main.append(title,meta,description);
        const actions=document.createElement("div");actions.className="org-node-actions";
        const add=document.createElement("button");add.type="button";add.textContent="ADD CHILD";add.addEventListener("click",()=>{parentSelect.value=node.node_id;nodeName.focus();});
        const edit=document.createElement("button");edit.type="button";edit.textContent="EDIT";edit.addEventListener("click",()=>editNode(node));
        const toggle=document.createElement("button");toggle.type="button";toggle.textContent=node.is_active?"DEACTIVATE":"ACTIVATE";toggle.addEventListener("click",()=>changeNodeStatus(node));
        const del=document.createElement("button");del.type="button";del.textContent="DELETE";del.addEventListener("click",()=>deleteNode(node));
        actions.append(add,edit,toggle,del);card.append(main,actions);wrap.append(card);
        if(childEls.length){const branch=document.createElement("div");branch.className="org-children";childEls.forEach(el=>branch.append(el));wrap.append(branch);}
        return wrap;
    }
    function renderNodes(){
        tree.replaceChildren();const needle=search.value.trim().toLowerCase();
        const roots=nodes.filter(n=>!n.parent_node_id).map(n=>renderNode(n,needle)).filter(Boolean);
        roots.forEach(n=>tree.append(n));
        if(!roots.length){const empty=document.createElement("div");empty.className="org-empty";empty.textContent=nodes.length?"No matching organization nodes.":"No organization nodes yet. Add a department or any custom level.";tree.append(empty);}
        $("orgSummary").textContent=nodes.length+" nodes · "+nodes.filter(n=>n.is_active).length+" active";
        refreshSelectors();
    }
    async function loadCompanyData(){
        if(!cid())return;
        busy=true;try{
            const r=await api("/api/admin/organization/data?companyId="+encodeURIComponent(cid()));
            types=r.types||[];nodes=r.nodes||[];people=r.people||[];users=r.users||[];
            refreshTypes();renderNodes();renderPeople();resetPerson(false);resetNode(false);
            msg("orgMessage","Company data loaded from database.","success");
        }catch(err){msg("orgMessage",err.message,"error");}
        finally{busy=false;}
    }
    async function loadCompanies(){
        try{
            const r=await api("/api/admin/organization/companies");
            companySelect.replaceChildren();
            r.companies.forEach(c=>{const o=document.createElement("option");o.value=c.company_id;o.textContent=c.company_legal_name;companySelect.append(o);});
            if(!r.companies.length){const o=document.createElement("option");o.value="";o.textContent="No registered companies";companySelect.append(o);return;}
            await loadCompanyData();
        }catch(err){companySelect.replaceChildren();const o=document.createElement("option");o.textContent="Unable to load companies";companySelect.append(o);msg("orgMessage",err.message,"error");}
    }
    function resetNode(clearMessage=true){
        form.reset();editingNodeId=null;nodeCode.dataset.manual="";refreshSelectors();refreshTypes();
        if(clearMessage)msg("orgMessage","");
        $("saveOrgNode").textContent="ADD TO STRUCTURE";
    }
    function editNode(n){
        editingNodeId=n.node_id;typeSelect.value=n.node_type_id;nodeName.value=n.node_name;nodeCode.value=n.node_code;nodeDesc.value=n.description||"";
        refreshSelectors();parentSelect.value=n.parent_node_id||"";$("orgNodeActive").checked=n.is_active;
        $("saveOrgNode").textContent="UPDATE NODE";msg("orgMessage","Editing "+n.node_code+".");
    }
    async function changeNodeStatus(n){
        try{await api("/api/admin/organization/nodes/status",{companyId:cid(),nodeId:n.node_id,isActive:!n.is_active});await loadCompanyData();}
        catch(err){msg("orgMessage",err.message,"error");}
    }
    async function deleteNode(n){
        if(!confirm("Delete "+n.node_code+" — "+n.node_name+"?"))return;
        try{await api("/api/admin/organization/nodes/delete",{companyId:cid(),nodeId:n.node_id});await loadCompanyData();}
        catch(err){msg("orgMessage",err.message,"error");}
    }
    function renderPeople(){
        const body=$("orgPeopleBody");body.replaceChildren();
        people.forEach(p=>{
            const tr=document.createElement("tr");
            [p.employee_code+" · "+p.full_name,p.assigned_node_name||"Not assigned",p.manager_name||"—",p.linked_user_id?(users.find(u=>u.user_id===p.linked_user_id)?.username||"Linked"):"—",p.is_active?"ACTIVE":"INACTIVE"].forEach(value=>{const td=document.createElement("td");td.textContent=value;tr.append(td);});
            const td=document.createElement("td"),edit=document.createElement("button"),toggle=document.createElement("button");
            edit.type="button";edit.textContent="EDIT";edit.addEventListener("click",()=>editPerson(p));
            toggle.type="button";toggle.textContent=p.is_active?"DEACTIVATE":"ACTIVATE";toggle.addEventListener("click",()=>changePersonStatus(p));
            td.append(edit,toggle);tr.append(td);body.append(tr);
        });
        if(!people.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=6;td.textContent="No employees added for this company.";td.className="org-empty";tr.append(td);body.append(tr);}
        refreshSelectors();
    }
    function resetPerson(clearMessage=true){
        personForm.reset();editingEmployeeId=null;employeeCode.dataset.manual="";
        refreshSelectors();employeeCode.value=makeCode("EMP",people,"employee_code");
        if(clearMessage)msg("orgPersonMessage","");
    }
    function editPerson(p){
        editingEmployeeId=p.employee_id;employeeName.value=p.full_name;employeeCode.value=p.employee_code;
        linkedUser.value=p.linked_user_id||"";employeeNode.value=p.node_id||"";managerSelect.value=p.manager_employee_id||"";
        refreshSelectors();employeeNode.value=p.node_id||"";managerSelect.value=p.manager_employee_id||"";
        msg("orgPersonMessage","Editing "+p.employee_code+".");
    }
    async function changePersonStatus(p){
        try{await api("/api/admin/organization/people/status",{companyId:cid(),employeeId:p.employee_id,isActive:!p.is_active});await loadCompanyData();}
        catch(err){msg("orgPersonMessage",err.message,"error");}
    }

    companySelect.addEventListener("change",loadCompanyData);
    typeSelect.addEventListener("change",()=>{const t=selectedType();if(t&&!editingNodeId)nodeCode.value=makeCode(t.code_prefix,nodes,"node_code");});
    $("addOrgType").addEventListener("click",async()=>{
        const label=prompt("New organization level name (e.g. Business Unit):");if(!label||!label.trim())return;
        const clean=label.trim(),prefix=(prompt("Code prefix (2-10 letters/numbers):",clean.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6)||"ORG")||"").trim().toUpperCase();
        const code=clean.toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_|_$/g,"").slice(0,38);
        try{await api("/api/admin/organization/types",{companyId:cid(),label:clean,prefix,code:"CUSTOM_"+code});await loadCompanyData();msg("orgMessage","New organization level saved.","success");}
        catch(err){msg("orgMessage",err.message,"error");}
    });
    form.addEventListener("submit",async e=>{
        e.preventDefault();const t=selectedType();if(!t)return msg("orgMessage","Select a node type.","error");
        try{
            await api("/api/admin/organization/nodes",{companyId:cid(),nodeId:editingNodeId,typeId:t.node_type_id,parentId:parentSelect.value||null,name:nodeName.value,code:nodeCode.value,description:nodeDesc.value});
            await loadCompanyData();msg("orgMessage",editingNodeId?"Node updated in database.":"Node saved in database.","success");
        }catch(err){msg("orgMessage",err.message,"error");}
    });
    $("resetOrgNode").addEventListener("click",()=>resetNode());
    nodeName.addEventListener("input",()=>{const t=selectedType();if(t&&!nodeCode.dataset.manual&&!editingNodeId)nodeCode.value=makeCode(t.code_prefix,nodes,"node_code");});
    nodeCode.addEventListener("input",()=>{nodeCode.dataset.manual="1";});
    search.addEventListener("input",renderNodes);
    personForm.addEventListener("submit",async e=>{
        e.preventDefault();
        try{
            await api("/api/admin/organization/people",{companyId:cid(),employeeId:editingEmployeeId,fullName:employeeName.value,employeeCode:employeeCode.value,linkedUserId:linkedUser.value||null,nodeId:employeeNode.value,managerEmployeeId:managerSelect.value||null});
            await loadCompanyData();msg("orgPersonMessage","Employee and reporting assignment saved in database.","success");
        }catch(err){msg("orgPersonMessage",err.message,"error");}
    });
    $("resetOrgPerson").addEventListener("click",()=>resetPerson());
    loadCompanies();
})();