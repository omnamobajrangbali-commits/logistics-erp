"use strict";
(() => {
    const EXPECTED_HEADERS = [
        "Lead ID (Auto)",
        "Lead Source",
        "Company Name",
        "Contact Person Name",
        "Contact Person Contact Number",
        "Address"
    ];

    function normalizeHeader(value) {
        return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function parseCsv(text) {
        const input = String(text || "").replace(/^\uFEFF/, "");
        const matrix = [];
        let row = [], cell = "", quoted = false;

        for (let i = 0; i < input.length; i++) {
            const ch = input[i];
            if (quoted) {
                if (ch === '"' && input[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else if (ch === '"') {
                    quoted = false;
                } else {
                    cell += ch;
                }
            } else if (ch === '"') {
                quoted = true;
            } else if (ch === ",") {
                row.push(cell);
                cell = "";
            } else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && input[i + 1] === "\n") i++;
                row.push(cell);
                if (row.some(value => String(value || "").trim())) matrix.push(row);
                row = [];
                cell = "";
            } else {
                cell += ch;
            }
        }
        row.push(cell);
        if (row.some(value => String(value || "").trim())) matrix.push(row);
        return matrix;
    }

    function parseSpreadsheetXml(text) {
        const doc = new DOMParser().parseFromString(String(text || ""), "application/xml");
        if (doc.querySelector("parsererror")) {
            throw new Error("This .xls file is not the ERP template format. Download a fresh template and try again.");
        }
        const sheets = Array.from(doc.getElementsByTagName("Worksheet"));
        const sheet = sheets.find(node => String(node.getAttribute("ss:Name") || node.getAttribute("Name") || "").toLowerCase().includes("lead")) || sheets[0];
        if (!sheet) throw new Error("No worksheet found in the Excel file.");

        const rows = Array.from(sheet.getElementsByTagName("Row")).map(rowNode => {
            const result = [];
            let col = 0;
            for (const cellNode of Array.from(rowNode.getElementsByTagName("Cell"))) {
                const index = cellNode.getAttribute("ss:Index") || cellNode.getAttribute("Index");
                if (index) col = Math.max(0, Number(index) - 1);
                const data = cellNode.getElementsByTagName("Data")[0];
                result[col] = data ? String(data.textContent || "").trim() : "";
                col++;
            }
            return result;
        }).filter(row => row.some(value => String(value || "").trim()));

        return rows;
    }

        async function parseXlsxFile(file) {
        const bytes = new Uint8Array(await file.arrayBuffer()), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd=-1; for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65558);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}}
        if(eocd<0)throw new Error("This is not a valid Excel .xlsx workbook.");
        const count=view.getUint16(eocd+10,true);let cursor=view.getUint32(eocd+16,true);const entries=new Map(),decoder=new TextDecoder();
        for(let n=0;n<count;n++){
            if(view.getUint32(cursor,true)!==0x02014b50)throw new Error("Excel workbook ZIP directory is invalid.");
            const method=view.getUint16(cursor+10,true),size=view.getUint32(cursor+20,true),nl=view.getUint16(cursor+28,true),el=view.getUint16(cursor+30,true),cl=view.getUint16(cursor+32,true),off=view.getUint32(cursor+42,true);
            const name=decoder.decode(bytes.slice(cursor+46,cursor+46+nl));if(view.getUint32(off,true)!==0x04034b50)throw new Error("Excel workbook entry is invalid.");
            const start=off+30+view.getUint16(off+26,true)+view.getUint16(off+28,true),compressed=bytes.slice(start,start+size);let content;
            if(method===0)content=decoder.decode(compressed);
            else if(method===8&&typeof DecompressionStream!=="undefined"){const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));content=await new Response(stream).text();}
            else throw new Error("This Excel compression format is not supported by this browser.");
            entries.set(name,content);cursor+=46+nl+el+cl;
        }
        const sharedDoc=entries.has("xl/sharedStrings.xml")?new DOMParser().parseFromString(entries.get("xl/sharedStrings.xml"),"application/xml"):null;
        const shared=sharedDoc?Array.from(sharedDoc.getElementsByTagName("si")).map(si=>Array.from(si.getElementsByTagName("t")).map(t=>t.textContent||"").join("")):[];
        const xml=entries.get("xl/worksheets/sheet1.xml");if(!xml)throw new Error("The workbook has no first worksheet.");
        const doc=new DOMParser().parseFromString(xml,"application/xml");if(doc.querySelector("parsererror"))throw new Error("Excel worksheet XML could not be read.");
        return Array.from(doc.getElementsByTagName("row")).map(rowNode=>{
            const row=[];for(const cell of Array.from(rowNode.children).filter(n=>n.localName==="c")){
                const letters=((cell.getAttribute("r")||"A").match(/^[A-Z]+/i)||["A"])[0].toUpperCase();let col=0;for(const ch of letters)col=col*26+ch.charCodeAt(0)-64;col--;
                const type=cell.getAttribute("t")||"";let value="";
                if(type==="inlineStr")value=Array.from(cell.getElementsByTagName("t")).map(t=>t.textContent||"").join("");
                else{const val=cell.getElementsByTagName("v")[0]?.textContent||"";value=type==="s"?(shared[Number(val)]||""):val;}
                row[col]=value;
            }return Array.from({length:row.length},(_,i)=>row[i]||"");
        });
    }

    function mapImportRows(matrix) {
        if (!Array.isArray(matrix) || matrix.length < 2) {
            throw new Error("The selected file has no lead rows.");
        }
        const headers = matrix[0].map(value => String(value || "").trim());
        const expected = EXPECTED_HEADERS.map(normalizeHeader);
        const received = headers.slice(0, EXPECTED_HEADERS.length).map(normalizeHeader);
        if (!expected.every((header, index) => received[index] === header)) {
            throw new Error("Template columns do not match. Download the ERP template; do not rename or reorder its six columns.");
        }

        return matrix.slice(1).filter(row => row.some(value => String(value || "").trim())).map(row => ({
            lead_source: String(row[1] || "").trim(),
            company_name: String(row[2] || "").trim(),
            contact_person_name: String(row[3] || "").trim(),
            contact_number: String(row[4] || "").trim(),
            address: String(row[5] || "").trim(),
            additional_info: ""
        }));
    }

    window.erpLeadModule = function openFreshLeadModule({ api, cid, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("LDM-01", { title: "LEAD MANAGEMENT", tcode: "LDM-01", module: "CRM", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        host.innerHTML = `
            <section class="ef-window ef-saas-module ldm-v2" id="efLeadManagementV2" data-form-code="LDM-01">
                <header class="ef-title">
                    <span>CRM · LEAD MANAGEMENT</span>
                    <div class="ef-header-actions">
                        <button type="button" id="ldmV2Close" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close Lead Management">×</button>
                    </div>
                </header>

                <div class="ldm-v2-heading">
                    <div>
                        <span class="ldm-v2-eyebrow">LEAD GENERATION WORKSPACE</span>
                        <h2>Lead Management</h2>
                        <p>Capture new companies, import your team's Excel list and review possible duplicates.</p>
                    </div>
                    <button type="button" id="ldmV2Template" class="ldm-v2-primary">↓ Download Excel Template (.xlsx)</button>
                </div>

                <nav class="ldm-v2-tabs" aria-label="Lead Management sections">
                    <button type="button" class="is-active" data-ldm-view="entry">01 · New Lead</button>
                    <button type="button" data-ldm-view="upload">02 · Excel Upload</button>
                    <button type="button" data-ldm-view="history">03 · Upload Review</button>
                    <button type="button" data-ldm-view="calls">04 · Call Verification</button>
                    <button type="button" data-ldm-view="done">05 · Action Done</button>
                </nav>

                <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>

                <section class="ldm-v2-view" data-ldm-panel="entry">
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 01</span><h3 id="ldmV2EntryTitle">New Lead Entry</h3><p>Lead ID is generated automatically when you save.</p></div>
                    </div>
                    <form id="ldmV2EntryForm" class="ldm-v2-form" novalidate>
                        <div class="ldm-v2-grid">
                            <label><span>Lead Source</span><select id="ldmV2Source" name="source_id" autocomplete="off"><option value="">Select Lead Source</option></select></label>
                            <label><span>Company Name <b>*</b></span><input id="ldmV2Company" name="company_name" autocomplete="organization" maxlength="240" required placeholder="Enter company name"></label>
                            <label><span>Contact Person</span><input id="ldmV2ContactPerson" name="contact_person_name" autocomplete="name" maxlength="180" placeholder="Enter contact person"></label>
                            <label><span>Contact Number</span><input id="ldmV2Phone" name="contact_number" autocomplete="tel" maxlength="60" inputmode="tel" placeholder="Enter contact number"></label>
                            <label class="ldm-v2-address"><span>Full Address</span><textarea id="ldmV2Address" name="address" autocomplete="street-address" rows="3" placeholder="Enter complete business address"></textarea></label>
                        </div>
                        <div class="ldm-v2-actions">
                            <button type="reset" class="ldm-v2-secondary">Clear Form</button>
                            <button type="submit" id="ldmV2Save" class="ldm-v2-primary">Save Lead</button>
                        </div>
                    </form>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="upload" hidden>
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 02</span><h3>Excel Upload</h3><p>Sirf file upload karein — har upload ka unique ID banega aur pushing/review alag <strong>03 · Upload Review</strong> tab mein hoga.</p></div>
                    </div>
                    <div class="ldm-v2-upload-card">
                        <label class="ldm-v2-drop" for="ldmV2File">
                            <span class="ldm-v2-upload-icon">↑</span>
                            <strong>Select completed Excel / CSV file</strong>
                            <small>Supported: .xlsx, .xls (Excel XML) and .csv · Maximum 8 MB</small>
                            <input id="ldmV2File" name="lead_import_file" type="file" autocomplete="off" accept=".xlsx,.xls,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/xml">
                        </label>
                        <div class="ldm-v2-file-row">
                            <span id="ldmV2FileName">No file selected</span>
                            <div class="ldm-v2-upload-btn-group">
                                <button type="button" id="ldmV2UploadDeleteBatch" class="ldm-v2-danger" title="Delete selected or uploaded batch in one click">🗑 Delete</button>
                                <button type="button" id="ldmV2UploadBtn" class="ldm-v2-primary" disabled>↑ Upload</button>
                            </div>
                        </div>
                        <p class="ldm-v2-note"><strong>Rules:</strong> Lead Source ignored. <strong>ERROR:</strong> Company Name (incl. Pvt Ltd / Private Limited / (P) Ltd), Contact Number, ya dono match (dono match hone par naam ya number badalna zaroori hai). <strong>DUPLICATE:</strong> Contact Person ya Address match.</p>
                    </div>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="history" hidden>
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 03</span><h3>Upload Review &amp; History</h3><p>Push ya Delete karte hi rows yahan se clear ho jaati hain. Sirf pending review rows dikhti hain.</p></div>
                        <div class="ldm-v2-actions">
                            <button type="button" id="ldmV2RefreshBatches" class="ldm-v2-secondary erp-refresh-circle-btn" title="Refresh upload history"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                            <button type="button" id="ldmV2ClearUploadHistory" class="ldm-v2-danger" title="Clear all upload history">🗑 Clear All</button>
                        </div>
                    </div>
                    <div class="ldm-v2-import-result">
                        <div class="ldm-v2-table-scroll"><table class="ldm-v2-table"><thead><tr><th>Upload ID</th><th>File Name</th><th>Total</th><th>Ready</th><th>Duplicate</th><th>Errors</th><th>Pushed</th><th>Uploaded At</th><th>Action</th></tr></thead><tbody id="ldmV2BatchBody"><tr><td colspan="9" class="ldm-v2-empty">Loading upload history...</td></tr></tbody></table></div>
                    </div>

                    <div id="ldmV2ImportResult" class="ldm-v2-import-result" hidden>
                        <div class="ldm-v2-section-head">
                            <div><h3 id="ldmV2SelectedUploadTitle">UPLOAD REVIEW</h3><p id="ldmV2ImportResultSummary">Upar se kisi Upload ID ko select karein.</p></div>
                            <div class="ldm-v2-upload-btn-group">
                                <button type="button" id="ldmV2RefreshErrors" class="ldm-v2-secondary erp-refresh-circle-btn" title="Refresh current upload rows"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                                <button type="button" id="ldmV2DeleteWholeBatch" class="ldm-v2-danger" title="Delete this entire upload batch">🗑 Delete Upload</button>
                            </div>
                        </div>
                        <div id="ldmV2UploadCounts" class="ldm-v2-preview-stats"></div>
                        <div id="ldmV2ErrorTypeTabs" class="ldm-v2-error-type-tabs" hidden></div>
                        <div id="ldmV2ImportReviewToolbar" class="ldm-v2-import-toolbar" hidden>
                            <input type="text" id="ldmV2ImportNote" name="import_note" autocomplete="off" class="ldm-v2-import-note" maxlength="500" placeholder="Message / remark likhein (Accept &amp; Push ke saath Call Verification mein jayega)...">
                            <div class="ldm-v2-bulk">
                                <button type="button" id="ldmV2ImportApproveSelected" class="ldm-v2-primary" disabled title="Accept selected rows &amp; push to Call Verification">✓ Accept &amp; Push</button>
                                <button type="button" id="ldmV2ImportDeleteSelected" class="ldm-v2-danger" disabled title="Delete selected pending rows">🗑 Delete</button>
                                <button type="button" id="ldmV2ImportRefreshTab" class="ldm-v2-secondary erp-refresh-circle-btn" title="Refresh rows">↻</button>
                            </div>
                            <span id="ldmV2ImportSelectedHint" class="ldm-v2-note" style="margin:0;"></span>
                        </div>
                        <div id="ldmV2CategoryRows" class="ldm-v2-table-scroll" hidden><table class="ldm-v2-table"><thead><tr><th><input type="checkbox" id="ldmV2ImportSelectAll" name="import_select_all" autocomplete="off" class="ldm-v2-import-select-all" aria-label="Select all rows"></th><th>Upload ID</th><th>Row</th><th>Type</th><th>Company Name</th><th>Contact Person</th><th>Contact Number</th><th>Lead Source</th><th>Address</th><th>Reason (Date · Upload ID · Lead ID)</th><th>Action</th></tr></thead><tbody id="ldmV2ErrorBody"></tbody></table></div>
                    </div>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="calls" hidden>
                    <div class="ldm-v2-section-head"><div><span class="ldm-v2-step">STEP 04</span><h3>Lead Call Verification</h3><p>Pending leads only — approve karte hi lead freeze hokar <strong>05 · Action Done</strong> (aur Open Leads) mein chali jaati hai.</p></div></div>
                    <div class="ldm-v2-call-toolbar">
<label><span>Upload Batch</span><select id="ldmV2CallBatchFilter" name="call_batch_filter" autocomplete="off" class="ldm-v2-select-control"><option value="ALL">All Uploads</option></select></label>
<label><span>From Date</span><input type="date" id="ldmV2FromDate" name="call_from_date" autocomplete="off"></label>
<label><span>To Date</span><input type="date" id="ldmV2ToDate" name="call_to_date" autocomplete="off"></label>
<label class="ldm-v2-call-search"><span>Search</span><input type="search" id="ldmV2CallSearch" name="call_search" autocomplete="off" placeholder="Upload ID, Lead ID, company, person, phone, address"></label>
<button type="button" id="ldmV2MissedToggle" class="ldm-v2-missed-tab">Missed / Overdue Leads <b id="ldmV2MissedCount">0</b></button>
<button type="button" id="ldmV2CallExport" class="ldm-v2-secondary">↓ Export .XLSX</button>
<label class="ldm-v2-call-upload"><span>Upload .XLSX</span><input type="file" id="ldmV2CallImportFile" name="call_import_file" autocomplete="off" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
<button type="button" id="ldmV2CallImport" class="ldm-v2-primary" disabled>↑ Apply Excel</button>
<button type="button" id="ldmV2CallApproveSelected" class="ldm-v2-primary" disabled>✓ Approve Selected</button><button type="button" id="ldmV2CallDeleteSelected" class="ldm-v2-danger" disabled>✕ Delete Selected</button>
<button type="button" id="ldmV2RefreshCalls" class="ldm-v2-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button></div>
<nav class="ldm-v2-call-chips"><button type="button" class="is-active" data-call-filter="All">All</button><button type="button" data-call-filter="Uncalled">Uncalled</button><button type="button" data-call-filter="Missed / Overdue">Missed / Overdue</button><button type="button" data-call-filter="Switch Off">Switch Off</button><button type="button" data-call-filter="Call Cut">Call Cut</button><button type="button" data-call-filter="Invalid">Invalid</button><button type="button" data-call-filter="Received">Received</button></nav>
<nav id="ldmV2OutcomeChips" class="ldm-v2-outcome-chips" hidden><button type="button" class="is-active" data-outcome-filter="All">All Received</button><button type="button" data-outcome-filter="Transport Requirement Available">Transport Requirement Available</button><button type="button" data-outcome-filter="Requested Company Visit">Requested Company Visit</button><button type="button" data-outcome-filter="Requested Callback">Requested Callback</button><button type="button" data-outcome-filter="No Current Requirement">No Current Requirement</button><button type="button" data-outcome-filter="Not Interested">Not Interested</button><button type="button" data-outcome-filter="Wrong Contact Person">Wrong Contact Person</button><button type="button" data-outcome-filter="Existing Transporter">Existing Transporter</button></nav>
<div class="ldm-v2-table-scroll ldm-v2-call-table-scroll"><table class="ldm-v2-table ldm-v2-inline-call-table"><thead><tr><th class="ldm-v2-lead-head"><input type="checkbox" id="ldmV2CallSelectAll" name="call_select_all" autocomplete="off" aria-label="Select all call leads"> Lead ID</th><th class="ldm-v2-lead-head">Upload ID</th><th class="ldm-v2-lead-head">Lead Source</th><th class="ldm-v2-lead-head">Company Name</th><th class="ldm-v2-lead-head">Contact Person</th><th class="ldm-v2-lead-head">Contact Number</th><th class="ldm-v2-lead-head">Address</th><th class="ldm-v2-control-head">Call Status</th><th class="ldm-v2-control-head">Lead Status</th><th class="ldm-v2-control-head">Conversation Outcome</th><th class="ldm-v2-control-head">Remarks</th><th class="ldm-v2-control-head">Next Follow-up Date</th><th class="ldm-v2-control-head">Save</th><th class="ldm-v2-control-head">Delete</th></tr></thead><tbody id="ldmV2CallQueueBody"><tr><td colspan="14" class="ldm-v2-empty">Loading leads...</td></tr></tbody></table></div>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="done" hidden>
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 05 · LOCKED / READ-ONLY</span><h3>Action Done History</h3><p>Approved leads yahan frozen record ke roop mein dikhti hain (dobara edit/save nahi ho sakti). Upload batch ya Lead ID se verify karein.</p></div>
                        <div class="ldm-v2-actions"></div>
                    </div>
                    <div class="ldm-v2-done-summary" id="ldmV2DoneSummary">
                        <div class="ldm-v2-done-kpi"><span>TOTAL ACTION DONE</span><strong id="ldmV2DoneTotal">0</strong></div>
                        <div class="ldm-v2-done-kpi is-open"><span>OPEN LEADS</span><strong id="ldmV2DoneOpen">0</strong></div>
                        <div class="ldm-v2-done-kpi is-closed"><span>CLOSED</span><strong id="ldmV2DoneClosed">0</strong></div>
                        <div class="ldm-v2-done-kpi is-shown"><span>FILTERED SHOWN</span><strong id="ldmV2DoneShown">0</strong></div>
                    </div>
                    <div class="ldm-v2-call-toolbar">
                        <label><span>Upload Batch</span><select id="ldmV2DoneBatchFilter" name="done_batch_filter" autocomplete="off" class="ldm-v2-select-control"><option value="ALL">All Uploads</option></select></label>
                        <label><span>Stage</span><select id="ldmV2DoneStageFilter" name="done_stage_filter" autocomplete="off" class="ldm-v2-select-control"><option value="ALL">All Stages</option><option value="OPEN">Open Leads</option><option value="CLOSED">Closed</option></select></label>
                        <label><span>From Date</span><input type="date" id="ldmV2DoneFromDate" name="done_from_date" autocomplete="off"></label>
                        <label><span>To Date</span><input type="date" id="ldmV2DoneToDate" name="done_to_date" autocomplete="off"></label>
                        <label class="ldm-v2-call-search"><span>Search</span><input type="search" id="ldmV2DoneSearch" name="done_search" autocomplete="off" placeholder="Upload ID, Lead ID, company, person, phone, address"></label>
                        <button type="button" id="ldmV2DoneExport" class="ldm-v2-secondary">↓ Export .XLSX</button>
                        <button type="button" id="ldmV2RefreshDone" class="ldm-v2-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                    </div>
                    <nav class="ldm-v2-call-chips" id="ldmV2DoneStatusChips"><button type="button" class="is-active" data-done-filter="All">All</button><button type="button" data-done-filter="Missed / Overdue">Missed / Overdue</button><button type="button" data-done-filter="Switch Off">Switch Off</button><button type="button" data-done-filter="Call Cut">Call Cut</button><button type="button" data-done-filter="Invalid">Invalid</button><button type="button" data-done-filter="Received">Received</button></nav>
                    <nav id="ldmV2DoneOutcomeChips" class="ldm-v2-outcome-chips" hidden><button type="button" class="is-active" data-done-outcome="All">All Received</button><button type="button" data-done-outcome="Transport Requirement Available">Transport Requirement Available</button><button type="button" data-done-outcome="Requested Company Visit">Requested Company Visit</button><button type="button" data-done-outcome="Requested Callback">Requested Callback</button><button type="button" data-done-outcome="No Current Requirement">No Current Requirement</button><button type="button" data-done-outcome="Not Interested">Not Interested</button><button type="button" data-done-outcome="Wrong Contact Person">Wrong Contact Person</button><button type="button" data-done-outcome="Existing Transporter">Existing Transporter</button></nav>
                    <div class="ldm-v2-table-scroll ldm-v2-done-table-scroll"><table class="ldm-v2-table ldm-v2-done-table"><thead><tr><th>Stage</th><th>Upload ID</th><th>Lead ID</th><th>Lead Source</th><th>Company Name</th><th>Contact Person</th><th>Contact Number</th><th>Address</th><th>Call Status</th><th>Conversation Outcome</th><th>Remarks</th><th>Next Follow-up</th><th>Approved By</th><th>Approved Date</th></tr></thead><tbody id="ldmV2DoneBody"><tr><td colspan="14" class="ldm-v2-empty">Open this tab to load frozen actioned leads.</td></tr></tbody></table></div>
                </section>

                <div id="ldmV2FixBackdrop" class="ldm-v2-fix-backdrop" hidden>
                    <div class="ldm-v2-fix-modal" role="dialog" aria-modal="true" aria-labelledby="ldmV2FixTitle">
                        <div class="ldm-v2-fix-head">
                            <h4 id="ldmV2FixTitle">Edit &amp; Push Row</h4>
                            <button type="button" id="ldmV2FixClose" aria-label="Close">×</button>
                        </div>
                        <form id="ldmV2FixForm">
                            <div class="ldm-v2-fix-body">
                                <p id="ldmV2FixReason" class="ldm-v2-fix-reason"></p>
                                <div class="ldm-v2-fix-grid">
                                    <label><span>Company Name *</span><input type="text" id="ldmV2FixCompany" name="fix_company_name" autocomplete="organization" maxlength="240" required></label>
                                    <label><span>Contact Number</span><input type="text" id="ldmV2FixPhone" name="fix_contact_number" autocomplete="tel" maxlength="60"></label>
                                    <label><span>Contact Person</span><input type="text" id="ldmV2FixPerson" name="fix_contact_person" autocomplete="name" maxlength="180"></label>
                                    <label><span>Lead Source</span><input type="text" id="ldmV2FixSource" name="fix_lead_source" autocomplete="off" maxlength="120" list="ldmV2FixSourceList"><datalist id="ldmV2FixSourceList"></datalist></label>
                                    <label class="full"><span>Address</span><textarea id="ldmV2FixAddress" name="fix_address" autocomplete="street-address" rows="2"></textarea></label>
                                    <label class="full"><span>Remark / Note (Call Verification mein jayega)</span><input type="text" id="ldmV2FixNote" name="fix_note" autocomplete="off" maxlength="500"></label>
                                </div>
                            </div>
                            <div class="ldm-v2-fix-foot">
                                <button type="button" id="ldmV2FixCancel" class="ldm-v2-secondary">Cancel</button>
                                <button type="submit" id="ldmV2FixSubmit" class="ldm-v2-primary">✓ Save &amp; Push</button>
                            </div>
                        </form>
                    </div>
                </div>

            </section>`;

        const $ = id => host.querySelector("#" + id);
        const inAppConfirm = (opts) => window.erpBulkSelect?.confirmAction ? window.erpBulkSelect.confirmAction(opts) : Promise.resolve(false);
        const inAppPrompt = (opts) => window.erpBulkSelect?.promptText ? window.erpBulkSelect.promptText(opts) : Promise.resolve(null);
        const verifyDeleteGuard = async () => (await inAppPrompt({ title: "Delete Protection", message: "Enter delete protection password:", placeholder: "Password", confirmLabel: "Verify", inputType: "password", danger: true })) === "147258";
        let editingLeadId = null;
        let editingLeadSourceName = "";
        let editingAdditionalInfo = "";
        let metaPromise = Promise.resolve();
        let selectedFile = null;
        let importRows = [];
        let previewRows = [];
        let duplicateRows = [];
        let savedImportErrors = [];
        let activeImportFilter = "ready";
        let activeErrorTypeFilter = "ALL";
        let selectedImportBatchId = null;
        let selectedImportBatch = null;

        const message = (text, kind = "") => {
            const node = $("ldmV2Message");
            node.textContent = text;
            node.className = "ldm-v2-message " + kind;
        };
        const switchView = name => {
            host.querySelectorAll("[data-ldm-panel]").forEach(panel => { panel.hidden = panel.dataset.ldmPanel !== name; });
            host.querySelectorAll("[data-ldm-view]").forEach(button => button.classList.toggle("is-active", button.dataset.ldmView === name));
            if (name === "upload") {
                const delBtn = $("ldmV2UploadDeleteBatch");
                if (delBtn) delBtn.disabled = !selectedFile && !selectedImportBatchId;
            }
            if (name === "history") {
                $("ldmV2ImportResult").hidden = !selectedImportBatchId;
                loadImportBatches();
                if (selectedImportBatchId) loadImportErrors(selectedImportBatchId, true);
            }
            if (name === "calls") loadCallQueue();
            if (name === "done") loadActionDone();
        };
        const makeCell = (row, text, className = "") => {
            const cell = document.createElement("td");
            if (className) cell.className = className;
            cell.textContent = text == null || text === "" ? "—" : String(text);
            row.appendChild(cell);
            return cell;
        };
        const loadMeta = async () => {
            const result = await api("/api/leads/meta");
            const select = $("ldmV2Source");
            const datalist = $("ldmV2FixSourceList");
            if (datalist) datalist.replaceChildren();
            (Array.isArray(result?.sources) ? result.sources : []).forEach(source => {
                const option = document.createElement("option");
                option.value = String(source.source_id);
                option.textContent = source.source_name;
                select.appendChild(option);
                if (datalist) {
                    const dlOpt = document.createElement("option");
                    dlOpt.value = source.source_name;
                    datalist.appendChild(dlOpt);
                }
            });
        };
        let importErrorsReqSeq = 0;
        let selectedImportCounts = null;
        let loadedBatchIds = new Set();
        let activeFixItem = null;

        const classifyErrorReason = reason => {
            const text = String(reason || "").trim().toUpperCase();
            if (/^READY(\b|:|\s|$)/.test(text)) return "ready";
            if (text.startsWith("DUPLICATE [") || text.startsWith("POSSIBLE DUPLICATE")) return "duplicate";
            if (text.startsWith("EXACT DUPLICATE")) {
                if (/(company|contact\s*number|phone)/i.test(text)) return "errors";
                return "duplicate";
            }
            return "errors";
        };
        const isHardBlocked = item => {
            if (item?.hard_block) return true;
            const upper = String(item?.error_reason || "").trim().toUpperCase();
            return upper.startsWith("ERROR [COMPANY + NUMBER]") || upper.startsWith("ERROR [FULL MATCH]");
        };
        const getErrorTypeLabel = item => {
            if (item?.error_type) return String(item.error_type);
            const raw = String(item?.error_reason || "").trim();
            const upper = raw.toUpperCase();
            const cat = classifyErrorReason(raw);
            if (cat === "ready") return "Ready to Send";
            if (upper.startsWith("ERROR [COMPANY + NUMBER]") || upper.startsWith("ERROR [FULL MATCH]")) return "Company + Number";
            if (upper.startsWith("ERROR [COMPANY]")) return "Company Name";
            if (upper.startsWith("ERROR [NUMBER]")) return "Contact Number";
            if (upper.startsWith("DUPLICATE [PERSON + ADDRESS]")) return "Person + Address";
            if (upper.startsWith("DUPLICATE [PERSON]")) return "Contact Person";
            if (upper.startsWith("DUPLICATE [ADDRESS]")) return "Address";
            if (upper.startsWith("POSSIBLE DUPLICATE")) return "Contact Person";
            if (upper.startsWith("EXACT DUPLICATE")) {
                const hasCo = /company/i.test(raw);
                const hasPh = /(contact\s*number|phone)/i.test(raw);
                const hasAddr = /address/i.test(raw);
                if (hasCo && hasPh) return "Company + Number";
                if (hasCo) return "Company Name";
                if (hasPh) return "Contact Number";
                if (hasAddr) return "Address";
                return "Company Name";
            }
            const body = raw.replace(/^ERROR\s*:?\s*/i, "").trim();
            if (/empty row/i.test(body)) return "Empty Row";
            if (/company name is required/i.test(body)) return "Missing Company Name";
            if (/invalid contact number/i.test(body)) return "Invalid Contact Number";
            if (/lead source/i.test(body)) return "Unknown / Inactive Lead Source";
            return (body.split(".")[0].trim() || "Validation Error").slice(0, 44);
        };
        const formatUploadCode = (batchId, uploadCode) => {
            const clean = String(uploadCode || "").trim();
            if (clean) return clean;
            return batchId ? ("UPLOAD-" + String(batchId).padStart(3, "0")) : "UPLOAD";
        };
        const parseRowData = raw => {
            if (!raw) return {};
            if (typeof raw === "object") return raw;
            if (typeof raw === "string") {
                try { const parsed = JSON.parse(raw); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; }
            }
            return {};
        };
        const isPendingRow = item => String(item?.review_status ?? "Pending").trim().toLowerCase() === "pending";
        const rowMatchesSelectedBatch = (item, batchId, batchObj) => {
            const targetNum = Number(batchId || 0);
            const itemNum = Number(item?.batch_id || 0);
            if (targetNum > 0 && itemNum > 0) return itemNum === targetNum;
            const targetCode = formatUploadCode(targetNum, batchObj?.upload_code).toUpperCase();
            const itemCode = String(item?.upload_code || "").trim().toUpperCase();
            return Boolean(itemCode && targetCode && itemCode === targetCode);
        };
        const selectedImportErrorRows = () => Array.from(host.querySelectorAll(".ldm-v2-import-row-check:checked"))
            .map(input => savedImportErrors.find(row => String(row.error_id) === input.value)).filter(Boolean);

        const updateUploadDeleteState = () => {
            const delBtn = $("ldmV2UploadDeleteBatch");
            if (delBtn) delBtn.disabled = !selectedFile && !selectedImportBatchId;
        };

        const deleteEntireBatch = async (batchId, uploadCodeLabel = "") => {
            const idNum = Number(batchId || 0);
            if (!idNum) return;
            const code = formatUploadCode(idNum, uploadCodeLabel);
            const okBatch = await inAppConfirm({ title: "Delete Upload Batch", message: `${code} ko poora DELETE karna hai? Saari pending review rows hat jayengi. Saved Lead Master data safe rahega.`, confirmLabel: "Delete Batch", danger: true });
            if (!okBatch) return;
            try {
                const res = await api(`/api/leads/import-batches/${encodeURIComponent(idNum)}/delete`, {});
                if (Number(selectedImportBatchId) === idNum) {
                    selectedImportBatchId = null;
                    selectedImportBatch = null;
                    selectedImportCounts = null;
                    activeErrorTypeFilter = "ALL";
                    $("ldmV2ImportResult").hidden = true;
                    $("ldmV2CategoryRows").hidden = true;
                    $("ldmV2ErrorTypeTabs").hidden = true;
                    $("ldmV2ImportReviewToolbar").hidden = true;
                }
                savedImportErrors = (savedImportErrors || []).filter(r => Number(r.batch_id) !== idNum);
                loadedBatchIds.delete(idNum);
                updateUploadDeleteState();
                message(res?.message || `${code} deleted.`, "is-success");
                await loadImportBatches();
            } catch (error) {
                message(error.message || `Could not delete ${code}.`, "is-error");
            }
        };

        const updateImportReviewActions = () => {
            const allChecks = Array.from(host.querySelectorAll(".ldm-v2-import-row-check:not(:disabled)"));
            const checkedChecks = allChecks.filter(input => input.checked);
            const allCheck = host.querySelector(".ldm-v2-import-select-all");
            if (allCheck) {
                allCheck.checked = allChecks.length > 0 && checkedChecks.length === allChecks.length;
                allCheck.indeterminate = checkedChecks.length > 0 && checkedChecks.length < allChecks.length;
            }
            const rows = selectedImportErrorRows().filter(row => row.review_status === "Pending");
            const approvableRows = rows.filter(row => !isHardBlocked(row));
            const approve = $("ldmV2ImportApproveSelected");
            const del = $("ldmV2ImportDeleteSelected");
            const hint = $("ldmV2ImportSelectedHint");
            if (approve) approve.disabled = !approvableRows.length;
            if (del) del.disabled = !rows.length;
            if (hint) hint.textContent = rows.length ? `${rows.length} selected` : "";
        };

        const openFixModal = item => {
            activeFixItem = item;
            const data = parseRowData(item.row_data);
            $("ldmV2FixTitle").textContent = "Edit & Push · Row #" + String(item.row_no || "");
            $("ldmV2FixReason").textContent = item.error_reason || "Review details before pushing.";
            $("ldmV2FixCompany").value = data.company_name ?? data["Company Name"] ?? "";
            $("ldmV2FixPhone").value = data.contact_number ?? data["Contact Person Contact Number"] ?? "";
            $("ldmV2FixPerson").value = data.contact_person_name ?? data["Contact Person Name"] ?? "";
            $("ldmV2FixSource").value = data.lead_source ?? data["Lead Source"] ?? "";
            $("ldmV2FixAddress").value = data.address ?? data["Address"] ?? "";
            $("ldmV2FixNote").value = String($("ldmV2ImportNote")?.value || "").trim();
            $("ldmV2FixBackdrop").hidden = false;
            $("ldmV2FixCompany").focus();
        };
        const closeFixModal = () => {
            activeFixItem = null;
            $("ldmV2FixBackdrop").hidden = true;
        };

        const bindImportReviewToolbar = () => {
            const fixClose = $("ldmV2FixClose");
            if (fixClose && !fixClose.dataset.bound) {
                fixClose.dataset.bound = "1";
                fixClose.addEventListener("click", closeFixModal);
                $("ldmV2FixCancel").addEventListener("click", closeFixModal);
                $("ldmV2FixBackdrop").addEventListener("click", e => { if (e.target === $("ldmV2FixBackdrop")) closeFixModal(); });
                $("ldmV2FixForm").addEventListener("submit", async e => {
                    e.preventDefault();
                    if (!activeFixItem) return;
                    const item = activeFixItem;
                    const corrected = {
                        company_name: $("ldmV2FixCompany").value.trim(),
                        contact_number: $("ldmV2FixPhone").value.trim(),
                        contact_person_name: $("ldmV2FixPerson").value.trim(),
                        lead_source: $("ldmV2FixSource").value.trim(),
                        address: $("ldmV2FixAddress").value.trim()
                    };
                    if (!corrected.company_name) return message("Company Name is required.", "is-error");
                    const note = $("ldmV2FixNote").value.trim();
                    const btn = $("ldmV2FixSubmit");
                    btn.disabled = true;
                    btn.textContent = "Pushing...";
                    try {
                        const r = await api("/api/leads/import-errors/" + encodeURIComponent(item.error_id) + "/approve", {
                            row_data: corrected,
                            confirm_possible_unique: true,
                            allow_unlisted_source: true,
                            note
                        });
                        closeFixModal();
                        savedImportErrors = savedImportErrors.filter(row => Number(row.error_id) !== Number(item.error_id));
                        message((r?.lead?.lead_code || "Lead") + " Call Verification mein push ho gaya aur review se clear ho gaya.", "is-success");
                        await loadImportErrors(selectedImportBatchId, true);
                        await loadImportBatches();
                        if (typeof loadCallQueue === "function") loadCallQueue();
                    } catch (err) {
                        message(err.message || "Row push nahi ho saki. Company Name ya Contact Number check karein.", "is-error");
                        $("ldmV2FixReason").textContent = err.message || "Validation failed.";
                    } finally {
                        btn.disabled = false;
                        btn.textContent = "✓ Save & Push";
                    }
                });
            }
            const allCheck = host.querySelector(".ldm-v2-import-select-all");
            if (allCheck && !allCheck.dataset.bound) {
                allCheck.dataset.bound = "1";
                allCheck.addEventListener("change", () => {
                    host.querySelectorAll(".ldm-v2-import-row-check:not(:disabled)").forEach(input => { input.checked = allCheck.checked; });
                    updateImportReviewActions();
                });
            }
            const approve = $("ldmV2ImportApproveSelected");
            if (approve && !approve.dataset.bound) {
                approve.dataset.bound = "1";
                approve.addEventListener("click", async () => {
                    if (!selectedImportBatchId) return;
                    const rows = selectedImportErrorRows().filter(row => row.review_status === "Pending");
                    const hardBlockedRows = rows.filter(row => isHardBlocked(row));
                    const targetRows = rows.filter(row => !isHardBlocked(row));
                    if (!targetRows.length) {
                        return message(hardBlockedRows.length ? "Company Name + Contact Number dono matched rows push nahi hongi jab tak naam ya number na badlo." : "Select pending rows first.", "is-error");
                    }
                    const needsConfirm = targetRows.some(row => classifyErrorReason(row.error_reason) === "duplicate" || /ERROR \[(COMPANY|NUMBER)\]/i.test(String(row.error_reason || "")));
                    if (needsConfirm) {
                        const ok = await inAppConfirm({ title: "Push Selected Rows", message: `${targetRows.length} selected row(s) ko confirmation ke saath Call Verification mein push karna hai?` + (hardBlockedRows.length ? ` (${hardBlockedRows.length} Company+Number match blocked rahengi.)` : ""), confirmLabel: "Push Selected" });
                        if (!ok) return;
                    }
                    const note = String($("ldmV2ImportNote")?.value || "").trim();
                    approve.disabled = true;
                    approve.textContent = "Pushing...";
                    try {
                        const result = await api("/api/leads/import-batches/" + encodeURIComponent(selectedImportBatchId) + "/rows/accept", {
                            error_ids: targetRows.map(row => Number(row.error_id)),
                            confirm_possible_unique: true,
                            allow_unlisted_source: true,
                            note
                        });
                        const added = Number(result.accepted_count || 0);
                        const acceptedIds = new Set((result.outcomes || []).filter(o => o.status === "accepted").map(o => Number(o.error_id)));
                        if (acceptedIds.size) {
                            savedImportErrors = savedImportErrors.filter(row => !acceptedIds.has(Number(row.error_id)));
                        }
                        const parts = [`${added} lead(s) Call Verification mein push ho gaye aur yahan se clear ho gaye`];
                        if (Number(result.blocked_exact || 0) > 0) parts.push(`${result.blocked_exact} Company+Number match blocked (edit zaroori)`);
                        if (Number(result.still_invalid || 0) > 0) parts.push(`${result.still_invalid} invalid row(s) Fix & Push karein`);
                        message(parts.join(" · ") + ".", added > 0 ? "is-success" : "is-warning");
                        if (added > 0 && $("ldmV2ImportNote")) $("ldmV2ImportNote").value = "";
                        await loadImportErrors(selectedImportBatchId, true);
                        await loadImportBatches();
                        if (added > 0 && typeof loadCallQueue === "function") loadCallQueue();
                    } catch (error) {
                        message(error.message || "Selected rows could not be pushed.", "is-error");
                    } finally {
                        approve.textContent = "✓ Accept & Push";
                        updateImportReviewActions();
                    }
                });
            }
            const del = $("ldmV2ImportDeleteSelected");
            if (del && !del.dataset.bound) {
                del.dataset.bound = "1";
                del.addEventListener("click", async () => {
                    if (!selectedImportBatchId) return;
                    const rows = selectedImportErrorRows().filter(isPendingRow);
                    if (!rows.length) return message("Select pending rows to delete.", "is-error");
                    const okDelRows = await inAppConfirm({ title: "Delete Selected Pending Rows", message: "Delete " + rows.length + " selected pending row(s)? Saved Lead Master records safe rahenge.", confirmLabel: "Delete Selected", danger: true });
                    if (!okDelRows) return;
                    del.disabled = true;
                    del.textContent = "Deleting...";
                    try {
                        const result = await api("/api/leads/import-batches/" + encodeURIComponent(selectedImportBatchId) + "/rows/delete", {
                            error_ids: rows.map(row => Number(row.error_id))
                        });
                        message(Number(result.deleted_count || 0) + " selected row(s) deleted.", "is-success");
                        await loadImportErrors(selectedImportBatchId, true);
                        await loadImportBatches();
                    } catch (error) {
                        message(error.message || "Selected rows could not be deleted.", "is-error");
                    } finally {
                        del.textContent = "🗑 Delete";
                        updateImportReviewActions();
                    }
                });
            }
            const tabRefresh = $("ldmV2ImportRefreshTab");
            if (tabRefresh && !tabRefresh.dataset.bound) {
                tabRefresh.dataset.bound = "1";
                tabRefresh.addEventListener("click", () => window.runWithButtonRefresh(tabRefresh, () => loadImportErrors(selectedImportBatchId, true)));
            }
            const wholeDel = $("ldmV2DeleteWholeBatch");
            if (wholeDel && !wholeDel.dataset.bound) {
                wholeDel.dataset.bound = "1";
                wholeDel.addEventListener("click", () => deleteEntireBatch(selectedImportBatchId, selectedImportBatch?.upload_code));
            }
        };

        const renderImportErrors = () => {
            bindImportReviewToolbar();
            const body = $("ldmV2ErrorBody");
            const batch = selectedImportBatch || {};
            const batchIdNum = Number(selectedImportBatchId || 0);
            const displayUploadCode = formatUploadCode(batchIdNum, batch.upload_code);
            const batchRows = batchIdNum > 0
                ? savedImportErrors.filter(item => rowMatchesSelectedBatch(item, batchIdNum, batch) && isPendingRow(item))
                : [];
            const ready = [];
            const duplicate = [];
            const errors = [];
            batchRows.forEach(item => {
                const cat = classifyErrorReason(item.error_reason);
                if (cat === "ready") ready.push(item);
                else if (cat === "duplicate") duplicate.push(item);
                else errors.push(item);
            });

            const hasLoadedRows = batchIdNum > 0 && loadedBatchIds.has(batchIdNum);
            const readyCount = hasLoadedRows
                ? ready.length
                : Number(selectedImportCounts?.ready ?? batch.pending_ready_rows ?? 0);
            const dupCount = hasLoadedRows
                ? duplicate.length
                : Number(selectedImportCounts?.duplicate ?? batch.pending_duplicate_rows ?? 0);
            const errorCount = hasLoadedRows
                ? errors.length
                : Number(selectedImportCounts?.errors ?? batch.pending_error_rows ?? 0);

            if (!["ready", "duplicate", "errors"].includes(activeImportFilter)) activeImportFilter = "ready";

            const counts = $("ldmV2UploadCounts");
            counts.replaceChildren();
            [
                ["ready", "READY", readyCount],
                ["duplicate", "DUPLICATE", dupCount],
                ["errors", "ERROR", errorCount]
            ].forEach(([key, label, count], index) => {
                const card = document.createElement("button");
                card.type = "button";
                card.className = "ldm-v2-stat-card ldm-v2-stat-card-" + (index + 1);
                card.dataset.importCategory = key;
                const number = document.createElement("strong");
                const caption = document.createElement("span");
                number.textContent = String(count);
                caption.textContent = label;
                card.append(number, caption);
                card.classList.toggle("is-active", activeImportFilter === key);
                card.addEventListener("click", async () => {
                    activeImportFilter = key;
                    activeErrorTypeFilter = "ALL";
                    const tableWrap = $("ldmV2CategoryRows");
                    const toolbar = $("ldmV2ImportReviewToolbar");
                    if (tableWrap) tableWrap.hidden = false;
                    if (toolbar) toolbar.hidden = false;
                    counts.querySelectorAll(".ldm-v2-stat-card").forEach(el => el.classList.toggle("is-active", el.dataset.importCategory === key));
                    await loadImportErrors(selectedImportBatchId, true);
                    if (tableWrap) {
                        tableWrap.hidden = false;
                        tableWrap.scrollIntoView({ behavior: "smooth", block: "start" });
                    }
                });
                counts.appendChild(card);
            });

            const categoryRows = activeImportFilter === "ready" ? ready
                : activeImportFilter === "duplicate" ? duplicate
                : errors;

            // Build dynamic sub-tabs inside DUPLICATE (Contact Person, Address) and ERROR (Company Name, Contact Number, Company + Number, etc.).
            const typeTabs = $("ldmV2ErrorTypeTabs");
            typeTabs.replaceChildren();
            const typeCounts = new Map();
            categoryRows.forEach(item => {
                const tLabel = getErrorTypeLabel(item);
                typeCounts.set(tLabel, (typeCounts.get(tLabel) || 0) + 1);
            });
            const preferredOrder = activeImportFilter === "errors"
                ? ["Company + Number", "Company Name", "Contact Number", "Missing Company Name", "Invalid Contact Number", "Empty Row"]
                : activeImportFilter === "duplicate"
                    ? ["Contact Person", "Address", "Person + Address"]
                    : [];
            if (activeImportFilter === "errors") {
                ["Company + Number", "Company Name", "Contact Number"].forEach(k => {
                    if (!typeCounts.has(k)) typeCounts.set(k, 0);
                });
            } else if (activeImportFilter === "duplicate") {
                ["Contact Person", "Address"].forEach(k => {
                    if (!typeCounts.has(k)) typeCounts.set(k, 0);
                });
            }
            const distinctTypes = Array.from(typeCounts.entries()).sort((a, b) => {
                const ia = preferredOrder.indexOf(a[0]);
                const ib = preferredOrder.indexOf(b[0]);
                if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                return b[1] - a[1] || a[0].localeCompare(b[0]);
            });
            if (activeErrorTypeFilter !== "ALL" && !typeCounts.has(activeErrorTypeFilter)) {
                activeErrorTypeFilter = "ALL";
            }
            if (activeImportFilter === "errors" || activeImportFilter === "duplicate") {
                typeTabs.hidden = false;
                const makeTypeTab = (label, key, count) => {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "ldm-v2-error-type-tab" + (activeErrorTypeFilter === key ? " is-active" : "");
                    btn.textContent = label + " ";
                    const badge = document.createElement("b");
                    badge.textContent = String(count);
                    btn.appendChild(badge);
                    btn.addEventListener("click", () => {
                        activeErrorTypeFilter = key;
                        renderImportErrors();
                    });
                    return btn;
                };
                typeTabs.appendChild(makeTypeTab("All " + activeImportFilter.toUpperCase(), "ALL", categoryRows.length));
                distinctTypes.forEach(([tLabel, tCount]) => typeTabs.appendChild(makeTypeTab(tLabel, tLabel, tCount)));
            } else {
                typeTabs.hidden = true;
            }

            const rows = activeErrorTypeFilter === "ALL"
                ? categoryRows
                : categoryRows.filter(item => getErrorTypeLabel(item) === activeErrorTypeFilter);

            const showTable = Boolean(batchIdNum > 0);
            $("ldmV2CategoryRows").hidden = !showTable;
            const toolbar = $("ldmV2ImportReviewToolbar");
            if (toolbar) toolbar.hidden = !showTable;

            body.replaceChildren();
            if (batchIdNum > 0 && rows.length === 0) {
                const tr = document.createElement("tr");
                const td = document.createElement("td");
                td.colSpan = 11;
                td.className = "ldm-v2-empty";
                td.textContent = "All clear — is tab mein koi pending row nahi hai.";
                tr.appendChild(td);
                body.appendChild(tr);
            }
            rows.forEach(item => {
                const data = parseRowData(item.row_data);
                const errorType = getErrorTypeLabel(item);
                const hardBlock = isHardBlocked(item);
                const tr = document.createElement("tr");
                const selectCell = document.createElement("td");
                const check = document.createElement("input");
                check.type = "checkbox";
                const errKey = String(item.error_id ?? item.row_no ?? "row").replace(/[^a-zA-Z0-9_-]/g, "");
                check.id = "ldmImpRowChk_" + errKey;
                check.name = "ldm_import_row_" + errKey;
                check.autocomplete = "off";
                check.className = "ldm-v2-import-row-check";
                check.value = String(item.error_id);
                check.disabled = hardBlock || !isPendingRow(item);
                check.title = hardBlock ? "Edit Company Name or Contact Number first" : "Select row";
                check.setAttribute("aria-label", "Select row " + String(item.row_no || ""));
                check.addEventListener("change", updateImportReviewActions);
                selectCell.appendChild(check);
                tr.appendChild(selectCell);
                [
                    formatUploadCode(item.batch_id || batchIdNum, item.upload_code || displayUploadCode),
                    item.row_no,
                    errorType,
                    data.company_name ?? data["Company Name"] ?? "",
                    data.contact_person_name ?? data["Contact Person Name"] ?? "",
                    data.contact_number ?? data["Contact Person Contact Number"] ?? "",
                    data.lead_source ?? data["Lead Source"] ?? "",
                    data.address ?? data["Address"] ?? ""
                ].forEach(v => {
                    const td = document.createElement("td");
                    td.textContent = String(v ?? "");
                    tr.appendChild(td);
                });
                const reasonTd = document.createElement("td");
                reasonTd.textContent = String(item.error_reason || "Needs review");
                if (hardBlock) {
                    const badge = document.createElement("div");
                    badge.className = "ldm-v2-hard-block-badge";
                    badge.textContent = "CHANGE COMPANY OR NUMBER";
                    reasonTd.appendChild(badge);
                }
                tr.appendChild(reasonTd);
                const cell = document.createElement("td");
                const button = document.createElement("button");
                button.type = "button";
                button.className = "ldm-v2-secondary";
                button.textContent = "✎ Fix & Push";
                button.addEventListener("click", () => openFixModal(item));
                cell.appendChild(button);
                tr.appendChild(cell);
                body.appendChild(tr);
            });
            const allCheck = host.querySelector(".ldm-v2-import-select-all");
            if (allCheck) { allCheck.checked = false; allCheck.indeterminate = false; }
            updateImportReviewActions();
            updateUploadDeleteState();
            if (batchIdNum > 0) {
                $("ldmV2ImportResult").hidden = false;
                $("ldmV2SelectedUploadTitle").textContent = displayUploadCode + " · REVIEW";
                const typeTag = activeErrorTypeFilter === "ALL" ? activeImportFilter.toUpperCase() : activeErrorTypeFilter;
                const totalPending = readyCount + dupCount + errorCount;
                $("ldmV2ImportResultSummary").textContent = "Pushed to Call Verification: " + Number(batch.actual_saved_count ?? 0) + " · Pending in Review: " + totalPending + " · Showing " + typeTag + " (" + rows.length + " row(s)).";
            }
        };

        const loadImportErrors = async (batchId = null, forceRefresh = false) => {
            const body = $("ldmV2ErrorBody");
            const reqId = ++importErrorsReqSeq;
            const targetBatchId = batchId ? Number(batchId) : (selectedImportBatchId ? Number(selectedImportBatchId) : null);
            if (targetBatchId) {
                $("ldmV2CategoryRows").hidden = false;
                const toolbar = $("ldmV2ImportReviewToolbar");
                if (toolbar) toolbar.hidden = false;
            }
            if (!forceRefresh && targetBatchId && loadedBatchIds.has(targetBatchId)) {
                renderImportErrors();
                return;
            }
            body.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Loading upload review rows...</td></tr>';
            try {
                const endpoint = targetBatchId
                    ? "/api/leads/import-errors?batch_id=" + encodeURIComponent(targetBatchId)
                    : "/api/leads/import-errors";
                const result = await api(endpoint);
                if (reqId !== importErrorsReqSeq) return;
                const returnedErrors = Array.isArray(result?.errors) ? result.errors : [];
                if (targetBatchId && Number(targetBatchId) === Number(selectedImportBatchId)) {
                    const resolvedBatchId = Number(result?.batch?.batch_id || targetBatchId);
                    savedImportErrors = (savedImportErrors || [])
                        .filter(row => Number(row.batch_id) !== targetBatchId && Number(row.batch_id) !== resolvedBatchId)
                        .concat(returnedErrors);
                    loadedBatchIds.add(targetBatchId);
                    loadedBatchIds.add(resolvedBatchId);
                    selectedImportCounts = result?.counts || null;
                    if (result?.batch) {
                        selectedImportBatch = { ...selectedImportBatch, ...result.batch, batch_id: resolvedBatchId };
                        selectedImportBatchId = resolvedBatchId;
                    }
                } else if (!targetBatchId) {
                    savedImportErrors = returnedErrors;
                    selectedImportCounts = null;
                }
                renderImportErrors();
            } catch (error) {
                if (reqId !== importErrorsReqSeq) return;
                body.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Could not load upload review rows. ' + String(error.message || "") + '</td></tr>';
            }
        };

        const loadImportBatches = async () => {
            const body = $("ldmV2BatchBody"); if (!body) return;
            body.innerHTML = '<tr><td colspan="9" class="ldm-v2-empty">Loading upload history...</td></tr>';
            try {
                const result = await api("/api/leads/import-batches"), batches = Array.isArray(result?.batches) ? result.batches : [];
                let shouldFetchSelected = false;
                if (!selectedImportBatchId && batches.length) {
                    selectedImportBatchId = Number(batches[0].batch_id);
                    selectedImportBatch = batches[0];
                    activeImportFilter = Number(batches[0].pending_ready_rows || 0) > 0 ? "ready" : Number(batches[0].pending_duplicate_rows || 0) > 0 ? "duplicate" : "errors";
                    activeErrorTypeFilter = "ALL";
                    $("ldmV2ImportResult").hidden = false;
                    shouldFetchSelected = true;
                } else if (selectedImportBatchId) {
                    selectedImportBatch = batches.find(item => Number(item.batch_id) === Number(selectedImportBatchId)) || selectedImportBatch;
                }
                body.replaceChildren();
                batches.forEach(batch => {
                    const tr = document.createElement("tr");
                    const displayCode = formatUploadCode(batch.batch_id, batch.upload_code);
                    [
                        displayCode,
                        batch.file_name || "",
                        batch.total_rows,
                        batch.pending_ready_rows ?? 0,
                        batch.pending_duplicate_rows ?? 0,
                        batch.pending_error_rows ?? 0,
                        batch.actual_saved_count ?? batch.inserted_count ?? 0,
                        batch.uploaded_at ? new Date(batch.uploaded_at).toLocaleString() : ""
                    ].forEach(value => {
                        const td = document.createElement("td"); td.textContent = String(value ?? ""); tr.appendChild(td);
                    });
                    const actTd = document.createElement("td");
                    const delBtn = document.createElement("button");
                    delBtn.type = "button";
                    delBtn.className = "ldm-v2-danger";
                    delBtn.textContent = "🗑";
                    delBtn.title = "Delete " + displayCode;
                    delBtn.setAttribute("aria-label", "Delete " + displayCode);
                    delBtn.addEventListener("click", event => {
                        event.stopPropagation();
                        deleteEntireBatch(batch.batch_id, displayCode);
                    });
                    actTd.appendChild(delBtn);
                    tr.appendChild(actTd);
                    tr.style.cursor = "pointer";
                    tr.title = "Open " + displayCode + " review";
                    tr.addEventListener("click", async event => {
                        if (event.target.closest("button")) return;
                        selectedImportBatchId = Number(batch.batch_id);
                        selectedImportBatch = batch;
                        selectedImportCounts = null;
                        activeImportFilter = Number(batch.pending_ready_rows || 0) > 0 ? "ready" : Number(batch.pending_duplicate_rows || 0) > 0 ? "duplicate" : "errors";
                        activeErrorTypeFilter = "ALL";
                        message("");
                        $("ldmV2ImportResult").hidden = false;
                        $("ldmV2CategoryRows").hidden = false;
                        const toolbar = $("ldmV2ImportReviewToolbar");
                        if (toolbar) toolbar.hidden = false;
                        renderImportErrors();
                        await loadImportErrors(selectedImportBatchId, true);
                        $("ldmV2ImportResult").scrollIntoView({ behavior: "smooth", block: "start" });
                    });
                    body.appendChild(tr);
                });
                if (!batches.length) body.innerHTML = '<tr><td colspan="9" class="ldm-v2-empty">No upload history yet.</td></tr>';
                updateUploadDeleteState();
                if (shouldFetchSelected && selectedImportBatchId) {
                    await loadImportErrors(selectedImportBatchId, true);
                } else if (selectedImportBatchId) {
                    renderImportErrors();
                }
            } catch { body.innerHTML = '<tr><td colspan="9" class="ldm-v2-empty">Could not load upload history.</td></tr>'; }
        };
        $("ldmV2RefreshErrors").addEventListener("click", () => window.runWithButtonRefresh($("ldmV2RefreshErrors"), () => loadImportErrors(selectedImportBatchId, true)));
        $("ldmV2RefreshBatches").addEventListener("click", () => window.runWithButtonRefresh($("ldmV2RefreshBatches"), loadImportBatches));
        $("ldmV2ClearUploadHistory").addEventListener("click", async () => {
            const confirmText = "SUPERADMIN CONFIRMATION\n\nThis will permanently remove ALL Upload History IDs and their staged review rows for the currently selected company.\n\nSaved Lead Master records will NOT be deleted or archived. Other company data will not be touched.\n\nContinue?";
            const okClear = await inAppConfirm({ title: "Clear Upload History", message: confirmText, confirmLabel: "Continue", danger: true });
            if (!okClear) return;
            const typed = await inAppPrompt({ title: "Confirm History Clear", message: "Type CLEAR UPLOAD HISTORY to confirm:", placeholder: "CLEAR UPLOAD HISTORY", confirmLabel: "Clear All History", danger: true });
            if (typed !== "CLEAR UPLOAD HISTORY") { message("History clear cancelled. No data was changed."); return; }
            const button=$("ldmV2ClearUploadHistory");button.disabled=true;button.textContent="Clearing...";
            try {
                const result=await api("/api/leads/import-batches/clear-history",{confirm:"CLEAR_UPLOAD_HISTORY"});
                selectedImportBatchId=null;selectedImportBatch=null;selectedImportCounts=null;savedImportErrors=[];loadedBatchIds.clear();activeErrorTypeFilter="ALL";
                $("ldmV2ImportResult").hidden=true;
                $("ldmV2CategoryRows").hidden=true;
                $("ldmV2ErrorTypeTabs").hidden=true;
                const toolbar=$("ldmV2ImportReviewToolbar");if(toolbar)toolbar.hidden=true;
                updateUploadDeleteState();
                message("Upload History cleared: "+Number(result.deleted_batches||0)+" upload IDs and "+Number(result.deleted_staging_rows||0)+" staging rows removed. Lead Master records preserved.","is-success");
                await loadImportBatches();
            } catch(error) { message(error.message||"Upload History could not be cleared.","is-error"); }
            finally {button.disabled=false;button.textContent="🗑 Clear All";}
        });

        const resetEntry = () => {
            editingLeadId = null;
            editingLeadSourceName = "";
            editingAdditionalInfo = "";
            $("ldmV2EntryForm").reset();
            $("ldmV2EntryTitle").textContent = "New Lead Entry";
            $("ldmV2Save").textContent = "Save Lead";
        };
        const editLead = async row => {
            await metaPromise;
            editingLeadId = Number(row.lead_id);
            editingLeadSourceName = row.lead_source || "";
            editingAdditionalInfo = row.additional_info || "";
            $("ldmV2Source").value = row.source_id ? String(row.source_id) : "";
            $("ldmV2Company").value = row.company_name || "";
            $("ldmV2ContactPerson").value = row.contact_person_name || "";
            $("ldmV2Phone").value = row.contact_number || "";
            $("ldmV2Address").value = row.address || "";
            $("ldmV2EntryTitle").textContent = "Edit Lead Details";
            $("ldmV2Save").textContent = "Update Lead";
            switchView("entry");
            $("ldmV2Company").focus();
        };

        $("ldmV2Close").addEventListener("click", () => { if (typeof onClose === "function") onClose(); else window.erpWindowManager?.close?.("LDM-01"); });
        $("ldmV2Template").addEventListener("click", async () => {
            const button = $("ldmV2Template");
            const originalLabel = button.textContent;
            button.disabled = true;
            button.textContent = "Preparing template...";
            const dlCtrl = typeof AbortController === "function" ? new AbortController() : null;
            const dlTimer = dlCtrl ? setTimeout(() => dlCtrl.abort(), 30000) : null;
            try {
                const headers = {};
                const activeCid = String(cid() || document.documentElement.dataset.activeCompanyId || "").trim();
                if (/^\d+$/.test(activeCid) && Number(activeCid) > 0) headers["x-company-id"] = activeCid;
                const response = await fetch("/api/leads/template.xlsx", { credentials: "same-origin", cache: "no-store", headers, signal: dlCtrl?.signal });
                const ct = String(response.headers.get("content-type") || "").toLowerCase();
                if (!response.ok || ct.includes("application/json") || ct.includes("text/html")) {
                    let detail = null;
                    if (ct.includes("application/json")) { try { detail = await response.json(); } catch {} }
                    throw new Error(detail?.message || detail?.error || `Template download failed (HTTP ${response.status}).`);
                }
                const blob = await response.blob();
                if (!blob || !blob.size) throw new Error("Template file is empty. Please try again.");
                const objectUrl = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = objectUrl;
                link.download = "RAJA_ERP_Lead_Import_Template.xlsx";
                link.rel = "noopener";
                document.body.appendChild(link);
                link.click();
                setTimeout(() => { link.remove(); URL.revokeObjectURL(objectUrl); }, 10000);
                message("Lead Import Excel template downloaded.", "is-success");
            } catch (error) {
                const msg = error?.name === "AbortError"
                    ? "Request timed out after 30 seconds. Server is busy — please try again."
                    : (error.message || "Unable to download the Excel template.");
                message(msg, "is-error");
            } finally {
                if (dlTimer) clearTimeout(dlTimer);
                button.disabled = false;
                button.textContent = originalLabel;
            }
        });
        host.querySelectorAll("[data-ldm-view]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.ldmView)));
        $("ldmV2EntryForm").addEventListener("reset", () => {
            setTimeout(() => {
                editingLeadId = null;
                editingLeadSourceName = "";
                editingAdditionalInfo = "";
                $("ldmV2EntryTitle").textContent = "New Lead Entry";
                $("ldmV2Save").textContent = "Save Lead";
            }, 0);
        });
        $("ldmV2EntryForm").addEventListener("submit", async event => {
            event.preventDefault();
            const companyName = $("ldmV2Company").value.trim();
            if (!companyName) {
                message("Company Name is required.", "is-error");
                $("ldmV2Company").focus();
                return;
            }
            const payload = {
                source_id: $("ldmV2Source").value || null,
                company_name: companyName,
                contact_person_name: $("ldmV2ContactPerson").value.trim(),
                contact_number: $("ldmV2Phone").value.trim(),
                address: $("ldmV2Address").value.trim(),
                additional_info: editingLeadId ? editingAdditionalInfo : ""
            };
            if (editingLeadId) {
                payload.lead_id = editingLeadId;
                payload.lead_source = editingLeadSourceName;
            }
            const wasEditing = Boolean(editingLeadId);
            const button = $("ldmV2Save");
            button.disabled = true;
            button.textContent = editingLeadId ? "Updating..." : "Saving...";
            try {
                const result = await api("/api/leads/save", payload);
                const leadCode = result?.lead?.lead_code || "Lead";
                resetEntry();
                message(`${leadCode} saved successfully.`, "is-success");
            } catch (error) {
                message(error.message || "Unable to save lead.", "is-error");
            } finally {
                button.disabled = false;
                button.textContent = "Save Lead";
            }
        });

        $("ldmV2File").addEventListener("change", () => {
            selectedFile = $("ldmV2File").files?.[0] || null;
            importRows = [];
            $("ldmV2FileName").textContent = selectedFile ? `${selectedFile.name} · ${Math.ceil(selectedFile.size / 1024)} KB` : "No file selected";
            $("ldmV2UploadBtn").disabled = !selectedFile;
            updateUploadDeleteState();
        });

        $("ldmV2UploadDeleteBatch").addEventListener("click", async () => {
            if (selectedFile) {
                selectedFile = null;
                importRows = [];
                $("ldmV2File").value = "";
                $("ldmV2FileName").textContent = "No file selected";
                $("ldmV2UploadBtn").disabled = true;
                updateUploadDeleteState();
                message("Selected file cleared. Ab naya file select karke Upload kar sakte hain.", "is-success");
                return;
            }
            if (selectedImportBatchId) {
                await deleteEntireBatch(selectedImportBatchId, selectedImportBatch?.upload_code);
            }
        });

        $("ldmV2UploadBtn").addEventListener("click", async () => {
            if (!selectedFile) return;
            if (selectedFile.size > 8 * 1024 * 1024) return message("File exceeds the 8 MB limit.", "is-error");
            const ext = selectedFile.name.toLowerCase().split(".").pop();
            if (!["xls", "xlsx", "csv"].includes(ext)) return message("Choose an .xlsx, .xls (Excel XML) or .csv file.", "is-error");
            const button = $("ldmV2UploadBtn");
            button.disabled = true;
            button.textContent = "Uploading...";
            try {
                const text = ext === "csv" || ext === "xls" ? await selectedFile.text() : "";
                const matrix = ext === "csv" ? parseCsv(text) : ext === "xls" ? parseSpreadsheetXml(text) : await parseXlsxFile(selectedFile);
                importRows = mapImportRows(matrix);
                if (importRows.length > 1000) throw new Error("Maximum 1,000 leads per upload. Split the Excel file into smaller batches.");
                const result = await api("/api/leads/import", {
                    rows: importRows,
                    file_name: selectedFile.name || "Lead Import",
                    entry_method: "excel_upload"
                });
                const batch = result?.batch || {};
                const counts = result?.summary || {};
                const code = formatUploadCode(batch.batch_id, batch.upload_code);
                selectedImportBatchId = Number(batch.batch_id);
                selectedImportBatch = { ...batch, upload_code: code };
                selectedImportCounts = null;
                activeImportFilter = Number(counts.ready || 0) > 0 ? "ready" : Number(counts.duplicates_held || 0) > 0 ? "duplicate" : "errors";
                activeErrorTypeFilter = "ALL";
                $("ldmV2File").value = "";
                selectedFile = null;
                importRows = [];
                previewRows = [];
                $("ldmV2FileName").textContent = "No file selected";
                button.disabled = true;
                updateUploadDeleteState();
                switchView("history");
                $("ldmV2ImportResult").hidden = false;
                $("ldmV2CategoryRows").hidden = false;
                $("ldmV2ImportReviewToolbar").hidden = false;
                await loadImportErrors(selectedImportBatchId, true);
                await loadImportBatches();
                message(`${code} uploaded: ${counts.ready || 0} Ready · ${counts.duplicates_held || 0} Duplicate · ${counts.invalid_errors || 0} Errors. Tab click karke Accept & Push ya Delete karein.`, "is-success");
                $("ldmV2ImportResult").scrollIntoView({ behavior: "smooth", block: "start" });
            } catch (error) {
                message(error.message || "Upload failed.", "is-error");
                button.disabled = !selectedFile;
            } finally {
                button.textContent = "↑ Upload";
            }
        });

        const downloadExcel = async (url, fallbackFilename, btn, origLabel) => {
            if (btn) { btn.disabled = true; btn.textContent = "Exporting..."; }
            try {
                const headers = {};
                const activeCid = String(cid() || document.documentElement.dataset.activeCompanyId || "").trim();
                if (/^\d+$/.test(activeCid) && Number(activeCid) > 0) headers["x-company-id"] = activeCid;
                const resp = await (window.erpPreviewDemo?.fetch || window.fetch)(url, {
                    method: "GET",
                    cache: "no-store",
                    credentials: "same-origin",
                    headers
                });
                const ct = (resp.headers.get("content-type") || "").toLowerCase();
                if (!resp.ok || ct.includes("application/json")) {
                    const data = ct.includes("application/json") ? await resp.json().catch(() => ({})) : {};
                    const msg = data?.message || (resp.status === 401 ? "Session expired — please login again." : "Export karne ke liye data nahi mila.");
                    message(msg, data?.empty ? "is-warning" : "is-error");
                    return;
                }
                const blob = await resp.blob();
                const cd = resp.headers.get("content-disposition") || "";
                const m = cd.match(/filename="?([^"]+)"?/i);
                const filename = m ? m[1] : fallbackFilename;
                const link = document.createElement("a");
                const objUrl = URL.createObjectURL(blob);
                link.href = objUrl;
                link.download = filename;
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
                message("Downloaded " + filename + ".", "is-success");
            } catch (e) {
                message(e?.message || "Excel export failed.", "is-error");
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = origLabel; }
            }
        };

        const populateBatchSelect = (selectEl, rows) => {
            if (!selectEl) return;
            const prev = selectEl.value || "ALL";
            const counts = new Map();
            rows.forEach(r => {
                const code = String(r.upload_code || "MANUAL").trim() || "MANUAL";
                counts.set(code, (counts.get(code) || 0) + 1);
            });
            const sorted = Array.from(counts.entries()).sort((a, b) => b[0].localeCompare(a[0]));
            selectEl.replaceChildren();
            addOption(selectEl, `All Uploads (${rows.length})`, "ALL");
            sorted.forEach(([code, cnt]) => addOption(selectEl, `${code} (${cnt})`, code));
            selectEl.value = counts.has(prev) ? prev : "ALL";
        };

        let callQueueRows=[],activeCallFilter="All",activeOutcomeFilter="All",missedOnly=false;
        let actionDoneRows=[],activeDoneFilter="All",activeDoneOutcome="All";
        const CALL_IMPORT_HEADERS=["Lead ID","Lead Source","Company Name","Contact Person","Contact Number","Address","Call Status","Lead Status","Conversation Outcome","Remarks","Next Follow-up Date","Action"];
        const callStatusOf=row=>row.call_outcome==="Contact Successful"?"Received":row.call_outcome==="Invalid Number"?"Invalid":row.call_outcome||"Uncalled";
        const isMissedLead=row=>!row.last_followup_at||(row.next_followup_date&&String(row.next_followup_date).slice(0,10)<new Date().toISOString().slice(0,10));
        const addOption=(select,label,value)=>{const o=document.createElement("option");o.value=value;o.textContent=label;select.appendChild(o);};
        const renderCallQueue=()=>{
            const body=$("ldmV2CallQueueBody"),from=$("ldmV2FromDate").value,to=$("ldmV2ToDate").value,q=$("ldmV2CallSearch").value.trim().toLowerCase(),batch=$("ldmV2CallBatchFilter")?.value||"ALL";
            $("ldmV2MissedCount").textContent=String(callQueueRows.filter(isMissedLead).length);$("ldmV2MissedToggle").classList.toggle("is-active",missedOnly);
            const rows=callQueueRows.filter(row=>{const status=callStatusOf(row),d=String(row.created_at||"").slice(0,10),up=String(row.upload_code||"MANUAL");
                if(batch!=="ALL"&&up!==batch)return false;
                if(activeCallFilter!=="All"&&activeCallFilter!=="Missed / Overdue"&&status!==activeCallFilter)return false;
                if((missedOnly||activeCallFilter==="Missed / Overdue")&&!isMissedLead(row))return false;
                if(activeCallFilter==="Received"&&activeOutcomeFilter!=="All"&&row.business_classification!==activeOutcomeFilter)return false;
                if(from&&d&&d<from)return false;if(to&&d&&d>to)return false;
                if(q&&![up,row.lead_code,row.lead_source,row.source_name,row.company_name,row.contact_person_name,row.contact_number,row.address].some(v=>String(v||"").toLowerCase().includes(q)))return false;return true;});
            $("ldmV2OutcomeChips").hidden=activeCallFilter!=="Received";body.replaceChildren();
            const callAllCheck = $("ldmV2CallSelectAll");
            if (callAllCheck) { callAllCheck.checked = false; callAllCheck.indeterminate = false; }
            if(!rows.length){body.innerHTML="<tr><td colspan=\"14\" class=\"ldm-v2-empty\">No pending leads match these filters. Approved leads are in 05 · Action Done.</td></tr>";updateCallDeleteButton();return;}
            const statuses=["Switch Off","Invalid","Call Cut","Received"],outcomes=["Transport Requirement Available","Requested Company Visit","Requested Callback","No Current Requirement","Not Interested","Wrong Contact Person","Existing Transporter"];
            rows.forEach(item=>{const tr=document.createElement("tr"),rk=String(item.lead_id||"").replace(/[^a-zA-Z0-9_-]/g,"");
                const leadIdCell=makeCell(tr,"","ldm-v2-readonly-cell ldm-v2-lead-id-cell");leadIdCell.textContent="";const rowCheck=document.createElement("input");rowCheck.type="checkbox";rowCheck.id="ldmCallCheck-"+rk;rowCheck.name="call_select_"+rk;rowCheck.setAttribute("autocomplete","off");rowCheck.setAttribute("aria-label","Select "+(item.lead_code||("lead "+rk)));rowCheck.className="ldm-v2-call-row-check";rowCheck.value=String(item.lead_id);rowCheck.addEventListener("change",updateCallDeleteButton);leadIdCell.append(rowCheck,document.createTextNode(" "+(item.lead_code||"—")));
                makeCell(tr,item.upload_code||"MANUAL","ldm-v2-readonly-cell ldm-v2-upload-code-cell");
                [item.source_name||item.lead_source,item.company_name,item.contact_person_name,item.contact_number,item.address].forEach(v=>makeCell(tr,v,"ldm-v2-readonly-cell"));
                const callCell=document.createElement("td"),call=document.createElement("select");call.id="ldmCallStatus-"+rk;call.name="call_status_"+rk;call.setAttribute("autocomplete","off");call.setAttribute("aria-label","Call status for "+(item.lead_code||rk));call.className="ldm-v2-row-call-status";addOption(call,"Select","");statuses.forEach(v=>addOption(call,v,v));call.value=callStatusOf(item)==="Uncalled"?"":callStatusOf(item);callCell.appendChild(call);tr.appendChild(callCell);
                const statusCell=document.createElement("td"),leadStatus=document.createElement("select");leadStatus.id="ldmLeadStatus-"+rk;leadStatus.name="lead_status_"+rk;leadStatus.setAttribute("autocomplete","off");leadStatus.setAttribute("aria-label","Lead status for "+(item.lead_code||rk));addOption(leadStatus,"Open","Open");addOption(leadStatus,"Close","Close");leadStatus.value=item.lead_status||((call.value==="Invalid"||item.business_classification==="Not Interested")?"Close":"Open");leadStatus.disabled=true;statusCell.appendChild(leadStatus);tr.appendChild(statusCell);
                const outcomeCell=document.createElement("td"),outcome=document.createElement("select");outcome.id="ldmCallOutcome-"+rk;outcome.name="call_outcome_"+rk;outcome.setAttribute("autocomplete","off");outcome.setAttribute("aria-label","Outcome for "+(item.lead_code||rk));outcome.className="ldm-v2-row-outcome";addOption(outcome,"Select outcome","");outcomes.forEach(v=>addOption(outcome,v,v));outcome.value=item.business_classification||"";outcome.disabled=call.value!=="Received";outcomeCell.appendChild(outcome);tr.appendChild(outcomeCell);
                const remarkCell=document.createElement("td"),remark=document.createElement("input");remark.type="text";remark.id="ldmCallRemark-"+rk;remark.name="call_remark_"+rk;remark.setAttribute("autocomplete","off");remark.setAttribute("aria-label","Remarks for "+(item.lead_code||rk));remark.maxLength=4000;remark.placeholder="Remarks";remark.className="ldm-v2-row-remark";remark.value=item.latest_remark||"";remarkCell.appendChild(remark);tr.appendChild(remarkCell);
                const dateCell=document.createElement("td"),date=document.createElement("input");date.type="date";date.id="ldmCallDate-"+rk;date.name="call_date_"+rk;date.setAttribute("autocomplete","off");date.setAttribute("aria-label","Next follow-up date for "+(item.lead_code||rk));date.className="ldm-v2-row-date";date.value=String(item.next_followup_date||"").slice(0,10);dateCell.appendChild(date);tr.appendChild(dateCell);
                const saveCell=document.createElement("td"),save=document.createElement("button");save.type="button";save.className="ldm-v2-row-save";save.textContent="✓";save.title="Save row";save.setAttribute("aria-label","Save row");saveCell.appendChild(save);tr.appendChild(saveCell);
                const deleteCell=document.createElement("td"),del=document.createElement("button");del.type="button";del.className="ldm-v2-row-delete";del.textContent="🗑";del.title="Delete lead";del.setAttribute("aria-label","Delete lead");deleteCell.appendChild(del);tr.appendChild(deleteCell);del.addEventListener("click",async()=>{const okArch=await inAppConfirm({title:"Archive Lead",message:"Archive lead "+item.lead_code+"? Linked history will be preserved.",confirmLabel:"Archive Lead",danger:true});if(!okArch)return;del.disabled=true;try{const r=await api("/api/leads/"+encodeURIComponent(item.lead_id)+"/delete",{confirm:true});message(r?.message||"Lead archived.","is-success");await loadCallQueue();}catch(e){message(e.message||"Unable to delete lead.","is-error");}finally{del.disabled=false;}});
                call.addEventListener("change",()=>{outcome.disabled=call.value!=="Received";if(call.value!=="Received")outcome.value="";leadStatus.value=call.value==="Invalid"?"Close":"Open";});outcome.addEventListener("change",()=>{leadStatus.value=outcome.value==="Not Interested"?"Close":call.value==="Invalid"?"Close":"Open";});
                save.addEventListener("click",async()=>{const s=call.value,c=outcome.value,nd=date.value;if(!s)return message("Select Call Status for "+item.lead_code+".","is-error");if(s==="Received"&&!c)return message("Select Conversation Outcome for "+item.lead_code+".","is-error");if((s==="Switch Off"||s==="Call Cut"||c==="Requested Callback")&&!nd)return message("Next Follow-up Date is required for "+item.lead_code+".","is-error");save.disabled=true;save.textContent="Saving...";
                    const co=s==="Received"?"Contact Successful":s==="Invalid"?"Invalid Number":s;
                    try{await api("/api/leads/"+encodeURIComponent(item.lead_id)+"/followups",{call_outcome:co,business_classification:s==="Received"?c:"",next_followup_date:nd||null,remarks:remark.value.trim()});message(item.lead_code+" saved successfully.","is-success");await loadCallQueue();}
                    catch(e){message(e.message||"Unable to save "+item.lead_code+".","is-error");}finally{save.disabled=false;save.textContent="✓";}});body.appendChild(tr);});$("ldmV2CallSelectAll").checked=false;updateCallDeleteButton();};
        const updateCallDeleteButton=()=>{const n=host.querySelectorAll(".ldm-v2-call-row-check:checked").length;$("ldmV2CallDeleteSelected").disabled=n===0;$("ldmV2CallApproveSelected").disabled=n===0;};
        const loadCallQueue=async()=>{try{const r=await api("/api/leads/call-queue");callQueueRows=Array.isArray(r?.leads)?r.leads:[];populateBatchSelect($("ldmV2CallBatchFilter"),callQueueRows);renderCallQueue();}catch(e){$("ldmV2CallQueueBody").innerHTML="<tr><td colspan=\"14\" class=\"ldm-v2-empty\">Could not load leads.</td></tr>";message(e.message||"Unable to load call list.","is-error");}};

        const renderActionDone=()=>{
            const body=$("ldmV2DoneBody");
            const batch=$("ldmV2DoneBatchFilter")?.value||"ALL";
            const stageFilter=$("ldmV2DoneStageFilter")?.value||"ALL";
            const from=$("ldmV2DoneFromDate")?.value||"";
            const to=$("ldmV2DoneToDate")?.value||"";
            const q=($("ldmV2DoneSearch")?.value||"").trim().toLowerCase();
            const openCnt=actionDoneRows.filter(x=>x.lead_stage==="OPEN").length;
            const closedCnt=actionDoneRows.filter(x=>x.lead_stage==="CLOSED").length;
            $("ldmV2DoneTotal").textContent=String(actionDoneRows.length);
            $("ldmV2DoneOpen").textContent=String(openCnt);
            $("ldmV2DoneClosed").textContent=String(closedCnt);
            const rows=actionDoneRows.filter(row=>{
                const status=callStatusOf(row),up=String(row.upload_code||"MANUAL"),d=String(row.action_at||row.created_at||"").slice(0,10);
                if(batch!=="ALL"&&up!==batch)return false;
                if(stageFilter!=="ALL"&&row.lead_stage!==stageFilter)return false;
                if(activeDoneFilter==="Missed / Overdue"){if(!row.next_followup_date||String(row.next_followup_date).slice(0,10)>=new Date().toISOString().slice(0,10))return false;}
                else if(activeDoneFilter!=="All"&&status!==activeDoneFilter)return false;
                if(activeDoneFilter==="Received"&&activeDoneOutcome!=="All"&&row.business_classification!==activeDoneOutcome)return false;
                if(from&&d&&d<from)return false;
                if(to&&d&&d>to)return false;
                if(q&&![up,row.lead_code,row.lead_source,row.source_name,row.company_name,row.contact_person_name,row.contact_number,row.address,row.business_classification,row.latest_remark].some(v=>String(v||"").toLowerCase().includes(q)))return false;
                return true;
            });
            $("ldmV2DoneShown").textContent=String(rows.length);
            $("ldmV2DoneOutcomeChips").hidden=activeDoneFilter!=="Received";
            body.replaceChildren();
            if(!rows.length){
                body.innerHTML="<tr><td colspan=\"14\" class=\"ldm-v2-empty\">No actioned leads match these filters.</td></tr>";
                return;
            }
            rows.forEach(item=>{
                const tr=document.createElement("tr");
                const stTd=document.createElement("td");
                const badge=document.createElement("span");
                badge.className="ldm-v2-stage-badge "+(item.lead_stage==="OPEN"?"is-open":"is-closed");
                badge.textContent=item.lead_stage==="OPEN"?"OPEN":"CLOSED";
                stTd.appendChild(badge);
                tr.appendChild(stTd);
                makeCell(tr,item.upload_code||"MANUAL","ldm-v2-upload-code-cell");
                makeCell(tr,item.lead_code||"—","ldm-v2-lead-id-cell");
                [item.source_name||item.lead_source,item.company_name,item.contact_person_name,item.contact_number,item.address].forEach(v=>makeCell(tr,v,"ldm-v2-readonly-cell"));
                makeCell(tr,callStatusOf(item));
                makeCell(tr,item.business_classification||"—");
                makeCell(tr,item.latest_remark||"—");
                makeCell(tr,item.next_followup_date?String(item.next_followup_date).slice(0,10):"—");
                makeCell(tr,item.action_by||"—");
                makeCell(tr,item.action_at?new Date(item.action_at).toLocaleDateString("en-IN"):"—");
                body.appendChild(tr);
            });
        };
        const loadActionDone=async()=>{
            try{
                const r=await api("/api/leads/action-done");
                actionDoneRows=Array.isArray(r?.leads)?r.leads:[];
                populateBatchSelect($("ldmV2DoneBatchFilter"),actionDoneRows);
                renderActionDone();
            }catch(e){
                $("ldmV2DoneBody").innerHTML="<tr><td colspan=\"14\" class=\"ldm-v2-empty\">Could not load Action Done history.</td></tr>";
                message(e.message||"Unable to load Action Done history.","is-error");
            }
        };

        $("ldmV2CallSelectAll").addEventListener("change",()=>{host.querySelectorAll(".ldm-v2-call-row-check").forEach(x=>x.checked=$("ldmV2CallSelectAll").checked);updateCallDeleteButton();});
        $("ldmV2CallApproveSelected").addEventListener("click",async()=>{
            const selected=Array.from(host.querySelectorAll(".ldm-v2-call-row-check:checked"));if(!selected.length)return;
            const items=[],skipped=[];
            for(const check of selected){
                const tr=check.closest("tr"),item=callQueueRows.find(x=>String(x.lead_id)===check.value);if(!item)continue;
                const call=tr.querySelector(".ldm-v2-row-call-status"),outcome=tr.querySelector(".ldm-v2-row-outcome"),remark=tr.querySelector(".ldm-v2-row-remark"),date=tr.querySelector(".ldm-v2-row-date"),leadStatus=tr.querySelector("td:nth-child(9) select");
                const s=call.value,c=outcome.value,nd=date.value||"",code=item.lead_code||("Lead "+item.lead_id);
                if(!s){skipped.push(code+": Select Call Status.");continue;}
                if(s==="Received"&&!c){skipped.push(code+": Select Conversation Outcome.");continue;}
                if((s==="Switch Off"||s==="Call Cut"||c==="Requested Callback")&&!nd){skipped.push(code+": Next Follow-up Date is required.");continue;}
                const co=s==="Received"?"Contact Successful":s==="Invalid"?"Invalid Number":s;
                items.push({lead_id:Number(item.lead_id),call_outcome:co,business_classification:s==="Received"?c:"",next_followup_date:nd||null,remarks:remark.value.trim(),lead_status:leadStatus?.value||"Open"});
            }
            if(!items.length){
                message("0 lead(s) approved; "+skipped.length+" skipped."+(skipped.length?" First error: "+skipped[0]:""),"is-error");
                return;
            }
            const btn=$("ldmV2CallApproveSelected");
            btn.disabled=true;
            btn.textContent="Approving "+items.length+"...";
            let shouldReload=false;
            try{
                const res=await api("/api/leads/bulk-approve-stage",{items});
                const sum=res?.summary||{};
                const approved=Number(sum.approved||0);
                const serverErrs=Array.isArray(res?.errors)?res.errors:[];
                const totalFailed=skipped.length+Number(sum.failed||serverErrs.length||0);
                const firstErr=skipped[0]||(serverErrs[0]?((serverErrs[0].lead_code||("Lead "+serverErrs[0].lead_id))+": "+serverErrs[0].reason):"");
                const msg=approved+" lead(s) moved to 05 · Action Done ("+(sum.open||0)+" Open, "+(sum.closed||0)+" Closed)"+(totalFailed?("; "+totalFailed+" skipped."+(firstErr?" First error: "+firstErr:"")):".");
                message(msg,approved===0?"is-error":totalFailed?"is-warning":"is-success");
                shouldReload=true;
            }catch(e){
                const errMsg=String(e?.message||"Bulk approval failed.");
                if(/ERP LOGIN REQUIRED|HTTP 401/i.test(errMsg)){
                    message("Session expired — please refresh page and login again, then re-select company.","is-error");
                }else if(/SELECT AN ACTIVE COMPANY FIRST/i.test(errMsg)){
                    message("No active company selected — please select company from top bar and try again.","is-error");
                }else{
                    message("Bulk approval failed: "+errMsg,"is-error");
                }
            }finally{
                btn.textContent="✓ Approve Selected";
                updateCallDeleteButton();
            }
            if(shouldReload){await loadCallQueue();if(!$("ldmV2DoneBody")?.closest("[hidden]"))await loadActionDone();}
        });
        $("ldmV2CallDeleteSelected").addEventListener("click",async()=>{
            const ids=Array.from(host.querySelectorAll(".ldm-v2-call-row-check:checked")).map(x=>Number(x.value)).filter(n=>Number.isSafeInteger(n)&&n>0);
            if(!ids.length)return;
            const okBulkDel=await inAppConfirm({title:"Remove Selected Leads",message:"Remove "+ids.length+" selected lead(s)? Unreferenced leads will be deleted; leads with linked history will be safely archived.",confirmLabel:"Remove Selected",danger:true});
            if(!okBulkDel)return;
            const btn=$("ldmV2CallDeleteSelected");
            btn.disabled=true;
            const orig=btn.textContent;
            btn.textContent="Deleting...";
            try{
                const res=await api("/api/leads/bulk-delete",{lead_ids:ids});
                message(res?.message||((res?.total_processed||ids.length)+" selected lead(s) removed."),"is-success");
                await loadCallQueue();
            }catch(e){
                message(e.message||"Bulk delete failed.","is-error");
                await loadCallQueue();
            }finally{
                btn.textContent=orig;
                updateCallDeleteButton();
            }
        });
        $("ldmV2CallExport").addEventListener("click",()=>{
            const batch=$("ldmV2CallBatchFilter")?.value||"ALL";
            if(!callQueueRows.length){message("Call Verification queue khali hai — export karne ke liye koi pending lead nahi hai.","is-warning");return;}
            const url="/api/leads/call-verification/export.xlsx?scope=call_verification"+(batch&&batch!=="ALL"?("&batch_id="+encodeURIComponent(batch)):"");
            downloadExcel(url,"RAJA_ERP_Lead_Call_Verification.xlsx",$("ldmV2CallExport"),"↓ Export .XLSX");
        });
        $("ldmV2DoneExport").addEventListener("click",()=>{
            const batch=$("ldmV2DoneBatchFilter")?.value||"ALL";
            if(!actionDoneRows.length){message("Action Done list khali hai — export karne ke liye koi lead nahi hai.","is-warning");return;}
            const url="/api/leads/call-verification/export.xlsx?scope=action_done"+(batch&&batch!=="ALL"?("&batch_id="+encodeURIComponent(batch)):"");
            downloadExcel(url,"RAJA_ERP_Lead_Action_Done.xlsx",$("ldmV2DoneExport"),"↓ Export .XLSX");
        });
        $("ldmV2CallImportFile").addEventListener("change",()=>{const file=$("ldmV2CallImportFile").files?.[0];$("ldmV2CallImport").disabled=!file;if(file)message("Selected "+file.name+". Click Apply Excel to validate and upload.","");});
        $("ldmV2CallImport").addEventListener("click",async()=>{const file=$("ldmV2CallImportFile").files?.[0];if(!file)return;const button=$("ldmV2CallImport");button.disabled=true;button.textContent="Reading...";try{const ext=file.name.toLowerCase().split(".").pop();let matrix;if(ext==="xlsx")matrix=await parseXlsxFile(file);else throw new Error("Upload the .xlsx file exported from Call Verification.");if(!matrix.length)throw new Error("No rows found.");const heads=matrix[0].map(normalizeHeader);if(!CALL_IMPORT_HEADERS.every((h,i)=>heads[i]===normalizeHeader(h)))throw new Error("Headers do not match the Call Verification export. Do not rename or reorder columns.");const rows=matrix.slice(1).filter(r=>r.some(v=>String(v||"").trim())).map(r=>{const rawDate=String(r[10]||"").trim();const dateValue=/^\d+(?:\.\d+)?$/.test(rawDate)?new Date(Date.UTC(1899,11,30)+Number(rawDate)*86400000).toISOString().slice(0,10):rawDate.slice(0,10);return {lead_id:String(r[0]||"").replace(/\u00a0/g," ").trim(),company_name:String(r[2]||"").replace(/\u00a0/g," ").trim(),contact_number:String(r[4]||"").replace(/\u00a0/g," ").trim(),call_status:String(r[6]||"").trim(),lead_status:String(r[7]||"").trim(),conversation_outcome:String(r[8]||"").trim(),remarks:String(r[9]||"").trim(),next_followup_date:dateValue,action:String(r[11]||"SAVE").trim()};});if(!rows.length)throw new Error("No data rows found.");const okApply=await inAppConfirm({title:"Apply Call Verification Excel",message:"Apply "+rows.length+" Excel row(s) to Call Verification? SAVE updates pending Call Verification leads only (already-actioned leads are locked in 05 · Action Done).",confirmLabel:"Apply Excel"});if(!okApply)throw new Error("Excel upload cancelled.");button.textContent="Applying...";const result=await api("/api/leads/call-verification/import",{rows});const s=result.summary||{},failed=(result.results||[]).filter(x=>x.status==="error"),fb=Number(s.matched_by_fallback||0),aa=Number(s.already_actioned||0);message("Excel applied: "+(s.saved||0)+" saved"+(fb?" ("+fb+" matched by Company+Phone)":"")+" · "+(s.deleted||0)+" archived"+(aa?(" · "+aa+" already actioned (locked)"):"")+" · "+(s.errors||0)+" errors."+(failed.length?" First error: "+failed[0].reason:""),failed.length?"is-warning":"is-success");$("ldmV2CallImportFile").value="";await loadCallQueue();}catch(e){message(e.message||"Excel upload failed.","is-error");}finally{button.textContent="↑ Apply Excel";button.disabled=!$("ldmV2CallImportFile").files?.length;}});
        host.querySelectorAll("[data-call-filter]").forEach(b=>b.addEventListener("click",()=>{activeCallFilter=b.dataset.callFilter;activeOutcomeFilter="All";missedOnly=false;host.querySelectorAll("[data-call-filter]").forEach(x=>x.classList.toggle("is-active",x===b));host.querySelectorAll("[data-outcome-filter]").forEach(x=>x.classList.toggle("is-active",x.dataset.outcomeFilter==="All"));renderCallQueue();}));
        host.querySelectorAll("[data-outcome-filter]").forEach(b=>b.addEventListener("click",()=>{activeOutcomeFilter=b.dataset.outcomeFilter;host.querySelectorAll("[data-outcome-filter]").forEach(x=>x.classList.toggle("is-active",x===b));renderCallQueue();}));
        $("ldmV2MissedToggle").addEventListener("click",()=>{missedOnly=!missedOnly;activeCallFilter=missedOnly?"Missed / Overdue":"All";host.querySelectorAll("[data-call-filter]").forEach(x=>x.classList.toggle("is-active",x.dataset.callFilter===activeCallFilter));renderCallQueue();});
        ["ldmV2FromDate","ldmV2ToDate","ldmV2CallSearch","ldmV2CallBatchFilter"].forEach(id=>$(id).addEventListener("input",renderCallQueue));
        $("ldmV2CallBatchFilter").addEventListener("change",renderCallQueue);
        $("ldmV2RefreshCalls").addEventListener("click",()=>window.runWithButtonRefresh($("ldmV2RefreshCalls"),loadCallQueue));
        host.querySelectorAll("[data-done-filter]").forEach(b=>b.addEventListener("click",()=>{activeDoneFilter=b.dataset.doneFilter;activeDoneOutcome="All";host.querySelectorAll("[data-done-filter]").forEach(x=>x.classList.toggle("is-active",x===b));host.querySelectorAll("[data-done-outcome]").forEach(x=>x.classList.toggle("is-active",x.dataset.doneOutcome==="All"));renderActionDone();}));
        host.querySelectorAll("[data-done-outcome]").forEach(b=>b.addEventListener("click",()=>{activeDoneOutcome=b.dataset.doneOutcome;host.querySelectorAll("[data-done-outcome]").forEach(x=>x.classList.toggle("is-active",x===b));renderActionDone();}));
        ["ldmV2DoneFromDate","ldmV2DoneToDate","ldmV2DoneSearch"].forEach(id=>$(id).addEventListener("input",renderActionDone));
        ["ldmV2DoneBatchFilter","ldmV2DoneStageFilter"].forEach(id=>$(id).addEventListener("change",renderActionDone));
        $("ldmV2RefreshDone").addEventListener("click",()=>window.runWithButtonRefresh($("ldmV2RefreshDone"),loadActionDone));
        if (window.erpShortcuts) {
            const rootEl = $("efLeadManagementV2") || host;
            const saveBtn = $("ldmV2Save");
            if (saveBtn) window.erpShortcuts.setTitleHint(saveBtn, "Save Lead", "Ctrl+S");
            window.erpShortcuts.register("LDM-01", rootEl, {
                showStrip: true,
                meta: "LDM-01",
                items: [
                    { combo: "Alt+1", label: "New Lead", run: () => switchView("entry") },
                    { combo: "Alt+2", label: "Excel Upload", run: () => switchView("upload") },
                    { combo: "Alt+3", label: "Review", run: () => switchView("history") },
                    { combo: "Alt+4", label: "Calls", run: () => switchView("calls") },
                    { combo: "Alt+5", label: "Done", run: () => switchView("done") },
                    { combo: "F2", label: "Clear", run: () => { switchView("entry"); resetEntry(); } },
                    { combo: "Ctrl+S", inStrip: false, run: () => { switchView("entry"); $("ldmV2EntryForm")?.requestSubmit(); } }
                ]
            });
        }
        metaPromise = loadMeta().catch(error => message(error.message || "Lead Source list could not be loaded.", "is-error"));
    };
})();
