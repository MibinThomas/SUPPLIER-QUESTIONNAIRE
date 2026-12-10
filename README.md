# Supplier Onboarding – VAT Compliance Questionnaires

Next.js (App Router, TypeScript) app for suppliers to complete the **Supplier VAT Compliance Questionnaire (FTA Decision No. 13 of 2026)** online, for two companies:

| Form | URL |
|---|---|
| Ayn Musk for Furniture Co LLC | `/ayn-musk` |
| Evergreen Living Furniture | `/evergreen` |

Each submission is saved to **SharePoint** through **Microsoft Graph**:

```
Finance (library)/SUPPLIERS/
├── AYN MUSK/
│   ├── Ayn Musk - Supplier Register.xlsx        ← one row per submission + one row per document
│   └── Al Noor Timber Trading LLC/              ← supplier folder (reused if it already exists)
│       └── 2026-12-10 1432 AYN-20261210-K7P2QX/ ← one folder per submission
│           ├── Questionnaire - AYN-20261210-K7P2QX.pdf   (completed copy, signed)
│           ├── submission.json                           (all answers, machine-readable)
│           ├── Signature.png
│           ├── E1 - trade licence.pdf
│           ├── E5 - passport.jpg
│           └── …
└── EVERGREEN/
    └── …
```

Folders, workbooks and tables are created automatically on first use.

---

## How a submission works

1. The supplier fills in the 5-step form: Supplier → Supply → Risk & verification → Documents → Review & sign. Answers are kept as a draft in the browser.
2. **`POST /api/submit/start`**
   - Validates everything on the server, including conditional documents.
   - Finds or creates the supplier folder (named from A1 *Full legal name*; matching is case-insensitive) and a submission folder.
   - Opens a Graph upload session for each file.
3. **`POST /api/submit/upload`**
   - The browser sends each file in 3.75 MB chunks, which the server forwards to SharePoint.
   - This stays under Vercel's 4.5 MB request limit, so large scans work. Each file can be up to `MAX_FILE_MB`.
4. **`POST /api/submit/complete`**
   - Lists the files that actually reached SharePoint and checks that the required ones are present.
   - Generates the questionnaire PDF and saves it with the signature and `submission.json`.
   - Appends rows to the Excel register.
   - Calling it again for the same submission does nothing new, so retries are safe.

State between the steps is carried in HMAC-signed tokens. SharePoint IDs and upload URLs therefore can't be altered by the client.

### Conditional logic (from the questionnaire)

| Answer | Effect |
|---|---|
| A7 VAT registered = Yes | A8 TRN required (15 digits); **E2** VAT certificate required |
| A2 = Company | **E3** incorporation / signatory documents required |
| A2 = Individual | **E4** Emirates ID / passport required |
| B1 nature = Goods (or both) | B5, B6, B7 required |
| B1 nature = Services (or both) | B8 required |
| B3 = Intermediary | B4 required; **E8** origin/ownership evidence required (goods) |
| B11 = Other | Specify method |
| B13 = No | B14 reason required |
| C1 > 2 | C2 set to Yes automatically |
| C2 or C3 = Yes | C4 explanation required |
| D1 = Attached | **E9** bank letter required |
| Always | **E1, E5, E6, E7** required; signature and declaration required |

> Addition to the PDF: the "Nature of supply (goods / services / both)" selector under B1. It decides whether the goods questions (B5–B7) or the services question (B8) apply, so suppliers don't have to enter "N/A".

### Excel register

Each company's workbook has two tables:

- **Suppliers → `SupplierSubmissions`** (one row per submission):
  - every answer, plus file counts for each document type
  - missing required documents
  - value tier (small-value exception candidate / standard / enhanced > AED 375,000)
  - risk flags (C2 or C3 = Yes, payee differs from the supplier, intermediary, payment not by bank transfer, …)
  - links to the folder and the PDF
  - blank internal columns for page 4 of the questionnaire: *Verification status, Verified by, Verification date, Approved by, Next re-verification due, Internal notes*
- **Documents → `SupplierDocuments`**: one row per uploaded file, with a link.

Page 4 of the PDF ("Internal use only") is **not** shown to suppliers.

---

## Setup

### 1. Register an app in Microsoft Entra ID

1. Go to the Entra admin centre → **App registrations** → **New registration**, and name it e.g. *Supplier Onboarding*. It's single-tenant and needs no redirect URI.
2. Go to **Certificates & secrets** → **New client secret**. Copy the value.
3. Go to **API permissions** → **Add** → **Microsoft Graph** → **Application permissions**. Choose either:
   - **`Sites.Selected`** (recommended: access to one site only), then grant the app write access to the site (step 2 below), **or**
   - **`Sites.ReadWrite.All`** (simpler, but covers every site in the tenant).
4. Click **Grant admin consent**.

### 2. (If using Sites.Selected) grant the app access to the site

A SharePoint/Global admin runs this once, e.g. in Graph Explorer with `Sites.FullControl.All`:

```http
GET https://graph.microsoft.com/v1.0/sites/{tenant}.sharepoint.com:/sites/{SiteName}
→ copy "id"

POST https://graph.microsoft.com/v1.0/sites/{site-id}/permissions
{
  "roles": ["write"],
  "grantedToIdentities": [{ "application": { "id": "<AZURE_CLIENT_ID>", "displayName": "Supplier Onboarding" } }]
}
```

If Excel register updates fail with 403 under `Sites.Selected`, either grant `"fullcontrol"` instead of `"write"`, or switch to `Sites.ReadWrite.All`.

### 3. Environment variables

Copy `.env.example` to `.env.local` for local development, and set the same values in **Vercel → Project → Settings → Environment Variables**.

| Variable | Required | Description |
|---|---|---|
| `AZURE_TENANT_ID` | ✓ | Directory (tenant) ID |
| `AZURE_CLIENT_ID` | ✓ | Application (client) ID |
| `AZURE_CLIENT_SECRET` | ✓ | Client secret value |
| `SHAREPOINT_HOSTNAME` | ✓ * | `bosquae.sharepoint.com` |
| `SHAREPOINT_SITE_PATH` | | Leave empty for the root site (current setup); `/sites/X` for a sub-site |
| `SHAREPOINT_SITE_ID` | ✓ * | Alternative to hostname + path |
| `SHAREPOINT_DRIVE_NAME` | | Document library name: `Finance` (default `Documents`) |
| `SHAREPOINT_DRIVE_ID` | | Use a specific drive ID instead |
| `SHAREPOINT_ROOT_FOLDER` | | Top folder: `SUPPLIERS` (default `Supplier Onboarding`) |
| `UPLOAD_SIGNING_SECRET` | ✓ | ≥ 24 random characters (`openssl rand -hex 32`) |
| `MAX_FILE_MB` | | Max size per file (default 50) |
| `ADMIN_API_KEY` | | Enables `POST /api/admin/setup` |

\* Provide the hostname (plus site path for a sub-site), or the site ID.

### 4. Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

### 5. Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel. The framework (Next.js) is detected automatically.
2. Add the environment variables, then deploy.
3. Check the configuration: `GET https://<app>/api/health` → `{"ok":true}`.
4. Optional: create the folders and registers up front, which also tests Graph access end to end:

   ```bash
   curl -X POST https://<app>/api/admin/setup -H "Authorization: Bearer <ADMIN_API_KEY>"
   ```
5. Share the form links with suppliers. You can prefill the PO reference and supplier name:
   `https://<app>/evergreen?ref=PO-12345&supplier=Al%20Noor%20Timber%20Trading`

The API routes use the Node.js runtime with `maxDuration = 60`, which works on Hobby and Pro plans.

---

## Project structure

```
src/
├── app/
│   ├── page.tsx                      landing page (choose company)
│   ├── [formId]/page.tsx             branded form page (/ayn-musk, /evergreen)
│   └── api/
│       ├── submit/start/route.ts     validate, create folders, open upload sessions
│       ├── submit/upload/route.ts    chunk proxy to SharePoint
│       ├── submit/complete/route.ts  verify files, PDF, JSON, Excel
│       ├── health/route.ts           config check
│       └── admin/setup/route.ts      optional provisioning
├── components/                       SupplierForm, Controls, FileSlot, SignaturePad
└── lib/
    ├── forms.ts                      the two companies: names, colours, SharePoint folders
    ├── questionnaire.ts              questions, validation, conditional rules (shared client/server)
    ├── register.ts                   Excel column layout
    ├── pdf.ts                        completed-questionnaire PDF (pdf-lib)
    ├── graph/client.ts               app-only token, Graph fetch with throttling retry
    ├── graph/drive.ts                folders, upload sessions, files
    ├── graph/excel.ts                workbook/table creation, row append
    ├── tokens.ts                     HMAC-signed tokens
    └── names.ts                      SharePoint-safe folder/file names
```

To add a third company, add an entry to `FORMS` in `src/lib/forms.ts`. To change a question, edit `FIELDS` in `src/lib/questionnaire.ts`. The form, PDF and Excel register all follow from there.

## Security notes

- Graph credentials stay on the server only. The browser never receives a Graph token.
- Every input is normalised and validated again on the server. File type, size and count limits are enforced on both sides.
- Excel cells that start with `= + - @` are escaped (protection against formula injection).
- A honeypot field catches simple bots. For public links, also consider enabling **Vercel Firewall rate limiting** on `/api/submit/*`.
- `/api/health` reports only the names of missing variables, never their values.

## Known limitations

- The generated PDF uses standard PDF fonts. Non-Latin characters (e.g. Arabic) appear as `?` in the PDF only; the exact text is kept in `submission.json` and Excel.
- Supplier folders are matched by the A1 legal name, ignoring case. "ABC Trading LLC" and "ABC Trading L.L.C." therefore become two different folders.
- If the Excel update fails after the documents are saved (e.g. someone has the workbook locked for a long time), the supplier still sees success. The error is logged, and `submission.json` records `"excelRegisterUpdated": false`.
