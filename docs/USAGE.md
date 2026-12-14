# Usage

## Configure the provider

1. Open the extension settings page with the toolbar gear or your browser's extensions page.
2. Select **OpenAI / OpenAI-compatible**, **Anthropic Claude**, **Google Gemini**, or **Ollama (local)**.
3. Enter the model and base URL for the selected provider.
4. Enter an API key for a hosted provider.
5. Select **Save** to store the settings. The browser asks for access to the provider's address; allow it.
6. Select **Test connection** to send a short test request.

The default provider is OpenAI, and its default model is `gpt-4o-mini`.
Each provider keeps separate model, base URL, and API key settings.
OpenAI-compatible endpoints require the correct provider URL and a compatible API.
Ollama does not require an API key, but it must accept the extension origin.

## Open a PDF

The browser's built-in PDF viewer stays the default. Sci-Synth opens a PDF only when you ask:

- Click the Sci-Synth toolbar icon on a PDF tab.
- Right-click a PDF link and select **Open in Sci-Synth**.
- Right-click on a PDF page and select **Open this PDF in Sci-Synth**.
- Click **Open PDF** in the viewer, or drop a PDF file onto the viewer.
- Enable **Allow access to file URLs** in the extension details to open `file://` PDFs directly.

The toolbar icon opens an empty viewer when the current tab does not show a recognized PDF address.
A recognized address ends in `.pdf` or has a `/pdf/<id>` path, as on arxiv.org.

### When a site blocks the viewer

Some servers do not allow cross-origin reads. Then the viewer shows three choices:

- **Allow access to *site***: the browser asks for access to that site only. Then the viewer loads the PDF with your cookies for that site.
- **Open in the built-in viewer**: go back to the browser's viewer.
- Download the PDF, then use **Open PDF**.

### Always open PDFs from a site (optional)

This option is off by default.

1. Open a PDF from the site in Sci-Synth.
2. In the **Document** panel, select **Always open PDFs from *site* in Sci-Synth**.
3. Allow the permission request (site access and `webRequest`).

You can also add or remove sites in the settings under **Sites that open in Sci-Synth**.
Sci-Synth then opens successful, inline PDF responses from those sites only.
It does not open responses marked as attachments.
When you remove the last site, Sci-Synth gives the `webRequest` permission back.

## Read and ask

1. Hold the configured trigger key and hover over content.
2. Wait for the hover delay, then read the explanation.
3. Ask a follow-up question in the explanation popover or the **Ask** panel.
4. Open **Doubts** to return to earlier questions.
5. Open **Concepts** to review the saved concept map.
6. Open **Document** to inspect page processing and the document brief.

The default trigger key is **Alt**, and the default hover delay is 250 ms.
Select **Explore** to explain content on hover without holding the trigger key.
Select text and hold the trigger key to explain the selection.
Choose **Auto**, **Word**, **Sentence**, or **Paragraph** to change the hover target.
Press **1** through **4**, or turn the wheel while holding the trigger key, to change the target.
Use the page control to jump to a page; use the zoom buttons or **Ctrl** plus the wheel to zoom.
Press **Esc** to close an explanation.

## Viewer toolbar and shortcuts

The toolbar works like the PDF viewers in Firefox and Edge: sidebar (thumbnails and outline), find, page number,
zoom presets, rotate, print, download, Save As, presentation mode, and **More tools** for less-used actions and the theme.

| Shortcut | Action |
| --- | --- |
| **Ctrl+F**, **F3** / **Shift+F3** | Find, next / previous match |
| **Ctrl+S** | Save as |
| **Ctrl+P** | Print |
| **Ctrl+O** | Open a PDF |
| **Ctrl +**, **Ctrl −**, **Ctrl+0** | Zoom in, zoom out, reset zoom |
| **F4** | Toggle the sidebar |
| **F5** | Presentation mode |
| **R** / **Shift+R** | Rotate clockwise / counterclockwise |
| **Home** / **End** | First / last page |
| **S**, **H**, **D**, **N**, **E**, **L** | Select, highlight, pen, note, eraser, circle to search |
| **Ctrl+Z** | Undo the last annotation change |
| **?** | Show all shortcuts |

Choose **Light**, **Dark** or **System** theme from **More tools** or in the settings.

## Annotate and circle to search

- **Highlight** (H): select text to highlight it.
- **Pen** (D): draw freehand on the page.
- **Note** (N): click to place a note, type, then select **Done**.
- **Eraser** (E): click an annotation to remove it.
- **Circle to search** (the labelled button on the right of the toolbar, or L): draw a loop around a region. Sci-Synth sends an image of that region to your AI provider
  and shows the explanation.

Annotations are saved in IndexedDB for each document and come back when you reopen it.

## Work with scanned pages

Quick offline OCR uses bundled English Tesseract assets when **Quick offline OCR** is enabled.
AI page transcription sends rendered images of the current scanned page and up to two following pages.
This transcription requires **Read scanned / handwritten pages with your AI model** and a configured vision model.
Select **Read with AI** in the **Document** panel to request a page transcription manually.
**Send an image** controls image-based explanations; unsupported vision requests can retry as text.
Disable AI page transcription, image-based explanations, and document briefs to avoid those automatic AI requests.
Questions and explanations still send text to the configured endpoint.

## Simulate (developer builds only)

This feature is not in the Chrome Web Store build. It is available only in `npm run dev` builds or builds made with
`VITE_DEV_FEATURES=1`.

The backend never executes code written by the model. It asks the model for a JSON equation spec, checks every
expression against a fixed list of math operations, and integrates it with SciPy under time limits.

1. Start the backend on your computer (see `simulator/backend/README.md`).
2. In the settings, set **Backend URL** (for example `http://localhost:8000`) and select **Save**.
3. In the viewer, open **Document** and select **Extract equations**.
4. Read the equations, parameters, initial values and time span that the card shows. If the optional reviewer is
   on (`SCISYNTH_REVIEW=1`), its warnings appear below; they are advisory and may be wrong.
5. Select **Run simulation**. The card plots the second `plot` variable against the first.
   If the run stops early (time limit, divergence), the card says so.

The model can misread the paper; compare the equations with the paper before you rely on the plot.
When **Backend URL** is empty, the feature is hidden.

## Manage local data

Select **Clear cache** to remove cached documents, page data, and answers from IndexedDB.
Select **Delete all notes** to remove saved doubt trees and concept maps from IndexedDB.
These controls do not remove provider settings from `chrome.storage.local`.
They do not retract data already sent to an AI provider.

## Troubleshoot

- If local files fail to open, enable **Allow access to file URLs** in the extension details.
- If PDF loading fails, select **Allow access to *site*** or download the PDF and use **Open PDF**.
- If AI requests fail after you change the base URL, select **Save** again and allow the access request.
- If the connection test fails, check the selected provider, model, base URL, and API key.
- If image transcription fails, select a vision-capable model or disable AI page transcription.
- If old viewer tabs block the database, close those tabs and reopen the PDF.
- If a rebuild does not appear in the browser, reload the unpacked extension.
