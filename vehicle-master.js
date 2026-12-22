"use strict";

(() => {
  const esc = value => String(value ?? "");
  const dateTime = value => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const actor = (name, id) => name || (id ? "User " + id : "—");

  window.erpVehicleMaster = function ({ host, api, home, ...opts } = {}) {
    if (!host || typeof api !== "function") return;
    const state = { vehicles: [], manufacturers: [], editingVehicle: null, editingManufacturer: null, vehicleMode: "edit", manufacturerMode: "edit" };
    host.innerHTML = `
      <section class="ef-window gen001-window" id="gen001VehicleMaster" data-form-code="GEN-001" data-resource-code="MST_VEHICLE">
        <header class="ef-title gen001-title">
          <div><span class="gen001-kicker">MASTER DATA / FLEET FOUNDATION</span><strong>VEHICLE IDENTITY MASTER</strong></div>
          <span class="gen001-code">GEN-001</span>
          <div class="gen001-header-actions"><button type="button" class="gen001-btn gen001-btn-light" data-gen-action="refresh">REFRESH</button><button type="button" class="gen001-btn gen001-btn-light" data-gen-action="close">CLOSE</button></div>
        </header>
        <div class="gen001-context"><span>ACTIVE COMPANY</span><strong id="gen001CompanyName"></strong><small>Permanent identity register · Company-wide master data</small></div>
        <nav class="gen001-main-tabs" role="tablist" aria-label="Vehicle master sections">
          <button type="button" class="is-active" role="tab" aria-selected="true" data-gen-tab="vehicles">01 · VEHICLE REGISTER</button>
          <button type="button" role="tab" aria-selected="false" data-gen-tab="manufacturers">02 · REFERENCE MASTERS</button>
        </nav>
        <div class="gen001-status" id="gen001Status" role="status" aria-live="polite"></div>
        <section class="gen001-panel" data-gen-panel="vehicles">
          <div class="gen001-section-heading"><div><span class="gen001-eyebrow">GEN-001 / VEHICLE REGISTER</span><h2>Registered Vehicles</h2><p>Search, inspect and maintain permanent vehicle identity records.</p></div><button type="button" class="gen001-btn gen001-btn-primary" data-gen-action="new-vehicle">+ ADD NEW VEHICLE</button></div>
          <div class="gen001-filterbar"><label class="gen001-search"><span>Search</span><input id="gen001VehicleSearch" type="search" placeholder="Vehicle code, registration, chassis, engine, manufacturer or model"></label><label class="gen001-filter"><span>Record status</span><select id="gen001VehicleStatus"><option value="">All records</option><option value="Active">Active</option><option value="Inactive">Inactive</option></select></label><span class="gen001-count" id="gen001VehicleCount">0 RECORDS</span></div>
          <div class="gen001-table-wrap"><table class="gen001-table"><thead><tr><th>VEHICLE CODE</th><th>REGISTRATION NUMBER</th><th>MANUFACTURER / MODEL</th><th>YEAR</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody id="gen001VehicleRows"><tr><td colspan="6" class="gen001-empty">Loading vehicle register…</td></tr></tbody></table></div>
          <section class="gen001-form-shell" id="gen001VehicleFormShell" hidden>
            <div class="gen001-form-heading"><div><span class="gen001-eyebrow">GEN-001 · VEHICLE IDENTITY</span><h3 id="gen001VehicleFormTitle">Add New Vehicle</h3><p>Enter only permanent identity and manufacturer details in this master.</p></div><span class="gen001-code-chip">GEN-001</span></div>
            <form id="gen001VehicleForm" novalidate>
              <section class="gen001-group"><div class="gen001-group-head"><span class="gen001-group-number">01</span><div><h4>Vehicle Identification</h4><p>Permanent identifiers used to recognise this vehicle.</p></div></div><div class="gen001-grid">
                <label class="gen001-field"><span>Vehicle Code</span><input id="gen001VehicleCode" readonly placeholder="Generated on save"><small>System generated · Permanent · Read only</small></label>
                <label class="gen001-field"><span>Registration Number <b>*</b></span><input id="gen001Registration" maxlength="40" required placeholder="e.g. WB73A1234"><small>Enter the official registration number.</small></label>
                <label class="gen001-field"><span>Chassis Number <b>*</b></span><input id="gen001Chassis" maxlength="80" required placeholder="Enter chassis number"></label>
                <label class="gen001-field"><span>Engine Number <b>*</b></span><input id="gen001Engine" maxlength="80" required placeholder="Enter engine number"></label>
              </div></section>
              <section class="gen001-group"><div class="gen001-group-head"><span class="gen001-group-number">02</span><div><h4>Manufacturer &amp; Model Details</h4><p>Select a saved manufacturer reference and enter model identity.</p></div></div><div class="gen001-grid">
                <label class="gen001-field"><span>Manufacturer <b>*</b></span><div class="gen001-inline-field"><select id="gen001Manufacturer" required><option value="">Loading manufacturers…</option></select><button type="button" class="gen001-btn gen001-btn-outline" data-gen-action="quick-manufacturer">+ ADD NEW</button></div><small>Database-driven reference; stored by Manufacturer ID.</small></label>
                <label class="gen001-field"><span>Model Name <b>*</b></span><input id="gen001Model" maxlength="120" required placeholder="Enter model name"></label>
                <label class="gen001-field"><span>Variant</span><input id="gen001Variant" maxlength="120" placeholder="Optional variant"></label>
                <label class="gen001-field"><span>Manufacturing Year <b>*</b></span><input id="gen001Year" type="number" min="1900" max="${new Date().getFullYear()+1}" step="1" required placeholder="YYYY"></label>
                <label class="gen001-field"><span>Colour</span><input id="gen001Colour" maxlength="60" placeholder="Optional colour"></label>
              </div></section>
              <section class="gen001-group gen001-audit-group"><div class="gen001-group-head"><span class="gen001-group-number">03</span><div><h4>Record Control &amp; Audit</h4><p>System-controlled record history. Audit fields cannot be edited manually.</p></div></div><div class="gen001-grid">
                <label class="gen001-field"><span>Record Status</span><select id="gen001VehicleRecordStatus"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></label>
                <label class="gen001-field"><span>Created At</span><input id="gen001CreatedAt" readonly value="Assigned by system"></label>
                <label class="gen001-field"><span>Created By</span><input id="gen001CreatedBy" readonly value="Assigned by system"></label>
                <label class="gen001-field"><span>Modified At</span><input id="gen001ModifiedAt" readonly value="Assigned by system"></label>
                <label class="gen001-field"><span>Modified By</span><input id="gen001ModifiedBy" readonly value="Assigned by system"></label>
              </div></section>
              <div class="gen001-form-actions"><span class="gen001-required-note">* Required fields</span><div><button type="button" class="gen001-btn gen001-btn-outline" data-gen-action="cancel-vehicle">CANCEL</button><button type="submit" class="gen001-btn gen001-btn-primary" id="gen001VehicleSave">SAVE VEHICLE</button></div></div>
            </form>
          </section>
        </section>
        <section class="gen001-panel" data-gen-panel="manufacturers" hidden>
          <div class="gen001-section-heading"><div><span class="gen001-eyebrow">GEN-001 / REFERENCE MASTERS</span><h2>Manufacturer Register</h2><p>Maintain the company manufacturer reference list separately from vehicle records.</p></div><button type="button" class="gen001-btn gen001-btn-primary" data-gen-action="new-manufacturer">+ ADD MANUFACTURER</button></div>
          <div class="gen001-filterbar"><label class="gen001-search"><span>Search manufacturer</span><input id="gen001ManufacturerSearch" type="search" placeholder="Manufacturer code or name"></label><label class="gen001-filter"><span>Record status</span><select id="gen001ManufacturerStatus"><option value="">All records</option><option value="Active">Active</option><option value="Inactive">Inactive</option></select></label><span class="gen001-count" id="gen001ManufacturerCount">0 RECORDS</span></div>
          <div class="gen001-table-wrap"><table class="gen001-table"><thead><tr><th>MANUFACTURER CODE</th><th>MANUFACTURER NAME</th><th>STATUS</th><th>CREATED AT</th><th>ACTIONS</th></tr></thead><tbody id="gen001ManufacturerRows"><tr><td colspan="5" class="gen001-empty">Loading manufacturer register…</td></tr></tbody></table></div>
          <section class="gen001-form-shell" id="gen001ManufacturerFormShell" hidden>
            <div class="gen001-form-heading"><div><span class="gen001-eyebrow">GEN-001 · REFERENCE MASTER</span><h3 id="gen001ManufacturerFormTitle">Add New Manufacturer</h3><p>Manufacturer codes are generated permanently by the database.</p></div><span class="gen001-code-chip">REFERENCE MASTER</span></div>
            <form id="gen001ManufacturerForm" novalidate><div class="gen001-grid gen001-maker-grid">
              <label class="gen001-field"><span>Manufacturer Code</span><input id="gen001ManufacturerCode" readonly placeholder="Generated on save"><small>System generated · Read only</small></label>
              <label class="gen001-field"><span>Manufacturer Name <b>*</b></span><input id="gen001ManufacturerName" maxlength="120" required placeholder="Enter manufacturer name"></label>
              <label class="gen001-field"><span>Record Status</span><select id="gen001ManufacturerRecordStatus"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></label>
            </div><div class="gen001-form-actions"><span class="gen001-required-note">* Required fields</span><div><button type="button" class="gen001-btn gen001-btn-outline" data-gen-action="cancel-manufacturer">CANCEL</button><button type="submit" class="gen001-btn gen001-btn-primary" id="gen001ManufacturerSave">SAVE MANUFACTURER</button></div></div></form>
          </section>
        </section>
      </section>`;
    const $ = id => host.querySelector("#" + id);
    const status = (message, kind = "") => { const el = $("gen001Status"); el.textContent = message || ""; el.className = "gen001-status" + (kind ? " is-" + kind : ""); };
    $("gen001CompanyName").textContent = document.documentElement.dataset.activeCompanyName || "ACTIVE COMPANY";
    const setTab = name => {
      host.querySelectorAll("[data-gen-tab]").forEach(btn => { const active = btn.dataset.genTab === name; btn.classList.toggle("is-active", active); btn.setAttribute("aria-selected", String(active)); });
      host.querySelectorAll("[data-gen-panel]").forEach(panel => { panel.hidden = panel.dataset.genPanel !== name; });
      if (name === "manufacturers") loadManufacturers();
    };
    const setReadOnly = (form, yes) => form.querySelectorAll("input:not([readonly]),select").forEach(field => { field.disabled = yes; });
    function resetVehicleForm() {
      state.editingVehicle = null; state.vehicleMode = "edit";
      $("gen001VehicleForm").reset();
      $("gen001VehicleCode").value = "";
      ["gen001CreatedAt","gen001CreatedBy","gen001ModifiedAt","gen001ModifiedBy"].forEach(id => $(id).value = "Assigned by system");
      $("gen001VehicleFormTitle").textContent = "Add New Vehicle";
      $("gen001VehicleSave").hidden = false;
      setReadOnly($("gen001VehicleForm"), false);
      $("gen001VehicleFormShell").hidden = true;
    }
    function openVehicleForm(vehicle, mode = "edit") {
      state.editingVehicle = vehicle || null; state.vehicleMode = mode;
      const form = $("gen001VehicleForm");
      form.reset();
      $("gen001VehicleFormShell").hidden = false;
      $("gen001VehicleFormTitle").textContent = mode === "view" ? "Vehicle Details" : vehicle ? "Edit Vehicle · " + vehicle.vehicle_code : "Add New Vehicle";
      $("gen001VehicleCode").value = vehicle?.vehicle_code || "Generated on save";
      $("gen001Registration").value = vehicle?.registration_no || "";
      $("gen001Chassis").value = vehicle?.chassis_no || "";
      $("gen001Engine").value = vehicle?.engine_no || "";
      $("gen001Model").value = vehicle?.model_name || "";
      $("gen001Variant").value = vehicle?.variant || "";
      $("gen001Year").value = vehicle?.manufacturing_year || "";
      $("gen001Colour").value = vehicle?.vehicle_colour || "";
      $("gen001VehicleRecordStatus").value = vehicle?.status || "Active";
      $("gen001CreatedAt").value = vehicle ? dateTime(vehicle.created_at) : "Assigned on save";
      $("gen001CreatedBy").value = vehicle ? actor(vehicle.created_by_name, vehicle.created_by) : "Assigned on save";
      $("gen001ModifiedAt").value = vehicle ? dateTime(vehicle.modified_at) : "Assigned on save";
      $("gen001ModifiedBy").value = vehicle ? actor(vehicle.modified_by_name, vehicle.modified_by) : "Assigned on save";
      $("gen001VehicleSave").hidden = mode === "view";
      setReadOnly(form, mode === "view");
      loadManufacturers(vehicle?.manufacturer_id || "");
      $("gen001VehicleFormShell").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    function resetManufacturerForm() {
      state.editingManufacturer = null; state.manufacturerMode = "edit";
      $("gen001ManufacturerForm").reset();
      $("gen001ManufacturerCode").value = "";
      $("gen001ManufacturerFormTitle").textContent = "Add New Manufacturer";
      $("gen001ManufacturerSave").hidden = false;
      setReadOnly($("gen001ManufacturerForm"), false);
      $("gen001ManufacturerFormShell").hidden = true;
    }
    function openManufacturerForm(item, mode = "edit") {
      state.editingManufacturer = item || null; state.manufacturerMode = mode;
      $("gen001ManufacturerForm").reset();
      $("gen001ManufacturerFormShell").hidden = false;
      $("gen001ManufacturerCode").value = item?.manufacturer_code || "Generated on save";
      $("gen001ManufacturerName").value = item?.manufacturer_name || "";
      $("gen001ManufacturerRecordStatus").value = item?.status || "Active";
      $("gen001ManufacturerFormTitle").textContent = mode === "view" ? "Manufacturer Details" : item ? "Edit Manufacturer · " + item.manufacturer_code : "Add New Manufacturer";
      $("gen001ManufacturerSave").hidden = mode === "view";
      setReadOnly($("gen001ManufacturerForm"), mode === "view");
      $("gen001ManufacturerFormShell").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    async function loadManufacturers(selectedId = "") {
      try {
        const result = await api("/api/vehicle-manufacturers?includeInactive=true");
        state.manufacturers = result.manufacturers || [];
        const select = $("gen001Manufacturer");
        if (select) {
          const current = selectedId || select.value;
          select.replaceChildren(new Option("Select manufacturer", ""));
          state.manufacturers.forEach(item => {
            const option = new Option(item.manufacturer_name + (item.status === "Inactive" ? " · INACTIVE" : ""), item.manufacturer_id);
            option.disabled = item.status !== "Active" && item.manufacturer_id !== current;
            select.add(option);
          });
          if (current) select.value = current;
        }
        renderManufacturers();
      } catch (err) { status(err.message || "Unable to load manufacturers.", "error"); }
    }
    function renderVehicles() {
      const query = $("gen001VehicleSearch").value.trim().toLowerCase();
      const selectedStatus = $("gen001VehicleStatus").value;
      const list = state.vehicles.filter(item => (!selectedStatus || item.status === selectedStatus) && (!query || [item.vehicle_code,item.registration_no,item.chassis_no,item.engine_no,item.manufacturer_name,item.model_name].some(v => String(v || "").toLowerCase().includes(query))));
      $("gen001VehicleCount").textContent = list.length + " RECORD" + (list.length === 1 ? "" : "S");
      const body = $("gen001VehicleRows"); body.replaceChildren();
      if (!list.length) { const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = 6; td.className = "gen001-empty"; td.textContent = "No matching vehicle records."; tr.append(td); body.append(tr); return; }
      list.forEach(item => {
        const tr = document.createElement("tr");
        const cell = value => { const td = document.createElement("td"); td.textContent = esc(value) || "—"; return td; };
        const code = cell(item.vehicle_code); code.className = "gen001-mono gen001-vehicle-code";
        const reg = cell(item.registration_no); reg.className = "gen001-reg-number";
        const model = document.createElement("td"); const strong = document.createElement("strong"); strong.textContent = item.manufacturer_name || "—"; const small = document.createElement("small"); small.textContent = item.model_name || "—"; model.append(strong,small);
        const badge = document.createElement("span"); badge.className = "gen001-status-badge " + (item.status === "Active" ? "is-active" : "is-inactive"); badge.textContent = item.status; const st = document.createElement("td"); st.append(badge);
        const actions = document.createElement("td"); actions.className = "gen001-actions";
        [["View","view"],["Edit","edit"],[item.status === "Active" ? "Deactivate" : "Activate","toggle"]].forEach(([label,action]) => { const b=document.createElement("button"); b.type="button"; b.className="gen001-link-btn"; b.textContent=label; b.addEventListener("click",()=>action==="view"?openVehicleForm(item,"view"):action==="edit"?openVehicleForm(item,"edit"):toggleVehicle(item)); actions.append(b); });
        tr.append(code,reg,model,cell(item.manufacturing_year),st,actions); body.append(tr);
      });
    }
    function renderManufacturers() {
      const query = $("gen001ManufacturerSearch").value.trim().toLowerCase();
      const selectedStatus = $("gen001ManufacturerStatus").value;
      const list = state.manufacturers.filter(item => (!selectedStatus || item.status === selectedStatus) && (!query || [item.manufacturer_code,item.manufacturer_name].some(v => String(v || "").toLowerCase().includes(query))));
      $("gen001ManufacturerCount").textContent = list.length + " RECORD" + (list.length === 1 ? "" : "S");
      const body = $("gen001ManufacturerRows"); body.replaceChildren();
      if (!list.length) { const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.className="gen001-empty";td.textContent="No matching manufacturers.";tr.append(td);body.append(tr);return; }
      list.forEach(item => {
        const tr=document.createElement("tr");
        const cell=value=>{const td=document.createElement("td");td.textContent=esc(value)||"—";return td;};
        const code=cell(item.manufacturer_code);code.className="gen001-mono";
        const name=cell(item.manufacturer_name);name.className="gen001-strong";
        const badge=document.createElement("span");badge.className="gen001-status-badge "+(item.status==="Active"?"is-active":"is-inactive");badge.textContent=item.status;const st=document.createElement("td");st.append(badge);
        const actions=document.createElement("td");actions.className="gen001-actions";
        [["Edit","edit"],[item.status==="Active"?"Deactivate":"Activate","toggle"]].forEach(([label,action])=>{const b=document.createElement("button");b.type="button";b.className="gen001-link-btn";b.textContent=label;b.addEventListener("click",()=>action==="edit"?openManufacturerForm(item):toggleManufacturer(item));actions.append(b);});
        tr.append(code,name,st,cell(dateTime(item.created_at)),actions);body.append(tr);
      });
    }
    async function loadVehicles() {
      try { const result=await api("/api/vehicles");state.vehicles=result.vehicles||[];renderVehicles(); }
      catch(err){status(err.message||"Unable to load Vehicle Register.","error");}
    }
    async function toggleVehicle(item) {
      const next=item.status==="Active"?"Inactive":"Active";
      try { await api("/api/vehicles/"+item.vehicle_id+"/status",{status:next},"PATCH");status("Vehicle "+item.vehicle_code+" marked "+next+".","success");await loadVehicles(); }
      catch(err){status(err.message||"Unable to update vehicle status.","error");}
    }
    async function toggleManufacturer(item) {
      const next=item.status==="Active"?"Inactive":"Active";
      try { await api("/api/vehicle-manufacturers/"+item.manufacturer_id+"/status",{status:next},"PATCH");status("Manufacturer "+item.manufacturer_code+" marked "+next+".","success");await loadManufacturers(); }
      catch(err){status(err.message||"Unable to update manufacturer status.","error");}
    }
    host.addEventListener("click", async event => {
      const tab=event.target.closest("[data-gen-tab]");
      if(tab){setTab(tab.dataset.genTab);return;}
      const button=event.target.closest("[data-gen-action]");
      if(!button)return;
      const action=button.dataset.genAction;
      if(action==="new-vehicle"){resetVehicleForm();openVehicleForm(null);}
      if(action==="cancel-vehicle")resetVehicleForm();
      if(action==="new-manufacturer"||action==="quick-manufacturer"){if(action==="quick-manufacturer")setTab("manufacturers");resetManufacturerForm();openManufacturerForm(null);}
      if(action==="cancel-manufacturer")resetManufacturerForm();
      if(action==="refresh"){await loadVehicles();await loadManufacturers();}
      if(action==="close"){if(typeof opts.onClose==="function")opts.onClose();else home?.("MST");}
    });
    $("gen001VehicleSearch").addEventListener("input",renderVehicles);
    $("gen001VehicleStatus").addEventListener("change",renderVehicles);
    $("gen001ManufacturerSearch").addEventListener("input",renderManufacturers);
    $("gen001ManufacturerStatus").addEventListener("change",renderManufacturers);
    $("gen001VehicleForm").addEventListener("submit",async event=>{
      event.preventDefault();
      if(state.vehicleMode==="view")return;
      const payload={registration_no:$("gen001Registration").value,chassis_no:$("gen001Chassis").value,engine_no:$("gen001Engine").value,manufacturer_id:$("gen001Manufacturer").value,model_name:$("gen001Model").value,variant:$("gen001Variant").value,manufacturing_year:$("gen001Year").value,vehicle_colour:$("gen001Colour").value,status:$("gen001VehicleRecordStatus").value};
      const save=$("gen001VehicleSave");save.disabled=true;save.textContent="SAVING…";
      try {
        const result=state.editingVehicle?await api("/api/vehicles/"+state.editingVehicle.vehicle_id,payload,"PUT"):await api("/api/vehicles",payload);
        status("Vehicle "+(result.vehicle?.vehicle_code||"")+" saved successfully.","success");resetVehicleForm();await loadVehicles();
      } catch(err){status(err.message||"Vehicle could not be saved.","error");}
      finally{save.disabled=false;save.textContent="SAVE VEHICLE";}
    });
    $("gen001ManufacturerForm").addEventListener("submit",async event=>{
      event.preventDefault();
      if(state.manufacturerMode==="view")return;
      const payload={manufacturer_name:$("gen001ManufacturerName").value,status:$("gen001ManufacturerRecordStatus").value};
      const save=$("gen001ManufacturerSave");save.disabled=true;save.textContent="SAVING…";
      try {
        const result=state.editingManufacturer?await api("/api/vehicle-manufacturers/"+state.editingManufacturer.manufacturer_id,payload,"PUT"):await api("/api/vehicle-manufacturers",payload);
        status("Manufacturer "+(result.manufacturer?.manufacturer_code||"")+" saved successfully.","success");resetManufacturerForm();await loadManufacturers(result.manufacturer?.manufacturer_id||"");await loadVehicles();
      } catch(err){status(err.message||"Manufacturer could not be saved.","error");}
      finally{save.disabled=false;save.textContent="SAVE MANUFACTURER";}
    });
    loadVehicles();
    loadManufacturers();
  };
})();
