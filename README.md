# Logistics Expense Budget Dashboard

Budget vs. actual dashboard for logistics expenses, built as a custom React page inside Databricks AI/BI.

**[Live demo](https://henrique-fes.github.io/operations_budget_dash/)**

![Summary](docs/summary.png)

I work with logistics budgeting, and this is a public version of a dashboard I built to replace one we had in Tableau. All names and numbers here are made up.

[1 or 2 sentences: what bothered you in the old one, or what people kept asking you for]

The Summary tab shows where we are against budget. The Diagnostics tab shows which packages, sites and accounts are causing the difference, and whether it keeps happening or was a one-time thing.

One thing I had to deal with: Databricks can cut large results without warning, so the page checks the row count before showing any number.

## Running it

Load `data/expense_matrix.csv` using `sql/00_create_table.sql`, then import the file in `dashboard/` into Databricks.

Built with SQL, React and Python, with help from AI on the code.

Python 3.9+ is enough to rebuild; there are no packages to install:

```bash
python scripts/generate_data.py
python scripts/build.py
```
