# HERD Leasing: Record360 ↔ HubSpot Integration - Claude Code Build Brief

## Project Summary

Build a bi-directional API middleware that connects Record360 (trailer inspection platform) with HubSpot CRM for HERD Leasing, a trailer leasing company. The middleware handles two flows:

1. **Record360 → HubSpot**: When a driver completes a trailer inspection in Record360, sync the inspection metadata (date, type, damage status, PDF report) to the corresponding Trailer record in HubSpot via webhooks.
2. **HubSpot → Record360**: When a HERD team member triggers an inspection request from HubSpot, create an inspection task in Record360 for the driver. Also support a "Resend Inspection Link" action that re-triggers the SMS to the driver.

The middleware sits between both platforms, hosted on a client-provided cloud environment. It handles authentication, field mapping, record matching, PDF retrieval, error handling, and logging.

---

## Architecture

```
┌─────────────┐    webhook (inspection.created)    ┌──────────────┐    HubSpot API     ┌─────────────┐
│  Record360   │ ─────────────────────────────────► │  Middleware   │ ─────────────────► │   HubSpot   │
│  (R360 API)  │ ◄───────────── API calls ───────── │  (Node/Py)   │ ◄── property ──── │   (CRM)     │
│              │   (create task, resend SMS)         │              │     update trigger │             │
└─────────────┘                                     └──────────────┘                    └─────────────┘
```

**Sync method**: Webhook-driven (R360 → HubSpot), API-triggered (HubSpot → R360)
**Hosting**: Client-provided cloud (AWS/GCP/Azure - TBD)
**Data volume**: Low (~15-20 active trailers initially)

---

## Record360 API Reference (v3)

**Base URL**: `https://api.record360.com/v3`
**Auth**: API Key (ID + Secret), created by a Manager-level R360 user
**Rate limits**: 429 responses; implement retry with backoff
**Docs**: https://docs.record360.com/reference/listinspections

### Inspection Object (GET /v3/inspections/{inspection_id})

```json
{
  "id": "string",                          // Unique DB identifier
  "type": "open | update | close",         // Inspection stage (NOT pickup/quarterly)
  "damage_present": true,                  // High-level damage flag
  "location": {
    "id": "string",
    "external_id": "string",
    "name": "string"
  },
  "unit": {
    "id": "string",
    "reference_number": "string"           // ← PRIMARY MATCHING KEY to HubSpot Trailer
  },
  "user": {
    "id": "string",
    "username": "string"                   // The driver/customer who inspected
  },
  "region": { "id": "string", "name": "string" },
  "department": { "id": "string", "name": "string" },
  "workflow": {
    "id": "string",
    "name": "string"                       // ← Maps to inspection type (Pickup, Quarterly, etc.)
  },
  "dashboard_url": "string (URL)",         // Persistent link to R360 dashboard
  "pdf_share_url": "string (URL)",         // Pre-signed PDF; EXPIRES after 48 hours
  "results": [],                           // Dynamic array: checklist, data_template, pdf_form, CDW
  "photos": [],                            // Array of { object: "photo", url, instruction, field, tags }
  "videos": [],                            // Array of { object: "video", url }
  "signatures": [],                        // Array of InspectionSignature or EsignSignature
  "created_at": "ISO 8601 UTC",           // ← Used as "Last Inspection Date"
  "updated_at": "ISO 8601 UTC"
}
```

**Critical**: The `type` field (open/update/close) is NOT the inspection category. Pickup vs. Quarterly vs. Damage vs. Turn-in comes from `workflow.name`.

**PDF retrieval**: `GET /v3/inspections/{id}` with `Accept: application/pdf` returns the PDF binary. R360 may return 202 while compiling - implement retry with backoff. The `pdf_share_url` expires after 48 hours, so always download and re-attach to HubSpot.

### Unit Object (GET /v3/units, POST /v3/units)

```json
{
  "id": "string",
  "object": "unit",
  "reference_number": "string",    // Unique per company - matches HubSpot Trailer Unit ID
  "make": "string",
  "model": "string",
  "year": 2024,                    // integer, 1800-9999
  "vin": "string",                 // 17 chars, no I/O/Q
  "serial_number": "string",
  "hours": 0,                      // int32
  "odometer": 0,                   // int64, statute miles
  "extended_data": {},             // Custom fields
  "created_at": "ISO 8601 UTC",
  "updated_at": "ISO 8601 UTC"
}
```

**Create unit** (POST /v3/units): only `reference_number` is required.

### Task Object (GET /v3/tasks, POST /v3/tasks) — BETA API

```json
{
  "id": "string",
  "object": "task",
  "type": "task | manual | inspection",    // "inspection" requires completing an inspection
  "status": "idle | started | completed | incomplete | complete",
  "name": "string (max 255)",             // Required on create
  "description": "string (max 500)",
  "priority": false,
  "due_by": "ISO 8601 UTC",              // Required on create
  "assignee": { "id": "string", "username": "string" },
  "unit": { "id": "string", "reference_number": "string" },
  "workflow": { "id": "string", "name": "string" },
  "department": { "id": "string", "name": "string" },
  "inspection": { "id": "string" },       // Draft inspection for uncompleted tasks
  "extended_data": {},
  "completed_at": "ISO 8601 or null",
  "created_at": "ISO 8601 UTC",
  "updated_at": "ISO 8601 UTC"
}
```

**Create task** (POST /v3/tasks) required fields: `name`, `reference_number`, `due_by`, and one of `assignee_username` / `location_id` / `user_group_id`. Set `requires_inspection: true` for inspection tasks. Set `workflow_id` to control which inspection workflow loads.

### User Object (GET /v3/users)

```json
{
  "id": "string or integer",
  "external_id": "string",        // ← Store HubSpot Contact ID here
  "object": "user",
  "type": "standard | non-email",
  "first_name": "string (max 255)",
  "last_name": "string (max 255)",
  "username": "string",           // Typically company email
  "location": { "id": "string", "external_id": "string", "name": "string" },
  "created_at": "ISO 8601 UTC",
  "updated_at": "ISO 8601 UTC"
}
```

### Webhooks

R360 supports webhook subscriptions for inspection and task events. Configuration is arranged through R360 support (not self-service). Key events:
- **inspection.created** — fires when a driver completes and uploads an inspection
- **task.completed** — fires when a task is marked complete (only completed status is pushed; other status changes require polling)

Webhook authentication: agreed header-based auth (details TBD with R360).
**Important**: Always re-fetch the full inspection from the API after receiving a webhook, before updating HubSpot. Do not rely on webhook payload alone.

### Other Endpoints

- `GET /v3/inspections` — List inspections (paginated, max 100/page, cursor-based)
- `GET /v3/inspections/{id}/share-url` — Get shareable inspection link
- `GET /v3/units/{id}`, `PUT /v3/units/{id}` — View/update unit
- `GET /v3/units?reference_number={ref}` — Look up unit by reference number
- `POST /v3/units/upsert/{reference_number}` — Create or update unit by reference number
- `GET /v3/tasks/{id}`, `PUT /v3/tasks/{id}`, `DELETE /v3/tasks/{id}`
- `GET /v3/users`, `PUT /v3/users/{id}` — List/update users
- `GET /v3/workflows` — List available workflows
- `GET /v3/locations` — List locations

---

## HubSpot Configuration

### Existing Objects
- **Contact** — standard object (name, email, phone)
- **Deal** — standard object (pipeline stages, contract info)
- **Trailer** — custom object (already exists in HERD portal; uses Unit ID as unique identifier)

### New Properties to Create on Trailer Custom Object

| Internal Name | Label | Type | Values / Notes |
|---|---|---|---|
| `record360_inspection_id` | Record360 Inspection ID | Single-line text | Dedup key |
| `last_inspection_date` | Last Inspection Date | Date picker | From R360 `created_at` (UTC → local TZ) |
| `last_inspection_type` | Last Inspection Type | Dropdown | Pickup; Quarterly; Damage; Turn-in |
| `r360_inspection_type` | R360 Inspection Type | Dropdown | open; update; close |
| `damage_reported` | Damage Reported | Dropdown / Checkbox | Yes; No |
| `next_inspection_due_date` | Next Inspection Due Date | Date picker | Calculated: last + interval |
| `annual_inspection_due_date` | Annual Inspection Due Date | Date picker | TBD - only if R360 workflow has this field |
| `r360_dashboard_link` | Record360 Dashboard Link | Single-line text | URL |
| `inspecting_user` | Inspecting User | Single-line text | Driver username |
| `r360_task_id` | R360 Task ID | Single-line text | For request tracking |
| `inspection_request_status` | Inspection Request Status | Dropdown | Idle; Started; Completed; Incomplete |
| `inspection_request_due_date` | Inspection Request Due Date | Date picker | |
| `inspection_request_completed` | Inspection Request Completed | Date picker | |
| `last_resend_status` | Last Resend Status | Dropdown | Success; Failed |
| `last_resend_date` | Last Resend Date | Date picker | |
| `last_resend_error` | Last Resend Error | Single-line text | Error message |

### Associations (Existing)
- Trailer ↔ Contact
- Trailer ↔ Deal
- Contact ↔ Deal

---

## Field Mapping: Record360 → HubSpot (Inspection Sync)

| R360 Field | R360 Type | → | HubSpot Property | Transformation |
|---|---|---|---|---|
| `inspection.id` | string | → | `record360_inspection_id` | Direct; dedup key |
| `inspection.created_at` | datetime UTC | → | `last_inspection_date` | UTC → agreed timezone |
| `inspection.workflow.name` | string | → | `last_inspection_type` | Map: workflow name → Pickup/Quarterly/Damage/Turn-in |
| `inspection.type` | enum | → | `r360_inspection_type` | Direct: open/update/close |
| `inspection.damage_present` | boolean | → | `damage_reported` | true→Yes, false→No |
| `inspection.unit.reference_number` | string | → | *(matching key to find Trailer)* | Exact match to Trailer `unit_id` |
| Calculated | — | → | `next_inspection_due_date` | `last_inspection_date` + X months (default 3, TBD) |
| `inspection.dashboard_url` | URL | → | `r360_dashboard_link` | Direct |
| `inspection.pdf_share_url` | URL (expires) | → | File attachment on Trailer | Download PDF via API, upload as HubSpot file, attach to Trailer |
| `inspection.user.username` | string | → | `inspecting_user` | Direct |

---

## Field Mapping: HubSpot → Record360 (Inspection Request)

| HubSpot Source | → | R360 Target | Notes |
|---|---|---|---|
| Contact `firstname` | → | Task assignee or one-time user name | |
| Contact `lastname` | → | Task assignee or one-time user name | |
| Contact `email` | → | User `username` | For one-time user creation |
| Contact `mobilephone` | → | SMS delivery target | R360 sends SMS, not HubSpot |
| Trailer `unit_id` | → | Task `reference_number` | One task per trailer |
| Config mapping | → | Task `workflow_id` | Maps inspection type to R360 workflow |
| Auto-generated | → | Task `name` | e.g. "Quarterly Inspection - TRAILER-001" |
| Trigger date + lead time | → | Task `due_by` | Rule TBD by client |
| Contact `hs_object_id` | → | User `external_id` | Links R360 user back to HS contact |
| Always true | → | Task `requires_inspection` | Forces inspection completion |

---

## Record Matching Rules

| Scenario | R360 Key | HubSpot Key | Match Type | On No Match |
|---|---|---|---|---|
| Inspection → Trailer | `unit.reference_number` | Trailer `unit_id` | Exact | Log for review; do not auto-create |
| Inspection dedup | `inspection.id` | Trailer `record360_inspection_id` | Exact | Process as new |
| R360 User → Contact | `user.external_id` | Contact `hs_object_id` | Exact | Log for manual linking |
| Trailer → R360 Unit | Trailer `unit_id` | `unit.reference_number` | Exact | Optionally create unit in R360 |

---

## Middleware Architecture

### Tech Stack (Recommended)
- **Runtime**: Node.js (Express/Fastify) or Python (FastAPI)
- **Queue**: For webhook processing reliability (Redis/SQS/Cloud Tasks)
- **Storage**: Logging database (PostgreSQL or similar)
- **Hosting**: Client-provided cloud (AWS Lambda + API Gateway, GCP Cloud Run, or similar)

### Core Modules

#### 1. Webhook Listener (`/webhooks/r360`)
- Receives R360 inspection.created and task.completed events
- Validates webhook authentication header
- Queues event for processing (idempotent by inspection ID)
- Returns 200 immediately

#### 2. Inspection Processor
- Re-fetches full inspection from R360 API: `GET /v3/inspections/{id}`
- Extracts: id, created_at, workflow.name, type, damage_present, unit.reference_number, dashboard_url, user.username
- Looks up HubSpot Trailer by unit.reference_number (search custom object)
- If no match: log error, skip
- If match: update Trailer properties via HubSpot API
- Download PDF: `GET /v3/inspections/{id}` with `Accept: application/pdf`
  - Handle 202 response with retry (R360 may still be compiling)
  - Upload to HubSpot Files API
  - Attach file to Trailer record via Engagements/Notes API
- Calculate next_inspection_due_date = last_inspection_date + interval
- Log sync outcome (success/failure, IDs, timestamps)

#### 3. Inspection Request Creator (`/api/request-inspection`)
- Triggered by HubSpot (workflow webhook, or property change listener)
- Receives: Contact ID, Deal ID, Trailer Unit IDs
- For each Trailer:
  - Look up or create R360 one-time user (contact details)
  - Create R360 task: `POST /v3/tasks` with reference_number, workflow_id, assignee, due_by, requires_inspection=true
  - Store R360 task ID on HubSpot Trailer record
- R360 handles SMS delivery to driver (not middleware)

#### 4. Resend Inspection Link (`/api/resend-link`)
- Triggered by HubSpot property update on Trailer
- Calls R360 API to re-trigger SMS (endpoint TBD - HARD BLOCKER awaiting R360 confirmation)
- Writes response to HubSpot: last_resend_status, last_resend_date, last_resend_error

#### 5. Reconciliation Job (Scheduled)
- Runs periodically (e.g. every 6 hours)
- Lists recent R360 inspections via `GET /v3/inspections?created_after={last_run}`
- Catches any missed webhooks
- Verifies HubSpot records match R360 state

#### 6. Error Handling & Logging
- Retry with exponential backoff for API failures (both R360 and HubSpot)
- Dead letter queue for permanently failed events
- Structured logging: event_id, inspection_id, unit_reference, action, outcome, error, timestamp
- Basic alerting on repeated failures

### Loop Prevention
- Tag HubSpot updates made by the integration (e.g. via a hidden property or API user identification)
- Do not trigger outbound sync when the update source is the integration itself

---

## Business Process Flow

### Flow A: Driver Completes Inspection (R360 → HubSpot)

```
1. HERD creates inspection task in R360 (or via middleware)
2. R360 sends SMS to driver with inspection link
3. Driver opens link, completes inspection in R360 app
4. R360 fires inspection.created webhook → Middleware
5. Middleware re-fetches inspection from R360 API
6. Middleware matches unit.reference_number → HubSpot Trailer
7. Middleware updates Trailer: last_inspection_date, type, damage, dashboard_url, inspecting_user
8. Middleware downloads PDF, uploads to HubSpot, attaches to Trailer
9. Middleware calculates and sets next_inspection_due_date
10. HubSpot reminder workflow uses next_inspection_due_date to send reminders
```

### Flow B: HERD Requests Inspection (HubSpot → R360)

```
1. HERD user moves deal to inspection stage (or triggers action on Trailer/Contact)
2. HubSpot workflow fires webhook → Middleware
3. Middleware gets Contact details + associated Trailer Unit IDs from HubSpot
4. For each Trailer:
   a. Middleware creates/finds R360 one-time user (contact mobile + email)
   b. Middleware creates R360 task (reference_number = Trailer unit_id, requires_inspection = true)
5. R360 sends SMS with inspection link to driver
6. Middleware stores R360 task ID on HubSpot Trailer
```

### Flow C: Resend Inspection Link (HubSpot → R360)

```
1. HERD user updates a trigger property on HubSpot Trailer (e.g. "Resend Link" = Yes)
2. HubSpot workflow fires webhook → Middleware
3. Middleware calls R360 resend API (TBD - awaiting R360 confirmation)
4. Middleware writes result to Trailer: last_resend_status, last_resend_date, last_resend_error
5. Middleware resets trigger property
```

---

## Hard Blockers (Must Resolve Before Building)

1. **R360 inspection request creation**: No public API endpoint documented for creating a customer-facing inspection request from an external system. The Task API (beta) with `requires_inspection: true` is the likely method, but must be validated.
2. **R360 SMS resend**: No public endpoint for re-triggering an existing inspection link SMS. Legacy one-time user API may support this. R360 must confirm in writing.
3. **SMS delivery**: Must confirm SMS for one-time users is enabled on HERD's R360 plan (paid feature).
4. **Cloud hosting**: HERD must provision the middleware hosting environment before development starts.

---

## Open Items for Discovery (Week 1)

- [ ] Get R360 API key (Manager-level) from HERD
- [ ] Get HubSpot private app credentials from HERD
- [ ] Arrange R360 webhook configuration with R360 support
- [ ] Confirm all R360 workflow names for HERD (Pickup, Quarterly, Damage, Turn-in)
- [ ] Confirm R360 webhook payload structure
- [ ] Define Next Inspection Due Date interval (3 months? varies by type?)
- [ ] Define HubSpot trigger for inspection requests (which deal stage or action?)
- [ ] Confirm timezone for date conversion
- [ ] Validate HubSpot Trailer Unit IDs match R360 unit reference_numbers exactly
- [ ] Confirm R360 Tasks API stability (beta)
- [ ] Confirm one-time user transaction limit (max 5) and multi-trailer handling
- [ ] Confirm whether Annual Inspection Month field will be added to R360 workflow

---

## Build Phases

| Week | Phase | Deliverable |
|---|---|---|
| 1 | Discovery & Architecture | R360 API validation, webhook setup, field mapping confirmation, architecture doc |
| 2 | Integration Design | Data flow diagrams, matching logic, error handling approach, Miro board |
| 3 | Dev: HubSpot → R360 | Inspection request creation, task creation, resend logic, trigger setup |
| 4 | Dev: R360 → HubSpot | Webhook listener, inspection processing, Trailer updates, PDF attachment |
| 5 | Error Handling & Logging | Retries, dead letter, reconciliation job, monitoring |
| 6-7 | Testing (QA + UAT) | End-to-end validation, 14-day UAT window |
| 8 | Deployment & Handoff | Production deploy, documentation, training |

---

## Out of Scope

- Inspection photos and videos (available via R360 dashboard link and PDF)
- R360 checklist-level and line-item damage details
- Lynx Fleet GPS/telematics
- Historical data migration
- HubSpot SMS or any non-R360 SMS delivery
- Calendar sync
- Continuous monitoring/maintenance post-handoff
- Custom UI beyond the Resend Inspection Link trigger
