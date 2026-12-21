# IBI Inventory Management v3.0.1

(Until v2.19 this app was called IBI Stock Availability. Same address, same Google Sheet, same backend URL.)

v3.0.1 (21 Dec 2026): the item window, also after a barcode scan, shows the full product name instead of cutting it. Categories read in Title Case.

v3.0 (21 Dec 2026): inventory management. New tabs beside the stock list: Overview, Reorder, Purchases, Stock count, Movements, Best before, Insights and Setup. Every stock change is kept in a movement ledger, including changes made by Order Processing, Returns Logger and the jewellery register. Item codes, barcode labels and camera scanning. Costs, purchases and sales are shown to the CEO only; the server refuses them without the CEO token or a machine key. The stock list tab and its columns are unchanged. The new data is in hidden tabs: _Items, _Moves, _Snap, _Suppliers, _PO, _Batches, _Counts, _Daily. Screens are in inventory.js and inventory.css.

v2.19 (5 Dec 2026): The CEO PIN box is a plain text box drawn as dots, so Chrome never offers to save or autofill the PIN (in v2.18/v2.22 Chrome treated it as a login and filled "CEO PIN" into the search box).

v2.18 (5 Dec 2026): CEO lock. Everyone can view the stock list; adding, editing, deleting, undo and import need the CEO PIN, entered by tapping the version number. The backend (also v2.18) refuses any change without the CEO token or an approved machine key, and keeps a hidden _ChangeLog tab with who changed each row; the list shows "by ..." under the last-updated time.

v2.17: Arrow Red Mars polo M/L/XL added to the product name list.


v2.16 (17 Nov 2026): one scroll only. The stock list no longer has its own scroll box inside the page; the page scrolls and the column headings stay frozen under the top bar (on phones the wide table still slides sideways).

v2.15 (6 Nov 2026): totals, low-stock alert, CSV total and the report count 1 Qty rows only; pack rows that follow a 1 Qty row are labelled and not added. A pack row with no clear 1 Qty row still counts, because it holds the real stock itself.

v2.13 (27 Oct 2026): edge to edge on every screen size: no centred 1180 px column on laptops; full-bleed boxes with 10 px inner padding; the add-stock form puts four fields per row on wide screens.

v2.12 (27 Oct 2026): top bar fits a 360 px phone with the Share button: the title shortens with "…", the Dark/Light word hides, the version badge always shows.

v2.11 (27 Oct 2026): new "Share this app" button in the top bar (ibi-share.js).

Stock &amp; inventory availability tracker for **India Business International** (Kanyakumari).

**Live:** https://stock.indiabusinessinternational.online/

## Stack
- Single-file PWA (`index.html`) — installable, offline-capable via service worker (`sw.js`), dark/light themes, live clock, summary metrics, add/edit/delete, category & stock-status filters, search, sort, CSV export, and a category-wise stock report (print / PDF / CSV).
- Backend: Google Apps Script web app (`IBIStockAvailability_GAS.gs`) reading & writing an existing Google Sheet.

## Data API (Apps Script, GET-based)
`?action=ping | getAll | add | update | delete` → JSON `{ status:'ok', ... }`

The sheet keeps its existing layout (two header rows, data from row 3):

`S.No | Category | Product | HSN | GST | Image | Packed | Loose | Damage | Date of Updation | Star Rating | Keywords | Amazon rate 1-5 + Avg | Flipkart rate 1-5 + Avg`

A hidden `ID` column (col Y) is appended on the right for stable row identity — existing
rows are auto-assigned an ID the first time the app loads. Amazon/Flipkart averages are
computed by the backend and written as plain numbers (no `#DIV/0!`).

Sheet: https://docs.google.com/spreadsheets/d/1bp0OpZJKWB3-xEDKAgk5EErQ4JVg3uwmF2QAM35K6lA/edit

## Deploy
- **Frontend** — hosted on GitHub Pages from `main` (custom domain via `CNAME`). Push to `main` → auto-rebuilds.
- **Backend** — open the Sheet → Extensions → Apps Script, paste `IBIStockAvailability_GAS.gs`, then **Deploy → New deployment → Web app** (*Execute as: Me*, *Access: Anyone*). Copy the `/exec` URL and paste it into the app via **Menu → Backend Connection** (stored in the browser). On a later code change use **Manage deployments → Edit → New version** to keep the same `/exec` URL.
