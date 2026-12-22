"""Build dashboard/*.lvdash.json (Databricks) and docs/index.html (static demo) from src/, sql/ and data/."""
import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IDS = {"exp_info": "1f0a7c21", "exp_site": "2e9b4d32", "exp_account": "3d8c5e43"}
TITLE = "Logistics Expense Budget"
code = (ROOT / "src/page.js").read_text(encoding="utf-8")


def build_dashboard():
    page = {"code": code, "manifest": {},
            "datasetMap": [{"alias": a, "datasetId": i} for a, i in IDS.items()]}
    dash = {
        "datasets": [{"name": i, "displayName": a,
                      "queryLines": (ROOT / f"sql/{a}.sql").read_text(encoding="utf-8").splitlines(keepends=True)}
                     for a, i in IDS.items()],
        "pages": [{
            "name": "expense_custom", "displayName": TITLE,
            "pageType": "PAGE_TYPE_CANVAS", "layoutVersion": "GRID_V1",
            "layout": [{
                "widget": {"name": "expense_custom_page", "multilineTextboxSpec": {
                    "lines": ["<!-- @custom-page -->\n", json.dumps(page, ensure_ascii=False)]}},
                "position": {"x": 0, "y": 0, "width": 12, "height": 32}}],
        }],
        "uiSettings": {"theme": {"widgetHeaderAlignment": "LEFT"}},
    }
    out = ROOT / "dashboard/logistics_expense_budget.lvdash.json"
    out.write_text(json.dumps(dash, ensure_ascii=False, indent=2), encoding="utf-8")


def aggregate(data, year, keys, count_col):
    """Same aggregation as sql/exp_site.sql and sql/exp_account.sql."""
    acc = defaultdict(lambda: [0.0, 0.0, 0.0])
    for r in data:
        a = acc[tuple(k(r) for k in keys.values())]
        if int(r["year"]) == year:
            a[0] += float(r["budget"]); a[1] += float(r["actual"])
        else:
            a[2] += float(r["actual"])
    rows = [[*k, *(round(x, 2) for x in v)] for k, v in acc.items()]
    return {"columns": [*keys, "budget", "actual", "actual_py", count_col],
            "rows": [r + [len(rows)] for r in rows]}


def demo_datasets():
    with (ROOT / "data/expense_matrix.csv").open(encoding="utf-8") as f:
        data = list(csv.DictReader(f))
    year = max(int(r["year"]) for r in data)
    col = lambda c: lambda r: r[c]
    head = {"month": lambda r: int(r["month"]), "division": col("division"), "department": col("department")}
    ctype = {"cost_type": lambda r: r["cost_type"][0]}
    site = {"site": lambda r: f'{r["site_code"]} - {r["site_name"]}'}
    return {
        "exp_info": {"columns": ["report_year", "as_of", "data_through", "refreshed_at"],
                     "rows": [[year, "2026-12-15", "Dec 15, 2026 06:00", "Dec 15, 2026 06:00"]]},
        "exp_site": aggregate(data, year, {**head, **site, "package": col("package"), **ctype}, "total_rows_site"),
        "exp_account": aggregate(data, year, {**head, "package": col("package"), "account": col("account"), **ctype}, "total_rows_account"),
    }


def build_demo():
    vendor = "\n".join(f'<script src="vendor/{n}"></script>' for n in
                       ("react.production.min.js", "react-dom.production.min.js"))
    data = json.dumps(demo_datasets(), separators=(",", ":"))
    html = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{TITLE} (synthetic data)</title><style>body{{margin:0}}</style></head>
<body><div id="root"></div>
{vendor}
<script>
{code}
var DEMO_DATA = {data};
ReactDOM.createRoot(document.getElementById('root')).render(window.React.createElement(LogisticsExpensePage, {{ datasetsByAlias: DEMO_DATA }}));
</script></body></html>
"""
    (ROOT / "docs/index.html").write_text(html, encoding="utf-8")


if __name__ == "__main__":
    build_dashboard()
    build_demo()
    print("built dashboard/ and docs/")
