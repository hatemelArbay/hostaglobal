---
name: Call Center Lead Hunting Complete
overview: "Implement the complete Call Center Lead Hunting module per the provided spec: backend permission checks, claim (409 if already assigned), dedicated \"log lead call\" endpoint that updates lead and optionally creates a follow-up task, lead call history with filters, searchable owners for convert, and frontend with four tabs (Contacts, Claimed Leads, Call History, My Tasks), row-level permission UI, and Log call dialog that creates a task when next follow-up is set."
todos: []
isProject: false
---

# Call Center – Lead Hunting Module (Complete)

## Current state vs spec

- **Backend:** Lead model exists with `assignedTo`, `convertedToOwner`, `convertedAt`; no `lastContactedAt` / `nextFollowUpAt`. Claim sets status to IN_PROGRESS and does not return 409 when already assigned. No assignee/admin-only checks on PATCH lead, convert, or PATCH task. Call logs are generic (`POST /call-logs`); no single “log lead call” endpoint that also updates lead and creates task. No `GET /leads/calls` (lead-only history with filters) or `GET /owners/search`.
- **Frontend:** Two top-level modes (Lead hunting + Listing follow-up) with sub-tabs. Lead hunting has “Contacts to convert”, “Call history”, “My tasks” but no “Claimed Leads” tab, no All/Unassigned/Claimed by me filters, no Last Contacted / Next Follow-up columns, no permission-based disabling of actions or tooltip when lead is assigned to another agent. Log call does not set lead status or auto-create task; Convert uses full owner list, not search.

---

## 1. Backend – Data model

**File: [src/models/Lead.js](src/models/Lead.js)**

- Add optional fields: `lastContactedAt` (Date), `nextFollowUpAt` (Date). Keep existing `convertedToOwner` (spec’s converted_owner_id).
- Optionally align status enum with spec: ensure `FOLLOW_UP` exists; keep existing values for backward compatibility and map labels in UI. Spec: NEW, FOLLOW_UP, CALLBACK_SCHEDULED, NOT_INTERESTED, CONVERTED.
- No change to CallLog or Task models (continue using `entityType`/`entityId` and `dueDate`).

---

## 2. Backend – Permissions and claim

**File: [src/api/callCenter/callCenter.controller.js](src/api/callCenter/callCenter.controller.js)**

- **claimLead:** If `lead.assignedTo` is already set, return `409` with message like “Lead already assigned”. Do **not** change `status` on claim (remove the line that sets status to IN_PROGRESS when NEW).
- **updateLead:** Before applying changes, check: if current user is **Call_Center_Agent** and lead is assigned to someone else (`lead.assignedTo` not null and not equal to `req.user.id`), return `403 Forbidden`. Admin/Super_Admin can always update.
- **convertLeadToOwner:** Same rule: only assignee or Admin/Super_Admin may convert; otherwise `403`.
- **updateTask:** Only assignee or Admin/Super_Admin may PATCH; otherwise `403`.

---

## 3. Backend – Log lead call (single endpoint)

**New handler: `logLeadCall`** (e.g. in [callCenter.controller.js](src/api/callCenter/callCenter.controller.js))

- **Route:** `POST /call-center/leads/:id/calls` (must be registered before generic `GET /leads/:id` so that `calls` is not interpreted as id).
- **Body:** `{ channel, outcome, notes?, next_follow_up_at?, new_status }`. Require `channel` and `new_status` (and optionally `outcome` per spec).
- **Permission:** Only assignee of the lead or Admin/Super_Admin; else `403`.
- **Behavior:**
  1. Create **CallLog**: `entityType: "LEAD"`, `entityId: lead._id`, `agent: req.user.id`, `channel`, `outcome`, `notes`, `nextFollowUpAt`.
  2. Update **Lead**: `lastContactedAt = new Date()`, `nextFollowUpAt = body.next_follow_up_at || null`, `status = body.new_status`.
  3. If `next_follow_up_at` is provided: create **Task** with `entityType: "LEAD"`, `entityId: lead._id`, `type: "CALLBACK"`, `assignedTo: req.user.id`, `dueDate: next_follow_up_at`, `title: "Follow up: {lead.name}"`, `status: "OPEN"`.
- **Response:** e.g. `{ callLog, lead, taskCreated: boolean, task? }` and 201.

---

## 4. Backend – Lead call history and per-lead calls

**New handlers in [callCenter.controller.js](src/api/callCenter/callCenter.controller.js):**

- **GET /call-center/leads/calls** (lead-only call history)  
  - Query: `search`, `channel`, `outcome`, `agentId`, `from`, `to`, `page`, `limit`.  
  - Filter CallLog by `entityType: "LEAD"`. Optionally filter by lead name/email/phone (search), `agent`, `channel`, `outcome`, `createdAt` range. Return list of call logs with populated `agent` and lead summary (e.g. from Lead.findById per entityId, or aggregate) so frontend can show Date | Lead | Agent | Channel | Outcome | Next follow-up | Notes. Support pagination.
- **GET /call-center/leads/:id/calls**  
  - Return call logs for that lead only (`entityType: "LEAD"`, `entityId: id`), sorted by `createdAt` desc, with `agent` populated.

---

## 5. Backend – Owners search (convert dialog)

**New handler: `searchOwners`**

- **Route:** `GET /call-center/owners/search?query=...`
- **Behavior:** Query PropertyOwner by name/email/phone (regex or text search). Return a limited list (e.g. 20) of `{ _id, fullName, email, phone }` for the searchable dropdown. Only for authenticated call-center roles.

**File: [src/api/callCenter/callCenter.routes.js](src/api/callCenter/callCenter.routes.js)**

- Register `GET /owners/search` before `GET /owners/:id` so `search` is not parsed as id.
- Register `GET /leads/calls`, `GET /leads/:id/calls`, `POST /leads/:id/calls` in that order and before `GET /leads/:id` (so “calls” is not an id).

---

## 6. Backend – GET leads query params

**In [callCenter.controller.js](src/api/callCenter/callCenter.controller.js) `getLeads`:**

- Support `mine=true` → `assignedTo: req.user.id`.
- Support `unassigned=true` → `assignedTo: null`.
- Support `excludeConverted=true` → `status: { $ne: "CONVERTED" }`.
- Combine with existing `status`, `search`, `dateFrom`, `dateTo`, `page`, `limit`. For agents, when none of `mine`/`unassigned` is set, keep current default (e.g. show own + unassigned) or make default explicit (e.g. all visible leads with optional filters).

---

## 7. Frontend – API client

**File: [dashboard/src/utils/api.js](dashboard/src/utils/api.js)**

- Add `logLeadCall(leadId, data)` → `POST /call-center/leads/:id/calls` with body `{ channel, outcome, notes, next_follow_up_at, new_status }`.
- Add `getLeadCalls(leadId)` → `GET /call-center/leads/:id/calls`.
- Add `getLeadCallHistory(params)` → `GET /call-center/leads/calls` with query params (search, channel, outcome, agentId, from, to, page, limit).
- Add `searchOwners(query)` → `GET /call-center/owners/search?query=...`.
- Add `updateTask(id, data)` usage for PATCH (already exists); ensure used for “Mark done” with `{ status: "DONE" }`.

---

## 8. Frontend – Lead Hunting only (4 tabs)

**File: [dashboard/src/layouts/call-center/dashboard/index.js](dashboard/src/layouts/call-center/dashboard/index.js)**

- **Top level:** Single focus “Lead Hunting” with **4 main tabs** (no Listing follow-up for now, or hide behind a flag/placeholder):
  1. **Contacts** – All leads with quick filters: **All | Unassigned | Claimed by me** (map to `unassigned=true` or `mine=true` or neither).
  2. **Claimed Leads** – Same table; data from `getLeads({ mine: true, excludeConverted: true })`.
  3. **Call History** – Lead-only call logs; filters: date range, agent, channel, outcome, search (lead name/phone/email). Table: Date | Lead | Agent | Channel | Outcome | Next follow-up | Notes.
  4. **My Tasks** – `getTasksMe()` (today + overdue). Columns: Due | Title | Lead (from entityId if entityType=LEAD) | Priority | Status | **Mark done**. “Mark done” calls `updateTask(id, { status: "DONE" })` and refreshes list / updates UI.
- **Contacts / Claimed Leads table columns:** Name | Phone | Email | Status | Assignee | Last Contacted | Next Follow-up | Actions.
- **Actions (per row):**
  - **Claim** – Only if `!lead.assignedTo`. On 409 show toast “Lead already assigned”.
  - **Log call** – Enabled only if current user is assignee or Admin/Super_Admin. If lead assigned to another agent: disable and show tooltip “Assigned to another agent”.
  - **Convert to owner** – Same permission; hide or disable if `lead.status === "CONVERTED"`.
- **Status dropdown in row:** Only enabled when user is assignee or Admin; otherwise disabled with same tooltip. On change: `updateLead(id, { status })`.

---

## 9. Frontend – Log call dialog (Lead)

- Opened from “Log call” on a lead row (lead pre-selected).
- **Fields:** Channel (required), Outcome (required), Notes (optional), Next follow-up at (optional datetime), **New status** (required dropdown: NEW, FOLLOW_UP, CALLBACK_SCHEDULED, NOT_INTERESTED, CONVERTED).
- When “Next follow-up at” is set: show note “A follow-up task will be created.”
- **Submit:** Call `logLeadCall(leadId, { channel, outcome, notes, next_follow_up_at, new_status })`. On success: toast “Call logged” and if response indicates task created, toast “Follow-up task created”; close dialog and refresh leads and (if applicable) My Tasks.

---

## 10. Frontend – Convert to owner dialog

- Replace full owner list with **searchable** dropdown: on input (debounced, e.g. 300ms), call `searchOwners(query)` and show results. User selects one; submit with `convertLeadToOwner(leadId, { propertyOwnerId })`. Keep existing success/error toasts and permission: only assignee or admin can open/submit.

---

## 11. Error handling (backend and frontend)

- **401** – Unauthorized (e.g. no/invalid token): frontend redirect to login or show message.
- **403** – Forbidden (non-assignee modifying lead/task, or non-admin converting): show “You don’t have permission to perform this action.”
- **409** – Claim conflict: show “Lead already assigned to another agent.”
- **400** – Validation (missing channel, new_status, etc.): show backend message in toast or inline.

---

## 12. Optional extras (can add for completeness)

- **Lead import:** Already present (Super Admin); optional: expose imports list in admin Call Center section.
- **Call History export:** Optional CSV export for lead call history using current filters.
- **My Tasks:** Optional “Click task row to scroll to / highlight lead in Contacts” if lead is in current list.

---

## Implementation order (recommended)

1. Backend: Lead model (`lastContactedAt`, `nextFollowUpAt`); claim 409 and no status change; permission checks (updateLead, convertLeadToOwner, updateTask).
2. Backend: `POST /leads/:id/calls` (logLeadCall), `GET /leads/:id/calls`, `GET /leads/calls`, `GET /owners/search`; register routes in correct order.
3. Backend: getLeads query params `mine`, `unassigned`, `excludeConverted`.
4. Frontend: API helpers (logLeadCall, getLeadCalls, getLeadCallHistory, searchOwners).
5. Frontend: Restructure dashboard to 4 tabs (Contacts, Claimed Leads, Call History, My Tasks); tables and filters; permission-based disable + tooltip; Last Contacted / Next Follow-up columns.
6. Frontend: Log call dialog with new_status and “follow-up task will be created” note; use logLeadCall.
7. Frontend: Convert dialog with searchable owners; handle 403/409 toasts.

This delivers the complete Lead Hunting module with permissions, claim semantics, single “log call” flow that updates lead and optionally creates a task, and a clear 4-tab UI. Listing follow-up can be reintroduced later as a second top-level section.