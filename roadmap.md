# LNPATS ERP Roadmap

## Current request — Automatic Total Element
- [x] Calculate each platoon Total Element as Male + Female in entry, saved view and submission rules; 25 tests and a signed-in simulated report passed, with no real report changed. Independent review returned no findings.

## Current request — Night OD platoon additions
- [x] Add Total Element and Dismissed to entry and saved reports, preserving existing reports and access rules.
- [x] 21 Night OD tests passed; entry, combined totals and saved report checked with a simulated submission; live function retains both counts. No real report changed.

## Current request — HR Night OD schedule shortcuts
- [x] Add HR-only schedule creation and review shortcuts to the main dashboard and Human Resources page, opening the existing roster directly.
- [x] Checked HR Officer, HR Administrator and System Administrator shortcuts, HR header/overview links and Officer-only absence with browser-only role/practice-roster simulation. All 19 Night OD tests passed; no live schedule or report was changed.

## Current request — Night OD report
- [x] HR-made Night OD roster; platoon head count report (male, female, sick call, on pass, sick call response, incidents and incident response) sent to A-6; only the writer and A-6 read it.
- [x] Night OD Report button on every dashboard: green on the duty date, orange 7–1 days before, white otherwise.
- [x] 19 Night OD tests passed; button colours, report form and Officer-only view checked signed in with practice duties and a simulated submission, so no live roster or report was created.

## Current request — pickup code and receiver sign-off
- [x] Send a one-time pickup code to the requester when items are ready; only the requester can read it.
- [x] Logistics handover pop-up with receiver name, rank, position, contact, code and confirmation; correct code deducts stock once, five wrong codes lock until a new code is sent.
- [x] Nine supply tests passed; pop-up checked signed in as a simulated Logistics view with the handover simulated, so no live stock changed. The officer's own code display was not seen in the preview (the signed-in account has no request waiting for pickup).

## Current request — Logistics dashboard stock shortcuts
- [x] Add receipt and stock-level shortcuts with a Logistics quick-actions card, keeping stock posting safeguards unchanged.
- [x] Verified receipt entry, inventory balances and stock overview in the signed-in preview using browser-only role simulation; Commandant view-only shortcuts and absence for Officer checked. No live stock changed; code checks passed.

## Current request — receipt-only manual stock changes
- [x] Keep Logistics receipts available; block manual issues and downward reconciliations in the database.
- [x] Update inventory, receipts, movement and issue screens; preserve approved collection and total-preserving transfers.
- [x] All 31 stock/supply/procurement tests passed; live database safeguards confirmed, four signed-in screens checked without changing live stock, and code checks passed.

## Current request — compilation document format
- [x] Match the uploaded five-section narrative in preview, PDF and Word; preserve source snapshots and approvals.
- [x] Nine format/workflow tests passed; signed-in preview and PDF/Word downloads verified without submitting; PDF pages visually checked and author-block splitting corrected; code checks passed.

## Current request — clickable notifications
- [x] Make center rows open known related work areas, with details for unmapped or inaccessible alerts.
- [x] Verify destination/access tests (39 passed), five signed-in browser checks using browser-only practice notifications, and code checks.
- [x] Link notification entries to Notification Center and permit personal roles to open it.
- [x] Verify access tests (27 passed), signed-in notification clicks with browser-only practice data, and code checks.

## Current request — ICT ticket tracking for requesters
- [x] Ticket statuses, timeline, comments, files, ratings and access rules in the database.
- [x] My ICT Tickets page, ticket details with progress tracker, confirm/reopen, rating, dashboard summary.
- [x] ICT update area, management reports, in-app and email notices.
- [ ] Try the screens signed in (needs a staff sign-in; not possible for the assistant).

## Current request — complete ERP testing guide
- [x] Map every section, role, request, report and approval flow.
- [x] Create a branded step-by-step guide with flowcharts and test sign-off sheets.
- [x] Render and visually inspect every page; correct any layout problems.
- [x] Deliver the finished PDF for staff practice and UAT.

## Phase 1 (now)
- [x] Add Instructor role, restricted personal workspace, assigned-course teaching tools and HR-supervisor reporting chain; permission tests and signed-in lesson creation verified.
- [ ] Verify the Instructor-only workspace with a real assigned Instructor account — HR must approve an Instructor appointment and training administration must link the instructor profile and assign courses; no existing account currently holds Instructor.
- [x] Restrict Officer-only accounts to seven personal areas, enforce owner-only records and private files, and add My Activities. Real Officer session verified personal profile and blocked HR; 45 access/workflow tests passed. Existing mailbox not connected, so real mail remains unverified.
- [x] Restore dashboard rank counts and prevent clipped leave-type labels; verified signed-in desktop and 695px layouts with real records.
- [x] Fix login session request loop and verify signed-in access.
- [x] Logo, theme (LNP navy/gold), favicon
- [x] Sign-in, roles table, offices & sections
- [x] Dashboard with live stats + recent activity
- [x] Officer management (profiles, ID card)
- [x] Leave requests + 5-step approval chain
- [x] Supply requests + approval/collection workflow, inventory
- [x] Audit log

## Later phases
- [ ] Built-in private per-officer official inbox with reading and replies — awaiting mail-host details and an authorized connection to the existing cPanel mailboxes.
- [ ] Connect ICT Helpdesk to real network monitoring and service-account actions — LNPATS uses TP-Link equipment, a "Mikcrotech" router (exact brand/model unconfirmed), Starlink, HP computers, Hikvision cameras/NVR and Canon printers. Waiting for exact device models, authorized management access and confirmation of an always-on on-site monitoring computer. Staff use personal email; an organizational account service must first be selected/provisioned and authorized. Verify real outcomes before marking resolved.
- [ ] Certified signing for command reports and supply approvals — waiting for the organization's signing provider/certificate authority and required certification standard; approvals must bind verified signatures to the exact record revision.
- [x] Command chain: reporting assignments/account linking, daily activity reports and source-report compilation, PDF/Word/print summaries, weekday 3–6 PM Liberia-time in-app alerts, five-step staff supply approvals/corrections, signed pickup with atomic stock deduction, draft shortage procurement links and inventory mapping, restricted command inventory and decision evidence. Signed-in report approval → compilation → Word download and supply shortage → stock mapping → signed collection verified; 150 tests pass; temporary records removed and stock restored.
- [ ] Command-chain setup — HR must add/link actual personnel accounts and assign supervisors, section heads and command appointments; existing sections still need their departments assigned.
- [ ] Command-chain external email/SMS delivery and cryptographic signatures — SMS provider and signing identity are unavailable; email alert triggers remain unconnected. In-app timed alerts are active; never imply external delivery or certified signatures.
- [ ] Expand inventory: required categories, generated item codes, unit costs, dashboard/search, warehouse CRUD, audited adjustments/transfers, PDF/Excel exports, and signed-in verification.
- [x] Protected logistics management screens for items, movements, equipment requests, receipts, issues, suppliers, assets, and vehicle bookings; supplier/asset/booking writes remain system-admin-only.
- [x] Inventory-staff AI discrepancy analysis grounded in audited movements and reconciliations; signed-in gateway analysis and supplier create/update/delete verified.
- [x] Automatically post receipts, issues, and reconciliations to stock with audit history, staff controls, immutable entries, and signed-in verification.
- [x] Add the listed logistics records with protected access, auditing, and compatibility with existing stock and equipment workflows; operational screens and automated logistics posting are not part of this schema stage.
- [x] Phase 2: connected leave HR processing, registry chain, document approvals/revisions/rollback, global search, private uploads, in-app notifications, audit activity, PDF/Excel/print reports and role-aware summaries.
- [x] Managed email infrastructure for notify.lnpats.net; protected preview verified.
- [ ] Phase 2 email notices — templates and workflow send triggers pending; sender domain is verified.
- [ ] Cryptographic document signatures — currently recorded signer names only; requires the organization's signing identity/certificate provider.
- [x] Extend ERP schema from supplied SQL without replacing existing workflows; match the supplied offices and sections.
- [x] Training module: cadet registration, programs & courses, instructors, attendance registers with absence flags, assessments & results, graduation decisions with certificates and QR verification, dashboards and PDF/Excel reports.
- [x] Finance module: budgets, monitoring alerts, expenses with documents, revenue receipts, cash advances, procurement funding, approval timelines, reports and audit trail.
- [x] Procurement screens: vendors, requisitions, RFQs/comparison, orders, goods receipts, contracts, ratings, dashboard/reports; signed-in request → quotation → approved/sent order → approved receipt → completion/rating and contract renewal verified; PDF/Excel downloaded; temporary operational records removed, audit retained.
- [x] Purchase-order email action connected to verified notify.lnpats.net; delivery not exercised because no recipient was authorized for a test email.
- [ ] Conditional Director procurement approval — waits for the Director role and approval trigger from the organization.
- [x] HR screens: canonical employee registry/files, recruitment, manual/self/QR attendance, two-stage HR leave and recall, appraisals, promotion/transfer decisions, training, discipline, payroll summaries and PDF/Excel/print reports. Signed-in employee/vacancy/attendance/promotion/leave/recall/payroll/appraisal/export verified; temporary records removed and audit retained; 119 tests passed.
- [ ] HR recall entitlement restoration — organizational policy needed; recall currently records the event without crediting unused leave days.
- [ ] External payroll provider linkage — provider and payroll calculation rules needed; current HR payroll is a manually entered salary summary, not payment execution.
- [x] ICT Helpdesk: protected tickets, supervisor-approved service requests, incidents, canonical ICT assets/history, manual network/account registries, maintenance, knowledge base and reports. Signed-in ticket resolution/closure, incident closure, check-in, asset assignment, knowledge publication and Excel download verified; temporary records removed and audit retained; permission tests pass.
- [ ] ICT live monitoring and external account execution — network monitoring and email/directory account providers must be supplied; current checks, uptime and account reset/unlock actions do not execute against external systems.
- [x] Facility Management work orders (report → Facility Manager assigns technician → completed → requester confirms) and ISS suite (visitors, vehicle gate log, duty roster, Occurrence Book).
- [ ] Assign Facility Manager and ISS Officer roles to real staff in Users & Roles.
- [ ] Transport (outside Phase 2 scope)
