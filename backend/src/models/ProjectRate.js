const pool = require('../config/database');

// The rate history of the projects (migration 022): a rate applies from a month (valid_from, 'YYYY-MM-DD', the first day of
// a month, or '1970-01-01' for the first rate of a project). Rows come as { project_id, valid_from, hourly_rate } with
// valid_from a text and hourly_rate a string with two decimals.
const SELECT = "SELECT project_id, to_char(valid_from, 'YYYY-MM-DD') AS valid_from, hourly_rate FROM project_rates";

// The rate valid today of the projects of a query on `projects p`: JOIN_NOW joins the latest rate that started by today as
// `cur`, and RATE_NOW reads it, else the project's own column (a project without any row). Plain joins, not a correlated
// subquery, so the tests' in-memory database can run it too. For queries that list projects (models/Project.js).
const JOIN_NOW = `LEFT JOIN (SELECT project_id, MAX(valid_from) AS valid_from FROM project_rates WHERE valid_from <= CURRENT_DATE GROUP BY project_id) latest ON latest.project_id = p.id
       LEFT JOIN project_rates cur ON cur.project_id = latest.project_id AND cur.valid_from = latest.valid_from`;
const RATE_NOW = 'COALESCE(cur.hourly_rate, p.hourly_rate)';

class ProjectRate {
  // The rates of all projects (a small table), for pricing entries (utils/rates.js)
  static async getAll() {
    const result = await pool.query(SELECT);
    return result.rows;
  }

  // The history of one project, newest first
  static async forProject(projectId) {
    const result = await pool.query(`${SELECT} WHERE project_id = $1 ORDER BY valid_from DESC`, [projectId]);
    return result.rows;
  }

  // The rate of the project valid in the month starting on `month` ('YYYY-MM-DD'), or undefined when there is none
  static async effectiveAt(projectId, month) {
    const result = await pool.query(
      'SELECT hourly_rate FROM project_rates WHERE project_id = $1 AND valid_from <= $2 ORDER BY valid_from DESC LIMIT 1',
      [projectId, month]
    );
    return result.rows[0]?.hourly_rate;
  }

  // Sets the rate from the month: adds the row or replaces the one of that month
  static async set(projectId, month, hourlyRate) {
    await pool.query(
      `INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, $2, $3)
       ON CONFLICT (project_id, valid_from) DO UPDATE SET hourly_rate = EXCLUDED.hourly_rate`,
      [projectId, month, hourlyRate]
    );
  }
}

ProjectRate.JOIN_NOW = JOIN_NOW;
ProjectRate.RATE_NOW = RATE_NOW;
ProjectRate.BEGINNING = '1970-01-01';

module.exports = ProjectRate;
