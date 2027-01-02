/* ============================================================================
   RAJA ERP — LDM-01 LEAD MANAGEMENT (Uniform Master Shell)
   - Matches exact .smx-* / .erp-uni-* design of RAJA ERP Standard Masters
   - Exact 12-field form with Searchable + Addable LSM-01 & ETP-01 (Group 03)
   - ZERO manual duplicate check button or upload mode choice:
       ERP automatically separates New / Duplicate / Possible / Rejected!
   - Full Multiple Select + Delete Selected + Clear Tab on all register tabs
   ============================================================================ */
(function () {
  "use strict";

  const LAYOUT_OPTIONS = [
    { key: "excel", label: "Excel Sheet" },
    { key: "sap", label: "SAP Fiori Horizon" },
    { key: "simple", label: "Simple Clean" },
    { key: "tally", label: "Tally Classic" },
    { key: "zoho", label: "Zoho Compact (1-Col)" },
    { key: "dense", label: "Ultra-Dense (3-Col)" }
  ];

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function getSavedLayout() {
    if (window.erpFormCompletionNav?.getSavedLayout) return window.erpFormCompletionNav.getSavedLayout();
    try {
      const k = localStorage.getItem("raja_erp_form_layout");
      return LAYOUT_OPTIONS.some((o) => o.key === k) ? k : "excel";
    } catch { return "excel"; }
  }

  function applyLayout(key) {
    if (window.erpFormCompletionNav?.applyFormLayout) return window.erpFormCompletionNav.applyFormLayout(key);
    const valid = LAYOUT_OPTIONS.some((o) => o.key === key) ? key : "excel";
    document.documentElement.setAttribute("data-erp-layout", valid);
    try { localStorage.setItem("raja_erp_form_layout", valid); } catch {}
    document.querySelectorAll(".erp-uni-layout-sel").forEach((s) => { if (s.value !== valid) s.value = valid; });
    return valid;
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || "");
        resolve(s.includes(",") ? s.split(",").pop() : s);
      };
      reader.onerror = () => reject(new Error("Could not read Excel file."));
      reader.readAsDataURL(file);
    });
  }

  const WORKFLOW_TABS = [
    { key: "summary", short: "SUM", label: "Lead Summary", group: "Overview", sub: "KPI counts and source, employee & date breakdowns" },
    { key: "entry", short: "NEW", label: "Lead Entry", group: "Data Collection", hotkey: "F4", sub: "Capture a new lead with master validation" },
    { key: "upload", short: "XLS", label: "Excel Upload", group: "Data Collection", sub: "Bulk import with duplicate & format screening" },
    { key: "register", short: "ALL", label: "All Leads Register", group: "Data Collection", hotkey: "F5", countKey: "all", sub: "Clean central register of all non-discarded leads" },
    { key: "duplicate_review", short: "DUP", label: "Duplicate Review", group: "Data Screening", countKey: "duplicate_review", tone: "is-warn", sub: "Compare side by side, merge, mark unique, or discard" },
    { key: "data_correction", short: "FIX", label: "Data Correction", group: "Data Screening", countKey: "data_correction", tone: "is-danger", sub: "Fix missing or invalid phone/email and re-route" },
    { key: "new_uncontacted", short: "UNCT", label: "New / Uncontacted", group: "Lead Processing", countKey: "new_uncontacted", tone: "is-info", sub: "Ready for first outreach call or email" },
    { key: "awaiting_response", short: "WAIT", label: "Awaiting Response", group: "Lead Processing", countKey: "awaiting_response", tone: "is-warn", sub: "Track follow-ups and record responses" },
    { key: "responded", short: "RESP", label: "Responded Leads", group: "Lead Processing", countKey: "responded", tone: "is-info", sub: "Verify contact and company information" },
    { key: "qualification", short: "QUAL", label: "Lead Qualification", group: "Lead Processing", countKey: "qualification", tone: "is-info", sub: "Define action plan and record final outcome" },
    { key: "qualified", short: "DONE", label: "Qualified Leads", group: "Closure", countKey: "qualified", tone: "is-success", sub: "Verified business opportunities ready for enquiry" },
    { key: "disqualified", short: "DISQ", label: "Disqualified Leads", group: "Closure", countKey: "disqualified", tone: "is-danger", sub: "Closed with mandatory reason; reopen when authorized" },
    { key: "deferred", short: "DEFR", label: "Deferred Leads", group: "Closure", countKey: "deferred", tone: "is-slate", sub: "Paused with scheduled future follow-up date" }
  ];

  const SIDEBAR_GROUPS = [
    { title: "Overview", keys: ["summary"] },
    { title: "Data Collection", keys: ["entry", "upload", "register"] },
    { title: "Data Screening", keys: ["duplicate_review", "data_correction"] },
    { title: "Lead Processing", keys: ["new_uncontacted", "awaiting_response", "responded", "qualification"] },
    { title: "Closure", keys: ["qualified", "disqualified", "deferred"] }
  ];

  const SCREEN_DOCS = {
    summary: {
      title: "Lead Summary",
      guide: {
        what: "A management overview dashboard showing live counts across every stage of LDM-01 Lead Management.",
        why: "Lets you spot bottlenecks immediately — duplicates waiting review, missing phone/emails, uncontacted leads, and overdue follow-ups — without cluttering individual registers.",
        how: "Review the KPI cards at the top and scan the Source-wise, Employee-wise, and Date-wise tables below. Click any blue number to jump directly to its matching filtered list.",
        action: "Prioritize overdue follow-ups, data correction items, and uncontacted new leads first.",
        after: "No data is modified on this screen; clicking a count opens the matching working list.",
        example: "If 'Overdue Follow-ups' shows 5, click the card to open only those 5 leads sorted by due date so the team can call them right away."
      },
      relationship: {
        source: "Aggregated directly from the single central leads table (public.leads) scoped to the active company.",
        masters: "LSM-01 (Lead Source Master) for Source-wise grouping and EMP-01 (Employee Master) for Employee-wise grouping.",
        auto: "All KPI totals, stage counts, overdue flags, and date/source/employee breakdowns are calculated automatically from saved records.",
        prev: "Reflects leads created or updated in Lead Entry, Excel Upload, Duplicate Review, Data Correction, and all Lead Processing screens.",
        next: "Clicking any count navigates to All Leads Register, Duplicate Review, Data Correction, New / Uncontacted, Awaiting Response, Responded, Qualification, Qualified, Disqualified, or Deferred Leads."
      }
    },
    entry: {
      title: "Lead Entry",
      guide: {
        what: "The standard 12-field form for adding a single new lead manually or editing an existing lead.",
        why: "Captures clean, standardized contact details and links every lead to an approved Source and Enquiry Type before outreach starts.",
        how: "Select a Source ID from LSM-01 (or click + to add a new source), enter Company Name, Contact Person, Mobile/Email, Enquiry Type from ETP-01, and save with Ctrl+S or Save Lead.",
        action: "Provide at least one valid Mobile Number or Email ID so the lead enters the calling queue immediately.",
        after: "The system automatically checks duplicates and contact usability, preserves your original entry snapshot, and routes the lead to New / Uncontacted, Duplicate Review, or Data Correction.",
        example: "Saving 'M/s Alpha Logistics (P) Ltd.' with a valid 10-digit mobile creates a new LD-* record marked Format Checked Only (not yet Verified) and sends it to New / Uncontacted."
      },
      relationship: {
        source: "Manual user input saved into the central leads table (public.leads).",
        masters: "LSM-01 (Lead Source Master — Source ID & Name) and ETP-01 (Enquiry Type Master — Enquiry Type Code & Name).",
        auto: "Lead ID (LD-YYYYMM-XXXX), Source Name, Enquiry Type Name, Company Name normalization fingerprint, contact format status, and Original Entry Snapshot.",
        prev: "Entry point for manual leads (also opened when clicking Edit inside a Lead Detail screen).",
        next: "Routes automatically to New / Uncontacted (usable contact), Data Correction (missing/invalid contact), or Duplicate Review (matching source ref, mobile, email, or company name)."
      }
    },
    upload: {
      title: "Excel Upload",
      guide: {
        what: "Bulk import tool that reads the standard Lead Import Excel template and screens every row before saving.",
        why: "Prevents duplicate records, bad source codes, and unusable contacts from polluting the CRM database during bulk imports.",
        how: "Download the Excel Template, fill in your rows using the dropdowns, choose the .xlsx file, inspect the automatic preview & Full Report, then commit the import.",
        action: "Review the validation report carefully and download the Excel Validation Report if any rows are flagged.",
        after: "Clean leads route to New / Uncontacted, duplicates route to Duplicate Review (never auto-merged or deleted), repeated exact/source-ref rows are skipped, and missing contacts route to Data Correction.",
        example: "Uploading 100 rows where 3 match an existing mobile number saves 97 leads appropriately and puts the 3 matches in Duplicate Review for manual checking."
      },
      relationship: {
        source: "Uploaded .xlsx file validated server-side against existing records in public.leads.",
        masters: "LSM-01 (Lead Source Master — VLOOKUP source validation) and ETP-01 (Enquiry Type Master — dropdown options).",
        auto: "Row-by-row duplicate classification (exact, source ref, mobile/email, fuzzy company name), format status, Lead ID generation, and downloadable validation report.",
        prev: "External spreadsheets prepared using the built-in Lead_Import_Template.xlsx.",
        next: "Clean rows → New / Uncontacted; Duplicate/possible rows → Duplicate Review; Missing/invalid rows → Data Correction."
      }
    },
    register: {
      title: "All Leads Register",
      guide: {
        what: "A clean, read-focused central table showing all non-discarded leads with search, filters, pagination, and Excel export.",
        why: "Gives a fast, uncluttered master view to look up any lead regardless of stage without showing every processing button on every row.",
        how: "Use the search box, Source/Enquiry/Employee/Date/Follow-up filters, and pagination controls to find records. Click View Details to open the full Lead Detail / Action Workspace.",
        action: "Open View Details to act on a lead, export filtered rows to Excel, or use authorized bulk delete when cleaning records.",
        after: "Opening a lead shows its separated status indicators and stage-appropriate actions; exporting downloads only rows matching your active filters.",
        example: "Filter by Source = SRC-001 and Follow-up = Overdue Only, then click Export Filtered .xlsx to share the call sheet."
      },
      relationship: {
        source: "Central leads table (public.leads), filtered live by company_id and active criteria.",
        masters: "LSM-01 (Source filter), ETP-01 (Enquiry Type filter), EMP-01 (Assigned Employee filter).",
        auto: "Current Stage badge, pagination counts, and live sidebar totals.",
        prev: "Receives all saved records from Lead Entry, Excel Upload, and Lead Summary drill-downs.",
        next: "Clicking View Details opens the Lead Detail / Action Workspace for that lead."
      }
    },
    duplicate_review: {
      title: "Duplicate Review",
      guide: {
        what: "Side-by-side comparison screen showing incoming leads flagged as possible or confirmed duplicates against existing leads.",
        why: "Protects existing CRM history — the ERP never automatically merges or deletes leads based only on name, phone, or email similarity.",
        how: "Review matching and differing fields side by side. Choose Merge New Information (selecting only the fields to copy), Mark Unique, Discard Duplicate, or Bulk Discard Confirmed Duplicates.",
        action: "Confirm whether the incoming record is truly a duplicate before choosing an action.",
        after: "Mark Unique routes the lead to New / Uncontacted (or Data Correction if contacts are unusable). Merge updates only selected fields on the existing lead and logs history. Discard keeps an audit trail.",
        example: "If 'Balaji Transprt' matches 'Balaji Transport' with a new office address, tick only Address and click Merge New Information."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = DUPLICATE_REVIEW paired with their matched existing lead.",
        masters: "LSM-01 (Lead Source Master) and ETP-01 (Enquiry Type Master) shown for comparison.",
        auto: "Normalized company name check, mobile/email exact check, fuzzy spelling match, and field-by-field diff highlights.",
        prev: "Sent here automatically by Lead Entry or Excel Upload when duplicates or fuzzy matches are detected.",
        next: "Mark Unique → New / Uncontacted (or Data Correction); Merge/Discard → incoming marked Discarded with audit log on existing record."
      }
    },
    data_correction: {
      title: "Data Correction Queue",
      guide: {
        what: "Queue of leads that cannot be contacted yet because both phone and email are missing, malformed, or confirmed invalid.",
        why: "Keeps invalid records out of the calling team's active queue while giving data operators a dedicated place to fix them.",
        how: "Click Fix & Route beside a lead, check the flagged reason, enter a valid phone number or email address, and save.",
        action: "Supply at least one usable contact detail (valid 10-digit mobile, alternate phone, or valid email).",
        after: "Once a usable contact is saved, the lead automatically leaves this queue and moves to New / Uncontacted (marked Format Checked Only — never auto-verified).",
        example: "A lead marked 'Invalid Number' after a disconnected call is updated with an alternate landline and moves back to New / Uncontacted."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = DATA_CORRECTION.",
        masters: "LSM-01 (Lead Source) and ETP-01 (Enquiry Type) context retained.",
        auto: "Correction reason, format validation status, and automatic routing after fix.",
        prev: "From Lead Entry/Excel Upload (missing or unusable contact details), or from Call/Email Activity when the last usable contact is confirmed invalid.",
        next: "Moves automatically to New / Uncontacted once at least one usable mobile or email is provided."
      }
    },
    new_uncontacted: {
      title: "New / Uncontacted Leads",
      guide: {
        what: "Active queue of clean, unique leads with at least one usable phone number or email that have not been contacted yet.",
        why: "Gives callers a focused starting list with zero duplicates, zero broken contacts, and zero imported-remark confusion.",
        how: "Click Start Contact Activity (or View Details) to open the lead, call the primary phone first (or email if no phone), and record the actual outcome.",
        action: "Log your real Call, Email, or Visit outcome — imported remarks never count as contact activity.",
        after: "Connected/Response Received moves the lead to Responded Leads; No Answer/Busy/Sent moves it to Awaiting Response; Invalid Number with no alternate contact moves it to Data Correction.",
        example: "Call the listed mobile number, choose 'No Answer', set tomorrow's follow-up date, and click Save & Next Lead to move to the next lead."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = NEW_UNCONTACTED.",
        masters: "LSM-01 (Source), ETP-01 (Enquiry Type), EMP-01 (Assigned Employee).",
        auto: "Recommended channel (Call First vs Email), contact format status, and automatic next-stage routing on save.",
        prev: "Receives clean leads from Lead Entry, Excel Upload, Duplicate Review (Mark Unique), and Data Correction (Fix & Route).",
        next: "Responded Leads (Connected / Response / Person Met), Awaiting Response (No Answer / Busy / Sent / Callback), or Data Correction (no usable contact left)."
      }
    },
    awaiting_response: {
      title: "Awaiting Response",
      guide: {
        what: "Follow-up tracker for leads where an outreach attempt was made (or deferred) and you are still waiting for a live response.",
        why: "Prevents leads from falling through the cracks by surfacing next follow-up timestamps and highlighting overdue leads.",
        how: "Click Record Response (or View Details) when attempting the next call, email, or visit. Log the real outcome and update the follow-up plan.",
        action: "Work overdue rows first and record every outreach attempt so history stays complete.",
        after: "When the prospect connects or responds, the lead moves automatically to Responded Leads and marks that contact Verified Working. If all contacts fail, it moves to Data Correction.",
        example: "An email was sent 2 days ago and is now overdue; call the contact, log 'Connected', and the lead automatically moves to Responded Leads."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage IN (AWAITING_RESPONSE, DEFERRED).",
        masters: "EMP-01 (Assigned Employee), LSM-01 (Source), ETP-01 (Enquiry Type).",
        auto: "Overdue follow-up indicator, last real communication outcome, and contact verification status.",
        prev: "Sent here from New / Uncontacted after No Answer/Busy/Sent/Callback, or from Closure when Deferred with a future date.",
        next: "Responded Leads (on real response), Data Correction (if no usable contact remains), or stays here with updated follow-up."
      }
    },
    responded: {
      title: "Responded Leads",
      guide: {
        what: "List of leads with a confirmed real communication outcome (Connected call, Email response, or Visit person met).",
        why: "Separates real conversations from uncontacted leads so the team verifies company name, contact person, designation, and business need before qualification.",
        how: "Click Verify Information (or View Details), confirm or update the company/contact details, note business requirements, and set Verification Status.",
        action: "Check Original vs Current values carefully before moving the lead to Lead Qualification.",
        after: "Saving preserves the original imported snapshot, logs every changed field to History, and moves the lead to Lead Qualification.",
        example: "After speaking to Ramesh Sharma, update his designation to 'Logistics Head' and requirement to '20 FTL loads/month', then save to send to Qualification."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = RESPONDED.",
        masters: "LSM-01 (Source), ETP-01 (Enquiry Type), EMP-01 (Assigned Employee).",
        auto: "Latest verified activity outcome, Contact Verification = Verified Working (only from real activity), and Original Snapshot preservation.",
        prev: "Moved here automatically from New / Uncontacted or Awaiting Response when a real connection/response is logged.",
        next: "Moves to Lead Qualification after Verify Information is saved."
      }
    },
    qualification: {
      title: "Lead Qualification",
      guide: {
        what: "Decision stage for verified leads where you assign an action plan, owner, and final qualification outcome.",
        why: "Ensures only genuine business opportunities move to Qualified Leads while non-fits are closed with clear, auditable reasons.",
        how: "Click Action Plan & Outcome (or View Details). Review verified details and choose Qualified, Disqualified (reason required), or Deferred (follow-up date required).",
        action: "Record a clear next action or closure outcome — never leave verified leads unactioned.",
        after: "Qualified moves to Qualified Leads; Disqualified moves to Disqualified Leads with mandatory reason; Deferred moves to Deferred Leads (and remains tracked in Awaiting Response).",
        example: "Mark a domestic FTL buyer as Qualified with remark 'Ready for enquiry', or mark an international-only shipper as Disqualified ('Outside Service Area')."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = QUALIFICATION.",
        masters: "EMP-01 (Assigned Owner), ETP-01 (Enquiry Type), LSM-01 (Source).",
        auto: "Original vs Current change audit trail, verification status, and outcome timestamp.",
        prev: "Received from Responded Leads after Verify Information.",
        next: "Qualified Leads, Disqualified Leads, or Deferred Leads depending on the chosen outcome."
      }
    },
    qualified: {
      title: "Qualified Leads",
      guide: {
        what: "Archive of verified leads marked as Qualified business opportunities.",
        why: "Provides a clean handoff list of sales-ready prospects separate from active calling queues.",
        how: "Click View Details or View History to inspect the full contact verification and activity timeline. Authorized users may Reopen with a mandatory reason if circumstances change.",
        action: "Review details for downstream enquiry/quotation conversion or export the qualified list.",
        after: "Reopening requires a reason and records an immutable audit event before returning the lead to the chosen active stage.",
        example: "Export Qualified Leads for the week to share confirmed prospects with the sales team."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = QUALIFIED.",
        masters: "LSM-01 (Source), ETP-01 (Enquiry Type), EMP-01 (Assigned Owner).",
        auto: "Closure outcome, timestamp, actor name, and full historical activity log.",
        prev: "Moved here from Lead Qualification when outcome = Qualified.",
        next: "Downstream enquiry/quotation work, or back to Qualification/Responded if explicitly reopened with a reason."
      }
    },
    disqualified: {
      title: "Disqualified Leads",
      guide: {
        what: "Closed leads that were ruled out with a mandatory disqualification reason.",
        why: "Prevents repeated calling of non-fit records while keeping an audit trail for reporting and future duplicate detection.",
        how: "Inspect the disqualification reason and history. Authorized managers can click Reopen and enter a reason if the prospect becomes relevant later.",
        action: "No outreach needed unless an authorized reopen is requested.",
        after: "Reopening records the reason and returns the lead to the selected active workflow stage.",
        example: "A prospect previously disqualified for 'No Requirement' calls back six months later — reopen with reason 'Client requested domestic quote'."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = DISQUALIFIED.",
        masters: "LSM-01 (Source), ETP-01 (Enquiry Type), EMP-01 (Assigned Owner).",
        auto: "Disqualification reason, remarks, closed-by user, and timestamp.",
        prev: "Moved here from Lead Qualification when outcome = Disqualified.",
        next: "Remains closed for audit & duplicate protection; returns to active processing only on authorized Reopen."
      }
    },
    deferred: {
      title: "Deferred Leads",
      guide: {
        what: "Leads paused temporarily because the prospect requested a later follow-up date (e.g., next quarter).",
        why: "Keeps future opportunities organized without losing track of the agreed follow-up date.",
        how: "Review the scheduled follow-up date, click View History or View Details to log a follow-up when due, or click Reopen to move back to active processing.",
        action: "Monitor upcoming dates and follow up when the scheduled date arrives.",
        after: "Logging a real activity or reopening moves the lead back into the active workflow automatically.",
        example: "A client says 'Check back in April after our new budget' — defer to April 1 so it stays tracked here and inside Awaiting Response."
      },
      relationship: {
        source: "Leads in public.leads with workflow_stage = DEFERRED.",
        masters: "EMP-01 (Assigned Owner), LSM-01 (Source), ETP-01 (Enquiry Type).",
        auto: "Follow-up date, overdue status if date passes, and deferral reason.",
        prev: "Moved here from Lead Qualification when outcome = Deferred with a required follow-up date.",
        next: "Returns to Awaiting Response / Responded when contacted, or Qualification on authorized Reopen."
      }
    },
    detail: {
      title: "Lead Detail / Action Workspace",
      guide: {
        what: "Focused single-lead workspace combining Contact Information, Activity Entry, Follow-up Plan, Verification Details, and Activity History.",
        why: "Replaces cluttered row buttons with one calm place where every status dimension is shown separately and accurately.",
        how: "Switch between the 5 sub-tabs to inspect contact format vs verification, log real Call/Email/Visit activities, update follow-ups, verify details, or review history. Use Save & Next Lead to work through a queue sequentially.",
        action: "Log actual communication outcomes and save changes — automatic routing handles the next stage.",
        after: "Saving updates the central lead record, writes an immutable history entry, refreshes counts, and optionally loads the next lead in your current list.",
        example: "Open the first lead in New / Uncontacted, log 'Call: Connected', click Save & Next Lead, and the next uncontacted lead loads automatically."
      },
      relationship: {
        source: "Single record from public.leads plus linked activity entries (ldm_lead_activities) and audit log (ldm_lead_history).",
        masters: "LSM-01 (Source), ETP-01 (Enquiry Type), EMP-01 (Assigned Employee).",
        auto: "Separated Format Validation, Contact Verification, Communication Outcome, Lead Stage, and Qualification Outcome indicators.",
        prev: "Opened via View Details or stage action buttons from any register or processing queue.",
        next: "Automatic routing moves the lead to the next appropriate queue on activity save, verification save, or closure outcome save."
      }
    }
  };

  const DEFAULT_OUTCOMES_BY_METHOD = {
    Call: [
      "Connected", "Interested", "Callback Requested", "Follow-up Scheduled",
      "Rate / Quotation Requested", "Meeting / Visit Fixed", "Details Sent on WhatsApp / SMS",
      "No Answer", "Ringing / Not Picked", "Busy", "Switched Off", "Not Reachable",
      "Out of Coverage Area", "Invalid Number", "Wrong Number", "Disconnected / Not in Service",
      "Language Barrier", "Voicemail Left", "Reception / Gatekeeper", "Not Interested",
      "Already Using Vendor", "Call Later This Week", "Call Later Next Month"
    ],
    Email: [
      "Sent", "Delivered", "Response Received", "Interested / Enquiry Received",
      "Quotation Requested", "Callback Requested", "Auto-Reply / Out of Office",
      "Forwarded to Decision Maker", "Bounced (Hard)", "Bounced (Soft)",
      "Invalid Email", "Blocked / Unsubscribed", "Not Interested", "No Reply Yet"
    ],
    Visit: [
      "Person Met", "Decision Maker Met", "Interested / Requirement Captured",
      "Quotation Requested", "Follow-up Visit Fixed", "Sample / Proposal Submitted",
      "Person Unavailable", "Left Visiting Card / Brochure", "Reception / Gatekeeper Only",
      "Rescheduled", "Incorrect Address", "Company Shifted / Relocated",
      "Office Closed", "Not Interested"
    ]
  };
  const DEFAULT_DISQUALIFY_REASONS = [
    "Invalid Contact",
    "Wrong Number / Not Relevant",
    "Incorrect Information",
    "Irrelevant Business",
    "Permanently Not Interested",
    "Budget / Price Mismatch",
    "Competitor Contract Active",
    "Service Not Offered (Lane/Mode)",
    "Too Small Volume",
    "Duplicate Lead",
    "Company Closed / Inactive",
    "No Response After Max Attempts",
    "Location Out of Service Area",
    "Payment / Credit Risk",
    "Other Reason"
  ];
  const DEFAULT_VERIFICATION_STATUSES = [
    "Pending Verification",
    "Format Checked Only",
    "Partially Verified",
    "Verified",
    "Verified Working (Call)",
    "Verified Working (Email)",
    "Verified Working (Visit)",
    "Awaiting Confirmation",
    "Needs Correction",
    "Invalid Contact",
    "Duplicate Confirmed",
    "Do Not Contact"
  ];
  const DEFAULT_TIME_SLOTS = [
    "Early Morning (05:00–07:00)",
    "Morning (07:00–09:00)",
    "Morning Office Start (09:00–10:30)",
    "Late Morning (10:30–12:00)",
    "Noon / Midday (12:00–13:30)",
    "Lunch Hours (13:00–14:30)",
    "Early Afternoon (14:00–15:30)",
    "Afternoon (15:00–16:30)",
    "Late Afternoon (16:30–18:00)",
    "Evening (18:00–19:30)",
    "Late Evening (19:30–21:00)",
    "Night (21:00–23:00)",
    "Late Night (23:00–05:00)",
    "Business Hours (09:00–18:00)",
    "First Half (Before 13:00)",
    "Second Half (After 13:00)",
    "Next Working Day",
    "Weekend",
    "Any Time",
    "Flexible / Client Convenience"
  ];
  const DEFAULT_DESIGNATIONS = [
    "Owner / Proprietor",
    "Managing Director (MD)",
    "Director",
    "CEO / Founder",
    "CFO",
    "COO",
    "Vice President (VP)",
    "General Manager (GM)",
    "Operations Manager",
    "Logistics Manager",
    "Supply Chain Manager",
    "Dispatch Manager",
    "Warehouse Manager",
    "Fleet Manager",
    "Procurement / Purchase Manager",
    "Purchase Head",
    "Admin Manager",
    "Sales Manager",
    "Branch Manager",
    "Plant Head",
    "Factory Manager",
    "Commercial Manager",
    "Finance / Accounts Manager",
    "Import / Export Manager",
    "Project Manager",
    "Executive / Coordinator",
    "Dispatch Executive",
    "Purchase Executive",
    "Accounts Executive",
    "Reception / Front Desk",
    "Office Assistant",
    "Broker / Agent",
    "Other"
  ];

  function normalizeUiTab(raw) {
    const k = String(raw || "summary").trim().toLowerCase();
    if (k === "duplicates") return "duplicate_review";
    if (k === "rejected") return "data_correction";
    return WORKFLOW_TABS.some((t) => t.key === k) ? k : "summary";
  }

  function isListTab(t) {
    return ["register", "data_correction", "new_uncontacted", "awaiting_response", "responded", "qualification", "qualified", "disqualified", "deferred"].includes(t);
  }

  function stageBadgeHtml(stage) {
    const s = String(stage || "").toUpperCase();
    const map = {
      NEW_UNCONTACTED: ["New / Uncontacted", "is-blue"],
      AWAITING_RESPONSE: ["Awaiting Response", "is-amber"],
      RESPONDED: ["Responded", "is-teal"],
      QUALIFICATION: ["Qualification", "is-purple"],
      QUALIFIED: ["Qualified", "is-green"],
      DISQUALIFIED: ["Disqualified", "is-red"],
      DEFERRED: ["Deferred / Nurture", "is-slate"],
      DUPLICATE_REVIEW: ["Duplicate Review", "is-amber"],
      DATA_CORRECTION: ["Data Correction", "is-red"]
    };
    const [lbl, cls] = map[s] || [s || "Active", "is-slate"];
    return `<span class="ldm4-badge ${cls}">${esc(lbl)}</span>`;
  }

  function contactStatusPill(status, channelLabel) {
    const st = String(status || "").toUpperCase();
    if (st === "VERIFIED_WORKING") return `<span class="ldm4-badge is-green" title="${esc(channelLabel)} confirmed working via outreach">${esc(channelLabel)}: Verified</span>`;
    if (st === "INVALID_CONFIRMED") return `<span class="ldm4-badge is-red" title="${esc(channelLabel)} confirmed invalid during outreach">${esc(channelLabel)}: Invalid</span>`;
    if (st === "BOUNCED") return `<span class="ldm4-badge is-red" title="Email bounced">${esc(channelLabel)}: Bounced</span>`;
    if (st === "INVALID_FORMAT") return `<span class="ldm4-badge is-red" title="Format invalid">${esc(channelLabel)}: Bad Format</span>`;
    if (st === "FORMAT_ONLY") return `<span class="ldm4-badge is-amber" title="Syntax valid only — not yet verified via outreach">${esc(channelLabel)}: Format Only</span>`;
    return `<span class="ldm4-badge is-slate">${esc(channelLabel)}: Missing</span>`;
  }

  function fmtDateTime(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
    return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  }

  function toDateValue(val) {
    if (!val) return "";
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = s.match(/^(\d{4}-\d{2}-\d{2})T/);
    if (m) return m[1];
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function fmtDateOnly(val) {
    const iso = toDateValue(val);
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function fmtDateSlot(dateVal, timeSlot, fallbackTs) {
    const dStr = toDateValue(dateVal || fallbackTs);
    const slot = String(timeSlot || "").trim();
    if (!dStr && !slot) return "—";
    const base = dStr ? fmtDateOnly(dStr) : "";
    if (base && slot) return `${base} · ${slot}`;
    return base || slot;
  }

  function fmtDateSlotHtml(dateVal, timeSlot, fallbackTs) {
    const dStr = toDateValue(dateVal || fallbackTs);
    const slot = String(timeSlot || "").trim();
    if (!dStr && !slot) return "—";
    return `${dStr ? esc(fmtDateOnly(dStr)) : ""}${slot ? `<span class="ldm4-slot-tag">${esc(slot)}</span>` : ""}`;
  }

  function outcomeCategoryForMethod(method) {
    const m = String(method || "Call").toLowerCase();
    if (m === "email") return "outcome_email";
    if (m === "visit") return "outcome_visit";
    return "outcome_call";
  }

  function emptyCounts() {
    return {
      all: 0, duplicate_review: 0, data_correction: 0, new_uncontacted: 0,
      awaiting_response: 0, responded: 0, qualification: 0, qualified: 0,
      disqualified: 0, deferred: 0, overdue: 0, active: 0, duplicate: 0, rejected: 0
    };
  }

  function emptyFilters() {
    return {
      q: "", source_code: "", enquiry_type_code: "", assigned_employee_id: "",
      date_from: "", date_to: "", pending_followup: "", sort: "newest"
    };
  }

  function mountLdmLeads(opts = {}) {
    const getCid = typeof opts.cid === "function" ? opts.cid : () => Number(document.documentElement.dataset.activeCompanyId || 0);
    const activeCid = () => Number(getCid() || 1);
    const doFetch = window.erpPreviewDemo?.fetch || window.fetch.bind(window);

    let host = opts.host || null;
    if (!host && window.erpWindowManager?.mount) {
      host = window.erpWindowManager.mount("LDM-01", {
        title: "CRM · LEAD MANAGEMENT (LDM-01)",
        tcode: "LDM-01",
        module: "CRM",
        fresh: true,
        inSplit: Boolean(opts.inSplit),
        onClose: opts.onClose
      });
    }
    if (!host) return;

    const state = {
      tab: normalizeUiTab(opts.initialTab || "summary"),
      sources: [],
      enquiryTypes: [],
      employees: [],
      workflowMeta: {
        outcomesByMethod: DEFAULT_OUTCOMES_BY_METHOD,
        disqualifyReasons: DEFAULT_DISQUALIFY_REASONS,
        verificationStatuses: DEFAULT_VERIFICATION_STATUSES,
        timeSlots: DEFAULT_TIME_SLOTS,
        designations: DEFAULT_DESIGNATIONS
      },
      counts: emptyCounts(),
      summary: null,
      rows: [],
      dupPairs: [],
      selectedIds: new Set(),
      filters: emptyFilters(),
      page: 1,
      pageSize: 50,
      pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 },
      detail: null,
      draft: emptyDraft(),
      alert: null,
      editingId: null,
      upload: { fileBase64: "", fileName: "", preview: null, lastReport: null, activeBucket: "new" },
      uploadMode: "leads",
      actUpload: { fileBase64: "", fileName: "", preview: null, lastResult: null, lastReport: null, activeBucket: "all" },
      statusMsg: "",
      statusKind: "info",
      sidebarCollapsed: (() => { try { return localStorage.getItem("ldm4_sidebar_collapsed") === "1"; } catch { return false; } })(),
      openSidebarGroups: new Set(SIDEBAR_GROUPS.map((g) => g.title))
    };

    function getWfMeta() {
      const m = state.workflowMeta || {};
      return {
        outcomesByMethod: m.outcomesByMethod || DEFAULT_OUTCOMES_BY_METHOD,
        disqualifyReasons: Array.isArray(m.disqualifyReasons) && m.disqualifyReasons.length ? m.disqualifyReasons : DEFAULT_DISQUALIFY_REASONS,
        verificationStatuses: Array.isArray(m.verificationStatuses) && m.verificationStatuses.length ? m.verificationStatuses : DEFAULT_VERIFICATION_STATUSES,
        timeSlots: Array.isArray(m.timeSlots) && m.timeSlots.length ? m.timeSlots : DEFAULT_TIME_SLOTS,
        designations: Array.isArray(m.designations) && m.designations.length ? m.designations : DEFAULT_DESIGNATIONS
      };
    }

    function empLabel(emp) {
      if (!emp) return "";
      const code = emp.employee_code ? `${emp.employee_code} · ` : "";
      return `${code}${emp.full_name || ""}`;
    }

    function employeeComboItems() {
      return (state.employees || []).map((e) => ({
        value: String(e.employee_id),
        label: e.full_name || "",
        sub: [e.employee_code, e.designation].filter(Boolean).join(" · "),
        search: `${e.employee_code || ""} ${e.full_name || ""} ${e.designation || ""}`.toLowerCase(),
        raw: e
      }));
    }

    function stringComboItems(list) {
      return (list || []).map((v) => ({
        value: String(v),
        label: String(v),
        sub: "",
        search: String(v).toLowerCase()
      }));
    }

    async function addCustomOption(category, value) {
      const clean = String(value || "").trim();
      if (!clean) return clean;
      const res = await apiJson("/api/ldm-leads/options", {
        method: "POST",
        body: JSON.stringify({ category, value: clean })
      });
      if (res.workflowMeta) state.workflowMeta = res.workflowMeta;
      invalidateCache();
      setStatus(`Added "${clean}" to dropdown list.`, "success");
      return res.value || clean;
    }

    async function addQuickEmployee(name) {
      const clean = String(name || "").trim();
      if (!clean) return null;
      const res = await apiJson("/api/ldm-leads/employees", {
        method: "POST",
        body: JSON.stringify({ full_name: clean })
      });
      if (Array.isArray(res.employees)) state.employees = res.employees;
      invalidateCache();
      setStatus(`Employee "${res.employee?.full_name || clean}" ${res.existing ? "found in" : "added to"} EMP-01.`, "success");
      return res.employee || null;
    }

    function comboHtml(id, { value = "", placeholder = "Search or add...", ariaLabel = "" } = {}) {
      return `
        <div class="ldm4-combo" id="${esc(id)}Wrap" data-combo-wrap="1">
          <input type="text" class="ldm4-combo-input" id="${esc(id)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" ${ariaLabel ? `aria-label="${esc(ariaLabel)}"` : ""}>
          <button type="button" class="ldm4-combo-arrow" tabindex="-1" aria-label="Toggle options">▾</button>
          <div class="ldm4-combo-list" hidden></div>
        </div>
      `;
    }

    function wireCombo(rootEl, id, opts = {}) {
      const wrap = rootEl.querySelector(`#${id}Wrap`);
      const input = wrap?.querySelector(".ldm4-combo-input");
      const arrow = wrap?.querySelector(".ldm4-combo-arrow");
      const listEl = wrap?.querySelector(".ldm4-combo-list");
      if (!wrap || !input || !listEl) return null;

      let getItems = typeof opts.getItems === "function" ? opts.getItems : () => stringComboItems(opts.items || []);
      let selectedValue = opts.initialValue !== undefined ? String(opts.initialValue ?? "") : input.value;
      let selectedLabel = opts.initialLabel !== undefined ? String(opts.initialLabel ?? "") : input.value;
      let activeIdx = -1;
      let isOpen = false;
      let lastRendered = [];
      let canAddText = "";

      if (selectedLabel && input.value !== selectedLabel) input.value = selectedLabel;

      const setVal = (val, label) => {
        selectedValue = String(val ?? "");
        selectedLabel = String(label ?? val ?? "");
        input.value = selectedLabel;
        if (typeof opts.onChange === "function") opts.onChange(selectedValue, selectedLabel);
      };

      const close = () => {
        isOpen = false;
        activeIdx = -1;
        listEl.hidden = true;
      };

      const renderList = (showAll = false) => {
        const items = getItems() || [];
        const qRaw = String(input.value || "").trim();
        const q = showAll ? "" : qRaw.toLowerCase();
        const filtered = q
          ? items.filter((it) => (it.search || String(it.label || "").toLowerCase()).includes(q))
          : items;
        lastRendered = filtered.slice(0, 120);
        const exactMatch = qRaw && items.some((it) => String(it.label || "").trim().toLowerCase() === qRaw.toLowerCase() || String(it.value || "").trim().toLowerCase() === qRaw.toLowerCase());
        canAddText = (opts.allowAdd && qRaw && !exactMatch) ? qRaw : "";

        let html = lastRendered.map((it, idx) => {
          const isSel = String(it.value) === selectedValue || (String(it.label).toLowerCase() === String(selectedLabel).toLowerCase() && selectedLabel !== "");
          return `<button type="button" class="ldm4-combo-opt ${idx === activeIdx ? "is-hi" : ""} ${isSel ? "is-sel" : ""}" data-cidx="${idx}"><span>${esc(it.label)}</span>${it.sub ? `<span class="ldm4-combo-sub">${esc(it.sub)}</span>` : ""}</button>`;
        }).join("");

        if (!lastRendered.length && !canAddText) {
          html = `<div class="ldm4-combo-empty">${opts.emptyText || "No matching options"}</div>`;
        }
        if (canAddText) {
          const addLabel = opts.addLabel ? opts.addLabel(canAddText) : `+ Add "${canAddText}"`;
          html += `<button type="button" class="ldm4-combo-add ${activeIdx === lastRendered.length ? "is-hi" : ""}" data-cadd="1">${esc(addLabel)}</button>`;
        }
        listEl.innerHTML = html;
        listEl.hidden = false;
        isOpen = true;
      };

      const pickItem = (it) => {
        if (!it) return;
        setVal(it.value, it.label);
        close();
      };

      const triggerAdd = async () => {
        if (!canAddText || typeof opts.onAdd !== "function") return;
        const text = canAddText;
        listEl.innerHTML = `<div class="ldm4-combo-empty">Adding "${esc(text)}"...</div>`;
        try {
          const added = await opts.onAdd(text);
          if (added && typeof added === "object" && added.value !== undefined) {
            setVal(added.value, added.label || text);
          } else {
            setVal(String(added || text), String(added || text));
          }
          close();
        } catch (err) {
          setStatus(err.message || "Could not add option.", "error");
          renderList(false);
        }
      };

      input.addEventListener("focus", () => renderList(true));
      input.addEventListener("input", () => {
        const cur = input.value;
        if (opts.mode !== "employee") {
          selectedValue = cur.trim();
          selectedLabel = cur.trim();
        } else if (!cur.trim()) {
          selectedValue = "";
          selectedLabel = "";
        }
        activeIdx = -1;
        renderList(false);
      });
      input.addEventListener("keydown", (e) => {
        const total = lastRendered.length + (canAddText ? 1 : 0);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (!isOpen) renderList(true);
          else { activeIdx = Math.min(total - 1, activeIdx + 1); renderList(false); }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          activeIdx = Math.max(0, activeIdx - 1);
          renderList(false);
        } else if (e.key === "Enter" && isOpen) {
          if (activeIdx >= 0 && activeIdx < lastRendered.length) {
            e.preventDefault();
            pickItem(lastRendered[activeIdx]);
          } else if (canAddText && activeIdx === lastRendered.length) {
            e.preventDefault();
            triggerAdd();
          } else if (lastRendered.length === 1 && !canAddText) {
            e.preventDefault();
            pickItem(lastRendered[0]);
          } else if (canAddText) {
            e.preventDefault();
            triggerAdd();
          }
        } else if (e.key === "Escape") {
          close();
        }
      });
      arrow?.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (isOpen) close();
        else { input.focus(); renderList(true); }
      });
      listEl.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const optBtn = e.target.closest("[data-cidx]");
        if (optBtn) { pickItem(lastRendered[Number(optBtn.dataset.cidx)]); return; }
        if (e.target.closest("[data-cadd]")) { triggerAdd(); }
      });
      input.addEventListener("blur", () => {
        setTimeout(() => {
          if (!wrap.contains(document.activeElement)) close();
        }, 120);
      });

      return {
        getValue: () => {
          if (opts.mode === "employee") {
            const raw = input.value.trim();
            if (!raw) return "";
            if (selectedValue && selectedLabel.toLowerCase() === raw.toLowerCase()) return selectedValue;
            const match = (getItems() || []).find((it) =>
              it.label.toLowerCase() === raw.toLowerCase() ||
              String(it.raw?.employee_code || "").toLowerCase() === raw.toLowerCase()
            );
            return match ? String(match.value) : "";
          }
          return input.value.trim();
        },
        getLabel: () => input.value.trim(),
        getSelectedEmployee: () => {
          if (opts.mode !== "employee") return null;
          const raw = input.value.trim();
          if (!raw) return null;
          const items = getItems() || [];
          const byId = items.find((it) => String(it.value) === String(selectedValue) && it.label.toLowerCase() === raw.toLowerCase());
          if (byId) return byId.raw;
          const byMatch = items.find((it) =>
            it.label.toLowerCase() === raw.toLowerCase() ||
            String(it.raw?.employee_code || "").toLowerCase() === raw.toLowerCase()
          );
          return byMatch ? byMatch.raw : null;
        },
        setItems: (nextFnOrArr) => {
          getItems = typeof nextFnOrArr === "function" ? nextFnOrArr : () => stringComboItems(nextFnOrArr || []);
        },
        setValue: (v, lbl) => setVal(v, lbl),
        close
      };
    }

    function dataFlowStructureHtml() {
      return `
        <div class="ldm4-struct-card">
          <div class="ldm4-struct-head">
            <span>Where Your Data Goes · Exact Table &amp; Workflow Structure</span>
            <span style="font-weight:500;font-size:10.5px;color:#cbd5e1;">Clean separation of Lead, Activity, Dropdown Lists &amp; Audit History</span>
          </div>
          <div class="ldm4-struct-grid">
            <div class="ldm4-struct-box">
              <h6>1. Master Lead Record</h6>
              <code>public.leads</code>
              <p>Stores company, contact, designation, verification status, assigned owner (EMP-01), follow-up <strong>Date</strong> + <strong>Day Slot</strong>, closure outcome/reason, and latest activity summary.</p>
            </div>
            <div class="ldm4-struct-box is-act">
              <h6>2. Every Call / Email / Visit</h6>
              <code>public.ldm_lead_activities</code>
              <p>Each logged outreach saves its own row with separate <strong>communication_date</strong> + <strong>time_of_day_slot</strong>, method, outcome, person met, next follow-up date + slot, and remarks. Never overwritten.</p>
            </div>
            <div class="ldm4-struct-box is-opt">
              <h6>3. Custom Dropdown Options</h6>
              <code>public.ldm_custom_options</code>
              <p>Every new <strong>Time Slot</strong>, <strong>Outcome</strong>, <strong>Designation</strong>, <strong>Verification Status</strong>, or <strong>Closure Reason</strong> added via form or Excel is saved per company and appears instantly in dropdowns &amp; templates.</p>
            </div>
            <div class="ldm4-struct-box is-aud">
              <h6>4. Complete Audit Trail</h6>
              <code>public.ldm_lead_history</code>
              <p>Records every stage move, verification, Excel activity import, reopen, and owner change with before/after stages, timestamp, and user name.</p>
            </div>
            <div class="ldm4-struct-box is-route">
              <h6>5. Automatic Tab Routing</h6>
              <code>Workflow Queues</code>
              <p><strong>Connected / Response / Met</strong> → Responded · <strong>No Answer / Busy / Sent</strong> → Awaiting Response · <strong>Invalid / Bounced</strong> → Data Correction · <strong>Verified</strong> → Qualification · <strong>Qualified / Disqualified / Deferred</strong> → Closure tabs.</p>
            </div>
          </div>
        </div>
      `;
    }


    const CACHE_TTL_MS = 30000;
    let metaCacheAt = 0;
    const tabDataCache = new Map();
    const inflightGets = new Map();
    let tabAbortCtrl = null;
    let activeTabReqId = 0;

    function invalidateCache() {
      metaCacheAt = 0;
      tabDataCache.clear();
    }

    function isAbortErr(err) {
      return Boolean(err && (err.name === "AbortError" || err.code === 20 || /aborted/i.test(String(err.message || ""))));
    }

    function emptyDraft() {
      return {
        lead_code: "",
        source_code: "",
        source_name: "",
        source_record_ref: "",
        business_name: "",
        contact_person: "",
        mobile_number: "",
        email_id: "",
        address: "",
        enquiry_type_code: "ENQ-010",
        enquiry_type_name: "Requirement Not Identified",
        collection_date: new Date().toISOString().slice(0, 10),
        remarks: ""
      };
    }

    async function apiJson(url, reqOpts = {}) {
      const method = String(reqOpts.method || "GET").toUpperCase();
      const headers = Object.assign({ "x-company-id": String(activeCid()) }, reqOpts.headers || {});
      if (reqOpts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
      const isGet = method === "GET";
      const dedupeKey = isGet && !reqOpts.signal ? `${activeCid()}:${url}` : "";

      if (dedupeKey && inflightGets.has(dedupeKey)) {
        return inflightGets.get(dedupeKey);
      }

      const promise = (async () => {
        const resp = await doFetch(url, Object.assign({}, reqOpts, { headers, credentials: "same-origin" }));
        const rawText = await resp.text().catch(() => "");
        let data = {};
        try { data = rawText ? JSON.parse(rawText) : {}; } catch {}
        if (!resp.ok || data.success === false) {
          const rawErr = data.error || data.message || "";
          const fallbackMsg = rawText && rawText.length < 240 && !/^\s*</.test(rawText)
            ? rawText.trim()
            : `Request failed (HTTP ${resp.status})`;
          const detail = rawErr || fallbackMsg;
          const msg = resp.ok || new RegExp(`HTTP\\s+${resp.status}`, "i").test(detail)
            ? detail
            : `HTTP ${resp.status}: ${detail}`;
          const err = new Error(msg);
          err.status = resp.status;
          err.data = data;
          throw err;
        }
        if (!isGet) invalidateCache();
        return data;
      })();

      if (dedupeKey) {
        inflightGets.set(dedupeKey, promise);
        promise.finally(() => { if (inflightGets.get(dedupeKey) === promise) inflightGets.delete(dedupeKey); });
      }
      return promise;
    }

    async function downloadFile(url, filename, postBody = null) {
      try {
        const headers = { "x-company-id": String(activeCid()) };
        const reqOpts = { method: postBody ? "POST" : "GET", headers, credentials: "same-origin" };
        if (postBody) {
          headers["Content-Type"] = "application/json";
          reqOpts.body = JSON.stringify(postBody);
        }
        const resp = await doFetch(url, reqOpts);
        if (!resp.ok) throw new Error(`Download failed (${resp.status})`);
        const blob = await resp.blob();
        const a = document.createElement("a");
        const u = URL.createObjectURL(blob);
        a.href = u;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 2000);
      } catch (e) { setStatus(e.message, "error"); }
    }

    function setStatus(msg, kind = "info") {
      state.statusMsg = msg || "";
      state.statusKind = kind;
      const el = host.querySelector("#ldm4Status");
      if (!el) return;
      if (!msg) { el.hidden = true; el.innerHTML = ""; return; }
      el.hidden = false;
      el.className = `ldm4-notice is-${kind}`;
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="ldm4-btn is-xs" id="ldm4StatusX" aria-label="Dismiss status">×</button>`;
      el.querySelector("#ldm4StatusX")?.addEventListener("click", () => setStatus(""));
    }

    function buildFilterQuery(tabKey) {
      const qs = new URLSearchParams({ tab: tabKey });
      const f = state.filters;
      if (f.q) qs.set("q", f.q);
      if (f.source_code) qs.set("source_code", f.source_code);
      if (f.enquiry_type_code) qs.set("enquiry_type_code", f.enquiry_type_code);
      if (f.assigned_employee_id) qs.set("assigned_employee_id", f.assigned_employee_id);
      if (f.date_from) qs.set("date_from", f.date_from);
      if (f.date_to) qs.set("date_to", f.date_to);
      if (f.pending_followup) qs.set("pending_followup", f.pending_followup);
      if (f.sort) qs.set("sort", f.sort);
      return qs;
    }

    async function loadMeta(force = false) {
      if (!force && metaCacheAt && (Date.now() - metaCacheAt < CACHE_TTL_MS)) {
        return;
      }
      const d = await apiJson("/api/ldm-leads/meta");
      state.sources = d.sources || [];
      state.enquiryTypes = d.enquiryTypes || [];
      state.employees = d.employees || [];
      if (d.workflowMeta) state.workflowMeta = d.workflowMeta;
      state.counts = Object.assign(emptyCounts(), d.counts || {});
      metaCacheAt = Date.now();
    }

    function applyTabResponse(tabKey, d) {
      if (tabKey === "summary") {
        state.summary = d;
        if (d.counts) state.counts = Object.assign(emptyCounts(), d.counts);
        return;
      }
      if (tabKey === "duplicate_review") {
        state.dupPairs = d.pairs || [];
        state.selectedIds.clear();
        if (d.counts) state.counts = Object.assign(emptyCounts(), d.counts);
        return;
      }
      state.rows = d.leads || [];
      if (d.pagination) {
        state.pagination = d.pagination;
        state.page = d.pagination.page;
      } else {
        state.pagination = { page: 1, pageSize: state.pageSize, total: state.rows.length, totalPages: 1 };
      }
      state.selectedIds.clear();
      if (d.counts) state.counts = Object.assign(emptyCounts(), d.counts);
    }

    async function loadTabData(tabKey = state.tab, force = false) {
      let url = "";
      if (tabKey === "summary") {
        url = "/api/ldm-leads/summary";
      } else if (tabKey === "duplicate_review") {
        const qs = new URLSearchParams();
        if (state.filters.q) qs.set("q", state.filters.q);
        url = `/api/ldm-leads/duplicates?${qs.toString()}`;
      } else if (isListTab(tabKey)) {
        const qs = buildFilterQuery(tabKey);
        qs.set("page", String(state.page || 1));
        qs.set("pageSize", String(state.pageSize || 50));
        url = `/api/ldm-leads?${qs.toString()}`;
      } else {
        return;
      }

      const cacheKey = `${activeCid()}:${tabKey}:${url}`;
      const cached = !force ? tabDataCache.get(cacheKey) : null;
      if (cached && (Date.now() - cached.at < CACHE_TTL_MS)) {
        applyTabResponse(tabKey, cached.data);
        return;
      }

      if (tabAbortCtrl) {
        try { tabAbortCtrl.abort(); } catch {}
      }
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      tabAbortCtrl = ac;
      const reqId = ++activeTabReqId;

      try {
        const d = await apiJson(url, ac ? { signal: ac.signal } : {});
        if (reqId !== activeTabReqId) return;
        tabDataCache.set(cacheKey, { at: Date.now(), data: d });
        if (d.counts) metaCacheAt = Date.now();
        applyTabResponse(tabKey, d);
      } catch (err) {
        if (isAbortErr(err)) return;
        throw err;
      } finally {
        if (tabAbortCtrl === ac) tabAbortCtrl = null;
      }
    }

    async function openLeadDetail(leadId, preferredSubTab = "") {
      const row = state.rows.find((r) => Number(r.lead_id) === Number(leadId));
      if (!row) return;
      const defaultSub = preferredSubTab
        || (state.tab === "new_uncontacted" || state.tab === "awaiting_response" ? "activity"
          : (state.tab === "responded" ? "verification"
            : (state.tab === "qualification" ? "followup"
              : (["qualified", "disqualified", "deferred"].includes(state.tab) ? "history" : "contact"))));
      state.detail = {
        lead: row,
        subTab: defaultSub,
        activities: [],
        history: [],
        originalSnapshot: row.original_snapshot || null,
        loading: true
      };
      render();
      try {
        const d = await apiJson(`/api/ldm-leads/${row.lead_id}/history`);
        if (state.detail && Number(state.detail.lead.lead_id) === Number(row.lead_id)) {
          state.detail.activities = d.activities || [];
          state.detail.history = d.history || [];
          state.detail.originalSnapshot = d.originalSnapshot || row.original_snapshot || null;
          if (d.lead) state.detail.lead = d.lead;
          state.detail.loading = false;
          render();
        }
      } catch (e) {
        if (state.detail) { state.detail.loading = false; render(); }
        setStatus(e.message, "error");
      }
    }

    const SCREEN_FLOW = {
      summary: { from: [{ tab: "entry", label: "Lead Entry" }, { tab: "upload", label: "Excel Upload" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "awaiting_response", label: "Awaiting Response" }, { tab: "duplicate_review", label: "Duplicate Review" }], steps: ["Open Lead Summary to check live counts for every stage.", "Look for red/yellow numbers (Overdue Follow-ups, Data Correction, Duplicate Review).", "Click any blue number to jump straight into that filtered list."] },
      entry: { from: [{ master: "LSM-01", label: "LSM-01 Lead Source" }, { master: "ETP-01", label: "ETP-01 Enquiry Type" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "duplicate_review", label: "Duplicate Review" }, { tab: "data_correction", label: "Data Correction" }], steps: ["Step 1: Pick a Source ID from LSM-01 (or click + to add a new source).", "Step 2: Enter Company Name, Contact Person, and at least one valid Mobile Number or Email.", "Step 3: Choose Enquiry Type (ETP-01) and click Save Lead (or press Ctrl+S)."] },
      upload: { from: [{ master: "LSM-01", label: "LSM-01 Lead Source" }, { master: "ETP-01", label: "ETP-01 Enquiry Type" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "duplicate_review", label: "Duplicate Review" }, { tab: "data_correction", label: "Data Correction" }], steps: ["Step 1: Click Excel Template to download the standard .xlsx file.", "Step 2: Fill rows starting at Row 2 using the dropdown columns, then choose the file here.", "Step 3: Review the automatic validation preview and click Commit Import to route every row safely."] },
      register: { from: [{ tab: "entry", label: "Lead Entry" }, { tab: "upload", label: "Excel Upload" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "qualified", label: "Qualified Leads" }], steps: ["Step 1: Use Search or the Source / Enquiry / Employee / Date / Follow-up filters.", "Step 2: Click Apply (or press Enter) to narrow the list.", "Step 3: Click View Details on any row to act on it, or click Export .xlsx to download."] },
      duplicate_review: { from: [{ tab: "entry", label: "Lead Entry" }, { tab: "upload", label: "Excel Upload" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "data_correction", label: "Data Correction" }], steps: ["Step 1: Compare the existing lead and incoming lead side by side.", "Step 2: Tick only new fields you want to keep if merging, or confirm it is a different business.", "Step 3: Click Merge New Information, Mark Unique, or Discard Duplicate."] },
      data_correction: { from: [{ tab: "entry", label: "Lead Entry" }, { tab: "upload", label: "Excel Upload" }, { tab: "new_uncontacted", label: "Invalid Contact Check" }], to: [{ tab: "new_uncontacted", label: "New / Uncontacted" }], steps: ["Step 1: Click Fix & Route beside a flagged lead.", "Step 2: Read why it was flagged and enter a valid 10-digit Mobile Number or Email ID.", "Step 3: Click Save — the lead automatically moves back to New / Uncontacted."] },
      new_uncontacted: { from: [{ tab: "entry", label: "Lead Entry" }, { tab: "upload", label: "Excel Upload" }, { tab: "data_correction", label: "Data Correction" }], to: [{ tab: "responded", label: "Responded Leads" }, { tab: "awaiting_response", label: "Awaiting Response" }, { tab: "data_correction", label: "Data Correction" }], steps: ["Step 1: Click Start Contact Activity beside a lead.", "Step 2: Call the primary phone first (or email if no phone) and select the real outcome.", "Step 3: Set a follow-up date if needed and click Save (or Save & Next Lead)."] },
      awaiting_response: { from: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "deferred", label: "Deferred Leads" }], to: [{ tab: "responded", label: "Responded Leads" }, { tab: "data_correction", label: "Data Correction" }], steps: ["Step 1: Work overdue (red) rows at the top first.", "Step 2: Click Record Response and log your Call, Email, or Visit outcome.", "Step 3: Save — a real response moves the lead automatically to Responded Leads."] },
      responded: { from: [{ tab: "new_uncontacted", label: "New / Uncontacted" }, { tab: "awaiting_response", label: "Awaiting Response" }], to: [{ tab: "qualification", label: "Lead Qualification" }], steps: ["Step 1: Click Verify Information beside a lead that replied or connected.", "Step 2: Confirm company name, contact person, designation, and actual requirement.", "Step 3: Pick Verification Status and save to move the lead to Lead Qualification."] },
      qualification: { from: [{ tab: "responded", label: "Responded Leads" }], to: [{ tab: "qualified", label: "Qualified Leads" }, { tab: "disqualified", label: "Disqualified Leads" }, { tab: "deferred", label: "Deferred Leads" }], steps: ["Step 1: Click Action Plan & Outcome on a verified lead.", "Step 2: Review the verified details and assign an owner / next action.", "Step 3: Choose Qualified, Disqualified (reason required), or Deferred (follow-up date required) and save."] },
      qualified: { from: [{ tab: "qualification", label: "Lead Qualification" }], to: [{ master: "CST-01", label: "Enquiry / Customer" }], steps: ["Step 1: Review sales-ready prospects in this clean archive list.", "Step 2: Click Export .xlsx to share or open View Details to inspect full history.", "Step 3: Authorized managers may click Reopen with a reason if needed."] },
      disqualified: { from: [{ tab: "qualification", label: "Lead Qualification" }], to: [{ tab: "qualification", label: "Reopen to Active" }], steps: ["Step 1: Check the disqualification reason and history before taking any action.", "Step 2: No calls are needed on closed leads.", "Step 3: Click Reopen (with a mandatory reason) only if the prospect becomes active again."] },
      deferred: { from: [{ tab: "qualification", label: "Lead Qualification" }], to: [{ tab: "awaiting_response", label: "Awaiting Response" }], steps: ["Step 1: Check the scheduled follow-up date for each paused lead.", "Step 2: When the date arrives, click View Details and log the new call/email.", "Step 3: Or click Reopen to move the lead back into active processing."] },
      detail: { from: [{ tab: "register", label: "All Leads Register" }], to: [{ tab: "responded", label: "Responded Leads" }, { tab: "qualification", label: "Lead Qualification" }], steps: ["Step 1: Switch between Contact, Activity, Follow-up, Verification, and History tabs.", "Step 2: Log real outreach outcomes or update verified details.", "Step 3: Click Save & Next Lead to move smoothly through the queue."] }
    };

    function bindDocJumpButtons(bg) {
      bg.querySelectorAll("[data-doc-jump-tab]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const nextTab = normalizeUiTab(btn.dataset.docJumpTab);
          closeModal();
          state.tab = nextTab;
          state.detail = null;
          state.page = 1;
          state.selectedIds.clear();
          try { await loadTabData(nextTab); } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
      bg.querySelectorAll("[data-doc-jump-master]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const code = btn.dataset.docJumpMaster;
          closeModal();
          if (window.openSupportingMasterTarget) window.openSupportingMasterTarget(code, { inSplit: false });
          else if (window.erpTcodeRouter?.open) window.erpTcodeRouter.open(code);
        });
      });
    }

    function renderFlowButtons(items) {
      if (!items || !items.length) return `<span style="color:#64748b;font-size:12px;">Direct start</span>`;
      return items.map((it) => it.tab
        ? `<button type="button" class="ldm4-doc-jump-btn" data-doc-jump-tab="${esc(it.tab)}">${esc(it.label)} →</button>`
        : `<button type="button" class="ldm4-doc-jump-btn" data-doc-jump-master="${esc(it.master)}">${esc(it.label)} ↗</button>`
      ).join("");
    }

    function openGuideModal(screenKey) {
      closeModal();
      const doc = SCREEN_DOCS[screenKey] || SCREEN_DOCS.summary;
      const g = doc.guide;
      const fl = SCREEN_FLOW[screenKey] || SCREEN_FLOW.summary;
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.style.zIndex = "320000";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true" style="z-index:320001;">
          <div class="ldm4-modal-head">
            <h4>Guide · ${esc(doc.title)} (LDM-01)</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <div class="ldm4-modal-body">
            <div class="ldm4-doc-list">
              <div class="ldm4-doc-block"><h5>What this screen is for</h5><p>${esc(g.what)}</p></div>
              <div class="ldm4-doc-block"><h5>How to do it (Step by Step)</h5><ol class="ldm4-doc-steps">${(fl.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>
              <div class="ldm4-doc-block" style="border-left-color:#16a34a;background:#f0fdf4;"><h5>What happens after saving / committing</h5><p>${esc(g.after)}</p></div>
              <div class="ldm4-doc-flow">
                <div class="ldm4-doc-flow-box"><h6>Comes from</h6><div class="ldm4-doc-jump-row">${renderFlowButtons(fl.from)}</div></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box is-cur"><h6>This screen</h6><strong>${esc(doc.title)}</strong></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box"><h6>Feeds into</h6><div class="ldm4-doc-jump-row">${renderFlowButtons(fl.to)}</div></div>
              </div>
              <div class="ldm4-doc-block"><h5>Quick Example</h5><p>${esc(g.example)}</p></div>
            </div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn is-primary" data-x="1">Got It</button>
          </div>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      bindDocJumpButtons(bg);
      document.body.appendChild(bg);
    }

    function openRelationshipModal(screenKey) {
      closeModal();
      const doc = SCREEN_DOCS[screenKey] || SCREEN_DOCS.summary;
      const r = doc.relationship;
      const fl = SCREEN_FLOW[screenKey] || SCREEN_FLOW.summary;
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.style.zIndex = "320000";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true" style="z-index:320001;">
          <div class="ldm4-modal-head">
            <h4>Relationship · ${esc(doc.title)} (LDM-01)</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <div class="ldm4-modal-body">
            <div class="ldm4-doc-list">
              <div class="ldm4-doc-block"><h5>What this screen is for</h5><p>${esc(doc.guide.what)}</p></div>
              <div class="ldm4-doc-flow">
                <div class="ldm4-doc-flow-box"><h6>Comes from</h6><div class="ldm4-doc-jump-row">${renderFlowButtons(fl.from)}</div></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box is-cur"><h6>This screen</h6><strong>${esc(doc.title)}</strong></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box"><h6>Feeds into</h6><div class="ldm4-doc-jump-row">${renderFlowButtons(fl.to)}</div></div>
              </div>
              <div class="ldm4-doc-block"><h5>How records move here</h5><ol class="ldm4-doc-steps">${(fl.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>
              <div class="ldm4-doc-block"><h5>Connected Lists &amp; Auto-Filled Fields</h5><p><strong>Lists:</strong> ${esc(r.masters)}<br><strong>Auto-filled:</strong> ${esc(r.auto)}</p></div>
              <div class="ldm4-doc-block" style="border-left-color:#2563eb;background:#eff6ff;"><h5>What happens next after saving</h5><p>${esc(r.next)}</p></div>
            </div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn is-primary" data-x="1">Close</button>
          </div>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      bindDocJumpButtons(bg);
      document.body.appendChild(bg);
    }

    async function loadList(statusOrTab) {
      const mapped = statusOrTab === "Active" ? "register"
        : (statusOrTab === "Duplicate" ? "duplicate_review"
          : (statusOrTab === "Rejected" ? "data_correction" : normalizeUiTab(statusOrTab)));
      return loadTabData(mapped);
    }

    function closeModal() { document.getElementById("ldm4Modal")?.remove(); }

    function rescanMissingBadges() {
      try { window.erpMissingTracker?.rescan?.(host); } catch {}
      try {
        window.requestAnimationFrame(() => {
          try { window.erpMissingTracker?.rescan?.(host); } catch {}
        });
      } catch {}
    }

    function formatDeleteResult(res, fallbackPrefix) {
      const deletedCount = Number(res.deletedCount ?? res.deleted ?? 0);
      const skipped = Number(res.skippedBlockedCount || 0);
      const codes = Array.isArray(res.blockedLeadCodes) && res.blockedLeadCodes.length
        ? `: ${res.blockedLeadCodes.slice(0, 6).join(", ")}${res.blockedLeadCodes.length > 6 ? `, +${res.blockedLeadCodes.length - 6} more` : ""}`
        : "";
      if (skipped > 0) {
        return {
          kind: deletedCount > 0 ? "warn" : "error",
          msg: `${fallbackPrefix} ${deletedCount} lead(s) deleted; ${skipped} skipped (linked to Field Visits / Enquiries${codes}).`
        };
      }
      return {
        kind: "success",
        msg: res.message || `${fallbackPrefix} ${deletedCount} lead(s) deleted.`
      };
    }

    function openConfirmModal({ title, bodyText, confirmLabel, onConfirm }) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.style.zIndex = "320000";
      bg.innerHTML = `
        <div class="ldm4-modal" role="dialog" aria-modal="true" style="z-index:320001;">
          <div class="ldm4-modal-head"><h4>${esc(title)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <div class="ldm4-modal-body">
            <div>${esc(bodyText)}</div>
            <div id="cfProgress" class="ldm4-notice is-info" style="margin-top:10px;border:1px solid #93c5fd;" hidden></div>
            <div id="cfErr" class="ldm4-notice is-error" style="margin-top:10px;border:1px solid #fca5a5;" hidden></div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
            <button type="button" class="ldm4-btn is-danger" id="cfYes">${esc(confirmLabel || "Delete")}</button>
          </div>
        </div>
      `;
      let running = false;
      bg.addEventListener("click", (e) => {
        if (running) return;
        if (e.target === bg || e.target.closest("[data-x]")) closeModal();
      });
      document.body.appendChild(bg);
      const yesBtn = bg.querySelector("#cfYes");
      const cancelBtn = bg.querySelector(".ldm4-modal-foot [data-x]");
      const closeXBtn = bg.querySelector(".ldm4-modal-head [data-x]");
      const progBox = bg.querySelector("#cfProgress");
      const errBox = bg.querySelector("#cfErr");
      const setProgress = (txt) => {
        if (progBox && txt) { progBox.textContent = txt; progBox.hidden = false; }
        if (yesBtn && txt) yesBtn.textContent = txt.length > 36 ? "Deleting..." : txt;
      };
      yesBtn?.focus();
      yesBtn?.addEventListener("click", async () => {
        if (yesBtn.disabled) return;
        const origLabel = yesBtn.textContent;
        running = true;
        yesBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (closeXBtn) closeXBtn.disabled = true;
        yesBtn.textContent = "Deleting...";
        if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
        if (progBox) { progBox.hidden = true; progBox.textContent = ""; }
        let succeeded = false;
        try {
          await onConfirm({ setProgress });
          succeeded = true;
          closeModal();
        } catch (err) {
          const statusPrefix = err?.status && !new RegExp(`HTTP\\s+${err.status}`, "i").test(String(err.message || ""))
            ? `HTTP ${err.status}: `
            : "";
          const msg = `${statusPrefix}${err?.message || "Delete failed."}`;
          if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
          setStatus(msg, "error");
        } finally {
          running = false;
          if (!succeeded && yesBtn) {
            yesBtn.disabled = false;
            yesBtn.textContent = origLabel;
          }
          if (!succeeded && cancelBtn) cancelBtn.disabled = false;
          if (!succeeded && closeXBtn) closeXBtn.disabled = false;
        }
      });
    }

    function openAddMasterModal({ title, codePlaceholder, codeLabel, nameLabel, initialName, showDescription, openFullLabel, onOpenFull, onSave }) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head"><h4>${esc(title)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <form id="amForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="amErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-grid" style="grid-template-columns:1fr;border:1px solid #cbd5e1;">
                <div class="ldm4-row"><label class="ldm4-lbl" for="amCode">${esc(codeLabel || "Code")}</label><div class="ldm4-ctrl"><input id="amCode" type="text" maxlength="40" placeholder="${esc(codePlaceholder || "Auto generated")}"></div></div>
                <div class="ldm4-row"><label class="ldm4-lbl" for="amName">${esc(nameLabel)} *</label><div class="ldm4-ctrl"><input id="amName" type="text" maxlength="120" value="${esc(initialName || "")}" placeholder="Enter name"></div></div>
                ${showDescription ? `<div class="ldm4-row"><label class="ldm4-lbl" for="amDesc">Description</label><div class="ldm4-ctrl"><textarea id="amDesc" maxlength="300" placeholder="Optional description"></textarea></div></div>` : ""}
              </div>
            </div>
            <div class="ldm4-modal-foot" style="justify-content:space-between;">
              <div>${openFullLabel ? `<button type="button" class="ldm4-btn is-xs" id="amOpenFull">${esc(openFullLabel)}</button>` : ""}</div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
                <button type="submit" class="ldm4-btn is-save" id="amSave">Save &amp; Select</button>
              </div>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      const errBox = bg.querySelector("#amErr");
      const saveBtn = bg.querySelector("#amSave");
      const showModalErr = (msg) => {
        if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
        setStatus(msg, "error");
      };
      bg.querySelector("#amOpenFull")?.addEventListener("click", () => {
        closeModal();
        if (typeof onOpenFull === "function") onOpenFull();
      });
      bg.querySelector("#amForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (saveBtn.disabled) return;
        const name = bg.querySelector("#amName").value.trim();
        const code = bg.querySelector("#amCode").value.trim().toUpperCase();
        const description = showDescription ? (bg.querySelector("#amDesc")?.value.trim() || "") : "";
        if (!name) {
          showModalErr(`${nameLabel} is required.`);
          bg.querySelector("#amName")?.focus();
          return;
        }
        if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
        const origLabel = saveBtn.textContent;
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";
        try {
          await onSave({ code, name, description });
          closeModal();
        } catch (err) {
          showModalErr(err?.message || "Save failed.");
          saveBtn.disabled = false;
          saveBtn.textContent = origLabel;
        }
      });
      setTimeout(() => bg.querySelector("#amName")?.focus(), 20);
    }

    function render() {
      const activeMeta = WORKFLOW_TABS.find((t) => t.key === state.tab) || WORKFLOW_TABS[0];
      const docKey = state.detail ? "detail" : state.tab;
      const screenTitle = state.detail
        ? `${state.detail.lead.lead_code} — ${state.detail.lead.business_name || "Lead Details"}`
        : (state.tab === "entry" && state.editingId ? `Edit Lead · ${state.draft.lead_code}` : activeMeta.label);
      const isEntryView = state.tab === "entry" && !state.detail;

      host.innerHTML = `
        <section class="smx-shell ldm4-shell" data-form-code="LDM-01" data-ldm-tab="${esc(state.detail ? "detail" : state.tab)}">
          <!-- 1. COMPACT TOP NAVY BAR -->
          <header class="smx-topbar">
            <div class="smx-title-group">
              <span class="smx-code">LDM-01</span>
              <h2>Lead Management</h2>
              <span class="smx-top-sep">|</span>
              <span class="smx-count">02 CRM · ${state.counts.all} Leads</span>
            </div>
            <div class="smx-top-actions">
              <button type="button" class="smx-btn-top" id="ldm4RefreshBtn" title="Refresh counts and view">Refresh</button>
              <button type="button" class="smx-btn-top is-close" id="ldm4CloseBtn">Close</button>
            </div>
          </header>

          <!-- 2. COLLAPSIBLE ACCORDION SIDEBAR + CLEAN RIGHT WORKSPACE -->
          <div class="ldm4-workspace">
            <aside class="ldm4-sidebar${state.sidebarCollapsed ? " is-collapsed" : ""}" aria-label="LDM-01 Navigation" data-missing-skip="1">
              <div class="ldm4-sidebar-head">
                <span class="ldm4-sidebar-brand">Stages</span>
                <button type="button" class="ldm4-sidebar-toggle" id="ldm4SidebarToggle" title="${state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}" aria-label="${state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}">${state.sidebarCollapsed ? "»" : "«"}</button>
              </div>
              ${SIDEBAR_GROUPS.map((grp) => {
                const isOpen = state.openSidebarGroups.has(grp.title);
                return `
                  <div class="ldm4-nav-grp${isOpen ? " is-open" : ""}" data-grp="${esc(grp.title)}">
                    <button type="button" class="ldm4-nav-grp-btn" data-grp-toggle="${esc(grp.title)}" aria-expanded="${isOpen ? "true" : "false"}">
                      <span>${esc(grp.title)}</span>
                      <span class="ldm4-nav-grp-caret">${isOpen ? "▾" : "▸"}</span>
                    </button>
                    <div class="ldm4-nav-grp-items">
                      ${grp.keys.map((k) => {
                        const t = WORKFLOW_TABS.find((x) => x.key === k);
                        if (!t) return "";
                        const cnt = t.countKey ? Number(state.counts[t.countKey] || 0) : null;
                        const displayCnt = t.key === "awaiting_response"
                          ? cnt + Number(state.counts.deferred || 0)
                          : cnt;
                        const isAct = state.tab === t.key && !state.detail;
                        return `
                          <button type="button" class="ldm4-nav-item ${isAct ? "is-active" : ""}" data-tab="${esc(t.key)}" title="${esc(t.label)}" aria-current="${isAct ? "page" : "false"}">
                            <span class="ldm4-nav-lbl">${esc(t.label)}</span>
                            <span class="ldm4-nav-short">${esc(t.short || t.label.slice(0, 4).toUpperCase())}</span>
                            ${displayCnt !== null ? `<span class="ldm4-nav-cnt ${t.tone || ""}">${displayCnt}</span>` : ""}
                          </button>
                        `;
                      }).join("")}
                    </div>
                  </div>
                `;
              }).join("")}
            </aside>

            <div class="ldm4-main" ${isEntryView ? "" : 'data-missing-skip="1"'}>
              <!-- Single slim inline header + status bar (min-height: 32px; padding: 4px 10px) -->
              <div class="ldm4-screen-bar" data-missing-skip="1">
                <div class="ldm4-screen-title-wrap">
                  ${state.detail ? `<button type="button" class="ldm4-btn is-xs" id="ldm4BackToList">← Back</button>` : ""}
                  <h3 class="ldm4-screen-title">${esc(screenTitle)}</h3>
                  <div id="ldm4Status" class="ldm4-notice is-${esc(state.statusKind)}" ${state.statusMsg ? "" : "hidden"}>
                    ${state.statusMsg ? `<span>${esc(state.statusMsg)}</span><button type="button" class="ldm4-btn is-xs" id="ldm4StatusX" aria-label="Dismiss status">×</button>` : ""}
                  </div>
                </div>
                <div class="ldm4-screen-actions">
                  ${state.tab === "upload" && !state.detail ? `<button type="button" class="erp-uni-sub-btn" id="ldm4TplBtn">Excel Template</button>` : ""}
                  <button type="button" class="ldm4-btn-meta is-guide" data-guide="${esc(docKey)}" title="Open plain-language screen guide">Guide</button>
                  <button type="button" class="ldm4-btn-meta is-rel" data-rel="${esc(docKey)}" title="Open master data & routing relationships">Relationship</button>
                </div>
              </div>

              <div class="ldm4-body" id="ldm4Body" ${isEntryView ? "" : 'data-missing-skip="1"'}></div>
            </div>
          </div>
        </section>
      `;

      host.querySelector("#ldm4StatusX")?.addEventListener("click", () => setStatus(""));
      host.querySelector("#ldm4TplBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      host.querySelector("#ldm4CloseBtn")?.addEventListener("click", () => window.erpWindowManager?.close?.("LDM-01"));
      host.querySelector("#ldm4SidebarToggle")?.addEventListener("click", () => {
        state.sidebarCollapsed = !state.sidebarCollapsed;
        try { localStorage.setItem("ldm4_sidebar_collapsed", state.sidebarCollapsed ? "1" : "0"); } catch {}
        const sb = host.querySelector(".ldm4-sidebar");
        if (sb) sb.classList.toggle("is-collapsed", state.sidebarCollapsed);
        const btn = host.querySelector("#ldm4SidebarToggle");
        if (btn) {
          btn.textContent = state.sidebarCollapsed ? "»" : "«";
          btn.title = state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
          btn.setAttribute("aria-label", btn.title);
        }
      });
      host.querySelectorAll("[data-grp-toggle]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const gTitle = btn.dataset.grpToggle;
          if (state.openSidebarGroups.has(gTitle)) state.openSidebarGroups.delete(gTitle);
          else state.openSidebarGroups.add(gTitle);
          const grpEl = btn.closest(".ldm4-nav-grp");
          const isOpen = state.openSidebarGroups.has(gTitle);
          grpEl?.classList.toggle("is-open", isOpen);
          btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
          const caret = btn.querySelector(".ldm4-nav-grp-caret");
          if (caret) caret.textContent = isOpen ? "▾" : "▸";
        });
      });
      host.querySelector("#ldm4BackToList")?.addEventListener("click", async () => {
        state.detail = null;
        try { await loadTabData(state.tab); } catch {}
        render();
      });
      host.querySelector("#ldm4RefreshBtn")?.addEventListener("click", async () => {
        try {
          invalidateCache();
          await loadMeta(true);
          await loadTabData(state.tab, true);
          if (state.detail) await openLeadDetail(state.detail.lead.lead_id, state.detail.subTab);
          else render();
          setStatus("Lead data refreshed.", "info");
        } catch (e) { setStatus(e.message, "error"); }
      });

      host.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const t = normalizeUiTab(btn.dataset.tab);
          state.tab = t;
          state.detail = null;
          state.alert = null;
          state.page = 1;
          state.selectedIds.clear();
          const grpObj = SIDEBAR_GROUPS.find((g) => g.keys.includes(t));
          if (grpObj) state.openSidebarGroups.add(grpObj.title);
          try {
            await loadTabData(t);
          } catch (e) { setStatus(e.message, "error"); }
          render();
          if (t === "entry") rescanMissingBadges();
        });
      });

      const body = host.querySelector("#ldm4Body");
      if (state.detail) renderDetailWorkspace(body);
      else if (state.tab === "summary") renderSummaryTab(body);
      else if (state.tab === "entry") renderEntryTab(body);
      else if (state.tab === "upload") renderUploadTab(body);
      else if (state.tab === "duplicate_review") renderDuplicateReviewTab(body);
      else renderListTab(body, state.tab);
    }

    // ---------- TAB 1: LEAD ENTRY (Exact 12 Fields, ZERO manual check button!) ----------
    function renderEntryTab(body) {
      const d = state.draft;
      body.innerHTML = `
        <div class="ldm4-form-wrap">
          ${state.alert ? `
            <div class="ldm4-alert">
              <strong>Possible Duplicate (Company Name Match):</strong> ${esc(state.alert.message)}
              <div class="ldm4-alert-actions">
                <button type="button" class="ldm4-btn is-warn is-xs" id="ldm4KeepSep">Keep Separate (Save to Register)</button>
                <button type="button" class="ldm4-btn is-danger is-xs" id="ldm4LogDup">Move to Duplicate Leads Tab</button>
                <button type="button" class="ldm4-btn is-xs" id="ldm4DismissAlert">Dismiss</button>
              </div>
            </div>
          ` : ""}
          <form id="ldm4EntryForm" autocomplete="off">
            <div class="ldm4-matrix-card">
              <div class="ldm4-matrix-head">
                <span>01 · Lead Entry Details (${state.editingId ? `Editing ${esc(d.lead_code)}` : "LDM-01"})</span>
                <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">ERP automatically checks duplicates &amp; red flags on Save</span>
              </div>
              <div class="ldm4-grid">
                <div class="ldm4-row">
                  <label class="ldm4-lbl">Lead ID</label>
                  <div class="ldm4-ctrl"><input type="text" value="${esc(d.lead_code || "Auto Generated")}" readonly></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fSrcInput" style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <span>Source ID *</span>
                    <button type="button" class="ldm4-btn is-xs" id="fSrcOpenLsmBtn" title="Open full LSM-01 Lead Source Master screen" style="padding:1px 6px;font-size:10px;line-height:1.3;">LSM-01 ↗</button>
                  </label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo">
                      <input id="fSrcInput" type="text" placeholder="Search SRC-001 or name..." value="${esc(d.source_code)}">
                      <button type="button" class="ldm4-btn is-xs" id="fSrcAddBtn" title="Quick-Create Lead Source (LSM-01)">+</button>
                      <div class="ldm4-combo-list" id="fSrcList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl">Source Name</label>
                  <div class="ldm4-ctrl"><input id="fSrcName" type="text" value="${esc(d.source_name)}" placeholder="Auto-populated" readonly></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fSrcRef">Source Record Reference</label>
                  <div class="ldm4-ctrl"><input id="fSrcRef" type="text" maxlength="180" value="${esc(d.source_record_ref)}" placeholder="Channel ID / Tender / RFQ ref"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fBiz">Customer / Company Name</label>
                  <div class="ldm4-ctrl"><input id="fBiz" type="text" maxlength="240" value="${esc(d.business_name)}" placeholder="Enter company name"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fPerson">Contact Person Name</label>
                  <div class="ldm4-ctrl"><input id="fPerson" type="text" maxlength="180" value="${esc(d.contact_person)}" placeholder="Enter person name"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fMobile">Mobile Number</label>
                  <div class="ldm4-ctrl"><input id="fMobile" type="tel" maxlength="30" value="${esc(d.mobile_number)}" placeholder="10-digit mobile number"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fEmail">Email ID</label>
                  <div class="ldm4-ctrl"><input id="fEmail" type="email" maxlength="180" value="${esc(d.email_id)}" placeholder="Enter email"></div>
                </div>
                <div class="ldm4-row is-wide">
                  <label class="ldm4-lbl" for="fAddr">Address</label>
                  <div class="ldm4-ctrl"><textarea id="fAddr" maxlength="1500" placeholder="Enter available address">${esc(d.address)}</textarea></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fEnqInput">Type of Enquiry</label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo">
                      <input id="fEnqInput" type="text" placeholder="Search enquiry type..." value="${esc(d.enquiry_type_name)}">
                      <button type="button" class="ldm4-btn is-xs" id="fEnqAddBtn" title="Open ETP-01 Enquiry Type Master (Group 03)">+</button>
                      <div class="ldm4-combo-list" id="fEnqList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fDate">Lead Collection Date</label>
                  <div class="ldm4-ctrl"><input id="fDate" type="date" value="${esc(d.collection_date)}"></div>
                </div>
                <div class="ldm4-row is-wide">
                  <label class="ldm4-lbl" for="fRemarks">Remarks</label>
                  <div class="ldm4-ctrl"><textarea id="fRemarks" maxlength="1500" placeholder="Optional">${esc(d.remarks)}</textarea></div>
                </div>
              </div>
            </div>
          </form>
        </div>
      `;

      const syncDraft = () => {
        state.draft.source_record_ref = body.querySelector("#fSrcRef").value.trim();
        state.draft.business_name = body.querySelector("#fBiz").value.trim();
        state.draft.contact_person = body.querySelector("#fPerson").value.trim();
        state.draft.mobile_number = body.querySelector("#fMobile").value.trim();
        state.draft.email_id = body.querySelector("#fEmail").value.trim();
        state.draft.address = body.querySelector("#fAddr").value.trim();
        state.draft.collection_date = body.querySelector("#fDate").value;
        state.draft.remarks = body.querySelector("#fRemarks").value.trim();
      };

      // Source ID searchable + addable combo (LSM-01)
      const srcInput = body.querySelector("#fSrcInput");
      const srcList = body.querySelector("#fSrcList");
      const srcNameEl = body.querySelector("#fSrcName");
      const renderSrcList = () => {
        const q = srcInput.value.trim().toLowerCase();
        const items = state.sources.filter((s) => !q || s.source_code.toLowerCase().includes(q) || s.source_name.toLowerCase().includes(q));
        srcList.innerHTML = (items.length
          ? items.map((s) => `
          <div class="ldm4-combo-item" data-sc="${esc(s.source_code)}" data-sn="${esc(s.source_name)}">
            <strong class="ldm4-mono">${esc(s.source_code)}</strong><span>${esc(s.source_name)}</span>
          </div>
        `).join("")
          : `<div class="ldm4-combo-item" style="color:#64748b;pointer-events:none;">No active lead sources found in LSM-01</div>`)
          + `<div class="ldm4-combo-add" id="fSrcQuickAdd">+ Quick-Create Lead Source (LSM-01)</div>`;
        srcList.hidden = false;
        srcList.querySelectorAll(".ldm4-combo-item[data-sc]").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.source_code = el.dataset.sc;
            state.draft.source_name = el.dataset.sn;
            srcInput.value = el.dataset.sc;
            srcNameEl.value = el.dataset.sn;
            srcList.hidden = true;
            rescanMissingBadges();
          });
        });
        srcList.querySelector("#fSrcQuickAdd")?.addEventListener("mousedown", (e) => { e.preventDefault(); srcList.hidden = true; openAddSource(); });
      };
      srcInput.addEventListener("focus", renderSrcList);
      srcInput.addEventListener("input", () => {
        const val = srcInput.value.trim().toUpperCase();
        const exact = state.sources.find((s) => s.source_code.toUpperCase() === val);
        state.draft.source_code = val;
        state.draft.source_name = exact ? exact.source_name : "";
        srcNameEl.value = state.draft.source_name;
        renderSrcList();
        rescanMissingBadges();
      });
      srcInput.addEventListener("blur", () => setTimeout(() => { srcList.hidden = true; }, 160));
      body.querySelector("#fSrcAddBtn")?.addEventListener("click", openAddSource);
      body.querySelector("#fSrcOpenLsmBtn")?.addEventListener("click", (e) => {
        e.preventDefault();
        syncDraft();
        if (!canOpenMaster("MST_LEAD_SOURCE")) {
          setStatus("You do not have permission to open Lead Source Master (LSM-01).", "error");
          return;
        }
        openFullLeadSourceMaster();
      });

      function canOpenMaster(resourceCode) {
        const sec = window.erpSecurity;
        if (!sec || typeof sec.can !== "function") return true;
        if (typeof sec.isSuperAdmin === "function" && sec.isSuperAdmin()) return true;
        if (window.erpPreviewDemo?.active) return true;
        const mstTab = document.querySelector('.erp-nav-tab[data-module-code="MST"]');
        const hasMstTab = Boolean(mstTab && !mstTab.disabled && !mstTab.hidden);
        if (resourceCode === "MST_MODULE") {
          if (hasMstTab) return true;
          return Boolean(
            sec.can("MST_LEAD_SOURCE", "OPEN") ||
            sec.can("MST_LEAD_SOURCE", "ENTRY") ||
            sec.can("MST_LEAD_SOURCE", "VIEW") ||
            sec.can("MST_BRANCH", "OPEN") ||
            sec.can("MST_CUSTOMER", "OPEN")
          );
        }
        if (
          sec.can(resourceCode, "CREATE") ||
          sec.can(resourceCode, "ENTRY") ||
          sec.can(resourceCode, "OPEN") ||
          sec.can(resourceCode, "VIEW") ||
          sec.can(resourceCode, "EDIT")
        ) {
          return true;
        }
        if (resourceCode === "MST_LEAD_SOURCE") {
          return Boolean(
            hasMstTab ||
            sec.can("CRM_LEAD", "ENTRY") ||
            sec.can("CRM_LEAD", "CREATE") ||
            sec.can("CRM_LEAD", "VIEW") ||
            sec.can("CRM_LEAD_CHANNEL", "ENTRY") ||
            sec.can("CRM_LEAD_CHANNEL", "VIEW") ||
            sec.can("OPS_ENQUIRY", "ENTRY") ||
            sec.can("OPS_ENQUIRY", "VIEW")
          );
        }
        return hasMstTab;
      }

      async function refreshLinkedMasters(msg = "") {
        try {
          await loadMeta();
          // Re-sync selected Source Name strictly against refreshed Active LSM-01 records
          if (state.draft.source_code) {
            const matchedSrc = state.sources.find((s) => s.source_code.toUpperCase() === state.draft.source_code.toUpperCase());
            state.draft.source_name = matchedSrc ? matchedSrc.source_name : state.draft.source_name;
          }
          // Re-sync selected Enquiry Type strictly against refreshed Active ETP-01 records
          if (state.draft.enquiry_type_code) {
            const matchedEnq = state.enquiryTypes.find((e) => e.code.toUpperCase() === state.draft.enquiry_type_code.toUpperCase());
            if (matchedEnq) state.draft.enquiry_type_name = matchedEnq.name;
          }
          if (msg) setStatus(msg, "info");
          render();
          rescanMissingBadges();
        } catch {}
      }

      function openFullLeadSourceMaster() {
        const onLsmClose = () => {
          window.erpWindowManager?.close?.("LSM-01");
          refreshLinkedMasters("Lead Source list refreshed from LSM-01.");
        };
        if (typeof window.erpForms?.openLeadSourceMaster === "function") {
          window.erpForms.openLeadSourceMaster({
            forceSameTab: true,
            inSplit: Boolean(opts.inSplit),
            onClose: onLsmClose
          });
        } else if (typeof window.erpTcodeRouter?.open === "function") {
          window.erpTcodeRouter.open("LSM-01", { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
        } else if (typeof window.erpLeadSourceMaster === "function" && typeof opts.api === "function") {
          window.erpLeadSourceMaster({
            api: opts.api,
            cid: getCid,
            status: (msg, isErr) => setStatus(msg, isErr ? "error" : "info"),
            onClose: onLsmClose
          });
        } else {
          setStatus("Lead Source Master (LSM-01) is unavailable.", "error");
        }
      }

      function openAddSource() {
        syncDraft();
        if (!canOpenMaster("MST_LEAD_SOURCE")) {
          setStatus("You do not have permission to open Lead Source Master (LSM-01).", "error");
          return;
        }
        const typedRaw = srcInput?.value?.trim() || "";
        const prefillName = typedRaw && !/^SRC-\d+$/i.test(typedRaw) && !state.sources.some((s) => s.source_code.toUpperCase() === typedRaw.toUpperCase())
          ? typedRaw
          : "";
        openAddMasterModal({
          title: "Quick-Create Lead Source (LSM-01)",
          codeLabel: "Source ID",
          codePlaceholder: "Auto-generated (SRC-XXX)",
          nameLabel: "Source Name",
          initialName: prefillName,
          showDescription: true,
          openFullLabel: "Open Full LSM-01 ↗",
          onOpenFull: openFullLeadSourceMaster,
          async onSave({ code, name, description }) {
            const payload = {
              source_name: name,
              source_description: description
            };
            if (code) payload.source_code = code;
            const res = await apiJson("/api/ldm-leads/sources", {
              method: "POST",
              body: JSON.stringify(payload)
            });
            const item = res.item || res.source;
            if (!item || !item.source_code) {
              throw new Error("Server did not return the saved Lead Source record.");
            }
            await loadMeta();
            if (!state.sources.some((s) => s.source_code.toUpperCase() === item.source_code.toUpperCase())) {
              state.sources.push(item);
            }
            state.draft.source_code = item.source_code;
            state.draft.source_name = item.source_name;
            window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: "lead_source", record: item } }));
            setStatus(
              res.existing
                ? `Selected existing Active source ${item.source_code} — ${item.source_name}.`
                : `Created & selected ${item.source_code} — ${item.source_name} in LSM-01.`,
              "success"
            );
            render();
            rescanMissingBadges();
          }
        });
      }

      // Enquiry Type searchable combo (strictly Active ETP-01 records in Group 03)
      const enqInput = body.querySelector("#fEnqInput");
      const enqList = body.querySelector("#fEnqList");
      const renderEnqList = () => {
        const q = enqInput.value.trim().toLowerCase();
        const items = state.enquiryTypes.filter((e) => !q || e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));
        enqList.innerHTML = (items.length
          ? items.map((e) => `
          <div class="ldm4-combo-item" data-ec="${esc(e.code)}" data-en="${esc(e.name)}">
            <span>${esc(e.name)}</span><small class="ldm4-mono">${esc(e.code)}</small>
          </div>
        `).join("")
          : `<div class="ldm4-combo-item" style="color:#64748b;pointer-events:none;">No active enquiry types found in ETP-01</div>`)
          + `<div class="ldm4-combo-add" id="fEnqQuickAdd">+ Open ETP-01 Enquiry Type Master (Group 03)</div>`;
        enqList.hidden = false;
        enqList.querySelectorAll(".ldm4-combo-item[data-ec]").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.enquiry_type_code = el.dataset.ec;
            state.draft.enquiry_type_name = el.dataset.en;
            enqInput.value = el.dataset.en;
            enqList.hidden = true;
          });
        });
        enqList.querySelector("#fEnqQuickAdd")?.addEventListener("mousedown", (e) => { e.preventDefault(); enqList.hidden = true; openAddEnq(); });
      };
      enqInput.addEventListener("focus", renderEnqList);
      enqInput.addEventListener("input", () => {
        const val = enqInput.value.trim();
        const exact = state.enquiryTypes.find((e) => e.name.toLowerCase() === val.toLowerCase() || e.code.toUpperCase() === val.toUpperCase());
        state.draft.enquiry_type_code = exact ? exact.code : "";
        state.draft.enquiry_type_name = exact ? exact.name : val;
        renderEnqList();
      });
      enqInput.addEventListener("blur", () => setTimeout(() => { enqList.hidden = true; }, 160));
      body.querySelector("#fEnqAddBtn")?.addEventListener("click", openAddEnq);

      function openAddEnq() {
        syncDraft();
        if (!canOpenMaster("MST_MODULE")) {
          setStatus("You do not have permission to open Enquiry Type Master (ETP-01).", "error");
          return;
        }
        if (window.erpStdMasters?.open) {
          window.erpStdMasters.open("enquiry_type", {
            forceSameTab: true,
            onClose: () => refreshLinkedMasters("Enquiry Type list refreshed from ETP-01.")
          });
        } else if (window.erpTcodeRouter?.open) {
          window.erpTcodeRouter.open("ETP-01", { forceSameTab: true });
        } else {
          setStatus("Enquiry Type Master (ETP-01) is unavailable.", "error");
        }
      }

      const submitSave = async (extra = {}) => {
        syncDraft();
        try {
          if (state.editingId) {
            await apiJson(`/api/ldm-leads/${state.editingId}`, { method: "PUT", body: JSON.stringify(state.draft) });
            state.editingId = null;
            state.draft = emptyDraft();
            state.alert = null;
            await loadMeta();
            setStatus("Lead updated successfully.", "success");
            render();
            return;
          }
          const res = await apiJson("/api/ldm-leads", { method: "POST", body: JSON.stringify(Object.assign({ autoRoute: true }, state.draft, extra)) });
          await loadMeta();
          state.draft = emptyDraft();
          state.alert = null;
          if (res.autoRouted && res.bucket === "duplicate") {
            setStatus(`Duplicate auto-detected — sent to Duplicate Leads tab (${res.lead.lead_code}): ${res.message}`, "warn");
          } else if (res.autoRouted && res.bucket === "rejected") {
            setStatus(`Red Flag auto-detected — sent to Rejected tab (${res.lead.lead_code}): ${res.message}`, "error");
          } else {
            setStatus(`Saved ${res.lead.lead_code} to Lead Register.`, "success");
          }
          render();
        } catch (err) {
          if (err.data?.bucket === "possible") {
            state.alert = { bucket: "possible", message: err.message };
            render();
          } else {
            setStatus(err.message, "error");
          }
        }
      };

      body.querySelector("#ldm4EntryForm")?.addEventListener("submit", (e) => { e.preventDefault(); submitSave(); });
      host.querySelector("#ldm4ScSave")?.addEventListener("click", () => submitSave());
      host.querySelector("#ldm4ScClear")?.addEventListener("click", () => { state.editingId = null; state.draft = emptyDraft(); state.alert = null; render(); });
      body.querySelector("#ldm4KeepSep")?.addEventListener("click", () => submitSave({ confirm_possible: true }));
      body.querySelector("#ldm4LogDup")?.addEventListener("click", () => submitSave({ save_to_bucket: true }));
      body.querySelector("#ldm4DismissAlert")?.addEventListener("click", () => { state.alert = null; render(); });
    }

    // ---------- TAB 2: STRUCTURED EXCEL IMPORT & VALIDATION (1. NEW LEADS · 2. ACTIVITY / FOLLOW-UP / VERIFICATION / CLOSURE) ----------
    function renderUploadTab(body) {
      const up = state.upload;
      const au = state.actUpload;
      const mode = state.uploadMode === "activity" ? "activity" : "leads";
      const pv = up.preview;
      const reportRows = pv?.validationReport || up.lastReport || [];
      const bucketRows = pv
        ? (up.activeBucket === "new" ? pv.newRows
          : (up.activeBucket === "duplicate" ? pv.duplicateRows
            : (up.activeBucket === "possible" ? pv.possibleRows
              : (up.activeBucket === "report" ? reportRows : pv.rejectedRows))))
        : [];

      const apv = au.preview;
      const actReportRows = apv?.validationReport || apv?.rows || au.lastReport || [];
      const actCounts = apv?.summary || {
        total: actReportRows.length,
        readyCount: actReportRows.filter((r) => r.status === "READY").length,
        warningCount: actReportRows.filter((r) => r.status === "WARNING").length,
        validTotal: actReportRows.filter((r) => r.status === "READY" || r.status === "WARNING").length,
        errorCount: actReportRows.filter((r) => r.status === "ERROR").length,
        newOptionsCount: (apv?.newCustomOptions || []).length
      };
      const actBucketRows = actReportRows.filter((r) => {
        if (au.activeBucket === "ready") return r.status === "READY";
        if (au.activeBucket === "warning") return r.status === "WARNING";
        if (au.activeBucket === "error") return r.status === "ERROR";
        return true;
      });

      const switcherHtml = `
        <div class="ldm4-import-tabs" data-missing-skip="1">
          <button type="button" class="ldm4-import-tab ${mode === "leads" ? "is-active" : ""}" data-upmode="leads">
            <strong>1. New Leads Bulk Import</strong>
            <span>Download Lead_Import_Template.xlsx · Duplicate &amp; contact screening · Validation report</span>
          </button>
          <button type="button" class="ldm4-import-tab ${mode === "activity" ? "is-active" : ""}" data-upmode="activity">
            <strong>2. Activity, Follow-up, Verification &amp; Closure Import</strong>
            <span>Download 8-sheet Template · Upload &amp; Validate · Auto-add dropdowns · Stage routing preview</span>
          </button>
        </div>
      `;

      if (mode === "leads") {
        body.innerHTML = `
          <div class="ldm4-form-wrap">
            ${switcherHtml}
            <div class="ldm4-matrix-card">
              <div class="ldm4-matrix-head">
                <span>Step-by-Step · New Leads Excel Upload &amp; Validation</span>
                <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">Never auto-merges or deletes existing leads</span>
              </div>
              <div style="padding:12px;">
                <div class="ldm4-step-strip">
                  <span class="ldm4-step-chip is-active">1. Download Template</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${pv ? "is-done" : ""}">2. Upload &amp; Validate (.xlsx)</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${pv ? "is-active" : ""}">3. Review &amp; Export Report</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${up.lastReport?.length && !pv ? "is-done" : ""}">4. Commit to Workflow Tabs</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
                  <button type="button" class="ldm4-btn is-primary" id="upDlTpl">1. Download Lead_Import_Template.xlsx</button>
                  <button type="button" class="ldm4-btn is-save" id="upPickBtn">2. Upload &amp; Validate Excel (.xlsx)</button>
                  <input type="file" id="upFileInput" accept=".xlsx" hidden>
                  ${up.fileName ? `<span class="ldm4-badge is-green">${esc(up.fileName)}</span>` : ""}
                  ${reportRows.length ? `<button type="button" class="ldm4-btn is-xs" id="upDlReportBtn">Download Validation Report (.xlsx)</button>` : ""}
                </div>

                ${pv ? `
                  <div class="ldm4-kpi-row">
                    <div class="ldm4-kpi"><span>Total Rows</span><strong>${pv.summary.totalUploaded}</strong></div>
                    <button type="button" class="ldm4-kpi is-green ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new"><span>→ New / Uncontacted</span><strong>${pv.summary.newCount}</strong></button>
                    <button type="button" class="ldm4-kpi is-orange ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate"><span>→ Duplicate Review</span><strong>${pv.summary.duplicateCount}</strong></button>
                    <button type="button" class="ldm4-kpi is-amber ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible"><span>→ Possible / Fuzzy</span><strong>${pv.summary.possibleCount}</strong></button>
                    <button type="button" class="ldm4-kpi is-red ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected"><span>→ Data Correction</span><strong>${pv.summary.rejectedCount}</strong></button>
                  </div>

                  <div class="ldm4-matrix-card">
                    <div class="ldm4-subtabs">
                      <button type="button" class="ldm4-subtab ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new">New (${pv.summary.newCount})</button>
                      <button type="button" class="ldm4-subtab ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate">Strong Duplicates (${pv.summary.duplicateCount})</button>
                      <button type="button" class="ldm4-subtab ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible">Possible / Fuzzy (${pv.summary.possibleCount})</button>
                      <button type="button" class="ldm4-subtab ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected">Data Correction (${pv.summary.rejectedCount})</button>
                      <button type="button" class="ldm4-subtab ${up.activeBucket === "report" ? "is-active" : ""}" data-bucket="report">Full Report (${reportRows.length})</button>
                      <span style="flex:1 1 auto;"></span>
                      ${up.activeBucket !== "report" && bucketRows.length ? `<button type="button" class="ldm4-btn is-xs" id="upDlBucketBtn" style="margin:3px;">Export Tab .xlsx</button>` : ""}
                      <button type="button" class="ldm4-btn is-save" id="upCommitBtn" style="margin:3px;">Commit Import to Workflow Tabs</button>
                    </div>
                    <div class="ldm4-tbl-wrap" style="max-height:420px;">
                      <table class="ldm4-table">
                        <thead>
                          <tr><th>Row</th><th>Source ID</th><th>Company Name</th><th>Mobile</th><th>Email</th><th>Target Stage</th><th>Flag</th><th>Validation Detail</th></tr>
                        </thead>
                        <tbody>
                          ${bucketRows.length ? bucketRows.map((r) => `
                            <tr>
                              <td class="ldm4-mono">#${r.row_no}</td>
                              <td class="ldm4-mono">${esc(r.source_code || "—")}</td>
                              <td><strong>${esc(r.business_name || "—")}</strong></td>
                              <td class="ldm4-mono">${esc(r.mobile_number || "—")}</td>
                              <td>${esc(r.email_id || "—")}</td>
                              <td>${stageBadgeHtml(r.target_stage || "NEW_UNCONTACTED")}</td>
                              <td><span class="ldm4-badge is-slate">${esc(r.flagType || r.flag_type || "CLEAN")}</span></td>
                              <td><span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(r.duplicate_reason || r.reason)}</span></td>
                            </tr>
                          `).join("") : `<tr><td colspan="8" class="ldm4-empty">No rows in this view.</td></tr>`}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ` : (up.lastReport?.length ? `
                  <div class="ldm4-alert" style="background:#f0fdf4;border-color:#86efac;color:#166534;">
                    <strong>Last Import Validation Report (${up.lastReport.length} rows)</strong> — Download the Excel report above or inspect row-level results below.
                  </div>
                  <div class="ldm4-tbl-wrap" style="max-height:360px;border:1px solid #cbd5e1;">
                    <table class="ldm4-table">
                      <thead><tr><th>Row</th><th>Result</th><th>Target Stage</th><th>Company</th><th>Matched</th><th>Exact Reason</th></tr></thead>
                      <tbody>
                        ${up.lastReport.map((r) => `
                          <tr>
                            <td class="ldm4-mono">#${r.row_no}</td>
                            <td><span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(String(r.bucket).toUpperCase())}</span></td>
                            <td>${stageBadgeHtml(r.target_stage)}</td>
                            <td>${esc(r.business_name || "—")}</td>
                            <td class="ldm4-mono">${esc(r.matched_lead_code || "—")}</td>
                            <td>${esc(r.reason || "")}</td>
                          </tr>
                        `).join("")}
                      </tbody>
                    </table>
                  </div>
                ` : `<div class="ldm4-empty">Upload your filled <strong>Lead_Import_Template.xlsx</strong>. ERP checks duplicates inside the file AND against existing leads (exact, source-ref, mobile, email, normalized company name, and fuzzy spelling match), routes unusable contacts to <strong>Data Correction Queue</strong>, and generates a downloadable row-wise Validation Report.</div>`)}
              </div>
            </div>
          </div>
        `;
      } else {
        body.innerHTML = `
          <div class="ldm4-form-wrap">
            ${switcherHtml}
            <div class="ldm4-matrix-card">
              <div class="ldm4-matrix-head">
                <span>Step-by-Step · Activity, Follow-up, Verification &amp; Closure Import &amp; Validation</span>
                <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">Separate Date + Day Slot · Auto-adds new dropdown options</span>
              </div>
              <div style="padding:12px;">
                <div class="ldm4-step-strip">
                  <span class="ldm4-step-chip is-active">1. Download 8-Sheet Template</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${apv ? "is-done" : ""}">2. Upload &amp; Validate Filled .xlsx</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${apv ? "is-active" : ""}">3. Check Ready / Warnings / Errors</span>
                  <span>→</span>
                  <span class="ldm4-step-chip ${au.lastResult && !apv ? "is-done" : ""}">4. Commit Valid Rows</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
                  <button type="button" class="ldm4-btn is-primary" id="actUpDlTpl">1. Download Activity_Import_Template.xlsx</button>
                  <button type="button" class="ldm4-btn is-save" id="actUpPickBtn">2. Upload &amp; Validate Activity Excel (.xlsx)</button>
                  <input type="file" id="actUpFileInput" accept=".xlsx" hidden>
                  ${actReportRows.length ? `<button type="button" class="ldm4-btn is-xs" id="actUpDlReportBtn">Download Validation Report (.xlsx)</button>` : ""}
                  <button type="button" class="ldm4-btn is-xs" id="actUpExportBtn">Export All Activities (.xlsx)</button>
                  ${au.fileName ? `<span class="ldm4-badge is-green">${esc(au.fileName)}</span>` : ""}
                </div>

                ${apv ? `
                  <div class="ldm4-kpi-row">
                    <button type="button" class="ldm4-kpi ${au.activeBucket === "all" ? "is-active" : ""}" data-abucket="all"><span>Total Rows</span><strong>${actCounts.total}</strong></button>
                    <button type="button" class="ldm4-kpi is-green ${au.activeBucket === "ready" ? "is-active" : ""}" data-abucket="ready"><span>Ready (Clean)</span><strong>${actCounts.readyCount}</strong></button>
                    <button type="button" class="ldm4-kpi is-amber ${au.activeBucket === "warning" ? "is-active" : ""}" data-abucket="warning"><span>Warnings (Will Apply)</span><strong>${actCounts.warningCount || 0}</strong></button>
                    <button type="button" class="ldm4-kpi is-red ${au.activeBucket === "error" ? "is-active" : ""}" data-abucket="error"><span>Errors (Blocked)</span><strong>${actCounts.errorCount}</strong></button>
                    <div class="ldm4-kpi is-orange"><span>New Dropdowns</span><strong>${actCounts.newOptionsCount}</strong></div>
                  </div>
                  ${apv.newCustomOptions?.length ? `
                    <div class="ldm4-opt-pill-row">
                      <span style="font-size:11px;font-weight:700;color:#4c1d95;align-self:center;">New Values Auto-Added on Commit:</span>
                      ${apv.newCustomOptions.map((o) => `<span class="ldm4-opt-pill">${esc(o.category)}: ${esc(o.value)}</span>`).join("")}
                    </div>
                  ` : ""}
                  <div class="ldm4-matrix-card">
                    <div class="ldm4-subtabs">
                      <button type="button" class="ldm4-subtab ${au.activeBucket === "all" ? "is-active" : ""}" data-abucket="all">All (${actCounts.total})</button>
                      <button type="button" class="ldm4-subtab ${au.activeBucket === "ready" ? "is-active" : ""}" data-abucket="ready">Ready (${actCounts.readyCount})</button>
                      <button type="button" class="ldm4-subtab ${au.activeBucket === "warning" ? "is-active" : ""}" data-abucket="warning">Warnings (${actCounts.warningCount || 0})</button>
                      <button type="button" class="ldm4-subtab ${au.activeBucket === "error" ? "is-active" : ""}" data-abucket="error">Errors (${actCounts.errorCount})</button>
                      <span style="flex:1 1 auto;"></span>
                      <button type="button" class="ldm4-btn is-xs" id="actUpClearBtn" style="margin:3px;">Clear Preview</button>
                      <button type="button" class="ldm4-btn is-save" id="actUpCommitBtn" style="margin:3px;" ${(actCounts.validTotal ?? actCounts.readyCount) ? "" : "disabled"}>Commit Valid Rows (${actCounts.validTotal ?? (actCounts.readyCount + (actCounts.warningCount || 0))})</button>
                    </div>
                    <div class="ldm4-tbl-wrap" style="max-height:420px;">
                      <table class="ldm4-table">
                        <thead><tr><th>Row</th><th>Lead ID</th><th>Company</th><th>Status</th><th>Stage Move</th><th>Planned Action</th><th>Validation Detail</th></tr></thead>
                        <tbody>
                          ${actBucketRows.length ? actBucketRows.map((r) => `
                            <tr>
                              <td class="ldm4-mono">#${r.row_no}</td>
                              <td class="ldm4-mono">${esc(r.lead_code || "—")}</td>
                              <td><strong>${esc(r.company || "—")}</strong></td>
                              <td><span class="ldm4-badge ${r.status === "READY" ? "is-green" : (r.status === "WARNING" ? "is-amber" : "is-red")}">${esc(r.status)}</span></td>
                              <td>${r.from_stage ? `${stageBadgeHtml(r.from_stage)}${r.to_stage && r.to_stage !== r.from_stage ? ` <span class="ldm4-stage-arrow">→</span> ${stageBadgeHtml(r.to_stage)}` : ""}` : "—"}</td>
                              <td>${esc(r.action || "—")}</td>
                              <td>${esc(r.message || "")}</td>
                            </tr>
                          `).join("") : `<tr><td colspan="7" class="ldm4-empty">No rows in this filter.</td></tr>`}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ` : (au.lastResult ? `
                  <div class="ldm4-alert" style="background:#f0fdf4;border-color:#86efac;color:#166534;">
                    <strong>Last Activity Import Complete:</strong> ${au.lastResult.activitiesLogged} activity row(s) logged, ${au.lastResult.leadsUpdated} lead(s) updated, ${au.lastResult.newOptionsAdded} new dropdown option(s) auto-added${au.lastResult.skippedErrors ? `, ${au.lastResult.skippedErrors} error row(s) skipped` : ""}.
                  </div>
                  ${au.lastReport?.length ? `
                    <div class="ldm4-tbl-wrap" style="max-height:360px;border:1px solid #cbd5e1;">
                      <table class="ldm4-table">
                        <thead><tr><th>Row</th><th>Lead ID</th><th>Company</th><th>Status</th><th>Stage Move</th><th>Validation Detail</th></tr></thead>
                        <tbody>
                          ${au.lastReport.map((r) => `
                            <tr>
                              <td class="ldm4-mono">#${r.row_no}</td>
                              <td class="ldm4-mono">${esc(r.lead_code || "—")}</td>
                              <td>${esc(r.company || "—")}</td>
                              <td><span class="ldm4-badge ${r.status === "READY" ? "is-green" : (r.status === "WARNING" ? "is-amber" : "is-red")}">${esc(r.status)}</span></td>
                              <td>${r.from_stage ? `${stageBadgeHtml(r.from_stage)}${r.to_stage && r.to_stage !== r.from_stage ? ` <span class="ldm4-stage-arrow">→</span> ${stageBadgeHtml(r.to_stage)}` : ""}` : "—"}</td>
                              <td>${esc(r.message || "")}</td>
                            </tr>
                          `).join("")}
                        </tbody>
                      </table>
                    </div>
                  ` : ""}
                ` : `<div class="ldm4-empty"><strong>How to use:</strong> Click <strong>1. Download Activity_Import_Template.xlsx</strong> (includes EMP-01 Employees, Time Slots, Outcomes, Designations, Verification Statuses, Closure Reasons &amp; Instructions). Fill <strong>Lead ID *</strong> plus separate <strong>Activity Date</strong> &amp; <strong>Time of Day Slot</strong>, Verification, Owner, and Closure Outcome, then click <strong>2. Upload &amp; Validate Activity Excel (.xlsx)</strong> to inspect every row before committing.</div>`)}

                ${dataFlowStructureHtml()}
              </div>
            </div>
          </div>
        `;
      }

      // Wire 2-tab Import Switcher
      body.querySelectorAll("[data-upmode]").forEach((btn) => {
        btn.addEventListener("click", () => { state.uploadMode = btn.dataset.upmode; render(); });
      });

      // ---- Wire New Leads Import handlers ----
      body.querySelector("#upDlTpl")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      body.querySelector("#upDlReportBtn")?.addEventListener("click", () => {
        downloadFile("/api/ldm-leads/excel/validation-report.xlsx", "RAJA_ERP_Import_Validation_Report.xlsx", { rows: reportRows });
      });
      const fileInp = body.querySelector("#upFileInput");
      body.querySelector("#upPickBtn")?.addEventListener("click", () => fileInp?.click());
      body.querySelectorAll("[data-bucket]").forEach((btn) => {
        btn.addEventListener("click", () => { up.activeBucket = btn.dataset.bucket; render(); });
      });
      body.querySelector("#upDlBucketBtn")?.addEventListener("click", () => {
        downloadFile("/api/ldm-leads/excel/export-bucket.xlsx", `LDM_Preview_${up.activeBucket}.xlsx`, { label: `Preview_${up.activeBucket}`, rows: bucketRows });
      });
      fileInp?.addEventListener("change", async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        const pickBtn = body.querySelector("#upPickBtn");
        const origPickLabel = pickBtn?.textContent || "";
        if (pickBtn) { pickBtn.disabled = true; pickBtn.textContent = "Validating..."; }
        setStatus(`Validating "${f.name}"...`, "info");
        try {
          const b64 = await readFileBase64(f);
          up.fileBase64 = b64;
          up.fileName = f.name;
          const res = await apiJson("/api/ldm-leads/excel/upload", { method: "POST", body: JSON.stringify({ fileBase64: b64, mode: "preview" }) });
          up.preview = res;
          up.activeBucket = res.summary.newCount ? "new" : (res.summary.duplicateCount ? "duplicate" : (res.summary.possibleCount ? "possible" : "rejected"));
          setStatus(`Validated ${res.summary.totalUploaded} row(s): ${res.summary.newCount} New, ${res.summary.duplicateCount} Duplicate, ${res.summary.possibleCount} Possible/Fuzzy, ${res.summary.rejectedCount} Data Correction.`, "success");
          render();
        } catch (err) {
          setStatus(err.message || "Excel validation failed.", "error");
        } finally {
          if (pickBtn) { pickBtn.disabled = false; if (origPickLabel) pickBtn.textContent = origPickLabel; }
          fileInp.value = "";
        }
      });
      body.querySelector("#upCommitBtn")?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget || body.querySelector("#upCommitBtn");
        if (!btn || btn.disabled) return;
        if (!up.fileBase64) { setStatus("Upload an Excel file first before committing.", "error"); return; }
        const origLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Committing...";
        setStatus("Committing Excel rows to workflow tabs...", "info");
        try {
          const res = await apiJson("/api/ldm-leads/excel/upload", {
            method: "POST",
            body: JSON.stringify({ fileBase64: up.fileBase64, mode: "commit", includePossible: false, saveSkippedToTabs: true })
          });
          up.lastReport = res.validationReport || up.preview?.validationReport || [];
          up.preview = null;
          up.fileBase64 = "";
          up.fileName = "";
          invalidateCache();
          await loadMeta(true);
          const skipTxt = res.skippedRepeated ? `, ${res.skippedRepeated} repeated import(s) skipped` : "";
          setStatus(`Import complete: ${res.inserted} → New/Uncontacted, ${res.savedDuplicates} → Duplicate Review, ${res.savedCorrections ?? res.savedRejected} → Data Correction${skipTxt}.`, "success");
          render();
        } catch (err) {
          setStatus(err.message || "Excel commit failed.", "error");
        } finally {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      });

      // ---- Wire Activity Excel Import & Validation handlers ----
      body.querySelector("#actUpDlTpl")?.addEventListener("click", () => downloadFile("/api/ldm-leads/activity/excel/template.xlsx", "Lead_Activity_Import_Template.xlsx"));
      body.querySelector("#actUpExportBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/activity/excel/export.xlsx", "Lead_Activities_Export.xlsx"));
      body.querySelector("#actUpDlReportBtn")?.addEventListener("click", () => {
        downloadFile("/api/ldm-leads/activity/excel/validation-report.xlsx", "Activity_Validation_Report.xlsx", { rows: actReportRows });
      });
      body.querySelectorAll("[data-abucket]").forEach((btn) => {
        btn.addEventListener("click", () => { au.activeBucket = btn.dataset.abucket; render(); });
      });
      const actInp = body.querySelector("#actUpFileInput");
      body.querySelector("#actUpPickBtn")?.addEventListener("click", () => actInp?.click());
      body.querySelector("#actUpClearBtn")?.addEventListener("click", () => { au.preview = null; au.fileBase64 = ""; au.fileName = ""; au.activeBucket = "all"; render(); });
      actInp?.addEventListener("change", async () => {
        const f = actInp.files?.[0];
        if (!f) return;
        const pickBtn = body.querySelector("#actUpPickBtn");
        const origLbl = pickBtn?.textContent || "";
        if (pickBtn) { pickBtn.disabled = true; pickBtn.textContent = "Validating..."; }
        setStatus(`Validating Activity Excel "${f.name}"...`, "info");
        try {
          const b64 = await readFileBase64(f);
          au.fileBase64 = b64;
          au.fileName = f.name;
          const res = await apiJson("/api/ldm-leads/activity/excel/upload", { method: "POST", body: JSON.stringify({ fileBase64: b64, mode: "preview" }) });
          au.preview = res;
          au.activeBucket = res.summary.errorCount ? "error" : (res.summary.warningCount ? "warning" : "all");
          setStatus(`Activity Validation: ${res.summary.readyCount} Ready, ${res.summary.warningCount || 0} Warning(s), ${res.summary.errorCount} Error(s), ${res.summary.newOptionsCount} New Option(s).`, res.summary.errorCount ? "warn" : "success");
          render();
        } catch (err) {
          setStatus(err.message || "Activity Excel validation failed.", "error");
        } finally {
          if (pickBtn) { pickBtn.disabled = false; if (origLbl) pickBtn.textContent = origLbl; }
          actInp.value = "";
        }
      });
      body.querySelector("#actUpCommitBtn")?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget || body.querySelector("#actUpCommitBtn");
        if (!btn || btn.disabled) return;
        if (!au.fileBase64) { setStatus("Upload an Activity Excel file first.", "error"); return; }
        const origLbl = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Applying...";
        setStatus("Applying valid Activity Excel rows & auto-registering custom dropdowns...", "info");
        try {
          const res = await apiJson("/api/ldm-leads/activity/excel/upload", { method: "POST", body: JSON.stringify({ fileBase64: au.fileBase64, mode: "commit" }) });
          au.lastResult = res;
          au.lastReport = res.validationReport || res.rows || au.preview?.validationReport || [];
          au.preview = null;
          au.fileBase64 = "";
          au.fileName = "";
          au.activeBucket = "all";
          invalidateCache();
          await loadMeta(true);
          setStatus(`Done: ${res.activitiesLogged} activity row(s) logged, ${res.leadsUpdated} lead(s) updated, ${res.newOptionsAdded} new option(s) added${res.skippedErrors ? `, ${res.skippedErrors} error row(s) skipped` : ""}.`, "success");
          render();
        } catch (err) {
          setStatus(err.message || "Activity Excel commit failed.", "error");
        } finally {
          btn.disabled = false;
          btn.textContent = origLbl;
        }
      });
    }

    // ---------- TAB 4: SIDE-BY-SIDE DUPLICATE REVIEW ----------
    function renderDuplicateReviewTab(body) {
      const pairs = state.dupPairs || [];
      const confirmedCount = pairs.filter((p) => p.confirmedDuplicate).length;
      body.innerHTML = `
        <div class="ldm4-tbl-card">
          <div class="ldm4-filter-bar">
            <div class="ldm4-filter-group">
              <input type="text" id="dupSearch" placeholder="Search duplicates by company, mobile, email, reason..." value="${esc(state.filters.q)}" style="min-width:260px;">
              <button type="button" class="ldm4-btn is-primary is-xs" id="dupApplyBtn">Filter</button>
              <button type="button" class="ldm4-btn is-xs" id="dupClearBtn">Clear</button>
            </div>
            <div class="ldm4-filter-group">
              <span class="ldm4-badge is-amber">${pairs.length} Under Review (${confirmedCount} Confirmed)</span>
              <button type="button" class="ldm4-btn is-danger is-xs" id="dupBulkDiscardBtn" ${confirmedCount ? "" : "disabled"}>Bulk Discard Confirmed Duplicates (${confirmedCount})</button>
              <button type="button" class="ldm4-btn is-xs" id="dupExportBtn">Export .xlsx</button>
            </div>
          </div>

          ${pairs.length ? `
            <div class="ldm4-dup-list">
              ${pairs.map((p) => {
                const inc = p.incoming;
                const ex = p.existing;
                const flagCls = p.confirmedDuplicate ? "is-red" : "is-amber";
                return `
                  <article class="ldm4-dup-card" data-inc-id="${inc.lead_id}" data-ex-id="${ex ? ex.lead_id : ""}">
                    <div class="ldm4-dup-card-head">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong class="ldm4-mono">${esc(inc.lead_code)}</strong>
                        <span>${esc(inc.business_name || "(No company)")}</span>
                        <span class="ldm4-badge ${flagCls}">${esc(inc.duplicate_flag_type || (p.confirmedDuplicate ? "CONFIRMED DUPLICATE" : "POSSIBLE"))}</span>
                        ${ex ? `<span style="font-size:11px;color:#475569;">vs Existing <strong class="ldm4-mono">${esc(ex.lead_code)}</strong></span>` : `<span class="ldm4-badge is-slate">Matched lead not found</span>`}
                      </div>
                      <span style="font-size:11px;color:#92400e;">${esc(inc.duplicate_reason)}</span>
                    </div>
                    ${ex ? `
                      <table class="ldm4-dup-grid">
                        <thead>
                          <tr>
                            <th style="width:16%;">Field</th>
                            <th style="width:36%;">Existing (${esc(ex.lead_code)})</th>
                            <th style="width:36%;">Incoming (${esc(inc.lead_code)})</th>
                            <th style="width:12%;">Merge?</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${(p.diffFields || []).filter((f) => f.status !== "both_empty").map((f) => {
                            const rowCls = f.status === "match" ? "ldm4-dup-match"
                              : (f.status === "similar" ? "ldm4-dup-similar"
                                : (f.status === "incoming_only" ? "ldm4-dup-incoming-only"
                                  : (f.status === "different" ? "ldm4-dup-diff" : "")));
                            const canMerge = ["source_record_ref", "business_name", "contact_person", "mobile_number", "email_id", "address", "remarks"].includes(f.field)
                              && (f.status === "incoming_only" || f.status === "different" || f.status === "similar");
                            return `
                              <tr class="${rowCls}">
                                <td><strong>${esc(f.label)}</strong></td>
                                <td class="ldm4-dup-val">${esc(f.existing || "—")}</td>
                                <td class="ldm4-dup-val ldm4-dup-inc">${esc(f.incoming || "—")}</td>
                                <td style="text-align:center;">
                                  ${canMerge
                                    ? `<label style="cursor:pointer;font-size:10.5px;"><input type="checkbox" class="dup-merge-chk" data-inc="${inc.lead_id}" value="${esc(f.field)}" ${f.status === "incoming_only" ? "checked" : ""}> Use</label>`
                                    : `<span style="font-size:10px;color:#64748b;">${esc(f.status === "match" ? "Match" : "—")}</span>`}
                                </td>
                              </tr>
                            `;
                          }).join("")}
                        </tbody>
                      </table>
                    ` : `
                      <div style="padding:8px 10px;font-size:12px;">
                        Company: <strong>${esc(inc.business_name || "—")}</strong> · Mobile: <span class="ldm4-mono">${esc(inc.mobile_number || "—")}</span> · Email: ${esc(inc.email_id || "—")}
                      </div>
                    `}
                    <div class="ldm4-dup-card-foot">
                      <span style="font-size:11px;color:#475569;">Existing records are never merged or deleted automatically.</span>
                      <div style="display:flex;flex-wrap:wrap;gap:5px;">
                        <button type="button" class="ldm4-btn is-save is-xs" data-dup-unique="${inc.lead_id}">Mark Unique</button>
                        ${ex ? `<button type="button" class="ldm4-btn is-primary is-xs" data-dup-merge="${inc.lead_id}" data-dup-ex="${ex.lead_id}">Merge New Information</button>` : ""}
                        <button type="button" class="ldm4-btn is-danger is-xs" data-dup-discard="${inc.lead_id}">Discard Duplicate</button>
                        <button type="button" class="ldm4-btn is-xs" data-history="${inc.lead_id}">History</button>
                      </div>
                    </div>
                  </article>
                `;
              }).join("")}
            </div>
          ` : `<div class="ldm4-empty">No unresolved duplicates in Duplicate Review.</div>`}
        </div>
      `;

      const apply = async () => {
        state.filters.q = body.querySelector("#dupSearch").value.trim();
        try { await loadTabData("duplicate_review"); render(); } catch (e) { setStatus(e.message, "error"); }
      };
      body.querySelector("#dupApplyBtn")?.addEventListener("click", apply);
      body.querySelector("#dupSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
      body.querySelector("#dupClearBtn")?.addEventListener("click", async () => {
        state.filters.q = "";
        try { await loadTabData("duplicate_review"); render(); } catch (e) { setStatus(e.message, "error"); }
      });
      body.querySelector("#dupExportBtn")?.addEventListener("click", () => {
        downloadFile(`/api/ldm-leads/excel/export.xlsx?${buildFilterQuery("duplicate_review").toString()}`, "RAJA_ERP_Duplicate_Review.xlsx");
      });
      body.querySelector("#dupBulkDiscardBtn")?.addEventListener("click", () => {
        openConfirmModal({
          title: `Bulk Discard ${confirmedCount} Confirmed Duplicate(s)?`,
          bodyText: `This will discard all ${confirmedCount} confirmed duplicate record(s) (Exact / Source Ref / Mobile / Email matches). Possible / fuzzy name matches stay in review. Existing leads are never touched.`,
          confirmLabel: `Discard ${confirmedCount} Duplicate(s)`,
          async onConfirm() {
            const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
              method: "POST",
              body: JSON.stringify({ action: "bulk_discard", reason: "Bulk discarded confirmed duplicate" })
            });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            await loadTabData("duplicate_review");
            setStatus(res.message || "Confirmed duplicates discarded.", "success");
            render();
          }
        });
      });
    }

    // ---------- OVERVIEW: DEDICATED LEAD SUMMARY ----------
    function renderSummaryTab(body) {
      const s = state.summary || { counts: state.counts, bySource: [], byEmployee: [], byDate: [] };
      const c = Object.assign(emptyCounts(), s.counts || state.counts);
      const kpis = [
        { label: "Total Leads", val: c.all, tab: "register", hint: "All active records", cls: "" },
        { label: "Duplicates", val: c.duplicate_review, tab: "duplicate_review", hint: "Pending review", cls: "is-warn" },
        { label: "Missing Contacts", val: c.data_correction, tab: "data_correction", hint: "Data correction", cls: "is-danger" },
        { label: "New Leads", val: c.new_uncontacted, tab: "new_uncontacted", hint: "Uncontacted", cls: "is-info" },
        { label: "Pending Responses", val: c.awaiting_response + c.deferred, tab: "awaiting_response", hint: "Awaiting & deferred", cls: "is-warn" },
        { label: "Overdue Follow-ups", val: c.overdue, tab: "awaiting_response", followup: "overdue", hint: "Past due date", cls: "is-danger" },
        { label: "Responded Leads", val: c.responded, tab: "responded", hint: "Ready to verify", cls: "is-info" },
        { label: "In Qualification", val: c.qualification, tab: "qualification", hint: "Action plan pending", cls: "is-info" },
        { label: "Qualified Leads", val: c.qualified, tab: "qualified", hint: "Verified opportunities", cls: "is-success" },
        { label: "Disqualified", val: c.disqualified, tab: "disqualified", hint: "Closed with reason", cls: "is-muted" },
        { label: "Deferred Leads", val: c.deferred, tab: "deferred", hint: "Future follow-up", cls: "is-muted" }
      ];
      const numLink = (n, attrs) => `<button type="button" class="ldm4-cnt-link ${Number(n) === 0 ? "is-zero" : ""}" ${attrs}>${Number(n || 0)}</button>`;

      body.innerHTML = `
        <div class="ldm4-summary-wrap" data-missing-skip="1">
          <div class="ldm4-kpi-grid">
            ${kpis.map((k) => `
              <button type="button" class="ldm4-kpi-card ${k.cls}" data-sum-nav="${esc(k.tab)}" ${k.followup ? `data-sum-fu="${esc(k.followup)}"` : ""}>
                <span class="ldm4-kpi-label">${esc(k.label)}</span>
                <span class="ldm4-kpi-val">${Number(k.val || 0)}</span>
                <span class="ldm4-kpi-hint">${esc(k.hint)} →</span>
              </button>
            `).join("")}
          </div>

          <div class="ldm4-sum-grid">
            <div class="ldm4-sum-card">
              <div class="ldm4-sum-head"><span>Source-wise Summary (LSM-01)</span><span>${s.bySource.length} source(s)</span></div>
              <table class="ldm4-sum-table">
                <thead>
                  <tr><th>Source</th><th class="num">Total</th><th class="num">New</th><th class="num">Dup</th><th class="num">Corr</th><th class="num">Wait</th><th class="num">Resp</th><th class="num">Qual</th></tr>
                </thead>
                <tbody>
                  ${s.bySource.length ? s.bySource.map((r) => `
                    <tr>
                      <td><strong>${esc(r.source_code)}</strong> <span style="color:#64748b;">${esc(r.source_name)}</span></td>
                      <td class="num">${numLink(r.total, `data-sum-src="${esc(r.source_code)}" data-sum-tab="register"`)}</td>
                      <td class="num">${numLink(r.new_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="new_uncontacted"`)}</td>
                      <td class="num">${numLink(r.duplicate_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="duplicate_review"`)}</td>
                      <td class="num">${numLink(r.correction_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="data_correction"`)}</td>
                      <td class="num">${numLink(r.awaiting_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="awaiting_response"`)}</td>
                      <td class="num">${numLink(r.responded_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="responded"`)}</td>
                      <td class="num">${numLink(r.qualified_cnt, `data-sum-src="${esc(r.source_code)}" data-sum-tab="qualified"`)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="8" class="ldm4-empty">No leads yet.</td></tr>`}
                </tbody>
              </table>
            </div>

            <div class="ldm4-sum-card">
              <div class="ldm4-sum-head"><span>Employee-wise Summary (EMP-01)</span><span>${s.byEmployee.length} owner(s)</span></div>
              <table class="ldm4-sum-table">
                <thead>
                  <tr><th>Employee</th><th class="num">Total</th><th class="num">New</th><th class="num">Wait</th><th class="num">Overdue</th><th class="num">Resp</th><th class="num">Qual</th></tr>
                </thead>
                <tbody>
                  ${s.byEmployee.length ? s.byEmployee.map((r) => `
                    <tr>
                      <td><strong>${esc(r.employee_name)}</strong></td>
                      <td class="num">${numLink(r.total, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="register"`)}</td>
                      <td class="num">${numLink(r.new_cnt, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="new_uncontacted"`)}</td>
                      <td class="num">${numLink(r.awaiting_cnt, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="awaiting_response"`)}</td>
                      <td class="num">${numLink(r.overdue_cnt, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="awaiting_response" data-sum-fu="overdue"`)}</td>
                      <td class="num">${numLink(r.responded_cnt, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="responded"`)}</td>
                      <td class="num">${numLink(r.qualified_cnt, `data-sum-emp="${esc(r.employee_id)}" data-sum-tab="qualified"`)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="7" class="ldm4-empty">No assigned leads yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="ldm4-sum-card">
            <div class="ldm4-sum-head"><span>Date-wise Summary (Collection Date)</span><span>Latest ${s.byDate.length} day(s)</span></div>
            <table class="ldm4-sum-table">
              <thead>
                <tr><th>Date</th><th class="num">Total</th><th class="num">New</th><th class="num">Duplicates</th><th class="num">Correction</th><th class="num">Qualified</th></tr>
              </thead>
              <tbody>
                ${s.byDate.length ? s.byDate.map((r) => `
                  <tr>
                    <td class="ldm4-mono">${esc(r.date_key)}</td>
                    <td class="num">${numLink(r.total, `data-sum-date="${esc(r.date_key)}" data-sum-tab="register"`)}</td>
                    <td class="num">${numLink(r.new_cnt, `data-sum-date="${esc(r.date_key)}" data-sum-tab="new_uncontacted"`)}</td>
                    <td class="num">${numLink(r.duplicate_cnt, `data-sum-date="${esc(r.date_key)}" data-sum-tab="duplicate_review"`)}</td>
                    <td class="num">${numLink(r.correction_cnt, `data-sum-date="${esc(r.date_key)}" data-sum-tab="data_correction"`)}</td>
                    <td class="num">${numLink(r.qualified_cnt, `data-sum-date="${esc(r.date_key)}" data-sum-tab="qualified"`)}</td>
                  </tr>
                `).join("") : `<tr><td colspan="6" class="ldm4-empty">No dated records yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // ---------- SIMPLIFIED STATUS HELPERS (Separated Dimensions) ----------
    function separatedChip(label, tone) {
      return `<span class="ldm4-chip ${tone || "is-slate"}">${esc(label)}</span>`;
    }

    function formatBadge(fmtStr) {
      if (fmtStr === "Valid Format") return separatedChip("Valid Format", "is-blue");
      if (fmtStr === "Invalid Format") return separatedChip("Invalid Format", "is-red");
      return separatedChip("Missing", "is-slate");
    }

    function verifyBadge(verStr) {
      if (verStr === "Verified Working") return separatedChip("Verified Working", "is-green");
      if (/Invalid|Bounced/i.test(String(verStr || ""))) return separatedChip(verStr, "is-red");
      return separatedChip("Unverified", "is-slate");
    }

    function outcomeDisplay(lead) {
      return (lead.last_activity_at && lead.last_activity_outcome)
        ? lead.last_activity_outcome
        : "No Activity Logged";
    }

    function qualificationDisplay(lead) {
      if (lead.workflow_stage === "QUALIFIED") return separatedChip("Qualified", "is-green");
      if (lead.workflow_stage === "DISQUALIFIED") return separatedChip("Disqualified", "is-red");
      if (lead.workflow_stage === "DEFERRED") return separatedChip("Deferred", "is-amber");
      return separatedChip("Pending", "is-slate");
    }

    // ---------- DEDICATED LEAD DETAIL / ACTION WORKSPACE ----------
    function renderDetailWorkspace(body) {
      const det = state.detail;
      const lead = det.lead;
      const sub = det.subTab || "contact";
      const curIdx = state.rows.findIndex((r) => Number(r.lead_id) === Number(lead.lead_id));
      const nextLead = (curIdx >= 0 && curIdx + 1 < state.rows.length) ? state.rows[curIdx + 1] : null;
      const wf = getWfMeta();
      const outcomesByMethod = wf.outcomesByMethod;
      const dqReasons = wf.disqualifyReasons;
      const verStatuses = wf.verificationStatuses;
      const isClosed = lead.workflow_stage === "QUALIFIED" || lead.workflow_stage === "DISQUALIFIED";
      const defaultMethod = lead.has_usable_mobile ? "Call" : (lead.has_usable_email ? "Email" : "Visit");
      const defaultDetail = defaultMethod === "Call"
        ? (lead.mobile_number || lead.alternate_mobile || "")
        : (defaultMethod === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
      const defaultOutcome = (outcomesByMethod[defaultMethod] || [])[0] || "";
      const initEmpObj = (state.employees || []).find((e) => Number(e.employee_id) === Number(lead.assigned_employee_id)) || null;
      const initEmpLabel = initEmpObj ? initEmpObj.full_name : (lead.assigned_employee_name || "");
      const initEmpId = initEmpObj ? String(initEmpObj.employee_id) : (lead.assigned_employee_id ? String(lead.assigned_employee_id) : "");

      const subTabs = [
        { k: "contact", label: "Contact Information" },
        { k: "activity", label: "Activity Entry" },
        { k: "followup", label: "Follow-up Plan & Outcome" },
        { k: "verification", label: "Verification Details" },
        { k: "history", label: `Activity History (${det.activities.length + det.history.length})` }
      ];

      let innerHtml = "";
      if (sub === "contact") {
        innerHtml = `
          <div class="ldm4-detail-grid">
            <div class="ldm4-kv"><label>Lead ID</label><div class="ldm4-mono">${esc(lead.lead_code)}</div></div>
            <div class="ldm4-kv"><label>Source (LSM-01)</label><div>${esc(lead.source_code)} — ${esc(lead.source_name || "—")}</div></div>
            <div class="ldm4-kv"><label>Source Reference</label><div>${esc(lead.source_record_ref || "—")}</div></div>
            <div class="ldm4-kv"><label>Collection Date</label><div>${esc(lead.collection_date || "—")}</div></div>
            <div class="ldm4-kv"><label>Company Name</label><div><strong>${esc(lead.business_name || "—")}</strong></div></div>
            <div class="ldm4-kv"><label>Contact Person</label><div>${esc(lead.contact_person || "—")}${lead.contact_person_designation ? ` · ${esc(lead.contact_person_designation)}` : ""}</div></div>
            <div class="ldm4-kv"><label>Primary Mobile</label><div>${esc(lead.mobile_number || "—")} &nbsp; ${formatBadge(lead.mobile_format_status || "Missing")}</div></div>
            <div class="ldm4-kv"><label>Alternate Mobile</label><div>${esc(lead.alternate_mobile || "—")}</div></div>
            <div class="ldm4-kv"><label>Primary Email</label><div>${esc(lead.email_id || "—")} &nbsp; ${formatBadge(lead.email_format_status || "Missing")}</div></div>
            <div class="ldm4-kv"><label>Alternate Email</label><div>${esc(lead.alternate_email || "—")}</div></div>
            <div class="ldm4-kv"><label>Enquiry Type (ETP-01)</label><div>${esc(lead.enquiry_type_code)} — ${esc(lead.enquiry_type_name)}</div></div>
            <div class="ldm4-kv"><label>Assigned Owner (EMP-01)</label><div>${esc(lead.assigned_employee_name || "Unassigned")}</div></div>
            <div class="ldm4-kv"><label>Next Follow-up</label><div>${fmtDateSlotHtml(lead.follow_up_date, lead.follow_up_time_slot, lead.follow_up_at)}</div></div>
            <div class="ldm4-kv"><label>Last Day Slot</label><div>${esc(lead.communication_time_slot || "—")}</div></div>
            <div class="ldm4-kv" style="grid-column:1 / -1;"><label>Address</label><div>${esc(lead.address || "—")}</div></div>
            <div class="ldm4-kv" style="grid-column:1 / -1;"><label>Imported Remarks (Informational Only — Not Counted As Contact Activity)</label><div>${esc(lead.remarks || "—")}</div></div>
          </div>
          <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="ldm4-btn is-xs" id="detEditEntryBtn">Edit in Lead Entry Form</button>
            ${lead.workflow_stage === "DATA_CORRECTION" ? `<button type="button" class="ldm4-btn is-save is-xs" id="detQuickCorrectBtn">Fix Missing / Invalid Contact</button>` : ""}
          </div>
        `;
      } else if (sub === "activity") {
        innerHtml = `
          <form id="detActForm" class="ldm4-form-grid" novalidate>
            <div class="ldm4-field is-full">
              <div class="ldm4-date-slot-row">
                <div class="ldm4-field">
                  <label>Communication Date *</label>
                  <input type="date" id="dActDate" value="${esc(toDateValue(new Date().toISOString()))}" required>
                </div>
                <div class="ldm4-field">
                  <label>Time of Day Slot <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
                  ${comboHtml("dActSlot", { value: "", placeholder: "e.g., Morning, Afternoon, Evening..." })}
                </div>
              </div>
            </div>
            <div class="ldm4-field">
              <label>Method *</label>
              <select id="dActMethod">
                ${["Call", "Email", "Visit"].map((m) => `<option value="${m}" ${m === defaultMethod ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <div class="ldm4-field">
              <label>Outcome * <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dActOutcome", { value: defaultOutcome, placeholder: "Search or add outcome..." })}
            </div>
            <div class="ldm4-field">
              <label>Contact Detail Used</label>
              <input type="text" id="dActDetail" value="${esc(defaultDetail)}" placeholder="Phone, email or address">
            </div>
            <div class="ldm4-field">
              <label>Person Spoken / Contacted</label>
              <input type="text" id="dActPerson" value="${esc(lead.contact_person || "")}">
            </div>
            <div class="ldm4-field">
              <label>Assigned Employee (EMP-01) <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dActEmp", { value: initEmpLabel, placeholder: "Search all employees or add new..." })}
            </div>
            <div class="ldm4-field">
              <label>Next Action</label>
              <input type="text" id="dActNext" value="${esc(lead.next_action || "")}" placeholder="e.g. Call back in Afternoon">
            </div>
            <div class="ldm4-field is-full">
              <div class="ldm4-date-slot-row">
                <div class="ldm4-field">
                  <label>Next Follow-up Date</label>
                  <input type="date" id="dActFuDate" value="${esc(toDateValue(lead.follow_up_date || lead.follow_up_at))}">
                </div>
                <div class="ldm4-field">
                  <label>Follow-up Time Slot <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
                  ${comboHtml("dActFuSlot", { value: lead.follow_up_time_slot || "", placeholder: "e.g., Late Morning, Afternoon, Next Working Day..." })}
                </div>
              </div>
            </div>
            <div class="ldm4-field is-full">
              <label>Discussion Remarks</label>
              <textarea id="dActRemarks" placeholder="Record actual call, email, or visit outcome..."></textarea>
            </div>
            <div class="ldm4-field is-full" style="flex-direction:row;gap:8px;align-items:center;flex-wrap:wrap;">
              <button type="submit" class="ldm4-btn is-save" id="dActSaveBtn" data-save-next="0">Save Activity</button>
              <button type="button" class="ldm4-btn is-primary" id="dActSaveNext" ${nextLead ? "" : "title='Last lead in current page'"}>Save &amp; Next Lead${nextLead ? ` (${esc(nextLead.lead_code)})` : ""}</button>
              <span style="font-size:11px;color:#64748b;">Auto-routes to Responded, Awaiting Response, or Data Correction based on outcome.</span>
            </div>
          </form>
        `;
      } else if (sub === "followup") {
        innerHtml = `
          <form id="detCloseForm" class="ldm4-form-grid" novalidate>
            <div class="ldm4-field">
              <label>Current Next Action</label>
              <input type="text" id="dFuNext" value="${esc(lead.next_action || "")}" placeholder="Next action plan">
            </div>
            <div class="ldm4-field">
              <label>Assigned Owner (EMP-01) <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dFuEmp", { value: initEmpLabel, placeholder: "Search all employees or add new..." })}
            </div>
            <div class="ldm4-field is-full">
              <div class="ldm4-date-slot-row">
                <div class="ldm4-field">
                  <label>Scheduled Follow-up Date</label>
                  <input type="date" id="dFuDate" value="${esc(toDateValue(lead.follow_up_date || lead.follow_up_at))}">
                </div>
                <div class="ldm4-field">
                  <label>Follow-up Time Slot <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
                  ${comboHtml("dFuSlot", { value: lead.follow_up_time_slot || "", placeholder: "e.g., Morning, Afternoon, Evening..." })}
                </div>
              </div>
            </div>
            <div class="ldm4-field">
              <label>Qualification / Closure Outcome</label>
              <select id="dCloseOutcome">
                <option value="">-- Select Outcome --</option>
                <option value="Qualified">Qualified</option>
                <option value="Disqualified">Disqualified (Reason Required)</option>
                <option value="Deferred">Deferred (Follow-up Date Required)</option>
              </select>
            </div>
            <div class="ldm4-field">
              <label>Reason (Required for Disqualified) <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dCloseReason", { value: lead.closure_reason || "", placeholder: "Search or add reason..." })}
            </div>
            <div class="ldm4-field is-full">
              <label>Remarks</label>
              <textarea id="dCloseRemarks" placeholder="Action plan or closure justification...">${esc(lead.closure_remarks || "")}</textarea>
            </div>
            <div class="ldm4-field is-full" style="flex-direction:row;gap:8px;align-items:center;flex-wrap:wrap;">
              <button type="submit" class="ldm4-btn is-save" id="dCloseSaveBtn">Save Outcome</button>
              <button type="button" class="ldm4-btn is-primary" id="dCloseSaveNext">Save &amp; Next Lead${nextLead ? ` (${esc(nextLead.lead_code)})` : ""}</button>
              ${isClosed || lead.workflow_stage === "DEFERRED" ? `<button type="button" class="ldm4-btn is-warn" id="dReopenBtn">Reopen Lead</button>` : ""}
            </div>
          </form>
        `;
      } else if (sub === "verification") {
        const snap = det.originalSnapshot || {};
        innerHtml = `
          <form id="detVerifyForm" class="ldm4-form-grid" novalidate>
            <div class="ldm4-field">
              <label>Verified Company Name</label>
              <input type="text" id="dVerComp" value="${esc(lead.business_name || "")}">
            </div>
            <div class="ldm4-field">
              <label>Contact Person</label>
              <input type="text" id="dVerPerson" value="${esc(lead.contact_person || "")}">
            </div>
            <div class="ldm4-field">
              <label>Designation <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dVerDesig", { value: lead.contact_person_designation || "", placeholder: "Search or add designation..." })}
            </div>
            <div class="ldm4-field">
              <label>Verification Status <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dVerStatus", { value: lead.verification_status || "Pending Verification", placeholder: "Search or add status..." })}
            </div>
            <div class="ldm4-field">
              <label>Nature of Business</label>
              <input type="text" id="dVerNature" value="${esc(lead.nature_of_business || "")}">
            </div>
            <div class="ldm4-field">
              <label>Assigned Owner (EMP-01) <span style="font-weight:400;color:#64748b;">(Search or Add)</span></label>
              ${comboHtml("dVerEmp", { value: initEmpLabel, placeholder: "Search all employees or add new..." })}
            </div>
            <div class="ldm4-field is-full">
              <label>Business Requirement</label>
              <textarea id="dVerReq">${esc(lead.business_requirement || "")}</textarea>
            </div>
            <div class="ldm4-field is-full" style="flex-direction:row;gap:8px;align-items:center;flex-wrap:wrap;">
              <button type="submit" class="ldm4-btn is-save" id="dVerSaveBtn">Save Verification</button>
              <button type="button" class="ldm4-btn is-primary" id="dVerSaveNext">Save &amp; Next Lead${nextLead ? ` (${esc(nextLead.lead_code)})` : ""}</button>
            </div>
          </form>
          ${Object.keys(snap).length ? `
            <div style="margin-top:14px;">
              <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;margin-bottom:4px;">Original Snapshot (Preserved)</div>
              <table class="ldm4-diff-table">
                <thead><tr><th>Field</th><th>Original Imported Value</th><th>Current Value</th></tr></thead>
                <tbody>
                  <tr><td>Company</td><td>${esc(snap.business_name || "—")}</td><td>${esc(lead.business_name || "—")}</td></tr>
                  <tr><td>Contact Person</td><td>${esc(snap.contact_person || "—")}</td><td>${esc(lead.contact_person || "—")}</td></tr>
                  <tr><td>Mobile</td><td>${esc(snap.mobile_number || "—")}</td><td>${esc(lead.mobile_number || "—")}</td></tr>
                  <tr><td>Email</td><td>${esc(snap.email_id || "—")}</td><td>${esc(lead.email_id || "—")}</td></tr>
                </tbody>
              </table>
            </div>
          ` : ""}
        `;
      } else {
        innerHtml = det.loading
          ? `<div class="ldm4-empty">Loading history...</div>`
          : `
            <div style="margin-bottom:12px;">
              <div style="font-size:11px;font-weight:700;color:#0f2b4c;text-transform:uppercase;margin-bottom:6px;">Communication Activities (${det.activities.length})</div>
              <div class="ldm4-timeline">
                ${det.activities.length ? det.activities.map((a) => `
                  <div class="ldm4-tl-item is-act">
                    <div class="ldm4-tl-head"><span>${esc(a.method)} · ${esc(a.outcome)}</span><span>${fmtDateSlotHtml(a.communication_date, a.time_of_day_slot, a.communication_at || a.communicated_at || a.created_at)}</span></div>
                    <div>${esc(a.discussion_remarks || "No remarks recorded.")}</div>
                    <div style="font-size:10.5px;color:#64748b;margin-top:2px;">By ${esc(a.recorded_by || a.created_by || "User")}${a.assigned_employee_name ? ` · Owner: ${esc(a.assigned_employee_name)}` : ""}${a.next_action ? ` · Next: ${esc(a.next_action)}` : ""}${(a.follow_up_date || a.follow_up_at) ? ` · Follow-up: ${esc(fmtDateSlot(a.follow_up_date, a.follow_up_time_slot, a.follow_up_at))}` : ""}</div>
                  </div>
                `).join("") : `<div style="font-size:12px;color:#64748b;">No real communication activity logged yet.</div>`}
              </div>
            </div>
            <div>
              <div style="font-size:11px;font-weight:700;color:#0f2b4c;text-transform:uppercase;margin-bottom:6px;">Audit &amp; Stage History (${det.history.length})</div>
              <div class="ldm4-timeline">
                ${det.history.length ? det.history.map((h) => `
                  <div class="ldm4-tl-item">
                    <div class="ldm4-tl-head"><span>${esc(h.event_type)} ${h.from_stage || h.to_stage ? `(${esc(h.from_stage || "—")} → ${esc(h.to_stage || "—")})` : ""}</span><span>${esc(fmtDateTime(h.created_at))}</span></div>
                    <div>${esc(h.reason || "—")}</div>
                    <div style="font-size:10.5px;color:#64748b;margin-top:2px;">Actor: ${esc(h.actor_name || "System")}</div>
                  </div>
                `).join("") : `<div style="font-size:12px;color:#64748b;">No history entries yet.</div>`}
              </div>
            </div>
            ${dataFlowStructureHtml()}
          `;
      }

      body.innerHTML = `
        <div class="ldm4-detail-wrap" data-missing-skip="1">
          <div class="ldm4-detail-head">
            <div>
              <h3>${esc(lead.business_name || "Unnamed Company")} <span style="font-weight:400;opacity:0.8;">(${esc(lead.lead_code)})</span></h3>
              <div class="ldm4-detail-meta">${esc(lead.source_code)} ${esc(lead.source_name || "")} · ${esc(lead.enquiry_type_name || "")} · Owner: ${esc(lead.assigned_employee_name || "Unassigned")}</div>
            </div>
            <div class="ldm4-detail-actions">
              <button type="button" class="ldm4-btn-ghost-light" id="detActTplBtn" title="Download 8-sheet Activity, Follow-up & Qualification Excel Template">Template .xlsx</button>
              <button type="button" class="ldm4-btn-ghost-light" id="detActUpBtn" title="Upload & Validate filled Activity Excel (.xlsx)" style="background:rgba(22,163,74,0.35);border-color:rgba(134,239,172,0.7);">Upload &amp; Validate .xlsx</button>
              <input type="file" id="detActFileInput" accept=".xlsx" hidden>
              <button type="button" class="ldm4-btn-ghost-light" id="detActExpBtn" title="Export all logged activities">Export .xlsx</button>
              ${stageBadgeHtml(lead.workflow_stage)}
            </div>
          </div>

          <!-- 5 Explicitly Separated Status Dimensions -->
          <div class="ldm4-status-strip">
            <div class="ldm4-status-box"><span>1. Contact Format</span><strong>${formatBadge(lead.has_usable_mobile || lead.has_usable_email ? "Valid Format" : (lead.mobile_number || lead.email_id ? "Invalid Format" : "Missing"))}</strong></div>
            <div class="ldm4-status-box"><span>2. Contact Verification</span><strong>${verifyBadge(lead.contact_verification_status || "Unverified")}</strong></div>
            <div class="ldm4-status-box"><span>3. Communication Outcome</span><strong>${esc(outcomeDisplay(lead))}</strong></div>
            <div class="ldm4-status-box"><span>4. Lead Stage</span><strong>${stageBadgeHtml(lead.workflow_stage)}</strong></div>
            <div class="ldm4-status-box"><span>5. Qualification Outcome</span><strong>${qualificationDisplay(lead)}</strong></div>
          </div>

          <div class="ldm4-detail-tabs">
            ${subTabs.map((t) => `<button type="button" class="ldm4-dtab ${sub === t.k ? "is-active" : ""}" data-dtab="${esc(t.k)}">${esc(t.label)}</button>`).join("")}
          </div>

          <div class="ldm4-detail-body">${innerHtml}</div>

          <div class="ldm4-detail-foot">
            <button type="button" class="ldm4-btn is-xs" id="detFootBack">← Back to List</button>
            <div style="font-size:11px;color:#64748b;">
              ${curIdx >= 0 ? `Lead ${curIdx + 1} of ${state.rows.length} on current page` : ""}
              ${nextLead ? ` · <button type="button" class="ldm4-cnt-link" id="detNextOnly">Skip to Next (${esc(nextLead.lead_code)}) →</button>` : ""}
            </div>
          </div>
        </div>
      `;

      body.querySelector("#detActTplBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/activity/excel/template.xlsx", "Lead_Activity_Import_Template.xlsx"));
      body.querySelector("#detActExpBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/activity/excel/export.xlsx", "Lead_Activities_Export.xlsx"));
      const detActInp = body.querySelector("#detActFileInput");
      body.querySelector("#detActUpBtn")?.addEventListener("click", () => detActInp?.click());
      detActInp?.addEventListener("change", async () => {
        const f = detActInp.files?.[0];
        if (!f) return;
        const btn = body.querySelector("#detActUpBtn");
        const origLbl = btn?.textContent || "";
        if (btn) { btn.disabled = true; btn.textContent = "Validating..."; }
        setStatus(`Validating Activity Excel "${f.name}"...`, "info");
        try {
          const b64 = await readFileBase64(f);
          state.actUpload.fileBase64 = b64;
          state.actUpload.fileName = f.name;
          const res = await apiJson("/api/ldm-leads/activity/excel/upload", { method: "POST", body: JSON.stringify({ fileBase64: b64, mode: "preview" }) });
          state.actUpload.preview = res;
          state.actUpload.activeBucket = res.summary.errorCount ? "error" : (res.summary.warningCount ? "warning" : "all");
          state.uploadMode = "activity";
          state.detail = null;
          state.tab = "upload";
          setStatus(`Activity Validation: ${res.summary.readyCount} Ready, ${res.summary.warningCount || 0} Warning(s), ${res.summary.errorCount} Error(s), ${res.summary.newOptionsCount} New Option(s).`, res.summary.errorCount ? "warn" : "success");
          render();
        } catch (err) {
          setStatus(err.message || "Activity Excel validation failed.", "error");
        } finally {
          if (btn) { btn.disabled = false; if (origLbl) btn.textContent = origLbl; }
          detActInp.value = "";
        }
      });
      body.querySelectorAll("[data-dtab]").forEach((b) => {
        b.addEventListener("click", () => { state.detail.subTab = b.dataset.dtab; render(); });
      });
      body.querySelector("#detFootBack")?.addEventListener("click", async () => {
        state.detail = null;
        try { await loadTabData(state.tab); } catch {}
        render();
      });
      body.querySelector("#detNextOnly")?.addEventListener("click", () => {
        if (nextLead) openLeadDetail(nextLead.lead_id, state.detail.subTab);
      });
      body.querySelector("#detEditEntryBtn")?.addEventListener("click", () => {
        state.editingId = lead.lead_id;
        state.draft = Object.assign({}, lead);
        state.detail = null;
        state.tab = "entry";
        render();
        rescanMissingBadges();
      });
      body.querySelector("#detQuickCorrectBtn")?.addEventListener("click", () => openDataCorrectionModal(lead));
      body.querySelector("#dReopenBtn")?.addEventListener("click", () => openReopenModal(lead));

      // ---- Wire Activity Entry tab ----
      if (sub === "activity") {
        const actMethodSel = body.querySelector("#dActMethod");
        const slotCombo = wireCombo(body, "dActSlot", {
          getItems: () => stringComboItems(getWfMeta().timeSlots),
          allowAdd: true,
          addLabel: (v) => `+ Add Time Slot "${v}"`,
          onAdd: (v) => addCustomOption("time_slot", v)
        });
        const fuSlotCombo = wireCombo(body, "dActFuSlot", {
          getItems: () => stringComboItems(getWfMeta().timeSlots),
          allowAdd: true,
          initialValue: lead.follow_up_time_slot || "",
          initialLabel: lead.follow_up_time_slot || "",
          addLabel: (v) => `+ Add Time Slot "${v}"`,
          onAdd: (v) => addCustomOption("time_slot", v)
        });
        const outcomeCombo = wireCombo(body, "dActOutcome", {
          getItems: () => stringComboItems(getWfMeta().outcomesByMethod[actMethodSel?.value || defaultMethod] || []),
          allowAdd: true,
          initialValue: defaultOutcome,
          initialLabel: defaultOutcome,
          addLabel: (v) => `+ Add ${actMethodSel?.value || "Call"} Outcome "${v}"`,
          onAdd: (v) => addCustomOption(outcomeCategoryForMethod(actMethodSel?.value || defaultMethod), v)
        });
        const empCombo = wireCombo(body, "dActEmp", {
          mode: "employee",
          getItems: () => employeeComboItems(),
          allowAdd: true,
          initialValue: initEmpId,
          initialLabel: initEmpLabel,
          addLabel: (v) => `+ Add Employee "${v}" to EMP-01`,
          onAdd: async (v) => {
            const emp = await addQuickEmployee(v);
            return emp ? { value: String(emp.employee_id), label: emp.full_name } : null;
          }
        });

        actMethodSel?.addEventListener("change", () => {
          const m = actMethodSel.value;
          const nextList = getWfMeta().outcomesByMethod[m] || [];
          outcomeCombo?.setItems(() => stringComboItems(nextList));
          outcomeCombo?.setValue(nextList[0] || "", nextList[0] || "");
          const detInp = body.querySelector("#dActDetail");
          if (detInp) {
            detInp.value = m === "Call" ? (lead.mobile_number || lead.alternate_mobile || "")
              : (m === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
          }
        });

        const submitActivity = async (goNext) => {
          const btn = body.querySelector(goNext ? "#dActSaveNext" : "#dActSaveBtn");
          const outVal = outcomeCombo?.getValue() || "";
          if (!outVal) { setStatus("Please select or enter an Outcome.", "warn"); return; }
          const empObj = empCombo?.getSelectedEmployee();
          const commDate = body.querySelector("#dActDate")?.value || toDateValue(new Date().toISOString());
          const fuDate = body.querySelector("#dActFuDate")?.value || "";
          if (btn) btn.disabled = true;
          try {
            const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/activities`, {
              method: "POST",
              body: JSON.stringify({
                communication_date: commDate,
                communication_at: commDate,
                time_of_day_slot: slotCombo?.getValue() || "",
                method: actMethodSel.value,
                outcome: outVal,
                contact_detail_used: body.querySelector("#dActDetail")?.value?.trim() || "",
                contact_person: body.querySelector("#dActPerson")?.value?.trim() || "",
                assigned_employee_id: empObj ? Number(empObj.employee_id) : null,
                assigned_employee_name: empObj ? empObj.full_name : "",
                next_action: body.querySelector("#dActNext")?.value?.trim() || "",
                follow_up_date: fuDate,
                follow_up_at: fuDate,
                follow_up_time_slot: fuSlotCombo?.getValue() || "",
                discussion_remarks: body.querySelector("#dActRemarks")?.value?.trim() || ""
              })
            });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            setStatus(res.message || "Activity saved and lead routed.", "success");
            await loadTabData(state.tab, true);
            if (goNext && nextLead) await openLeadDetail(nextLead.lead_id, "activity");
            else if (res.lead) {
              state.detail.lead = res.lead;
              await openLeadDetail(lead.lead_id, "history");
            } else { state.detail = null; render(); }
          } finally {
            if (btn) btn.disabled = false;
          }
        };
        body.querySelector("#detActForm")?.addEventListener("submit", (e) => {
          e.preventDefault();
          submitActivity(false).catch((err) => setStatus(err.message, "error"));
        });
        body.querySelector("#dActSaveNext")?.addEventListener("click", () => {
          submitActivity(true).catch((err) => setStatus(err.message, "error"));
        });
      }

      // ---- Wire Verification tab ----
      if (sub === "verification") {
        const desigCombo = wireCombo(body, "dVerDesig", {
          getItems: () => stringComboItems(getWfMeta().designations),
          allowAdd: true,
          initialValue: lead.contact_person_designation || "",
          initialLabel: lead.contact_person_designation || "",
          addLabel: (v) => `+ Add Designation "${v}"`,
          onAdd: (v) => addCustomOption("designation", v)
        });
        const verStatusCombo = wireCombo(body, "dVerStatus", {
          getItems: () => stringComboItems(getWfMeta().verificationStatuses),
          allowAdd: true,
          initialValue: lead.verification_status || "Pending Verification",
          initialLabel: lead.verification_status || "Pending Verification",
          addLabel: (v) => `+ Add Verification Status "${v}"`,
          onAdd: (v) => addCustomOption("verification_status", v)
        });
        const verEmpCombo = wireCombo(body, "dVerEmp", {
          mode: "employee",
          getItems: () => employeeComboItems(),
          allowAdd: true,
          initialValue: initEmpId,
          initialLabel: initEmpLabel,
          addLabel: (v) => `+ Add Employee "${v}" to EMP-01`,
          onAdd: async (v) => {
            const emp = await addQuickEmployee(v);
            return emp ? { value: String(emp.employee_id), label: emp.full_name } : null;
          }
        });

        const submitVerify = async (goNext) => {
          const btn = body.querySelector(goNext ? "#dVerSaveNext" : "#dVerSaveBtn");
          const empObj = verEmpCombo?.getSelectedEmployee();
          if (btn) btn.disabled = true;
          try {
            const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/verify`, {
              method: "POST",
              body: JSON.stringify({
                business_name: body.querySelector("#dVerComp")?.value?.trim() || "",
                contact_person: body.querySelector("#dVerPerson")?.value?.trim() || "",
                contact_person_designation: desigCombo?.getValue() || "",
                verification_status: verStatusCombo?.getValue() || "Verified",
                nature_of_business: body.querySelector("#dVerNature")?.value?.trim() || "",
                business_requirement: body.querySelector("#dVerReq")?.value?.trim() || "",
                assigned_employee_id: empObj ? Number(empObj.employee_id) : null,
                assigned_employee_name: empObj ? empObj.full_name : ""
              })
            });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            setStatus(res.message || "Verification saved and moved to Qualification.", "success");
            await loadTabData(state.tab, true);
            if (goNext && nextLead) await openLeadDetail(nextLead.lead_id, "verification");
            else if (res.lead) await openLeadDetail(lead.lead_id, "followup");
            else { state.detail = null; render(); }
          } finally {
            if (btn) btn.disabled = false;
          }
        };
        body.querySelector("#detVerifyForm")?.addEventListener("submit", (e) => {
          e.preventDefault();
          submitVerify(false).catch((err) => setStatus(err.message, "error"));
        });
        body.querySelector("#dVerSaveNext")?.addEventListener("click", () => {
          submitVerify(true).catch((err) => setStatus(err.message, "error"));
        });
      }

      // ---- Wire Follow-up Plan & Outcome tab ----
      if (sub === "followup") {
        const fuSlotCombo = wireCombo(body, "dFuSlot", {
          getItems: () => stringComboItems(getWfMeta().timeSlots),
          allowAdd: true,
          initialValue: lead.follow_up_time_slot || "",
          initialLabel: lead.follow_up_time_slot || "",
          addLabel: (v) => `+ Add Time Slot "${v}"`,
          onAdd: (v) => addCustomOption("time_slot", v)
        });
        const fuEmpCombo = wireCombo(body, "dFuEmp", {
          mode: "employee",
          getItems: () => employeeComboItems(),
          allowAdd: true,
          initialValue: initEmpId,
          initialLabel: initEmpLabel,
          addLabel: (v) => `+ Add Employee "${v}" to EMP-01`,
          onAdd: async (v) => {
            const emp = await addQuickEmployee(v);
            return emp ? { value: String(emp.employee_id), label: emp.full_name } : null;
          }
        });
        const reasonCombo = wireCombo(body, "dCloseReason", {
          getItems: () => stringComboItems(getWfMeta().disqualifyReasons),
          allowAdd: true,
          initialValue: lead.closure_reason || "",
          initialLabel: lead.closure_reason || "",
          addLabel: (v) => `+ Add Reason "${v}"`,
          onAdd: (v) => addCustomOption("disqualify_reason", v)
        });

        const submitClose = async (goNext) => {
          const outcome = body.querySelector("#dCloseOutcome")?.value || "";
          if (!outcome) { setStatus("Please select Qualified, Disqualified, or Deferred.", "warn"); return; }
          const btn = body.querySelector(goNext ? "#dCloseSaveNext" : "#dCloseSaveBtn");
          const fuDate = body.querySelector("#dFuDate")?.value || "";
          const empObj = fuEmpCombo?.getSelectedEmployee();
          if (btn) btn.disabled = true;
          try {
            const payload = {
              outcome,
              reason: reasonCombo?.getValue() || "",
              remarks: body.querySelector("#dCloseRemarks")?.value?.trim() || "",
              follow_up_date: fuDate,
              follow_up_at: fuDate,
              follow_up_time_slot: fuSlotCombo?.getValue() || "",
              next_action: body.querySelector("#dFuNext")?.value?.trim() || ""
            };
            if (empObj) {
              payload.assigned_employee_id = Number(empObj.employee_id);
              payload.assigned_employee_name = empObj.full_name;
            }
            const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/close`, {
              method: "POST",
              body: JSON.stringify(payload)
            });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            setStatus(res.message || `Lead updated to ${outcome}.`, "success");
            await loadTabData(state.tab, true);
            if (goNext && nextLead) await openLeadDetail(nextLead.lead_id, "followup");
            else { state.detail = null; render(); }
          } finally {
            if (btn) btn.disabled = false;
          }
        };
        body.querySelector("#detCloseForm")?.addEventListener("submit", (e) => {
          e.preventDefault();
          submitClose(false).catch((err) => setStatus(err.message, "error"));
        });
        body.querySelector("#dCloseSaveNext")?.addEventListener("click", () => {
          submitClose(true).catch((err) => setStatus(err.message, "error"));
        });
      }
    }

    // ---------- SIMPLIFIED ALL LEADS REGISTER & DEDICATED STAGE ACTION SCREENS ----------
    function renderListTab(body, tabKey) {
      const selCount = state.selectedIds.size;
      const allChecked = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const tabMeta = WORKFLOW_TABS.find((t) => t.key === tabKey) || { label: tabKey };
      const f = state.filters;
      const pg = state.pagination || { page: 1, pageSize: state.pageSize, total: state.rows.length, totalPages: 1 };
      const isAllReg = tabKey === "register";
      const isClosedTab = ["qualified", "disqualified", "deferred"].includes(tabKey);

      const headerCols = isAllReg
        ? `
          <th class="ldm4-chk-col"><input type="checkbox" id="lrChkAll" ${allChecked ? "checked" : ""} aria-label="Select all"></th>
          <th>Lead ID</th>
          <th>Collection Date</th>
          <th>Source</th>
          <th>Company Name</th>
          <th>Contact Person</th>
          <th>Mobile</th>
          <th>Email</th>
          <th>Enquiry Type</th>
          <th>Current Stage</th>
          <th>View Details</th>
        `
        : `
          <th class="ldm4-chk-col"><input type="checkbox" id="lrChkAll" ${allChecked ? "checked" : ""} aria-label="Select all"></th>
          <th>Lead ID</th>
          <th>Company / Contact</th>
          <th>Source / Enquiry</th>
          <th>${tabKey === "data_correction" ? "Missing / Invalid Reason" : (tabKey === "new_uncontacted" ? "Contact Format" : (tabKey === "awaiting_response" ? "Follow-up Due" : (tabKey === "responded" ? "Latest Activity Outcome" : (tabKey === "qualification" ? "Verification Status" : "Outcome / Reason"))))}</th>
          ${tabKey === "deferred" ? "<th>Scheduled Follow-up</th>" : (tabKey === "awaiting_response" ? "<th>Communication Outcome</th>" : (tabKey === "new_uncontacted" ? "<th>Call First</th>" : "<th>Verification</th>"))}
          <th>Action</th>
        `;

      const rowHtml = state.rows.length ? state.rows.map((r) => {
        if (isAllReg) {
          return `
            <tr class="${r.is_overdue ? "ldm4-row-overdue" : ""}">
              <td class="ldm4-chk-col"><input type="checkbox" class="lr-row-chk" data-id="${Number(r.lead_id)}" ${state.selectedIds.has(Number(r.lead_id)) ? "checked" : ""}></td>
              <td class="ldm4-mono">${esc(r.lead_code)}</td>
              <td>${esc(r.collection_date || "—")}</td>
              <td>${esc(r.source_code)}${r.source_name ? `<div style="font-size:10px;color:#64748b;">${esc(r.source_name)}</div>` : ""}</td>
              <td><strong>${esc(r.business_name || "—")}</strong></td>
              <td>${esc(r.contact_person || "—")}</td>
              <td>${esc(r.mobile_number || "—")}</td>
              <td>${esc(r.email_id || "—")}</td>
              <td>${esc(r.enquiry_type_name || "—")}</td>
              <td>${stageBadgeHtml(r.workflow_stage)}</td>
              <td><button type="button" class="ldm4-btn is-primary is-xs" data-open-detail="${r.lead_id}">View Details</button></td>
            </tr>
          `;
        }

        // Dedicated screen-specific columns & SINGLE primary action (+ View Details)
        let midCol = "";
        let extraCol = "";
        let actHtml = "";
        if (tabKey === "data_correction") {
          midCol = `<span class="ldm4-chip is-red">${esc(r.duplicate_reason || "Missing or invalid contact")}</span>`;
          extraCol = verifyBadge(r.contact_verification_status || "Unverified");
          actHtml = `<button type="button" class="ldm4-btn is-save is-xs" data-correct="${r.lead_id}">Fix &amp; Route</button> <button type="button" class="ldm4-btn is-xs" data-open-detail="${r.lead_id}">Details</button>`;
        } else if (tabKey === "new_uncontacted") {
          midCol = `${formatBadge(r.mobile_format_status || (r.has_usable_mobile ? "Valid Format" : "Missing"))} ${r.email_id ? formatBadge(r.email_format_status || "Valid Format") : ""}`;
          extraCol = `<strong>${esc(r.mobile_number || r.email_id || "—")}</strong>`;
          actHtml = `<button type="button" class="ldm4-btn is-save is-xs" data-open-detail="${r.lead_id}" data-dsub="activity">Start Contact Activity</button>`;
        } else if (tabKey === "awaiting_response") {
          const hasFu = Boolean(r.follow_up_date || r.follow_up_at);
          midCol = `<div style="${r.is_overdue ? "color:#b91c1c;font-weight:700;" : ""}">${hasFu ? `${r.is_overdue ? "OVERDUE · " : ""}${fmtDateSlotHtml(r.follow_up_date, r.follow_up_time_slot, r.follow_up_at)}` : "No follow-up set"}</div>`;
          extraCol = esc(outcomeDisplay(r));
          actHtml = `<button type="button" class="ldm4-btn is-save is-xs" data-open-detail="${r.lead_id}" data-dsub="activity">Record Response</button>`;
        } else if (tabKey === "responded") {
          midCol = `<div>${esc(outcomeDisplay(r))}</div>`;
          extraCol = verifyBadge(r.contact_verification_status || "Unverified");
          actHtml = `<button type="button" class="ldm4-btn is-primary is-xs" data-open-detail="${r.lead_id}" data-dsub="verification">Verify Information</button>`;
        } else if (tabKey === "qualification") {
          midCol = separatedChip(r.verification_status || "Pending Verification", r.verification_status === "Verified" ? "is-green" : "is-blue");
          extraCol = esc(r.next_action || "Action plan pending");
          actHtml = `<button type="button" class="ldm4-btn is-primary is-xs" data-open-detail="${r.lead_id}" data-dsub="followup">Action Plan &amp; Outcome</button>`;
        } else if (isClosedTab) {
          midCol = `${qualificationDisplay(r)} ${r.closure_reason ? `<div style="font-size:10.5px;color:#475569;margin-top:2px;">${esc(r.closure_reason)}</div>` : ""}`;
          extraCol = tabKey === "deferred" ? fmtDateSlotHtml(r.follow_up_date, r.follow_up_time_slot, r.follow_up_at) : verifyBadge(r.contact_verification_status || "Unverified");
          actHtml = `<button type="button" class="ldm4-btn is-xs" data-open-detail="${r.lead_id}" data-dsub="history">View History</button> <button type="button" class="ldm4-btn is-warn is-xs" data-reopen="${r.lead_id}">Reopen</button>`;
        }

        return `
          <tr class="${r.is_overdue ? "ldm4-row-overdue" : (r.workflow_stage === "DEFERRED" ? "ldm4-row-deferred" : "")}">
            <td class="ldm4-chk-col"><input type="checkbox" class="lr-row-chk" data-id="${Number(r.lead_id)}" ${state.selectedIds.has(Number(r.lead_id)) ? "checked" : ""}></td>
            <td class="ldm4-mono">${esc(r.lead_code)}</td>
            <td><strong>${esc(r.business_name || "—")}</strong><div style="font-size:11px;color:#475569;">${esc(r.contact_person || "—")} · ${esc(r.mobile_number || r.email_id || "—")}</div></td>
            <td>${esc(r.source_code)}<div style="font-size:10.5px;color:#64748b;">${esc(r.enquiry_type_name || "—")}</div></td>
            <td>${midCol}</td>
            <td>${extraCol}</td>
            <td style="white-space:nowrap;">${actHtml}</td>
          </tr>
        `;
      }).join("") : `<tr><td colspan="${isAllReg ? 11 : 7}" class="ldm4-empty">No leads match this view and filter.</td></tr>`;

      const startIdx = pg.total === 0 ? 0 : (pg.page - 1) * pg.pageSize + 1;
      const endIdx = Math.min(pg.total, pg.page * pg.pageSize);

      body.innerHTML = `
        <div class="ldm4-tbl-card" data-missing-skip="1">
          <div class="ldm4-filter-bar" data-missing-skip="1">
            <div class="ldm4-filter-group">
              <input type="text" id="lrSearch" placeholder="Search ID, company, contact, mobile, email..." value="${esc(f.q)}" style="min-width:210px;">
              <select id="lrSource">
                <option value="">All Sources (LSM-01)</option>
                ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${f.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
              </select>
              <select id="lrEnq">
                <option value="">All Enquiry Types (ETP-01)</option>
                ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" ${f.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
              </select>
              <select id="lrEmp">
                <option value="">All Employees</option>
                ${state.employees.map((emp) => `<option value="${esc(emp.employee_id)}" ${String(f.assigned_employee_id) === String(emp.employee_id) ? "selected" : ""}>${esc(emp.full_name)}</option>`).join("")}
              </select>
              <input type="date" id="lrDateFrom" value="${esc(f.date_from)}" title="From Date">
              <input type="date" id="lrDateTo" value="${esc(f.date_to)}" title="To Date">
              <select id="lrFollowUp" title="Follow-up Filter">
                <option value="">All Follow-ups</option>
                <option value="overdue" ${f.pending_followup === "overdue" ? "selected" : ""}>Overdue Only</option>
                <option value="today" ${f.pending_followup === "today" ? "selected" : ""}>Due Today</option>
                <option value="pending" ${f.pending_followup === "pending" ? "selected" : ""}>With Follow-up Date</option>
                <option value="deferred" ${f.pending_followup === "deferred" ? "selected" : ""}>Deferred</option>
              </select>
              <select id="lrSort" title="Sort Order">
                <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Newest First</option>
                <option value="oldest" ${f.sort === "oldest" ? "selected" : ""}>Oldest First</option>
                <option value="company_asc" ${f.sort === "company_asc" ? "selected" : ""}>Company A–Z</option>
                <option value="followup_asc" ${f.sort === "followup_asc" ? "selected" : ""}>Follow-up Due</option>
                <option value="updated_desc" ${f.sort === "updated_desc" ? "selected" : ""}>Recently Updated</option>
              </select>
              <button type="button" class="ldm4-btn is-primary is-xs" id="lrApply">Apply</button>
              <button type="button" class="ldm4-btn is-xs" id="lrResetFilters">Reset</button>
            </div>
            <div class="ldm4-filter-group">
              <button type="button" class="ldm4-btn is-danger is-xs" id="lrDelSelected" ${selCount ? "" : "disabled"}>Delete Selected (${selCount})</button>
              <button type="button" class="ldm4-btn is-xs" id="lrClearTab" ${pg.total ? "" : "disabled"}>Clear Tab</button>
              <button type="button" class="ldm4-btn is-xs" id="lrExport">Export .xlsx</button>
            </div>
          </div>

          <div class="ldm4-tbl-wrap">
            <table class="ldm4-table">
              <thead><tr>${headerCols}</tr></thead>
              <tbody>${rowHtml}</tbody>
            </table>
          </div>

          <div class="ldm4-pager">
            <span>Showing <strong>${startIdx}–${endIdx}</strong> of <strong>${pg.total}</strong> in ${esc(tabMeta.label)} · Selected: <strong id="lrSelCount">${selCount}</strong></span>
            <div class="ldm4-pager-btns">
              <label style="font-size:11px;color:#64748b;">Rows:
                <select id="lrPageSize" style="font-size:11px;padding:2px 4px;border:1px solid #cbd5e1;border-radius:3px;">
                  ${[25, 50, 100].map((sz) => `<option value="${sz}" ${Number(pg.pageSize) === sz ? "selected" : ""}>${sz}</option>`).join("")}
                </select>
              </label>
              <button type="button" class="ldm4-btn is-xs" id="lrPrevPage" ${pg.page <= 1 ? "disabled" : ""}>← Prev</button>
              <span style="padding:0 4px;">Page ${pg.page} / ${pg.totalPages}</span>
              <button type="button" class="ldm4-btn is-xs" id="lrNextPage" ${pg.page >= pg.totalPages ? "disabled" : ""}>Next →</button>
            </div>
          </div>
        </div>
      `;

      const apply = async () => {
        state.filters.q = body.querySelector("#lrSearch").value.trim();
        state.filters.source_code = body.querySelector("#lrSource").value;
        state.filters.enquiry_type_code = body.querySelector("#lrEnq").value;
        state.filters.assigned_employee_id = body.querySelector("#lrEmp").value;
        state.filters.date_from = body.querySelector("#lrDateFrom").value;
        state.filters.date_to = body.querySelector("#lrDateTo").value;
        state.filters.pending_followup = body.querySelector("#lrFollowUp").value;
        state.filters.sort = body.querySelector("#lrSort").value;
        state.page = 1;
        try { await loadTabData(tabKey); render(); } catch (e) { setStatus(e.message, "error"); }
      };
      body.querySelector("#lrApply")?.addEventListener("click", apply);
      body.querySelector("#lrSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
      body.querySelector("#lrSort")?.addEventListener("change", apply);
      body.querySelector("#lrFollowUp")?.addEventListener("change", apply);
      body.querySelector("#lrResetFilters")?.addEventListener("click", async () => {
        state.filters = emptyFilters();
        state.page = 1;
        try { await loadTabData(tabKey); render(); } catch (e) { setStatus(e.message, "error"); }
      });
      body.querySelector("#lrExport")?.addEventListener("click", () => {
        downloadFile(`/api/ldm-leads/excel/export.xlsx?${buildFilterQuery(tabKey).toString()}`, `RAJA_ERP_${tabKey}.xlsx`);
      });
      body.querySelector("#lrPageSize")?.addEventListener("change", async (e) => {
        state.pageSize = Number(e.target.value) || 50;
        state.page = 1;
        try { await loadTabData(tabKey); render(); } catch (err) { setStatus(err.message, "error"); }
      });
      body.querySelector("#lrPrevPage")?.addEventListener("click", async () => {
        if (state.page <= 1) return;
        state.page--;
        try { await loadTabData(tabKey); render(); } catch (err) { setStatus(err.message, "error"); }
      });
      body.querySelector("#lrNextPage")?.addEventListener("click", async () => {
        if (state.page >= (state.pagination?.totalPages || 1)) return;
        state.page++;
        try { await loadTabData(tabKey); render(); } catch (err) { setStatus(err.message, "error"); }
      });
    }

    function openRecordActivityModal(lead) {
      closeModal();
      const wf = getWfMeta();
      const defaultMethod = lead.has_usable_mobile ? "Call" : (lead.has_usable_email ? "Email" : "Visit");
      const defaultDetail = defaultMethod === "Call"
        ? (lead.mobile_number || lead.alternate_mobile || "")
        : (defaultMethod === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
      const defaultOutcome = (wf.outcomesByMethod[defaultMethod] || [])[0] || "";
      const initEmpObj = (state.employees || []).find((e) => Number(e.employee_id) === Number(lead.assigned_employee_id)) || null;
      const initEmpLabel = initEmpObj ? initEmpObj.full_name : (lead.assigned_employee_name || "");
      const initEmpId = initEmpObj ? String(initEmpObj.employee_id) : (lead.assigned_employee_id ? String(lead.assigned_employee_id) : "");

      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Record Contact Activity · ${esc(lead.lead_code)} — ${esc(lead.business_name || "Lead")}</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="actForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="actErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div style="font-size:11px;color:#475569;margin-bottom:8px;">
                Activity ID: <strong>Auto-generated</strong> · Lead: <strong class="ldm4-mono">${esc(lead.lead_code)}</strong> ·
                Recommended Channel: <strong>${esc(lead.recommended_channel === "Call" ? "Call First (Phone)" : lead.recommended_channel)}</strong> ·
                Recorded By: <strong>Auto (Current User)</strong>
              </div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field is-full">
                  <div class="ldm4-date-slot-row">
                    <div class="ldm4-modal-field">
                      <label>Communication Date *</label>
                      <input type="date" id="actDate" value="${esc(toDateValue(new Date().toISOString()))}" required>
                    </div>
                    <div class="ldm4-modal-field">
                      <label>Time of Day Slot (Search or Add)</label>
                      ${comboHtml("actSlot", { value: "", placeholder: "e.g., Morning, Afternoon, Evening..." })}
                    </div>
                  </div>
                </div>
                <div class="ldm4-modal-field">
                  <label>Method *</label>
                  <select id="actMethod">
                    <option value="Call" ${defaultMethod === "Call" ? "selected" : ""}>Call</option>
                    <option value="Email" ${defaultMethod === "Email" ? "selected" : ""}>Email</option>
                    <option value="Visit" ${defaultMethod === "Visit" ? "selected" : ""}>Visit</option>
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Outcome * (Search or Add)</label>
                  ${comboHtml("actOutcome", { value: defaultOutcome, placeholder: "Search or add outcome..." })}
                </div>
                <div class="ldm4-modal-field">
                  <label>Contact Person</label>
                  <input type="text" id="actPerson" value="${esc(lead.contact_person || "")}" maxlength="180">
                </div>
                <div class="ldm4-modal-field">
                  <label>Contact Detail Used</label>
                  <input type="text" id="actDetail" value="${esc(defaultDetail)}" placeholder="Phone number, email, or address" maxlength="180">
                </div>
                <div class="ldm4-modal-field">
                  <label>Assigned Employee (EMP-01 · Search or Add)</label>
                  ${comboHtml("actEmp", { value: initEmpLabel, placeholder: "Search all employees or add new..." })}
                </div>
                <div class="ldm4-modal-field">
                  <label>Next Action</label>
                  <input type="text" id="actNext" value="${esc(lead.next_action || "")}" placeholder="e.g., Send rate quote / Call back in Afternoon" maxlength="240">
                </div>
                <div class="ldm4-modal-field is-full">
                  <div class="ldm4-date-slot-row">
                    <div class="ldm4-modal-field">
                      <label>Follow-up Date</label>
                      <input type="date" id="actFollowUpDate" value="${esc(toDateValue(lead.follow_up_date || lead.follow_up_at))}">
                    </div>
                    <div class="ldm4-modal-field">
                      <label>Follow-up Time Slot (Search or Add)</label>
                      ${comboHtml("actFollowUpSlot", { value: lead.follow_up_time_slot || "", placeholder: "e.g., Morning, Afternoon, Evening..." })}
                    </div>
                  </div>
                </div>
                <div class="ldm4-modal-field is-full">
                  <label>Discussion / Remarks</label>
                  <textarea id="actRemarks" placeholder="Enter call/email/visit notes..." maxlength="2000"></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="actSaveBtn">Save Activity &amp; Auto-Route</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);

      const methodSel = bg.querySelector("#actMethod");
      const detailInp = bg.querySelector("#actDetail");
      const slotCombo = wireCombo(bg, "actSlot", {
        getItems: () => stringComboItems(getWfMeta().timeSlots),
        allowAdd: true,
        addLabel: (v) => `+ Add Time Slot "${v}"`,
        onAdd: (v) => addCustomOption("time_slot", v)
      });
      const fuSlotCombo = wireCombo(bg, "actFollowUpSlot", {
        getItems: () => stringComboItems(getWfMeta().timeSlots),
        allowAdd: true,
        initialValue: lead.follow_up_time_slot || "",
        initialLabel: lead.follow_up_time_slot || "",
        addLabel: (v) => `+ Add Time Slot "${v}"`,
        onAdd: (v) => addCustomOption("time_slot", v)
      });
      const outCombo = wireCombo(bg, "actOutcome", {
        getItems: () => stringComboItems(getWfMeta().outcomesByMethod[methodSel.value] || []),
        allowAdd: true,
        initialValue: defaultOutcome,
        initialLabel: defaultOutcome,
        addLabel: (v) => `+ Add ${methodSel.value} Outcome "${v}"`,
        onAdd: (v) => addCustomOption(outcomeCategoryForMethod(methodSel.value), v)
      });
      const empCombo = wireCombo(bg, "actEmp", {
        mode: "employee",
        getItems: () => employeeComboItems(),
        allowAdd: true,
        initialValue: initEmpId,
        initialLabel: initEmpLabel,
        addLabel: (v) => `+ Add Employee "${v}" to EMP-01`,
        onAdd: async (v) => {
          const emp = await addQuickEmployee(v);
          return emp ? { value: String(emp.employee_id), label: emp.full_name } : null;
        }
      });

      methodSel.addEventListener("change", () => {
        const m = methodSel.value;
        const list = getWfMeta().outcomesByMethod[m] || [];
        outCombo?.setItems(() => stringComboItems(list));
        outCombo?.setValue(list[0] || "", list[0] || "");
        detailInp.value = m === "Call"
          ? (lead.mobile_number || lead.alternate_mobile || "")
          : (m === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
      });

      bg.querySelector("#actForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#actSaveBtn");
        const errEl = bg.querySelector("#actErr");
        const outVal = outCombo?.getValue() || "";
        if (!outVal) { errEl.textContent = "Outcome is required."; errEl.hidden = false; return; }
        const empObj = empCombo?.getSelectedEmployee();
        const commDate = bg.querySelector("#actDate").value || toDateValue(new Date().toISOString());
        const fuDate = bg.querySelector("#actFollowUpDate").value || "";
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/activities`, {
            method: "POST",
            body: JSON.stringify({
              communication_date: commDate,
              communication_at: commDate,
              time_of_day_slot: slotCombo?.getValue() || "",
              method: methodSel.value,
              outcome: outVal,
              contact_person: bg.querySelector("#actPerson").value.trim(),
              contact_detail_used: detailInp.value.trim(),
              next_action: bg.querySelector("#actNext").value.trim(),
              follow_up_date: fuDate || null,
              follow_up_at: fuDate || null,
              follow_up_time_slot: fuSlotCombo?.getValue() || "",
              assigned_employee_id: empObj ? Number(empObj.employee_id) : null,
              assigned_employee_name: empObj ? empObj.full_name : "",
              discussion_remarks: bg.querySelector("#actRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab, true);
          setStatus(res.message || "Activity recorded.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally {
          btn.disabled = false;
        }
      });
    }

    function openDataCorrectionModal(lead) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Data Correction · ${esc(lead.lead_code)} → New / Uncontacted</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="corrForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="corrErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-alert" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;">
                ${esc(lead.duplicate_reason || "Both mobile and email are missing or unusable.")}
              </div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field">
                  <label>Source ID (LSM-01) *</label>
                  <select id="crSrc">
                    <option value="">— Select Active Source —</option>
                    ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${lead.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Company Name</label>
                  <input type="text" id="crBiz" value="${esc(lead.business_name)}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Primary Mobile</label>
                  <input type="tel" id="crMob" value="${esc(lead.mobile_number)}" placeholder="10-digit mobile">
                </div>
                <div class="ldm4-modal-field">
                  <label>Alternate Mobile</label>
                  <input type="tel" id="crAltMob" value="${esc(lead.alternate_mobile || "")}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Primary Email</label>
                  <input type="email" id="crEmail" value="${esc(lead.email_id)}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Alternate Email</label>
                  <input type="email" id="crAltEmail" value="${esc(lead.alternate_email || "")}">
                </div>
                <div class="ldm4-modal-field is-full">
                  <label>Correction Note</label>
                  <input type="text" id="crReason" placeholder="e.g., Updated working phone from website">
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="crSaveBtn">Save Correction &amp; Route to New / Uncontacted</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#corrForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#crSaveBtn");
        const errEl = bg.querySelector("#corrErr");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/correct`, {
            method: "POST",
            body: JSON.stringify({
              source_code: bg.querySelector("#crSrc").value,
              business_name: bg.querySelector("#crBiz").value.trim(),
              mobile_number: bg.querySelector("#crMob").value.trim(),
              alternate_mobile: bg.querySelector("#crAltMob").value.trim(),
              email_id: bg.querySelector("#crEmail").value.trim(),
              alternate_email: bg.querySelector("#crAltEmail").value.trim(),
              reason: bg.querySelector("#crReason").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Lead corrected & routed.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    function openVerifyModal(lead) {
      closeModal();
      const orig = lead.original_snapshot || {};
      const initEmpObj = (state.employees || []).find((e) => Number(e.employee_id) === Number(lead.assigned_employee_id)) || null;
      const initEmpLabel = initEmpObj ? initEmpObj.full_name : (lead.assigned_employee_name || "");
      const initEmpId = initEmpObj ? String(initEmpObj.employee_id) : (lead.assigned_employee_id ? String(lead.assigned_employee_id) : "");

      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-xl" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Verify &amp; Qualify · ${esc(lead.lead_code)} (${esc(lead.business_name || "Lead")})</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="vfForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="vfErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field"><label>Company Name</label><input id="vfBiz" value="${esc(lead.business_name)}"></div>
                <div class="ldm4-modal-field"><label>Nature of Business</label><input id="vfNature" value="${esc(lead.nature_of_business || "")}" placeholder="e.g., Manufacturing, FMCG, Retail"></div>
                <div class="ldm4-modal-field"><label>Contact Person</label><input id="vfPerson" value="${esc(lead.contact_person)}"></div>
                <div class="ldm4-modal-field">
                  <label>Designation (Search or Add)</label>
                  ${comboHtml("vfDesig", { value: lead.contact_person_designation || "", placeholder: "Search or add designation..." })}
                </div>
                <div class="ldm4-modal-field"><label>Primary Mobile</label><input id="vfMob" value="${esc(lead.mobile_number)}"></div>
                <div class="ldm4-modal-field"><label>Alternate Mobile</label><input id="vfAltMob" value="${esc(lead.alternate_mobile || "")}"></div>
                <div class="ldm4-modal-field"><label>Primary Email</label><input id="vfEmail" value="${esc(lead.email_id)}"></div>
                <div class="ldm4-modal-field"><label>Alternate Email</label><input id="vfAltEmail" value="${esc(lead.alternate_email || "")}"></div>
                <div class="ldm4-modal-field is-full"><label>Company Address</label><textarea id="vfAddr">${esc(lead.address)}</textarea></div>
                <div class="ldm4-modal-field">
                  <label>Enquiry Type (ETP-01)</label>
                  <select id="vfEnq">
                    ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" data-name="${esc(e.name)}" ${lead.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)} (${esc(e.code)})</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Verification Status (Search or Add)</label>
                  ${comboHtml("vfStatus", { value: lead.verification_status || "Pending Verification", placeholder: "Search or add status..." })}
                </div>
                <div class="ldm4-modal-field">
                  <label>Assigned Owner (EMP-01 · Search or Add)</label>
                  ${comboHtml("vfEmp", { value: initEmpLabel, placeholder: "Search all employees or add new..." })}
                </div>
                <div class="ldm4-modal-field is-full">
                  <div class="ldm4-date-slot-row">
                    <div class="ldm4-modal-field"><label>Next Action Due Date</label><input type="date" id="vfDueDate" value="${esc(toDateValue(lead.follow_up_date || lead.follow_up_at))}"></div>
                    <div class="ldm4-modal-field"><label>Follow-up Time Slot (Search or Add)</label>${comboHtml("vfDueSlot", { value: lead.follow_up_time_slot || "", placeholder: "e.g., Morning, Afternoon, Evening..." })}</div>
                  </div>
                </div>
                <div class="ldm4-modal-field is-full"><label>Business Requirement</label><textarea id="vfReq" placeholder="Estimated volume, lanes, service scope...">${esc(lead.business_requirement || "")}</textarea></div>
                <div class="ldm4-modal-field"><label>Next Action</label><input id="vfNext" value="${esc(lead.next_action || "")}"></div>
                <div class="ldm4-modal-field"><label>Remarks</label><input id="vfRemarks" value="${esc(lead.remarks || "")}"></div>
              </div>
              <div style="margin-top:12px;">
                <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Original vs Current Snapshot</strong>
                <table class="ldm4-diff-table">
                  <thead><tr><th>Field</th><th>Original</th><th>Current</th></tr></thead>
                  <tbody>
                    ${[["business_name", "Company Name"], ["contact_person", "Contact Person"], ["mobile_number", "Primary Mobile"], ["email_id", "Primary Email"], ["address", "Address"], ["enquiry_type_name", "Enquiry Type"]]
                      .map(([k, lbl]) => {
                        const ov = orig[k] ?? "";
                        const cv = lead[k] ?? "";
                        const changed = String(ov).trim() !== String(cv).trim();
                        return `<tr style="${changed ? "background:#fffbeb;" : ""}"><td><strong>${esc(lbl)}</strong></td><td>${esc(ov || "—")}</td><td>${esc(cv || "—")}</td></tr>`;
                      }).join("")}
                  </tbody>
                </table>
              </div>
            </div>
            <div class="ldm4-modal-foot" style="justify-content:space-between;">
              <button type="button" class="ldm4-btn is-xs" id="vfOpenCloseBtn">Close / Qualify / Disqualify…</button>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
                <button type="submit" class="ldm4-btn is-save" id="vfSaveBtn">Save &amp; Move to Qualification</button>
              </div>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#vfOpenCloseBtn")?.addEventListener("click", () => openCloseLeadModal(lead));

      const desigCombo = wireCombo(bg, "vfDesig", {
        getItems: () => stringComboItems(getWfMeta().designations),
        allowAdd: true,
        initialValue: lead.contact_person_designation || "",
        initialLabel: lead.contact_person_designation || "",
        addLabel: (v) => `+ Add Designation "${v}"`,
        onAdd: (v) => addCustomOption("designation", v)
      });
      const statusCombo = wireCombo(bg, "vfStatus", {
        getItems: () => stringComboItems(getWfMeta().verificationStatuses),
        allowAdd: true,
        initialValue: lead.verification_status || "Pending Verification",
        initialLabel: lead.verification_status || "Pending Verification",
        addLabel: (v) => `+ Add Verification Status "${v}"`,
        onAdd: (v) => addCustomOption("verification_status", v)
      });
      const empCombo = wireCombo(bg, "vfEmp", {
        mode: "employee",
        getItems: () => employeeComboItems(),
        allowAdd: true,
        initialValue: initEmpId,
        initialLabel: initEmpLabel,
        addLabel: (v) => `+ Add Employee "${v}" to EMP-01`,
        onAdd: async (v) => {
          const emp = await addQuickEmployee(v);
          return emp ? { value: String(emp.employee_id), label: emp.full_name } : null;
        }
      });
      const dueSlotCombo = wireCombo(bg, "vfDueSlot", {
        getItems: () => stringComboItems(getWfMeta().timeSlots),
        allowAdd: true,
        initialValue: lead.follow_up_time_slot || "",
        initialLabel: lead.follow_up_time_slot || "",
        addLabel: (v) => `+ Add Time Slot "${v}"`,
        onAdd: (v) => addCustomOption("time_slot", v)
      });

      bg.querySelector("#vfForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#vfSaveBtn");
        const errEl = bg.querySelector("#vfErr");
        const enqSel = bg.querySelector("#vfEnq");
        const empObj = empCombo?.getSelectedEmployee();
        const fuDate = bg.querySelector("#vfDueDate").value || "";
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/verify`, {
            method: "POST",
            body: JSON.stringify({
              business_name: bg.querySelector("#vfBiz").value.trim(),
              nature_of_business: bg.querySelector("#vfNature").value.trim(),
              contact_person: bg.querySelector("#vfPerson").value.trim(),
              contact_person_designation: desigCombo?.getValue() || "",
              mobile_number: bg.querySelector("#vfMob").value.trim(),
              alternate_mobile: bg.querySelector("#vfAltMob").value.trim(),
              email_id: bg.querySelector("#vfEmail").value.trim(),
              alternate_email: bg.querySelector("#vfAltEmail").value.trim(),
              address: bg.querySelector("#vfAddr").value.trim(),
              enquiry_type_code: enqSel.value,
              enquiry_type_name: enqSel.selectedOptions[0]?.dataset?.name || "",
              verification_status: statusCombo?.getValue() || "Verified",
              assigned_employee_id: empObj ? Number(empObj.employee_id) : null,
              assigned_employee_name: empObj ? empObj.full_name : "",
              follow_up_date: fuDate || null,
              follow_up_at: fuDate || null,
              follow_up_time_slot: dueSlotCombo?.getValue() || "",
              business_requirement: bg.querySelector("#vfReq").value.trim(),
              next_action: bg.querySelector("#vfNext").value.trim(),
              remarks: bg.querySelector("#vfRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab, true);
          setStatus(res.message || "Verification updated.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally {
          btn.disabled = false;
        }
      });
    }

    function openCloseLeadModal(lead) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" style="width:min(560px,100%);" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Lead Closure · ${esc(lead.lead_code)}</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="clForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="clErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid" style="grid-template-columns:1fr;">
                <div class="ldm4-modal-field">
                  <label>Closure Outcome *</label>
                  <select id="clOutcome">
                    <option value="Qualified">Qualified (verified identity, active communication &amp; potential)</option>
                    <option value="Disqualified">Disqualified (mandatory reason required)</option>
                    <option value="Deferred">Deferred / Nurture (mandatory follow-up date required)</option>
                  </select>
                </div>
                <div class="ldm4-modal-field" id="clReasonWrap" hidden>
                  <label>Disqualification Reason * (Search or Add)</label>
                  ${comboHtml("clReason", { value: lead.closure_reason || "", placeholder: "Search or add reason..." })}
                </div>
                <div class="ldm4-modal-field" id="clFuWrap" hidden>
                  <div class="ldm4-date-slot-row">
                    <div class="ldm4-modal-field">
                      <label>Follow-up Date *</label>
                      <input type="date" id="clFuDate" value="${esc(toDateValue(lead.follow_up_date || lead.follow_up_at))}">
                    </div>
                    <div class="ldm4-modal-field">
                      <label>Follow-up Time Slot (Search or Add)</label>
                      ${comboHtml("clFuSlot", { value: lead.follow_up_time_slot || "", placeholder: "e.g., Morning, Afternoon, Evening..." })}
                    </div>
                  </div>
                </div>
                <div class="ldm4-modal-field">
                  <label>Closure Remarks</label>
                  <textarea id="clRemarks" placeholder="Optional context for audit history..."></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="clSaveBtn">Apply Closure</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      const outSel = bg.querySelector("#clOutcome");
      const rWrap = bg.querySelector("#clReasonWrap");
      const fWrap = bg.querySelector("#clFuWrap");
      const reasonCombo = wireCombo(bg, "clReason", {
        getItems: () => stringComboItems(getWfMeta().disqualifyReasons),
        allowAdd: true,
        initialValue: lead.closure_reason || "",
        initialLabel: lead.closure_reason || "",
        addLabel: (v) => `+ Add Reason "${v}"`,
        onAdd: (v) => addCustomOption("disqualify_reason", v)
      });
      const fuSlotCombo = wireCombo(bg, "clFuSlot", {
        getItems: () => stringComboItems(getWfMeta().timeSlots),
        allowAdd: true,
        initialValue: lead.follow_up_time_slot || "",
        initialLabel: lead.follow_up_time_slot || "",
        addLabel: (v) => `+ Add Time Slot "${v}"`,
        onAdd: (v) => addCustomOption("time_slot", v)
      });
      const syncVis = () => {
        rWrap.hidden = outSel.value !== "Disqualified";
        fWrap.hidden = outSel.value !== "Deferred";
      };
      syncVis();
      outSel.addEventListener("change", syncVis);
      bg.querySelector("#clForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#clSaveBtn");
        const errEl = bg.querySelector("#clErr");
        const fuDate = bg.querySelector("#clFuDate").value || "";
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/close`, {
            method: "POST",
            body: JSON.stringify({
              outcome: outSel.value,
              reason: reasonCombo?.getValue() || "",
              follow_up_date: fuDate || null,
              follow_up_at: fuDate || null,
              follow_up_time_slot: fuSlotCombo?.getValue() || "",
              remarks: bg.querySelector("#clRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab, true);
          setStatus(res.message || "Lead closed.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally {
          btn.disabled = false;
        }
      });
    }

    function openReopenModal(lead) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" style="width:min(480px,100%);" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head"><h4>Reopen Closed Lead · ${esc(lead.lead_code)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <form id="roForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="roErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid" style="grid-template-columns:1fr;">
                <div class="ldm4-modal-field">
                  <label>Reopen To Stage</label>
                  <select id="roStage">
                    <option value="QUALIFICATION">Lead Qualification</option>
                    <option value="RESPONDED">Responded Leads</option>
                    <option value="AWAITING_RESPONSE">Awaiting Response</option>
                    <option value="NEW_UNCONTACTED">New / Uncontacted Leads</option>
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Reason for Reopening *</label>
                  <textarea id="roReason" placeholder="Recorded permanently in history..." required></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-warn" id="roSaveBtn">Reopen Lead</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#roForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#roSaveBtn");
        const errEl = bg.querySelector("#roErr");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/reopen`, {
            method: "POST",
            body: JSON.stringify({
              target_stage: bg.querySelector("#roStage").value,
              reason: bg.querySelector("#roReason").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Lead reopened.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    async function openHistoryModal(leadId) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `<div class="ldm4-modal is-xl"><div class="ldm4-modal-head"><h4>Loading History…</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div><div class="ldm4-modal-body">Loading…</div></div>`;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      try {
        const d = await apiJson(`/api/ldm-leads/${leadId}/history`);
        const lead = d.lead || {};
        const acts = d.activities || [];
        const hist = d.history || [];
        const diff = d.diffFromOriginal || [];
        bg.innerHTML = `
          <div class="ldm4-modal is-xl" role="dialog" aria-modal="true">
            <div class="ldm4-modal-head">
              <h4>Activity &amp; Status History · ${esc(lead.lead_code)} — ${esc(lead.business_name || "Lead")}</h4>
              <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
            </div>
            <div class="ldm4-modal-body">
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
                ${stageBadgeHtml(lead.workflow_stage)}
                ${contactStatusPill(lead.mobile_verified_status, "Mobile")}
                ${contactStatusPill(lead.email_verified_status, "Email")}
                <span style="font-size:11px;color:#475569;">${acts.length} contact activity(ies) · ${hist.length} history event(s)</span>
              </div>
              ${diff.length ? `
                <div style="margin-bottom:12px;">
                  <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Modified Since Original Entry</strong>
                  <table class="ldm4-diff-table">
                    <thead><tr><th>Field</th><th>Original</th><th>Current</th></tr></thead>
                    <tbody>${diff.map((c) => `<tr><td><strong>${esc(c.label)}</strong></td><td>${esc(c.from || "—")}</td><td>${esc(c.to || "—")}</td></tr>`).join("")}</tbody>
                  </table>
                </div>
              ` : ""}
              <strong style="font-size:11px;text-transform:uppercase;color:#0f766e;">Contact Activity History (${acts.length})</strong>
              <div class="ldm4-timeline" style="margin:6px 0 14px;">
                ${acts.length ? acts.map((a) => `
                  <div class="ldm4-tl-item is-act">
                    <div class="ldm4-tl-head">
                      <span><span class="ldm4-mono">${esc(a.activity_code)}</span> · ${esc(a.method)} — ${esc(a.outcome)}</span>
                      <span style="font-size:10.5px;color:#475569;">${fmtDateSlotHtml(a.communication_date, a.time_of_day_slot, a.communication_at)}</span>
                    </div>
                    <div>Contact: ${esc(a.contact_person || "—")} (${esc(a.contact_detail_used || "—")}) · Routed: ${esc(a.routed_from_stage || "")} → <strong>${esc(a.routed_to_stage || "")}</strong></div>
                    ${a.discussion_remarks ? `<div style="margin-top:3px;color:#334155;">${esc(a.discussion_remarks)}</div>` : ""}
                    <div style="margin-top:3px;font-size:10.5px;color:#64748b;">Next: ${esc(a.next_action || "—")} · Follow-up: ${esc(fmtDateSlot(a.follow_up_date, a.follow_up_time_slot, a.follow_up_at))} · Assigned: ${esc(a.assigned_employee_name || "—")} · By: ${esc(a.recorded_by || "System")}</div>
                  </div>
                `).join("") : `<div style="color:#64748b;font-size:12px;">No contact activities recorded yet.</div>`}
              </div>
              <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Status Movement &amp; Modification History (${hist.length})</strong>
              <div class="ldm4-timeline" style="margin-top:6px;">
                ${hist.length ? hist.map((h) => `
                  <div class="ldm4-tl-item ${/DISCARD|DISQUAL|INVALID/.test(h.event_type || h.to_stage) ? "is-red" : (/DUP|CORR/.test(h.event_type) ? "is-warn" : "")}">
                    <div class="ldm4-tl-head">
                      <span>${esc(h.event_type)} ${h.to_stage ? `(${esc(h.from_stage || "START")} → ${esc(h.to_stage)})` : ""}</span>
                      <span style="font-size:10.5px;color:#475569;">${esc(fmtDateTime(h.created_at))} · ${esc(h.actor_name || "System")}</span>
                    </div>
                    ${h.reason ? `<div>${esc(h.reason)}</div>` : ""}
                    ${Array.isArray(h.changes_json) && h.changes_json.length ? `<div style="font-size:10.5px;color:#475569;margin-top:3px;">${h.changes_json.map((c) => `${esc(c.label)}: "${esc(c.from || "")}" → "${esc(c.to || "")}"`).join(" · ")}</div>` : ""}
                  </div>
                `).join("") : `<div style="color:#64748b;font-size:12px;">No history entries yet.</div>`}
              </div>
            </div>
            <div class="ldm4-modal-foot"><button type="button" class="ldm4-btn" data-x="1">Close</button></div>
          </div>
        `;
      } catch (err) {
        bg.querySelector(".ldm4-modal-body").innerHTML = `<div class="ldm4-notice is-error">${esc(err.message)}</div>`;
      }
    }

    function currentTabStatusName() {
      return state.tab === "duplicate_review" ? "DUPLICATE_REVIEW"
        : (state.tab === "data_correction" ? "DATA_CORRECTION"
          : (state.tab === "register" ? "All" : state.tab.toUpperCase()));
    }

    function syncSelectionUi() {
      const selCount = state.selectedIds.size;
      const allChecked = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const delBtn = host.querySelector("#lrDelSelected");
      if (delBtn) {
        delBtn.textContent = `Delete Selected (${selCount})`;
        delBtn.disabled = selCount === 0;
      }
      const chkAll = host.querySelector("#lrChkAll");
      if (chkAll) chkAll.checked = allChecked;
      const selCountEl = host.querySelector("#lrSelCount");
      if (selCountEl) selCountEl.textContent = String(selCount);
    }

    function buildCompactDeleteFilters() {
      const f = state.filters || {};
      const out = {};
      if (f.q) out.q = String(f.q).trim();
      if (f.source_code) out.source_code = String(f.source_code).trim();
      if (f.enquiry_type_code) out.enquiryTypeId = String(f.enquiry_type_code).trim();
      if (f.assigned_employee_id) out.assigned_employee_id = Number(f.assigned_employee_id);
      if (f.date_from) out.date_from = String(f.date_from).trim();
      if (f.date_to) out.date_to = String(f.date_to).trim();
      if (f.pending_followup) out.pending_followup = String(f.pending_followup).trim();
      return out;
    }

    function hasCompactFilters(obj) {
      return Object.keys(obj || {}).length > 0;
    }

    function setRegisterDeleteButtonsDisabled(disabled) {
      const delBtn = host.querySelector("#lrDelSelected");
      const clrBtn = host.querySelector("#lrClearTab");
      if (delBtn) delBtn.disabled = disabled || state.selectedIds.size === 0;
      if (clrBtn) clrBtn.disabled = disabled || state.rows.length === 0;
    }

    async function pollDeleteJob(jobId, setProgress) {
      const pollUrl = `/api/ldm-leads/delete-jobs/${encodeURIComponent(jobId)}`;
      while (true) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        const st = await apiJson(pollUrl, { method: "GET" });
        const deletedSoFar = Number(st.deletedCount || 0);
        const total = Number(st.totalMatched || 0);
        const progText = total > 0
          ? `Deleted ${deletedSoFar.toLocaleString()} / ${total.toLocaleString()}...`
          : `Deleted ${deletedSoFar.toLocaleString()}...`;
        if (typeof setProgress === "function") setProgress(progText);
        setStatus(progText, "info");
        if (st.status === "completed") return st;
        if (st.status === "failed") {
          const err = new Error(st.error || st.message || "Background delete job failed.");
          err.status = 500;
          throw err;
        }
      }
    }

    async function executeSetBasedDeleteFlow(payload, fallbackPrefix, setProgress) {
      setRegisterDeleteButtonsDisabled(true);
      try {
        let res = await apiJson("/api/ldm-leads/bulk-delete", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        if (res.status === "running" && res.jobId) {
          const initMsg = res.totalMatched
            ? `Deleted 0 / ${Number(res.totalMatched).toLocaleString()}...`
            : "Deleting in background...";
          if (typeof setProgress === "function") setProgress(initMsg);
          setStatus(initMsg, "info");
          res = await pollDeleteJob(res.jobId, setProgress);
        }
        if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
        state.selectedIds.clear();
        await Promise.all([loadTabData(state.tab), loadMeta().catch(() => {})]);
        const cleanMsg = String(res.message || "").replace(/^HTTP\s+200:\s*/i, "").trim();
        const note = cleanMsg
          ? { kind: Number(res.skippedBlockedCount || 0) > 0 ? "warn" : "success", msg: cleanMsg }
          : formatDeleteResult(res, fallbackPrefix);
        setStatus(note.msg, note.kind);
        render();
      } finally {
        setRegisterDeleteButtonsDisabled(false);
        syncSelectionUi();
      }
    }

    function handleBulkDeleteClick() {
      const selCount = state.selectedIds.size;
      if (!selCount) {
        setStatus("Select at least one lead checkbox to delete.", "warn");
        return;
      }
      const allInTabSelected = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const filters = buildCompactDeleteFilters();
      const useFilteredScope = hasCompactFilters(filters);
      // When Select All is checked, send a tiny < 1 KB set-based predicate (NEVER a huge ID array).
      const payload = allInTabSelected
        ? {
            scope: useFilteredScope ? "filtered" : "tab",
            tab: state.tab,
            filters,
            forceDetach: true,
            confirmDelete: true
          }
        : {
            scope: "ids",
            ids: [...state.selectedIds].map((n) => Number(n)).filter((n) => Number.isSafeInteger(n) && n > 0),
            forceDetach: true,
            confirmDelete: true
          };
      const labelCount = allInTabSelected ? `${selCount}+ matching` : `${selCount} selected`;
      openConfirmModal({
        title: `Delete ${allInTabSelected ? "All Matching" : selCount + " Selected"} Lead(s)?`,
        bodyText: allInTabSelected
          ? `This will permanently delete all matching leads in ${state.tab.replace(/_/g, " ")} (in bounded 2,000-row batches). Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`
          : `This will permanently delete the ${labelCount} lead(s). Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`,
        confirmLabel: allInTabSelected ? "Delete All Matching" : `Delete ${selCount} Lead(s)`,
        async onConfirm({ setProgress }) {
          await executeSetBasedDeleteFlow(payload, "Bulk delete complete:", setProgress);
        }
      });
    }

    function handleClearTabClick() {
      const filters = buildCompactDeleteFilters();
      const useFilteredScope = hasCompactFilters(filters);
      const tabLabel = state.tab.replace(/_/g, " ");
      const displayCount = state.rows.length;
      const payload = {
        scope: useFilteredScope ? "filtered" : "tab",
        tab: state.tab,
        filters,
        forceDetach: true,
        confirmDelete: true
      };
      openConfirmModal({
        title: `Clear Entire ${tabLabel} View?`,
        bodyText: `This will permanently delete all matching records${displayCount ? ` (${displayCount} shown)` : ""} in ${tabLabel} using bounded 2,000-row batches. Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`,
        confirmLabel: useFilteredScope ? "Delete All Matching" : "Clear Tab",
        async onConfirm({ setProgress }) {
          await executeSetBasedDeleteFlow(payload, `Cleared ${tabLabel}:`, setProgress);
        }
      });
    }

    function handleSingleDeleteClick(delId) {
      if (!Number.isSafeInteger(delId) || delId <= 0) {
        setStatus("Invalid Lead ID for delete.", "error");
        return;
      }
      const row = state.rows.find((x) => Number(x.lead_id) === delId);
      const label = row ? `${row.lead_code}${row.business_name ? " — " + row.business_name : ""}` : `#${delId}`;
      openConfirmModal({
        title: `Delete Lead ${row?.lead_code || "#" + delId}?`,
        bodyText: `This will permanently delete lead ${label}. Any nullable linked references (e.g. Enquiries / Field Visits) will be safely detached.`,
        confirmLabel: "Delete Lead",
        async onConfirm() {
          setRegisterDeleteButtonsDisabled(true);
          try {
            const res = await apiJson(`/api/ldm-leads/${delId}?forceDetach=true`, { method: "DELETE" });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            state.selectedIds.delete(delId);
            await Promise.all([loadTabData(state.tab), loadMeta().catch(() => {})]);
            const cleanMsg = String(res.message || "").replace(/^HTTP\s+200:\s*/i, "").trim();
            const note = cleanMsg
              ? { kind: Number(res.skippedBlockedCount || 0) > 0 ? "warn" : "success", msg: cleanMsg }
              : formatDeleteResult(res, `Lead ${label}:`);
            setStatus(note.msg, note.kind);
            render();
          } finally {
            setRegisterDeleteButtonsDisabled(false);
            syncSelectionUi();
          }
        }
      });
    }

    // Delegated listeners on root host so re-rendering the Register table NEVER detaches buttons/checkboxes.
    host.__ldmCtrl = {
      onClick(e) {
        const target = e.target;
        if (!target || typeof target.closest !== "function") return;
        const gBtn = target.closest("[data-guide]");
        if (gBtn) { e.preventDefault(); openGuideModal(gBtn.dataset.guide); return; }
        const rBtn = target.closest("[data-rel]");
        if (rBtn) { e.preventDefault(); openRelationshipModal(rBtn.dataset.rel); return; }
        const detBtn = target.closest("[data-open-detail]");
        if (detBtn) { e.preventDefault(); openLeadDetail(Number(detBtn.dataset.openDetail), detBtn.dataset.dsub || ""); return; }
        const sumNav = target.closest("[data-sum-nav]");
        if (sumNav) {
          e.preventDefault();
          state.filters = emptyFilters();
          if (sumNav.dataset.sumFu) state.filters.pending_followup = sumNav.dataset.sumFu;
          state.tab = normalizeUiTab(sumNav.dataset.sumNav);
          state.page = 1; state.detail = null;
          (async () => { try { await loadTabData(state.tab); render(); } catch (err) { setStatus(err.message, "error"); } })();
          return;
        }
        const sumSrc = target.closest("[data-sum-src]");
        if (sumSrc) {
          e.preventDefault();
          state.filters = emptyFilters();
          if (sumSrc.dataset.sumSrc !== "UNSET") state.filters.source_code = sumSrc.dataset.sumSrc;
          state.tab = normalizeUiTab(sumSrc.dataset.sumTab || "register");
          state.page = 1; state.detail = null;
          (async () => { try { await loadTabData(state.tab); render(); } catch (err) { setStatus(err.message, "error"); } })();
          return;
        }
        const sumEmp = target.closest("[data-sum-emp]");
        if (sumEmp) {
          e.preventDefault();
          state.filters = emptyFilters();
          if (Number(sumEmp.dataset.sumEmp) > 0) state.filters.assigned_employee_id = sumEmp.dataset.sumEmp;
          if (sumEmp.dataset.sumFu) state.filters.pending_followup = sumEmp.dataset.sumFu;
          state.tab = normalizeUiTab(sumEmp.dataset.sumTab || "register");
          state.page = 1; state.detail = null;
          (async () => { try { await loadTabData(state.tab); render(); } catch (err) { setStatus(err.message, "error"); } })();
          return;
        }
        const sumDate = target.closest("[data-sum-date]");
        if (sumDate) {
          e.preventDefault();
          state.filters = emptyFilters();
          state.filters.date_from = sumDate.dataset.sumDate;
          state.filters.date_to = sumDate.dataset.sumDate;
          state.tab = normalizeUiTab(sumDate.dataset.sumTab || "register");
          state.page = 1; state.detail = null;
          (async () => { try { await loadTabData(state.tab); render(); } catch (err) { setStatus(err.message, "error"); } })();
          return;
        }
        if (target.closest("#lrDelSelected")) { e.preventDefault(); handleBulkDeleteClick(); return; }
        if (target.closest("#lrClearTab")) { e.preventDefault(); handleClearTabClick(); return; }
        const delBtn = target.closest("[data-del]");
        if (delBtn) { e.preventDefault(); handleSingleDeleteClick(Number(delBtn.dataset.del)); return; }
        const editBtn = target.closest("[data-edit]");
        if (editBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(editBtn.dataset.edit));
          if (!r) return;
          state.editingId = r.lead_id;
          state.draft = Object.assign({}, r);
          state.tab = "entry";
          render();
          rescanMissingBadges();
          return;
        }
        const actBtn = target.closest("[data-activity]");
        if (actBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(actBtn.dataset.activity));
          if (r) openRecordActivityModal(r);
          return;
        }
        const corrBtn = target.closest("[data-correct]");
        if (corrBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(corrBtn.dataset.correct));
          if (r) openDataCorrectionModal(r);
          return;
        }
        const verBtn = target.closest("[data-verify]");
        if (verBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(verBtn.dataset.verify));
          if (r) openVerifyModal(r);
          return;
        }
        const clBtn = target.closest("[data-close-lead]");
        if (clBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(clBtn.dataset.closeLead));
          if (r) openCloseLeadModal(r);
          return;
        }
        const roBtn = target.closest("[data-reopen]");
        if (roBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(roBtn.dataset.reopen));
          if (r) openReopenModal(r);
          return;
        }
        const histBtn = target.closest("[data-history]");
        if (histBtn) {
          e.preventDefault();
          openHistoryModal(Number(histBtn.dataset.history));
          return;
        }
        const dupUnique = target.closest("[data-dup-unique]");
        if (dupUnique) {
          e.preventDefault();
          (async () => {
            try {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "mark_unique", incoming_lead_id: Number(dupUnique.dataset.dupUnique) })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            } catch (err) { setStatus(err.message, "error"); }
          })();
          return;
        }
        const dupDiscard = target.closest("[data-dup-discard]");
        if (dupDiscard) {
          e.preventDefault();
          const incId = Number(dupDiscard.dataset.dupDiscard);
          openConfirmModal({
            title: "Discard Duplicate Lead?",
            bodyText: "This marks the incoming duplicate record as Discarded while preserving audit history and leaving the existing lead untouched.",
            confirmLabel: "Discard Duplicate",
            async onConfirm() {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "discard", incoming_lead_id: incId })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            }
          });
          return;
        }
        const dupMerge = target.closest("[data-dup-merge]");
        if (dupMerge) {
          e.preventDefault();
          const incId = Number(dupMerge.dataset.dupMerge);
          const exId = Number(dupMerge.dataset.dupEx);
          const fields = [...host.querySelectorAll(`.dup-merge-chk[data-inc="${incId}"]:checked`)].map((c) => c.value);
          (async () => {
            try {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "merge_new", incoming_lead_id: incId, existing_lead_id: exId, fields })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            } catch (err) { setStatus(err.message, "error"); }
          })();
          return;
        }
      },
      onChange(e) {
        const target = e.target;
        if (!target) return;
        if (target.id === "lrChkAll") {
          const checked = Boolean(target.checked);
          state.selectedIds.clear();
          if (checked) state.rows.forEach((r) => state.selectedIds.add(Number(r.lead_id)));
          host.querySelectorAll(".lr-row-chk").forEach((chk) => { chk.checked = checked; });
          syncSelectionUi();
          return;
        }
        if (target.classList?.contains("lr-row-chk")) {
          const id = Number(target.dataset.id);
          if (Number.isSafeInteger(id) && id > 0) {
            if (target.checked) state.selectedIds.add(id);
            else state.selectedIds.delete(id);
          }
          syncSelectionUi();
        }
      }
    };
    if (!host.__ldmDelegatedBound) {
      host.__ldmDelegatedBound = true;
      host.addEventListener("click", (e) => host.__ldmCtrl?.onClick?.(e));
      host.addEventListener("change", (e) => host.__ldmCtrl?.onChange?.(e));
    }

    // Live refresh when LSM-01 or ETP-01 masters are saved/toggled anywhere in the ERP
    const onExternalMasterUpdate = async (ev) => {
      if (!host.isConnected) {
        window.removeEventListener("erp:master-updated", onExternalMasterUpdate);
        return;
      }
      const tgt = String(ev?.detail?.target || "").toLowerCase();
      if (tgt !== "lead_source" && tgt !== "enquiry_type") return;
      try {
        invalidateCache();
        await loadMeta(true);
        if (state.draft.source_code) {
          const matchedSrc = state.sources.find((s) => s.source_code.toUpperCase() === state.draft.source_code.toUpperCase());
          state.draft.source_name = matchedSrc ? matchedSrc.source_name : "";
        }
        render();
        rescanMissingBadges();
      } catch {}
    };
    window.addEventListener("erp:master-updated", onExternalMasterUpdate);

    // Expose tab switcher so CRM Workspace cards switch tabs cleanly even when LDM-01 is already open
    async function switchTabExternal(nextTab) {
      const t = normalizeUiTab(nextTab);
      state.tab = t;
      state.selectedIds.clear();
      try {
        await loadMeta();
        await loadTabData(t);
      } catch {}
      render();
    }
    window.erpLdmLeads.switchTab = switchTabExternal;

    // Initial Load
    (async () => {
      render();
      try {
        await loadMeta();
        await loadTabData(state.tab);
        render();
      } catch (e) { setStatus(e.message, "error"); }
    })();
  }

  window.erpLeadModule = mountLdmLeads;
  window.erpLdmLeads = { mount: mountLdmLeads, LAYOUT_OPTIONS, switchTab: () => {} };
})();
