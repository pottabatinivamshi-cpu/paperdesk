# PaperDesk

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/paperdesk-hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/paperdesk-hero-light.svg">
  <img alt="PaperDesk — Write freely. Publish precisely. A conceptual single-column editor and two-column IEEE layout showing the same fictional paper." src="docs/assets/paperdesk-hero-light.svg" width="100%">
</picture>

<p><strong>A collaborative research-writing workspace that turns structured manuscripts into IEEE conference LaTeX and PDF.</strong></p>

<p>
  <a href="https://github.com/pottabatinivamshi-cpu/paperdesk/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/pottabatinivamshi-cpu/paperdesk/main?style=flat-square&amp;color=2f5bd3"></a>
  <a href="https://github.com/pottabatinivamshi-cpu/paperdesk/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/pottabatinivamshi-cpu/paperdesk?style=flat-square&amp;color=2f5bd3"></a>
</p>

<p>
  <a href="#purpose"><strong>Purpose</strong></a> &nbsp;·&nbsp;
  <a href="#example"><strong>Example</strong></a> &nbsp;·&nbsp;
  <a href="#architecture"><strong>Architecture</strong></a> &nbsp;·&nbsp;
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp;·&nbsp;
  <a href="#roadmap"><strong>Roadmap</strong></a>
</p>

</div>

## Purpose

Research papers require more than writing: authors must maintain citations, equations, figures, tables, headings, conference formatting and revisions. Switching between a word processor and LaTeX can turn formatting into a separate project.

> [!IMPORTANT]
> **The problem:** Teams spend time formatting and reconciling document versions instead of developing their research.
>
> **The solution:** PaperDesk keeps one structured manuscript, lets authors edit it in either a comfortable single-column view or an IEEE-style two-column view, and generates a portable IEEEtran LaTeX project or compiled PDF when ready.

## Example

Imagine two students preparing a research paper on urban mobility. They create an IEEE skeleton, draft the abstract and introduction, add a figure and a numbered equation, and insert citations. Both can edit the same paper in a shared WebSocket room.

Before submission, they open the IEEE view, use **Check paper** to identify missing or inconsistent details, and export the project as a ZIP for Overleaf or a server-compiled PDF.

The hero above is a conceptual illustration using fictional content, not a screenshot from a live session.

| Writing | Review | Publishing |
| :--- | :--- | :--- |
| Draft in one column | Toggle to two-column IEEE view | Export an IEEEtran project |
| Co-edit with teammates | Check citations, structure and page limit | Compile a PDF or open ZIP in Overleaf |

## Features

| Area | What PaperDesk does |
| :--- | :--- |
| **Document workspace** | Create from a blank paper or IEEE skeleton; search, star, rename, duplicate and delete documents. |
| **Dual-layout editor** | Edit the same manuscript in a single-column writing view or an IEEE-style two-column preview. |
| **Research blocks** | Sections, subsections, paragraphs, lists, auto-numbered equations, figures and tables, including full-width figures/tables. |
| **Front matter** | Manage title, ordered authors, abstract, index terms, acknowledgments and references. |
| **Citation intelligence** | Insert numbered citations, keep them aligned when references move, flag broken citations and sort references by first citation. |
| **Pre-submission checker** | Inspect errors, warnings and tidy-up suggestions; navigate to issues and apply supported fixes. |
| **Live collaboration** | WebSocket document rooms, co-author presence and active-block indicators, text patches and reconnect handling. |
| **Revision history** | Autosave, undo/redo, named versions and restore; recent history snapshots are retained. |
| **Export options** | IEEEtran source, Overleaf-ready ZIP, compiled PDF with TeX installed, and browser print for drafts. |
| **Workspace access** | Optional shared team password and light/dark editor themes. |

## Tech stack

<img src="docs/assets/paperdesk-stack.svg" alt="React and Vite editor, Node and Express API, WebSocket live editing, MongoDB and GridFS storage, KaTeX equation preview, and IEEEtran LaTeX output" width="100%">

| Layer | Technologies |
| :--- | :--- |
| Frontend | React 18, Vite 5, React Router, Lucide icons, CSS |
| Backend | Node.js, Express 4, Multer, Archiver |
| Collaboration | WebSocket (`ws`), diff-match-patch, shared synchronization module |
| Storage | JSON + local uploads or MongoDB + GridFS |
| Research typesetting | KaTeX, IEEEtran, pdfLaTeX / XeLaTeX |
| Deployment | Docker, Render blueprint |

## Architecture

```mermaid
flowchart TB
    A["React editor · Author A"] <-->|"WebSocket"| L["Live document room"]
    B["React editor · Author B"] <-->|"WebSocket"| L
    A -->|"REST: documents, uploads, export"| API["Express API · optional team password"]
    B -->|"REST"| API
    L -->|"Debounced saves and version snapshots"| S{"Storage configuration"}
    API --> S
    S -->|"Local"| J[("JSON documents + disk images")]
    S -->|"MongoDB"| M[("Documents + GridFS images")]
    API -->|"Current manuscript"| T["IEEEtran source generator"]
    T --> Z["ZIP + main.tex + figures"]
    T --> P["Optional TeX engine → PDF"]
```

- Both views use the same structured paper (blocks, references, authors and front matter).
- The live room keeps the authoritative in-memory paper and broadcasts versioned changes. Text uses patches; certain non-text conflicts use last-write-wins behavior. HTTP revision checks protect the ordinary save fallback.
- The storage configuration selects local JSON and disk images or MongoDB documents and GridFS files.
- The export pipeline translates the manuscript into IEEEtran LaTeX and bundles stored assets. Devanagari text triggers XeLaTeX and the bundled font.

<details>
<summary><strong>View project structure</strong></summary>

```text
paperdesk/
├── client/
│   ├── src/pages/          Document workspace and editor
│   ├── src/components/     Blocks, IEEE pages, checking and dialogs
│   ├── src/lib/            Citation, paper and live-editing helpers
│   └── src/styles/         Theme and paper layouts
├── server/
│   ├── src/index.js        REST API and application startup
│   ├── src/auth.js         Optional team password
│   ├── src/live.js         WebSocket document rooms
│   ├── src/storage/        JSON, MongoDB and image storage
│   ├── src/latex/          Source generation, ZIP and PDF compilation
│   ├── template/           IEEEtran class and fonts
│   └── seed/               Bundled example paper
├── shared/sync.js          Shared edit synchronization
├── Dockerfile              Build and TeX-enabled runtime
├── render.yaml             Render deployment blueprint
└── docs/assets/            README visuals
```

</details>

## Validation

Ten isolated checks were run against the existing source modules using synthetic paper data for this README refresh. These verify specific behaviors, not full application performance.

| Capability tested | Result |
| :--- | :---: |
| IEEEtran document source, citation conversion and equation environment | Pass |
| pdfLaTeX / XeLaTeX engine selection | Pass |
| Citation renumbering and deleted-reference detection | Pass |
| Local JSON storage, reload and deletion | Pass |

Full browser collaboration, MongoDB integration and actual TeX compilation were not exercised in this check. No throughput or latency benchmarks have been measured.

## Quick start

**Prerequisites:** Node.js 20 (matching the Dockerfile) or a compatible newer version, npm and Git. MongoDB and TeX are optional for local development.

```bash
git clone https://github.com/pottabatinivamshi-cpu/paperdesk.git
cd paperdesk
npm run setup
npm install
npm run dev
```

Open **http://localhost:5173**. The API runs on port `4000`; Vite proxies REST, WebSocket and upload requests. An empty store loads the bundled Bibliogram example paper if the seed file is present.

Create a blank manuscript or choose the IEEE skeleton. Use the **Edit / IEEE** toggle (or `Ctrl+Shift+E`) to switch layouts.

<details>
<summary><strong>Configuration — local storage, MongoDB and access</strong></summary>

Copy `server/.env.example` to `server/.env` and adjust the settings. On PowerShell use `Copy-Item server/.env.example server/.env`.

```dotenv
PORT=4000
DATA_DIR=data
MONGODB_URI=
MONGODB_DB=paperdesk
APP_PASSWORD=
```

| Setting | Purpose |
| :--- | :--- |
| `PORT` | API / production website port |
| `DATA_DIR` | Local JSON and uploaded image directory |
| `MONGODB_URI` | Optional private MongoDB connection string; enables MongoDB documents and GridFS images |
| `MONGODB_DB` | Database name |
| `APP_PASSWORD` | Optional shared workspace password; set a strong private value before shared hosting |

Do not commit database credentials, passwords, private documents or uploads.

</details>

<details>
<summary><strong>Production and Docker setup</strong></summary>

Build and run the frontend and API on one Node server:

```bash
npm run build
npm start
```

Open **http://localhost:4000**. Check **http://localhost:4000/api/health**.

The included Dockerfile builds the React client and includes the TeX runtime:

```bash
docker build -t paperdesk .
docker run --rm -p 127.0.0.1:10000:10000 -v paperdesk-data:/app/server/data paperdesk
```

Open **http://localhost:10000**. For the included Render blueprint or other shared deployment, configure MongoDB, a strong `APP_PASSWORD` and HTTPS; persistent MongoDB/GridFS is appropriate when host disks are ephemeral.

</details>

<details>
<summary><strong>Compiled IEEE PDF and Overleaf export</strong></summary>

Server-side PDF compilation requires TeX and the relevant packages installed on the server. The Dockerfile includes the TeX dependencies.

- **Ubuntu/Debian:** `sudo apt install texlive-latex-extra texlive-science texlive-xetex texlive-fonts-recommended fonts-texgyre lmodern fontconfig`
- **Windows:** Install MiKTeX and make its compiler available on the server PATH.
- **macOS:** Install MacTeX.

Without a local TeX engine, export the LaTeX ZIP and import it into Overleaf. Select XeLaTeX if the generated project requests it for Devanagari text. The browser Print option remains useful for draft previews.

</details>

> [!WARNING]
> A blank `APP_PASSWORD` leaves document access open to anyone who can reach the server. Even with a shared password, every authenticated team member can access the workspace; individual accounts and document permissions are not implemented. Keep the app on a trusted network or behind suitable access controls, and use HTTPS when hosting.

## Limitations

- The browser's IEEE layout is an approximation of LaTeX pagination; inspect the compiled PDF before submission.
- One shared workspace password is not per-user authentication or document-level authorization.
- Live-room state is held in server memory, and the synchronization model can apply last-write-wins to non-text fields; distributed multi-instance editing is not established.
- Compiled PDF export depends on a working TeX engine, installed packages and valid manuscript content.
- Revision history is bounded; storage and hosting quotas apply.
- The checker supports selected manuscript rules, not publication acceptance, plagiarism detection or a formal IEEE compliance certification.

## Roadmap

**Implemented**

- [x] Structured editor and two editable paper layouts
- [x] Live co-author editing and presence
- [x] Citation renumbering and pre-submission checker
- [x] Version history and local / MongoDB persistence
- [x] IEEEtran source, LaTeX ZIP and PDF export

**Future improvements**

- [ ] Individual accounts, document permissions and reviewer roles
- [ ] BibTeX / DOI import with user-reviewed reference metadata
- [ ] Comments, review threads and suggested edits
- [ ] Version comparison and explicit change tracking
- [ ] Additional conference and journal templates
- [ ] More layout diagnostics and automated export regression tests
- [ ] Measured collaboration and PDF compilation benchmarks

---

<div align="center"><strong>PaperDesk</strong> · Focus on the research, not the formatting.</div>
