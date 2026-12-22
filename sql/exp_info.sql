-- exp_info
-- Grain: 1 row. Report year, as-of date of the data and refresh time.
SELECT
  year(MAX(updated_at))                              AS report_year,
  date_format(MAX(updated_at), 'yyyy-MM-dd')         AS as_of,
  date_format(MAX(updated_at), 'MMM d, yyyy HH:mm')  AS data_through,
  date_format(current_timestamp(), 'MMM d, yyyy HH:mm') AS refreshed_at
FROM main.logistics_demo.expense_matrix
