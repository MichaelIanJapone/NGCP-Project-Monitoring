# NGCP Project Monitoring

The project contains separate backend and frontend packages.

- [Backend setup, migrations, and Access import](backend/README.md)
- [API contract](backend/docs/openapi.json)
- [Access relationship report](backend/docs/access-relationships.md)

## Run locally

Start the migrated backend on port 3000 from `backend/`. Use the backend instructions to create an account or seed fictional demonstration accounts with a password you choose. Open a second terminal and run these commands from the project root.

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite forwards `/api` to the Express server. Set `NGCP_API_TARGET` to change the development upstream. Keep the backend `APP_ORIGIN` aligned with the frontend origin. For deployment, serve the frontend build and route `/api` to Express on the same origin. Serve the frontend index for client-side routes.

From `frontend/`, run `npm run build` and `npm test`. From `backend/`, run `npm run build` and `npm test`. All signed-in roles see the same organization-wide data on Overview, Power Plants, and Activities. Engineer Workload and edit permissions are scoped by role and assignment. The timeline automatically spans the available milestone dates. Selecting a KPI filters plants using the backend's plant-level classification across components.


For browser tests, start the frontend and a backend seeded with the fictional demo records. Set the same `DEMO_PASSWORD` in the test terminal and run `npm run test:e2e` from `frontend/`. Use `$env:BROWSER_CHANNEL = 'msedge'` to use installed Microsoft Edge, or install Chromium with `npx playwright install chromium`.

If Windows PowerShell blocks npm.ps1, use npm.cmd or npx.cmd in that shell. Stop the backend before running npm ci on Windows so it releases native dependencies.

## Power Plants

The Power Plants directory uses the database configured in backend/.env. Engineers and Managers can add plants manually or import the first worksheet of an Excel .xlsx file. Records added by an Engineer are assigned to that Engineer automatically. Each plant profile lists the OTCA, Memo, and TDP records visible to the signed-in user.

Use these column names in row 1 of the workbook.

| Column | Format |
| --- | --- |
| Plant Name | Required |
| Developer | Optional text |
| DOE Target COD | Optional Excel date or YYYY-MM-DD |
| Status | Optional text |
| Capacity (MWac) | Optional non-negative whole number |

An import accepts up to 100 plants and a 2 MB workbook. Review the preview before importing. The API rejects a batch with duplicate plant and developer pairs within the upload or the shared directory.

## Activities

The shared Activities queue has OTCA / PASS, COTA, SIS / FS, and Memo tabs. Status counts use the corresponding Access fields. Signed-in users can add and edit assignment records. OTCA / PASS and COTA use the same record. Use Memo letters to prepare and approve a letter before opening a Memo. TDP Projects has its own page. TDP components belong to a mother project and can be linked through a SIS grid connection requirement. Substation View lists the Access substations and their linked OTCA applications.

PASS uses the recorded Active PASS Deadline. COTA uses 21 days from COTA Start Date, SIS uses 50 days from Actual Start Date of SIS Engineer, and Memo uses 21 days from Date Started by Engineer. TDP uses recorded ETC dates. Day counts use Manila calendar days. Stop and resume dates are shown without subtracting paused days.

## Engineer Workload

Managers can open registered engineers' workloads and imported Access personnel activity assignments. Senior Heads can open workloads for their current team. Engineers see their own active plant assignments grouped into project cards. Cards show the engineer's linked OTCA, SIS/FS, and Memo records and reuse the activity clocks.

Engineers can edit the data fields of their assigned plants and update their activities' permitted milestone dates. Record identifiers, ownership assignments, and review decisions follow the existing permissions. Plant changes are audited. The editor refreshes affected views on save, and open views refresh their data every 30 seconds while visible. Link imported personnel records to the correct engineer accounts to make their legacy activities visible in team and personal workloads. Add plant assignments to group the work under project cards and enable plant editing. Managers can already see imported activity assignments without these links.
