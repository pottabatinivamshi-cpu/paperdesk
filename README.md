# PaperDesk

Write your research paper like a Google Doc, flip it into the IEEE two-column layout with one click, and export the final version through the official IEEE conference template (IEEEtran).

Built with React + Vite on the front end and Node.js + Express on the back end. Documents are stored in a JSON file by default, or in MongoDB if you set `MONGODB_URI`.

## What it does

**Documents (home page)**
- Create a blank document or start from the IEEE conference skeleton
- Search, star, rename, make a copy, open in a new tab, delete
- Thumbnail preview and "edited x min ago" on every document

**Editor**
- Two layouts of the same content: **Edit** (one comfortable column) and **IEEE** (US Letter pages, two columns, Times, small-caps section heads). Switch with the toggle or `Ctrl+Shift+E`
- You can type and change structure in **both** layouts
- Blocks: paragraph, section / subsection / sub-subsection (auto-numbered I, A, 1)), bulleted and numbered lists, equations (LaTeX, rendered live, auto-numbered), figures (upload or drag-drop, width slider, span both columns), tables (add/remove rows and columns, header row, span both columns)
- Title, any number of authors (reorder, add, remove), abstract, index terms, optional acknowledgment, references list
- Bold, italic, underline, subscript, superscript, clear formatting
- `+` and `⋯` beside every block: insert below, turn into another type, move up/down, duplicate, delete
- Undo/redo, find and replace, word count, autosave every second, version history with restore and named versions
- Dark and light mode (remembered per browser)
- Share button copies the link
- If two people save the same document at once, the second one gets a "changed elsewhere" banner instead of silently overwriting

**Export**
- **Download IEEE PDF (compiled)**: builds `main.tex` from your template and runs LaTeX on the server. Needs TeX Live on the server (see below)
- **Download LaTeX project (.zip)**: `main.tex` + `IEEEtran.cls` + `figures/` (+ a font if needed). Upload the zip to Overleaf and it compiles as is
- **View LaTeX source**: copy the generated `.tex`
- **Print / save as PDF (browser)**: prints the IEEE layout. Good for quick drafts; the compiled PDF is the exact one

Citations written as `[3]` become `\cite{b3}` in the LaTeX automatically. Text in Devanagari (Hindi) switches the export to XeLaTeX and bundles a font for it.

## Run it

You need Node.js 18 or newer.

```bash
npm run setup      # installs server and client packages
npm install        # installs the tool that runs both at once
npm run dev        # API on :4000, website on :5173
```

Open http://localhost:5173. On first run the Bibliogram paper is added as your first document.

### Production (one server)

```bash
npm run build      # builds the website into client/dist
npm start          # Express serves the API and the website on :4000
```

### Settings

Copy `server/.env.example` to `server/.env`:

| Variable | What it does |
| --- | --- |
| `PORT` | Port for the server (default 4000) |
| `MONGODB_URI` | Leave empty to use `server/data/docs.json`. Set it (e.g. a MongoDB Atlas URI) to store documents in MongoDB |
| `MONGODB_DB` | Database name (default `paperdesk`) |
| `DATA_DIR` | Folder for `docs.json` and uploaded images (default `server/data`) |

Uploaded images always live in `DATA_DIR/uploads`, even with MongoDB.

### Compiled PDF on the server

The "Download IEEE PDF" button needs LaTeX installed where the server runs:

- Ubuntu/Debian: `sudo apt install texlive-latex-extra texlive-xetex texlive-fonts-recommended tex-gyre`
- Windows: install MiKTeX, then restart the terminal
- macOS: install MacTeX

Without LaTeX, everything else still works, and the button tells you to use the zip on Overleaf instead.

## Project layout

```
server/
  src/index.js           API routes (docs, copy, rename, revisions, uploads, export)
  src/latex/toLatex.js   paper → IEEEtran .tex
  src/latex/export.js    zip and PDF compile
  src/storage/           JSON file and MongoDB stores
  template/              IEEEtran.cls + conference template from your zip, FreeSerif font
  seed/                  the Bibliogram paper loaded on first run
client/
  src/pages/Home.jsx     document list
  src/pages/Editor.jsx   editor shell, menus, toolbar, autosave, undo
  src/components/        blocks, IEEE pagination, dialogs
  src/styles/            app theme (light/dark) and paper layouts
```

## Limits worth knowing

- The IEEE layout in the browser is a close preview. Line breaks and where a page ends can differ slightly from LaTeX, because LaTeX can split a paragraph across pages and the browser view moves the whole paragraph. The compiled PDF and the Overleaf zip are the exact output.
- There is no login. Anyone who can reach the server can open and edit every document, so run it on your machine, your college network, or behind a password if you host it publicly.
- Editing is not live multi-cursor like Google Docs. Two people can work on the same document, and saves are checked so nobody overwrites the other without a warning.
