const pool = require('../config/database');

const STATUSES = ['draft', 'ready', 'sent'];

// Status of a customer's monthly report: draft, ready or sent. A month without a stored status is a draft.
class ReportStatus {
  static async get(customerId, year, month) {
    const result = await pool.query(
      'SELECT status FROM report_status WHERE customer_id = $1 AND year = $2 AND month = $3',
      [customerId, year, month]
    );
    return result.rows[0]?.status ?? 'draft';
  }

  static async set(customerId, year, month, status) {
    const result = await pool.query(
      `INSERT INTO report_status (customer_id, year, month, status) VALUES ($1, $2, $3, $4)
       ON CONFLICT (customer_id, year, month)
       DO UPDATE SET status = EXCLUDED.status, updated_at = CURRENT_TIMESTAMP
       RETURNING customer_id, year, month, status`,
      [customerId, year, month, status]
    );
    return result.rows[0];
  }

  // The stored status of every report, as rows { customer_id, year, month, status }; months without a row are drafts
  static async list() {
    const result = await pool.query('SELECT customer_id, year, month, status FROM report_status');
    return result.rows;
  }

  // Every customer with billable time entries in the month (a report has no others, see utils/billable.js), with the status of its
  // report, ordered by name.
  // range: the month as { from, to } in the user's time zone (monthRange in utils/period.js)
  static async forMonth(year, month, { from, to }) {
    const result = await pool.query(
      `SELECT DISTINCT c.id AS customer_id, c.name AS customer_name, COALESCE(rs.status, 'draft') AS status
       FROM customers c
       JOIN projects p ON p.customer_id = c.id
       JOIN time_entries te ON te.project_id = p.id
       LEFT JOIN report_status rs ON rs.customer_id = c.id AND rs.year = $1 AND rs.month = $2
       WHERE te.start_time >= $3 AND te.start_time < $4 AND te.billable
       ORDER BY customer_name`,
      [year, month, from, to]
    );
    return result.rows;
  }
}

ReportStatus.STATUSES = STATUSES;

module.exports = ReportStatus;
