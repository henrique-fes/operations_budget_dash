# Logistics Expense Budget Dashboard

Budget vs. actual dashboard for logistics expenses, built as a custom React page inside Databricks AI/BI.

**[Live demo](https://henrique-fes.github.io/operations_budget_dash/)**

![Summary](docs/summary.png)

I work with logistics budgeting, and this is a public version of a dashboard I built to replace one we had in Tableau. All names and numbers here are made up.

It is used by everyone from directors to site supervisors. Each of them needs to see how their spending is going, where they are over budget, and where there is room to make trade-offs.

The part I enjoyed most was making the diagnosis easier for managers. The dashboard already tells them if an overspend is chronic, recurring or a one-off, which points to where new process improvement projects should focus. It also gives an estimate of how the year will close.

![Diagnostics](docs/diagnostics.png)

One thing I had to deal with: Databricks can cut large results without warning, so the page checks the row count before showing any number.

## Running it

Load `data/expense_matrix.csv` using `sql/00_create_table.sql`, then import the file in `dashboard/` into Databricks.

Built with SQL, React and Python, with help from AI on the code.
