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
                    <button type="button" id="ldmV2Template" class="ldm-v2-secondary">↓ Download Excel Template</button>
                </div>

                <nav class="ldm-v2-tabs" aria-label="Lead Management sections">
                    <button type="button" class="is-active" data-ldm-view="entry">01 · New Lead</button>
                    <button type="button" data-ldm-view="upload">02 · Excel Upload</button>
                    <button type="button" data-ldm-view="duplicates">03 · Duplicate Review <span id="ldmV2DupCount">0</span></button>
                </nav>

                <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>

                <section class="ldm-v2-view" data-ldm-panel="entry">
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 01</span><h3 id="ldmV2EntryTitle">New Lead Entry</h3><p>Lead ID is generated automatically when you save.</p></div>
                    </div>
                    <form id="ldmV2EntryForm" class="ldm-v2-form" novalidate>
                        <div class="ldm-v2-grid">
                            <label><span>Lead Source</span><select id="ldmV2Source"><option value="">Select Lead Source</option></select></label>
                            <label><span>Company Name <b>*</b></span><input id="ldmV2Company" maxlength="240" required placeholder="Enter company name"></label>
                            <label><span>Contact Person</span><input id="ldmV2ContactPerson" maxlength="180" placeholder="Enter contact person"></label>
                            <label><span>Contact Number</span><input id="ldmV2Phone" maxlength="60" inputmode="tel" placeholder="Enter contact number"></label>
                            <label class="ldm-v2-address"><span>Full Address</span><textarea id="ldmV2Address" rows="3" placeholder="Enter complete business address"></textarea></label>
                        </div>
                        <div class="ldm-v2-actions">
                            <button type="reset" class="ldm-v2-secondary">Clear Form</button>
                            <button type="submit" id="ldmV2Save" class="ldm-v2-primary">Save Lead</button>
                        </div>
                    </form>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="upload" hidden>
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 02</span><h3>Upload Sales Team Excel</h3><p>Upload the downloaded ERP template after filling the six columns.</p></div>
                    </div>
                    <div class="ldm-v2-upload-card">
                        <label class="ldm-v2-drop" for="ldmV2File">
                            <span class="ldm-v2-upload-icon">↑</span>
                            <strong>Select completed Excel / CSV file</strong>
                            <small>Supported now: ERP template (.xls) and .csv · Maximum 8 MB</small>
                            <input id="ldmV2File" type="file" accept=".xls,.csv,text/csv,application/vnd.ms-excel,application/xml">
                        </label>
                        <div class="ldm-v2-file-row"><span id="ldmV2FileName">No file selected</span><button type="button" id="ldmV2Check" class="ldm-v2-primary" disabled>Check Duplicates</button></div>
                        <p class="ldm-v2-note">The ERP checks duplicates again against saved leads and other rows in this upload. Excel-side VBA duplicate button will be added with the genuine macro-enabled workbook in a later step.</p>
                    </div>
                    <div id="ldmV2PreviewWrap" class="ldm-v2-preview-wrap" hidden>
                        <div class="ldm-v2-section-head ldm-v2-preview-head"><div><h3>Upload Check Results</h3><p id="ldmV2PreviewSummary">Review every flagged row before importing.</p></div><button type="button" id="ldmV2Import" class="ldm-v2-primary" disabled>Import Valid Rows</button></div>
                        <div class="ldm-v2-preview-stats" id="ldmV2PreviewStats"></div>
                        <div class="ldm-v2-table-scroll"><table class="ldm-v2-table"><thead><tr><th>Row</th><th>Result</th><th>Company</th><th>Contact</th><th>Number</th><th>Duplicate / Error Details</th></tr></thead><tbody id="ldmV2PreviewBody"></tbody></table></div>
                    </div>
                </section>

                <section class="ldm-v2-view" data-ldm-panel="duplicates" hidden>
                    <div class="ldm-v2-section-head">
                        <div><span class="ldm-v2-step">STEP 03</span><h3>Duplicate Review Queue</h3><p>Review possible matches before deciding what to keep.</p></div>
                        <button type="button" id="ldmV2RefreshDup" class="ldm-v2-secondary">↻ Refresh</button>
                    </div>
                    <div class="ldm-v2-review-tools">
                        <label class="ldm-v2-remark"><span>Review Remark (required for approval)</span><input id="ldmV2Remark" maxlength="1000" placeholder="Example: Checked with sales team — this is a different branch"></label>
                        <div class="ldm-v2-bulk">
                            <button type="button" id="ldmV2Approve" class="ldm-v2-primary" disabled>Approve Selected as Unique</button>
                            <button type="button" id="ldmV2Delete" class="ldm-v2-danger" disabled>Delete Selected</button>
                        </div>
                    </div>
                    <div class="ldm-v2-table-scroll"><table class="ldm-v2-table"><thead><tr><th><input type="checkbox" id="ldmV2SelectAll" aria-label="Select all pending duplicates"></th><th>Lead ID</th><th>Company / Contact</th><th>Phone / Address</th><th>Matched Existing Lead</th><th>Match Reason</th><th>Review</th><th>Action</th></tr></thead><tbody id="ldmV2DuplicateBody"><tr><td colspan="8" class="ldm-v2-empty">Loading duplicate reviews...</td></tr></tbody></table></div>
                    <p class="ldm-v2-note">Delete uses the ERP's safe-delete rule: records with linked history are archived, not permanently destroyed.</p>
                </section>
            </section>`;

        const $ = id => host.querySelector("#" + id);
        let editingLeadId = null;
        let editingLeadSourceName = "";
        let editingAdditionalInfo = "";
        let metaPromise = Promise.resolve();
        let selectedFile = null;
        let importRows = [];
        let previewRows = [];
        let duplicateRows = [];

        const message = (text, kind = "") => {
            const node = $("ldmV2Message");
            node.textContent = text;
            node.className = "ldm-v2-message " + kind;
        };
        const switchView = name => {
            host.querySelectorAll("[data-ldm-panel]").forEach(panel => { panel.hidden = panel.dataset.ldmPanel !== name; });
            host.querySelectorAll("[data-ldm-view]").forEach(button => button.classList.toggle("is-active", button.dataset.ldmView === name));
            if (name === "duplicates") loadDuplicates();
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
            (Array.isArray(result?.sources) ? result.sources : []).forEach(source => {
                const option = document.createElement("option");
                option.value = String(source.source_id);
                option.textContent = source.source_name;
                select.appendChild(option);
            });
        };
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

        $("ldmV2Close").addEventListener("click", () => { if (typeof onClose === "function") onClose(); });
        $("ldmV2Template").addEventListener("click", () => { window.location.assign("/api/leads/template.xls"); });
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
                message(`${leadCode} ${result?.lead?.verification_status === "Duplicate Hold" ? "saved for duplicate review" : "saved successfully"}.`, result?.duplicateMatch ? "is-warning" : "is-success");
                if (result?.duplicateMatch) await loadDuplicates();
                if (wasEditing) {
                    if (result?.duplicateMatch) message(`${leadCode} updated and still needs duplicate review.`, "is-warning");
                    else message(`${leadCode} updated; duplicate check passed.`, "is-success");
                    await loadDuplicates();
                }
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
            $("ldmV2Check").disabled = !selectedFile;
            $("ldmV2PreviewWrap").hidden = true;
            previewRows = [];
        });

        $("ldmV2Check").addEventListener("click", async () => {
            if (!selectedFile) return;
            if (selectedFile.size > 8 * 1024 * 1024) return message("File exceeds the 8 MB limit.", "is-error");
            const ext = selectedFile.name.toLowerCase().split(".").pop();
            if (!["xls", "csv"].includes(ext)) return message("For this step, upload the ERP .xls template or .csv file. .xlsx / .xlsm support will be added after the macro workbook step.", "is-error");
            const button = $("ldmV2Check");
            button.disabled = true;
            button.textContent = "Checking...";
            try {
                const text = await selectedFile.text();
                const matrix = ext === "csv" ? parseCsv(text) : parseSpreadsheetXml(text);
                importRows = mapImportRows(matrix);
                if (importRows.length > 1000) throw new Error("Maximum 1,000 leads per upload. Split the Excel file into smaller batches.");
                const result = await api("/api/leads/import/check", { rows: importRows });
                previewRows = Array.isArray(result?.preview) ? result.preview : [];
                renderPreview();
                $("ldmV2PreviewWrap").hidden = false;
                message("Duplicate check completed. Review the flagged rows before importing.", "is-success");
            } catch (error) {
                message(error.message || "Unable to read or check this file.", "is-error");
            } finally {
                button.disabled = !selectedFile;
                button.textContent = "Check Duplicates";
            }
        });

        const renderPreview = () => {
            const body = $("ldmV2PreviewBody");
            body.replaceChildren();
            const counts = { ready: 0, duplicate_hold: 0, invalid: 0, empty: 0 };
            previewRows.forEach(item => {
                counts[item.status] = (counts[item.status] || 0) + 1;
                const tr = document.createElement("tr");
                makeCell(tr, item.rowNo);
                makeCell(tr, item.status === "ready" ? "Ready" : item.status === "duplicate_hold" ? "Possible Duplicate" : item.status === "invalid" ? "Invalid" : "Blank", item.status === "ready" ? "is-good" : item.status === "duplicate_hold" ? "is-warn" : "is-bad");
                makeCell(tr, item.company_name);
                makeCell(tr, item.contact_person_name);
                makeCell(tr, item.contact_number);
                makeCell(tr, item.duplicateReason || item.reason || (item.errors || []).join(" ") || "No matching lead found");
                body.appendChild(tr);
            });
            $("ldmV2PreviewStats").innerHTML = `
                <div><strong>${counts.ready}</strong><span>Ready</span></div>
                <div><strong>${counts.duplicate_hold}</strong><span>Possible Duplicates</span></div>
                <div><strong>${counts.invalid + counts.empty}</strong><span>Skipped / Invalid</span></div>`;
            $("ldmV2PreviewSummary").textContent = `${previewRows.length} rows checked · ${counts.ready + counts.duplicate_hold} rows can be imported for review`;
            $("ldmV2Import").disabled = counts.ready + counts.duplicate_hold === 0;
        };

        $("ldmV2Import").addEventListener("click", async () => {
            if (!importRows.length) return;
            const button = $("ldmV2Import");
            button.disabled = true;
            button.textContent = "Importing...";
            try {
                const result = await api("/api/leads/import", {
                    rows: importRows,
                    file_name: selectedFile?.name || "Lead Import",
                    entry_method: "excel_upload"
                });
                const batch = result?.batch || {};
                const errors = Array.isArray(result?.rowErrors) ? result.rowErrors.length : 0;
                message(`Import complete: ${batch.inserted_count || 0} saved · ${batch.duplicate_hold_count || 0} in Duplicate Review · ${errors} skipped.`, "is-success");
                $("ldmV2PreviewWrap").hidden = true;
                $("ldmV2File").value = "";
                selectedFile = null;
                importRows = [];
                previewRows = [];
                $("ldmV2FileName").textContent = "No file selected";
                $("ldmV2Check").disabled = true;
                await loadDuplicates();
                switchView("duplicates");
            } catch (error) {
                message(error.message || "Import failed. No success was reported.", "is-error");
                button.disabled = false;
            } finally {
                button.textContent = "Import Valid Rows";
            }
        });

        const updateBulkButtons = () => {
            const checked = host.querySelectorAll(".ldm-v2-row-check:checked").length;
            $("ldmV2Approve").disabled = checked === 0;
            $("ldmV2Delete").disabled = checked === 0;
        };
        const selectedReviews = () => Array.from(host.querySelectorAll(".ldm-v2-row-check:checked")).map(input => duplicateRows.find(row => String(row.review_id) === input.value)).filter(Boolean);

        const loadDuplicates = async () => {
            const body = $("ldmV2DuplicateBody");
            body.innerHTML = '<tr><td colspan="8" class="ldm-v2-empty">Loading duplicate reviews...</td></tr>';
            try {
                const result = await api("/api/leads/duplicates");
                duplicateRows = Array.isArray(result?.reviews) ? result.reviews.filter(row => row.review_status === "Pending") : [];
                $("ldmV2DupCount").textContent = String(duplicateRows.length);
                body.replaceChildren();
                if (!duplicateRows.length) {
                    body.innerHTML = '<tr><td colspan="8" class="ldm-v2-empty">No pending duplicate reviews. New flagged rows will appear here.</td></tr>';
                    updateBulkButtons();
                    return;
                }
                duplicateRows.forEach(item => {
                    const tr = document.createElement("tr");
                    const selectCell = document.createElement("td");
                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";
                    checkbox.className = "ldm-v2-row-check";
                    checkbox.value = String(item.review_id);
                    checkbox.addEventListener("change", updateBulkButtons);
                    selectCell.appendChild(checkbox);
                    tr.appendChild(selectCell);
                    makeCell(tr, item.lead_code);
                    makeCell(tr, `${item.company_name || "—"} / ${item.contact_person_name || "—"}`);
                    makeCell(tr, `${item.contact_number || "—"} / ${item.address || "—"}`);
                    makeCell(tr, `${item.matched_lead_code || "—"} · ${item.matched_company_name || "—"}`);
                    makeCell(tr, item.match_reason);
                    makeCell(tr, item.review_status, "is-warn");
                    const actionCell = document.createElement("td");
                    actionCell.className = "ldm-v2-row-actions";
                    const edit = document.createElement("button");
                    edit.type = "button";
                    edit.textContent = "Edit";
                    edit.addEventListener("click", () => editLead(item));
                    const del = document.createElement("button");
                    del.type = "button";
                    del.textContent = "Delete";
                    del.addEventListener("click", () => deleteLead(item));
                    actionCell.append(edit, del);
                    tr.appendChild(actionCell);
                    body.appendChild(tr);
                });
                $("ldmV2SelectAll").checked = false;
                updateBulkButtons();
            } catch (error) {
                body.innerHTML = '<tr><td colspan="8" class="ldm-v2-empty">Could not load duplicate reviews.</td></tr>';
                message(error.message || "Unable to load duplicate reviews.", "is-error");
            }
        };

        const deleteLead = async item => {
            if (!window.confirm(`Delete lead ${item.lead_code}? If it has linked history, ERP will archive it safely.`)) return;
            try {
                const result = await api(`/api/leads/${item.lead_id}/delete`, { confirm: true });
                message(result?.message || "Lead removed from the active list.", "is-success");
                await loadDuplicates();
            } catch (error) {
                message(error.message || "Unable to delete this lead.", "is-error");
            }
        };

        $("ldmV2SelectAll").addEventListener("change", () => {
            host.querySelectorAll(".ldm-v2-row-check").forEach(input => { input.checked = $("ldmV2SelectAll").checked; });
            updateBulkButtons();
        });
        $("ldmV2Approve").addEventListener("click", async () => {
            const remark = $("ldmV2Remark").value.trim();
            const rows = selectedReviews();
            if (!rows.length) return;
            if (!remark) return message("Enter a review remark before approving selected leads as unique.", "is-error");
            const button = $("ldmV2Approve");
            button.disabled = true;
            button.textContent = "Approving...";
            try {
                for (const row of rows) {
                    await api(`/api/leads/duplicates/${row.review_id}/resolve`, { action: "approve_unique", remark });
                }
                $("ldmV2Remark").value = "";
                message(`${rows.length} selected lead(s) approved as unique.`, "is-success");
                await loadDuplicates();
            } catch (error) {
                message(error.message || "Some selected reviews could not be approved. Refresh and check the queue.", "is-error");
                await loadDuplicates();
            } finally {
                button.textContent = "Approve Selected as Unique";
                updateBulkButtons();
            }
        });
        $("ldmV2Delete").addEventListener("click", async () => {
            const rows = selectedReviews();
            if (!rows.length) return;
            if (!window.confirm(`Delete ${rows.length} selected lead(s)? Leads with linked history will be archived safely.`)) return;
            const button = $("ldmV2Delete");
            button.disabled = true;
            button.textContent = "Deleting...";
            let done = 0;
            try {
                for (const row of rows) {
                    await api(`/api/leads/${row.lead_id}/delete`, { confirm: true });
                    done++;
                }
                message(`${done} selected lead(s) removed from the active list. Linked history was preserved by safe archive.`, "is-success");
                await loadDuplicates();
            } catch (error) {
                message(`${done} lead(s) processed before the error: ${error.message || "Please refresh the queue."}`, "is-error");
                await loadDuplicates();
            } finally {
                button.textContent = "Delete Selected";
                updateBulkButtons();
            }
        });
        $("ldmV2RefreshDup").addEventListener("click", loadDuplicates);

        metaPromise = loadMeta().catch(error => message(error.message || "Lead Source list could not be loaded.", "is-error"));
        loadDuplicates();
    };
})();
