"use strict";

(() => {

    const $ = id => document.getElementById(id);

    const state = {
        users: [],
        companies: [],
        access: [],
        resources: [],
        modules: [],
        original: new Map(),
        changes: new Map(),
        effective: new Set(),
        loadedUser: null,
        loadedCompany: null,
        busy: false
    };

    const key = (r, a) => JSON.stringify([r, a]);

    // =====================================
    // API CONNECTION
    // =====================================

    async function api(url, body) {

        const options = {
            cache: "no-store",
            credentials: "same-origin"
        };

        if (body !== undefined) {

            options.method = "POST";

            options.headers = {
                "Content-Type": "application/json"
            };

            options.body = JSON.stringify(body);
        }

        const response = await fetch(url, options);
        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(
                data.message || "REQUEST FAILED"
            );
        }

        return data;
    }

    // =====================================
    // MESSAGE
    // =====================================

    function message(text, type = "") {

        $("saMessage").textContent = text;

        $("saMessage").className =
            type ? "sa-" + type : "";
    }

    function element(tag, className, text) {

        const el = document.createElement(tag);

        if (className) el.className = className;

        if (text !== undefined) {
            el.textContent = text;
        }

        return el;
    }

    function option(value, text) {

        const op = document.createElement("option");

        op.value = value;
        op.textContent = text;

        return op;
    }

    // =====================================
    // BUSY CONTROL
    // =====================================

    function setBusy(value) {

        state.busy = value;

        $("saUser").disabled = value;
        $("saCompany").disabled = value;
        $("saLoad").disabled = value;

        $("saPermissionTree")
            .querySelectorAll("select,button")
            .forEach(el => el.disabled = value);

        updateSaveButton();
    }

    function updateSaveButton() {

        $("saSave").disabled =

            state.busy ||

            !state.loadedUser ||

            !state.loadedCompany ||

            state.changes.size === 0;
    }

    // =====================================
    // RESET PERMISSION EDITOR
    // =====================================

    function clearEditor() {

        state.original.clear();
        state.changes.clear();
        state.effective.clear();

        state.loadedUser = null;
        state.loadedCompany = null;

        $("saPermissionTree").replaceChildren();

        updateSaveButton();
    }

    // =====================================
    // LOAD REGISTERED USERS
    // =====================================

    async function loadUsers() {

        const data = await api("/api/admin/users");

        state.users = data.users || [];
        state.companies = data.companies || [];
        state.access = data.access || [];

        const previous = $("saUser").value;

        $("saUser").replaceChildren(
            option("", "SELECT USER")
        );

        for (const user of state.users) {

            if (!user.is_active ||
                user.is_super_admin) continue;

            $("saUser").append(

                option(

                    String(user.user_id),

                    user.full_name +
                    " (" + user.username + ")"

                )

            );
        }

        if (
            [...$("saUser").options]
                .some(o => o.value === previous)
        ) {
            $("saUser").value = previous;
        }

        loadCompanies();
    }

    // =====================================
    // LOAD ASSIGNED COMPANIES
    // =====================================

    function loadCompanies() {

        const userId = $("saUser").value;

        const previous = $("saCompany").value;

        $("saCompany").replaceChildren(
            option("", "SELECT COMPANY")
        );

        const allowed = new Set(

            state.access

                .filter(a =>
                    String(a.user_id) === userId
                )

                .map(a => String(a.company_id))

        );

        for (const company of state.companies) {

            const id = String(company.company_id);

            if (!allowed.has(id)) continue;

            $("saCompany").append(

                option(
                    id,
                    company.company_legal_name
                )

            );
        }

        if (
            [...$("saCompany").options]
                .some(o => o.value === previous)
        ) {
            $("saCompany").value = previous;
        }

        clearEditor();
    }

    // =====================================
    // LOAD DATABASE PERMISSIONS
    // =====================================

    async function loadPermissions() {

        if (state.busy) return;

        if (
            state.changes.size &&
            !confirm("Discard unsaved permissions?")
        ) return;

        const userId = $("saUser").value;

        const companyId = $("saCompany").value;

        if (!userId || !companyId) {

            message(
                "SELECT USER AND COMPANY FIRST",
                "error"
            );

            return;
        }

        clearEditor();
        setBusy(true);

        message("LOADING PERMISSIONS...");

        try {

            const [registry, permissionData] =
                await Promise.all([

                    api(
                        "/api/admin/security/resources"
                    ),

                    api(
                        "/api/admin/security/permissions" +
                        "?userId=" +
                        encodeURIComponent(userId) +
                        "&companyId=" +
                        encodeURIComponent(companyId)
                    )

                ]);

            state.resources =
                registry.resources || [];

            state.modules =
                registry.modules || [];

            state.loadedUser = userId;

            state.loadedCompany = companyId;

            for (
                const p of permissionData.permissions || []
            ) {

                state.original.set(

                    key(
                        p.resource_code,
                        p.action_code
                    ),

                    p.is_allowed

                );
            }

            for (
                const p of
                permissionData.effectivePermissions || []
            ) {

                state.effective.add(

                    key(
                        p.resource_code,
                        p.action_code
                    )

                );
            }

            renderTree();

            message(
                "PERMISSIONS LOADED",
                "success"
            );

        } catch (error) {

            clearEditor();
            message(error.message, "error");

        } finally {

            setBusy(false);
        }
    }

    // =====================================
    // PERMISSION FIELD
    // =====================================

    function createPermission(row) {

        const k = key(
            row.resource_code,
            row.action_code
        );

        const box = element(
            "div",
            "sa-action"
        );

        const label = element(
            "label",
            "",
            row.action_name
        );

        const select = document.createElement(
            "select"
        );

        select.setAttribute(
            "aria-label",
            row.resource_name +
            " " +
            row.action_name
        );

        select.append(

            option("inherit", "INHERIT ROLE"),

            option("allow", "ALLOW"),

            option("deny", "DENY")

        );

        const current = state.original.get(k);

        select.value =

            current === true ? "allow" :

            current === false ? "deny" :

            "inherit";

        const effective =
            state.effective.has(k);

        const status = element(

            "small",

            "sa-effective " +
            (effective
                ? "sa-allowed"
                : "sa-denied"),

            effective
                ? "CURRENT ACCESS: ALLOWED"
                : "CURRENT ACCESS: DENIED"

        );

        select.addEventListener("change", () => {

            const value =

                select.value === "allow" ? true :

                select.value === "deny" ? false :

                null;

            const previous =
                state.original.get(k) ?? null;

            if (value === previous) {

                state.changes.delete(k);

                status.textContent = effective
                    ? "CURRENT ACCESS: ALLOWED"
                    : "CURRENT ACCESS: DENIED";

            } else {

                state.changes.set(k, {

                    resource_code:
                        row.resource_code,

                    action_code:
                        row.action_code,

                    is_allowed: value

                });

                status.textContent =
                    "UNSAVED CHANGE";
            }

            updateSaveButton();

            message(
                state.changes.size +
                " UNSAVED PERMISSION CHANGES"
            );
        });

        label.append(select);

        box.append(label, status);

        return box;
    }

    // =====================================
    // BUILD DYNAMIC MODULE TREE
    // =====================================

    function renderTree() {

        const root = $("saPermissionTree");

        root.replaceChildren();

        const modules = new Map();

        const resources = new Map();

        for (const m of state.modules) {

            modules.set(m.module_code, {

                name: m.module_name,

                parent:
                    m.parent_module_code || null,

                resources: []

            });
        }

        for (const row of state.resources) {

            if (!modules.has(row.module_code)) {

                modules.set(row.module_code, {

                    name: row.module_name,

                    parent:
                        row.parent_module_code || null,

                    resources: []

                });
            }

            if (!resources.has(row.resource_code)) {

                const resource = {

                    code: row.resource_code,

                    name: row.resource_name,

                    parent:
                        row.parent_resource_code || null,

                    actions: []

                };

                resources.set(
                    row.resource_code,
                    resource
                );

                modules.get(row.module_code)
                    .resources.push(resource);
            }

            resources.get(row.resource_code)
                .actions.push(row);
        }

        const visitedModules = new Set();

        function drawModule(code, module, target) {

            if (visitedModules.has(code)) return;

            visitedModules.add(code);

            const panel = element(
                "details",
                "sa-module"
            );

            panel.open = true;

            panel.append(

                element(
                    "summary",
                    "",
                    module.name
                )

            );

            const visitedResources = new Set();

            function drawResource(resource, target) {

                if (
                    visitedResources.has(resource.code)
                ) return;

                visitedResources.add(resource.code);

                const box = element(
                    "div",
                    "sa-resource"
                );

                box.append(

                    element(

                        "div",

                        "sa-resource-title",

                        resource.name

                    )

                );

                const grid = element(
                    "div",
                    "sa-action-grid"
                );

                for (const row of resource.actions) {

                    grid.append(
                        createPermission(row)
                    );
                }

                box.append(grid);

                for (const child of module.resources) {

                    if (
                        child.parent === resource.code
                    ) {

                        drawResource(child, box);
                    }
                }

                target.append(box);
            }

            for (const resource of module.resources) {

                if (

                    !resource.parent ||

                    !module.resources.some(
                        r => r.code === resource.parent
                    )

                ) {

                    drawResource(resource, panel);
                }
            }

            for (const resource of module.resources) {

                drawResource(resource, panel);
            }

            for (const [childCode, child] of modules) {

                if (child.parent === code) {

                    drawModule(
                        childCode,
                        child,
                        panel
                    );
                }
            }

            if (!module.resources.length) {

                const empty = element(
                    "p",
                    "sa-effective",
                    "NO DIRECT FORMS REGISTERED"
                );

                empty.style.padding = "12px";

                panel.append(empty);
            }

            target.append(panel);
        }

        for (const [code, module] of modules) {

            if (

                !module.parent ||

                !modules.has(module.parent)

            ) {

                drawModule(code, module, root);
            }
        }

        for (const [code, module] of modules) {

            drawModule(code, module, root);
        }

        if (!modules.size) {

            root.append(

                element(
                    "p",
                    "",
                    "NO RESOURCES REGISTERED"
                )

            );
        }
    }

    // =====================================
    // SAVE PERMISSIONS
    // =====================================

    async function savePermissions() {

        if (
            state.busy ||
            !state.loadedUser ||
            !state.loadedCompany ||
            !state.changes.size
        ) return;

        const payload = {

            userId: state.loadedUser,

            companyId: Number(
                state.loadedCompany
            ),

            permissions: [
                ...state.changes.values()
            ]

        };

        setBusy(true);

        message("SAVING PERMISSIONS...");

        let saved = false;

        try {

            await api(

                "/api/admin/security/save",

                payload

            );

            state.changes.clear();

            saved = true;

        } catch (error) {

            message(error.message, "error");

        } finally {

            setBusy(false);
        }

        if (saved) {

            await loadPermissions();

            if (state.loadedUser) {

                message(
                    "PERMISSIONS SAVED SUCCESSFULLY",
                    "success"
                );
            }
        }
    }

    // =====================================
    // REFRESH AUTHORIZATION DIRECTORY
    // =====================================

    async function initializeDirectory() {

        if (state.busy || $("adminPanel").hidden) {
            return;
        }

        setBusy(true);

        try {

            await loadUsers();

            message(
                "SELECT USER AND COMPANY"
            );

        } catch (error) {

            message(error.message, "error");

        } finally {

            setBusy(false);
        }
    }

    // =====================================
    // INITIALIZE
    // =====================================

    function init() {

        if (!$("authorizationSection")) return;

        $("saUser").onchange = () => {

            loadCompanies();

            message(
                "SELECT COMPANY AND LOAD PERMISSIONS"
            );
        };

        $("saCompany").onchange = () => {

            clearEditor();

            message("LOAD PERMISSIONS");
        };

        $("saLoad").onclick = loadPermissions;

        $("saSave").onclick = savePermissions;

        $("saExpand").onclick = () => {

            $("saPermissionTree")
                .querySelectorAll("details")
                .forEach(el => el.open = true);
        };

        $("saCollapse").onclick = () => {

            $("saPermissionTree")
                .querySelectorAll("details")
                .forEach(el => el.open = false);
        };

        $("refreshButton").addEventListener(
            "click",
            initializeDirectory
        );

        const observer = new MutationObserver(() => {

            if ($("adminPanel").hidden) {

                clearEditor();

                $("saUser").replaceChildren();

                $("saCompany").replaceChildren();

                state.users = [];
                state.companies = [];
                state.access = [];

            } else {

                initializeDirectory();
            }
        });

        observer.observe(

            $("adminPanel"),

            {
                attributes: true,
                attributeFilter: ["hidden"]
            }

        );

        if (!$("adminPanel").hidden) {

            initializeDirectory();
        }
    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            init
        );

    } else {

        init();
    }

})();
