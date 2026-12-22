# Logistics Expense Budget Dashboard

Budget vs. actual dashboard for logistics expenses, built as a **custom React page inside a Databricks AI/BI dashboard**. It answers two questions: *are we within budget?* and *what is driving the variance?*

> **All data in this repository is synthetic.** Company structure, sites, codes, accounts and amounts were invented for demonstration.

![Summary view](docs/summary.png)

## What it does

**Summary**
- Month, year-to-date and prior-year KPIs
- Actual vs. budget by month and accumulated
- Tables by division, package (expandable to accounts) and department (expandable to sites)
- Largest overspends of the month

**Diagnostics**
- Headline written from the data, with a full-year projection based on the last three closed months
- Heatmap that labels each package as chronic, recurring, one-off or on track
- Site and account rankings, plus a monthly view that explains what changed vs. the prior month

![Diagnostics view](docs/diagnostics.png)

Seven filters work across the page, and light and dark themes follow the system setting.

## Try it

Open `docs/index.html` in a browser. It needs no server or install. To host it, enable GitHub Pages with the `/docs` folder as the source.

## Run it on Databricks

1. Run the first two statements of `sql/00_create_table.sql` to create the schema and volume.
2. Upload `data/expense_matrix.csv` to `/Volumes/main/logistics_demo/files/`.
3. Run the last statement to create the table.
4. Import `dashboard/logistics_expense_budget.lvdash.json` under **Dashboards**.

If you use another catalog or schema, change it in `sql/` and run `python scripts/build.py` again.

## Design notes

- **Three small datasets, aggregated in SQL.** Site and account are kept in separate datasets, because crossing both would multiply the row count.
- **Truncation check.** Each query returns its own row count. If the page receives fewer rows, it blocks the metrics instead of showing wrong totals.
- **No external libraries in the page.** Charts are hand-written SVG and styles are scoped to the page.
- **Ratios are sum ÷ sum**, never an average of percentages.
- **Months in progress are flagged** using the as-of date in the data, and are left out of trends and projections.

## Repository layout

| Path | Content |
|---|---|
| `src/page.js` | Dashboard page (React, no JSX) |
| `sql/` | Dataset queries and table setup |
| `data/expense_matrix.csv` | Synthetic data, 2025 and 2026 |
| `scripts/generate_data.py` | Generates the CSV with a fixed seed |
| `scripts/build.py` | Builds the `.lvdash.json` and the static demo |
| `dashboard/` | File to import into Databricks |
| `docs/` | Static demo, screenshots and vendored React 18 (MIT) |

Python 3.9+ is enough to rebuild; there are no packages to install:

```bash
python scripts/generate_data.py
python scripts/build.py
```
