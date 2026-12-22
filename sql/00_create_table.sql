-- Loads the synthetic CSV into the table read by the dashboard.
-- Upload data/expense_matrix.csv to the volume below first (adjust catalog and schema if needed).
CREATE SCHEMA IF NOT EXISTS main.logistics_demo;
CREATE VOLUME IF NOT EXISTS main.logistics_demo.files;

CREATE OR REPLACE TABLE main.logistics_demo.expense_matrix AS
SELECT
  year, month, division, department, site_code, site_name,
  package, account, cost_type, budget, actual, updated_at
FROM read_files(
  '/Volumes/main/logistics_demo/files/expense_matrix.csv',
  format => 'csv',
  header => true,
  schema => 'year INT, month INT, division STRING, department STRING, site_code STRING, site_name STRING, package STRING, account STRING, cost_type STRING, budget DOUBLE, actual DOUBLE, updated_at TIMESTAMP'
);
