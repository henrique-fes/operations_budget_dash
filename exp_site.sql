-- exp_site
-- Grain: 1 row per month of the report year x division x department x site x package x cost type (F = fixed, V = variable).
-- Measures: budget and actual for the report year; actual_py = actual for the same month of the prior year.
-- Variance = budget - actual (positive = savings).
-- total_rows_site = row count computed by the query; the page compares it with the rows received to detect truncation.
WITH p AS (
  SELECT year(MAX(updated_at)) AS report_year
  FROM main.logistics_demo.expense_matrix
),
b AS (
  SELECT e.*, p.report_year
  FROM main.logistics_demo.expense_matrix e CROSS JOIN p
  WHERE e.year IN (p.report_year, p.report_year - 1)
),
a AS (
  SELECT
    month,
    division,
    department,
    concat_ws(' - ', site_code, site_name)                      AS site,
    package,
    CASE WHEN cost_type = 'Fixed' THEN 'F' ELSE 'V' END          AS cost_type,
    ROUND(SUM(IF(year = report_year, budget, 0)), 2)             AS budget,
    ROUND(SUM(IF(year = report_year, actual, 0)), 2)             AS actual,
    ROUND(SUM(IF(year = report_year - 1, actual, 0)), 2)         AS actual_py
  FROM b
  GROUP BY 1, 2, 3, 4, 5, 6
)
SELECT a.*, COUNT(*) OVER () AS total_rows_site
FROM a
WHERE ABS(budget) + ABS(actual) + ABS(actual_py) > 0
