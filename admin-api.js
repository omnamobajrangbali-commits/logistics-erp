"use strict";

// Central administration. All authorization is checked on the server.
module.exports = async function adminApi({ req, res, urlPath, user, session, pool, sessions, readBody, hashPassword, sendJson, deny }) {
    if (session.mode !== "admin" || !user.is_super_admin) {
        return deny(res, 403, "ADMINISTRATION ACCESS DENIED");
    }

    if (req.method === "GET" && urlPath === "/api/admin/users") {
        const [users, companies, access] = await Promise.all([
            pool.query(`SELECT user_id::text, full_name, username, is_super_admin,
                        can_create_company, is_active FROM public.user_master
                        ORDER BY full_name, username`),
            pool.query(`SELECT company_id, company_legal_name FROM public.company_master
                        ORDER BY company_legal_name`),
            pool.query(`SELECT user_id::text, company_id FROM public.user_company_access
                        WHERE is_active=TRUE ORDER BY company_id`)
        ]);
        return sendJson(res, 200, { success:true, currentUserId:String(user.user_id),
            users:users.rows, companies:companies.rows, access:access.rows });
    }

    if (req.method !== "POST" || urlPath !== "/api/admin/users/save") {
        return deny(res, 404, "ADMIN API NOT FOUND");
    }

    let d;
    try { d = await readBody(req); } catch { return deny(res, 400, "INVALID REQUEST"); }
    if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res,400,"INVALID REQUEST");
    const id = d.userId == null ? null : String(d.userId);
    const fullName = typeof d.fullName === "string" ? d.fullName.trim() : "";
    const username = typeof d.username === "string" ? d.username.trim().toLowerCase() : "";
    const password = typeof d.password === "string" ? d.password : "";
    if (id !== null && (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n))
        return deny(res,400,"INVALID USER ID");
    if (!fullName || fullName.length > 150 || !/^[a-z0-9_.-]{1,80}$/.test(username))
        return deny(res,400,"ENTER A VALID NAME AND USER ID");
    if ((id === null || password !== "") && (password.length < 12 || password.length > 256))
        return deny(res,400,"PASSWORD MUST BE 12–256 CHARACTERS");
    if (typeof d.isActive !== "boolean" || typeof d.canCreateCompany !== "boolean" ||
        !Array.isArray(d.companyIds) || d.companyIds.length > 5000 ||
        d.companyIds.some(cid => !Number.isSafeInteger(cid) || cid < 1 || cid > 2147483647))
        return deny(res,400,"INVALID ACCESS SETTINGS");
    const companyIds = [...new Set(d.companyIds)];
    const newHash = password ? await hashPassword(password) : null;
    const client = await pool.connect();
    let savedId, wasSelf = false;
    try {
        await client.query("BEGIN");
        // Recheck authority inside the transaction as well.
        const actor = await client.query(`SELECT is_super_admin,is_active FROM public.user_master
                                          WHERE user_id=$1 FOR UPDATE`, [user.user_id]);
        if (!actor.rows[0]?.is_super_admin || !actor.rows[0]?.is_active) {
            await client.query("ROLLBACK");
            return deny(res,403,"ADMINISTRATION ACCESS DENIED");
        }
        const validCompanies = await client.query(`SELECT company_id FROM public.company_master
                                                   WHERE company_id=ANY($1::int[])`, [companyIds]);
        if (validCompanies.rowCount !== companyIds.length) {
            await client.query("ROLLBACK");
            return deny(res,400,"ONE OR MORE COMPANIES NO LONGER EXIST");
        }
        if (id === null) {
            const r = await client.query(`INSERT INTO public.user_master
                (full_name,username,password_hash,is_super_admin,can_create_company,is_active)
                VALUES ($1,$2,$3,FALSE,$4,$5) RETURNING user_id::text`,
                [fullName,username,newHash,d.canCreateCompany,d.isActive]);
            savedId = r.rows[0].user_id;
        } else {
            const r = await client.query(`SELECT user_id::text,username,is_super_admin
                                          FROM public.user_master WHERE user_id=$1 FOR UPDATE`, [id]);
            const target = r.rows[0];
            if (!target) {
                await client.query("ROLLBACK");
                return deny(res,404,"USER NOT FOUND");
            }
            wasSelf = id === String(user.user_id);
            // No root account promotion/demotion or deactivation from this screen.
            // Keep the bootstrap username stable while the environment initializer exists.
            if (target.is_super_admin && (!wasSelf || username !== target.username || !d.isActive || !d.canCreateCompany)) {
                await client.query("ROLLBACK");
                return deny(res,403,"PROTECTED SUPER ADMIN ACCOUNT");
            }
            await client.query(`UPDATE public.user_master SET full_name=$1,username=$2,
                password_hash=COALESCE($3,password_hash),can_create_company=$4,is_active=$5
                WHERE user_id=$6`, [fullName,username,newHash,d.canCreateCompany,d.isActive,id]);
            savedId = id;
        }
        await client.query(`UPDATE public.user_company_access SET is_active=FALSE
                             WHERE user_id=$1 AND NOT (company_id=ANY($2::int[]))`, [savedId,companyIds]);
        await client.query(`INSERT INTO public.user_company_access(user_id,company_id,is_active)
                             SELECT $1,cid,TRUE FROM unnest($2::int[]) AS t(cid)
                             ON CONFLICT(user_id,company_id) DO UPDATE SET is_active=TRUE`, [savedId,companyIds]);
        await client.query("COMMIT");
    } catch (err) {
        try { await client.query("ROLLBACK"); } catch {}
        if (err.code === "23505") return deny(res,409,"USER ID ALREADY EXISTS");
        console.error("ADMIN USER SAVE FAILED:",err.code || "ERROR");
        return deny(res,500,"UNABLE TO SAVE USER");
    } finally { client.release(); }

    // Revoke existing sessions immediately on account/permission changes.
    // Keep this administrator's current session only if its password did not change.
    const reLogin = wasSelf && Boolean(newHash);
    for (const [token,s] of sessions) {
        if (String(s.userId) === savedId && (!wasSelf || reLogin)) sessions.delete(token);
    }
    return sendJson(res,200,{success:true,userId:savedId,reLogin,message:"USER SAVED SUCCESSFULLY"});
};

/* =====================================
   T-CODE MASTER JAVASCRIPT
===================================== */

(() => {
    "use strict";

    const STORAGE_KEY = "rajaERP_tcodeMaster";

    const form = document.getElementById("tcodeForm");
    const codeInput = document.getElementById("tcodeCode");
    const nameInput = document.getElementById("tcodeName");
    const moduleInput = document.getElementById("tcodeModule");
    const formInput = document.getElementById("tcodeFormName");
    const formIdInput = document.getElementById("tcodeFormId");
    const assignmentInput = document.getElementById("tcodeAssignment");
    const statusInput = document.getElementById("tcodeStatus");
    const orderInput = document.getElementById("tcodeDisplayOrder");
    const descriptionInput = document.getElementById("tcodeDescription");
    const searchInput = document.getElementById("tcodeMasterSearch");
    const tableBody = document.getElementById("tcodeMasterTableBody");
    const message = document.getElementById("tcodeMessage");

    const saveButton = document.getElementById("saveTcodeBtn");
    const updateButton = document.getElementById("updateTcodeBtn");
    const resetButton = document.getElementById("resetTcodeBtn");

    if (!form || !codeInput || !tableBody) {
        console.warn("T-CODE MASTER: HTML elements not found.");
        return;
    }

    let records = [];
    let editingCode = null;

    try {
        records = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        if (!Array.isArray(records)) records = [];
    } catch (error) {
        records = [];
    }

    // Registered forms must come from the ERP Form Registry.
    // Each entry: { module, name, id }
    function loadFormRegistry() {
        let registry = window.RAJA_FORM_REGISTRY;

        if (!Array.isArray(registry)) {
            try {
                registry = JSON.parse(
                    localStorage.getItem("rajaERP_formRegistry") || "[]"
                );
            } catch (error) {
                registry = [];
            }
        }

        return Array.isArray(registry) ? registry : [];
    }

    function populateForms() {
        const selectedModule = moduleInput.value;
        const previousValue = formInput.value;
        const registry = loadFormRegistry();

        formInput.innerHTML =
            '<option value="">SELECT FORM</option>';

        registry
            .filter(item => item.module === selectedModule)
            .forEach(item => {
                const option = document.createElement("option");
                option.value = item.id;
                option.textContent = item.name;
                option.dataset.formId = item.id;
                formInput.appendChild(option);
            });

        if ([...formInput.options].some(o => o.value === previousValue)) {
            formInput.value = previousValue;
        }

        updateFormId();
    }

    function updateFormId() {
        const selected = formInput.selectedOptions[0];
        formIdInput.value = selected?.dataset.formId || "";
    }

    function showMessage(text, success = true) {
        message.textContent = text;
        message.style.color = success ? "#15803d" : "#dc2626";
    }

    function saveRecords() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    }

    function resetForm() {
        form.reset();
        editingCode = null;
        codeInput.disabled = false;
        saveButton.hidden = false;
        updateButton.hidden = true;
        populateForms();
        showMessage("");
    }

    function renderTable() {
        const query = (searchInput?.value || "").trim().toLowerCase();

        tableBody.innerHTML = "";

        const filtered = records.filter(item =>
            [
                item.code,
                item.name,
                item.module,
                item.formName,
                item.assignment
            ].some(value =>
                String(value || "").toLowerCase().includes(query)
            )
        );

        filtered.forEach((item, index) => {
            const tr = document.createElement("tr");

            const values = [
                index + 1,
                item.code,
                item.name,
                item.module,
                item.formName,
                item.assignment,
                item.status
            ];

            values.forEach(value => {
                const td = document.createElement("td");
                td.textContent = value ?? "";
                tr.appendChild(td);
            });

            const actionCell = document.createElement("td");

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "EDIT";
            editButton.addEventListener("click", () => editRecord(item.code));

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "DELETE";
            deleteButton.addEventListener("click", () => deleteRecord(item.code));

            actionCell.append(editButton, deleteButton);
            tr.appendChild(actionCell);
            tableBody.appendChild(tr);
        });

        if (!filtered.length) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");
            td.colSpan = 8;
            td.textContent = "No T-Codes registered.";
            tr.appendChild(td);
            tableBody.appendChild(tr);
        }
    }

    function getFormData() {
        const selected = formInput.selectedOptions[0];

        return {
            code: codeInput.value.trim().toUpperCase(),
            name: nameInput.value.trim(),
            module: moduleInput.value,
            formName: selected?.textContent || "",
            formId: formIdInput.value,
            assignment: assignmentInput.value,
            status: statusInput.value,
            displayOrder: Number(orderInput.value) || 0,
            description: descriptionInput.value.trim()
        };
    }

    form.addEventListener("submit", event => {
        event.preventDefault();

        const data = getFormData();

        if (!data.code || !data.name || !data.module ||
            !data.formId || !data.assignment) {
            showMessage("Please complete all required fields and select a registered form.", false);
            return;
        }

        const duplicate = records.some(item =>
            item.code.toUpperCase() === data.code &&
            item.code !== editingCode
        );

        if (duplicate) {
            showMessage("This T-Code already exists.", false);
            return;
        }

        records.push(data);
        saveRecords();
        renderTable();
        resetForm();
        showMessage("T-Code saved successfully.");
    });

    function editRecord(code) {
        const item = records.find(record => record.code === code);
        if (!item) return;

        editingCode = code;

        codeInput.value = item.code;
        codeInput.disabled = true;
        nameInput.value = item.name;
        moduleInput.value = item.module;

        populateForms();
        formInput.value = item.formId;
        updateFormId();

        assignmentInput.value = item.assignment;
        statusInput.value = item.status;
        orderInput.value = item.displayOrder || "";
        descriptionInput.value = item.description || "";

        saveButton.hidden = true;
        updateButton.hidden = false;

        showMessage("Editing: " + item.code);
        form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    updateButton.addEventListener("click", () => {
        if (!editingCode) return;

        const data = getFormData();
        const index = records.findIndex(item => item.code === editingCode);

        if (index < 0) return;

        if (!data.name || !data.module || !data.formId || !data.assignment) {
            showMessage("Please complete all required fields and select a registered form.", false);
            return;
        }

        records[index] = data;
        saveRecords();
        renderTable();
        resetForm();
        showMessage("T-Code updated successfully.");
    });

    function deleteRecord(code) {
        if (!confirm("Delete T-Code " + code + "?")) return;

        records = records.filter(item => item.code !== code);
        saveRecords();
        renderTable();
        showMessage("T-Code deleted.");
    }

    resetButton.addEventListener("click", resetForm);
    moduleInput.addEventListener("change", populateForms);
    formInput.addEventListener("change", updateFormId);

    if (searchInput) {
        searchInput.addEventListener("input", renderTable);
    }

    updateButton.hidden = true;
    populateForms();
    renderTable();

    console.log("T-CODE MASTER: INITIALIZED SUCCESSFULLY");
})();
