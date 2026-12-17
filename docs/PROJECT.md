# Project context

## Goal
A technical-support documentation and ticketing tool for the support center: a "giant post-it" where everything gathered on a call is recorded, tracked, followed up and found again a month later. Notes are purely technical (what was run, checked, seen, how it was fixed). Customer account, credit and package data stay in the live system; caller and customer identifiers are recorded only to link the work to a customer.

## Terms
| Term | Meaning |
| --- | --- |
| פונה | The person at the customer's company who called |
| איש קשר | A person authorized to approve or perform actions; recorded separately from the caller |
| INFODUMP | Free text pasted from the call; the parser fills empty fields from it (HD, BAN, NV, router, phone, line code, IP, MAC) |
| Team | Telewan, Synergy, TOP, VIP (the support teams; set per user, default on new tickets) |

## Constraints (work PC)
- No server; only SharePoint / OneDrive and network shares.
- PowerShell blocked by group policy; no extra DLLs; `csc.exe` (.NET Framework 4) available.
- Unsigned single exes run from the team share (other team tools do).
- Text files transfer more easily than binaries (see INSTALL.md, text-only transfer).
- No company data leaves the company: this repo holds code and docs only.

## Current scope
Each rep documents locally into their own data folder. No sync between reps yet.
Modules: incidents + board, knowledge base, CMDB (customers, lines, devices), dashboard, settings.

## Next
1. Trim the ticket form to what the team actually uses (card order already: פרטי הקריאה → INFODUMP → the rest).
2. Shared data for the team: one JSON/JSONL per module on the team share (the model other team tools use), with per-rep identity.
3. Longer term: move the system into the company's Microsoft 365 tenant (SharePoint Lists / Power Apps, team separation by private Teams channels).
