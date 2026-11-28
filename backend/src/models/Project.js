const pool = require('../config/database');
const ProjectRate = require('./ProjectRate');
const { currentMonth } = require('../utils/period');

// The columns of a project with its rate valid today as hourly_rate (the history is in project_rates, see models/ProjectRate.js)
const COLUMNS = `p.id, p.customer_id, p.name, ${ProjectRate.RATE_NOW} AS hourly_rate, p.archived_at, p.created_at, p.updated_at`;

class Project {
  static async getByCustomerId(customerId) {
    const result = await pool.query(
      `SELECT ${COLUMNS} FROM projects p ${ProjectRate.JOIN_NOW} WHERE p.customer_id = $1 ORDER BY p.name ASC`,
      [customerId]
    );
    return result.rows;
  }

  // All projects with their customer's name and whether the customer is archived (customer_archived_at), ordered by
  // customer, then project
  static async getAllWithCustomer() {
    const result = await pool.query(
      `SELECT ${COLUMNS}, c.name as customer_name, c.archived_at AS customer_archived_at
       FROM projects p
       ${ProjectRate.JOIN_NOW}
       JOIN customers c ON p.customer_id = c.id
       ORDER BY c.name, p.name`
    );
    return result.rows;
  }

  static async getById(id) {
    const result = await pool.query(`SELECT ${COLUMNS} FROM projects p ${ProjectRate.JOIN_NOW} WHERE p.id = $1`, [id]);
    return result.rows[0];
  }

  // The first rate of the project is "since the beginning" in its rate history
  static async create(customerId, name, hourlyRate) {
    const rate = hourlyRate || 0;
    const result = await pool.query(
      'INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, $3) RETURNING id',
      [customerId, name, rate]
    );
    await ProjectRate.set(result.rows[0].id, ProjectRate.BEGINNING, rate);
    return Project.getById(result.rows[0].id);
  }

  // Leaving out the hourly rate keeps the stored one. A rate that differs from the one valid in the month `validFrom`
  // ('YYYY-MM-01') applies from that month: the history gets a row for it (or replaces the one of that month), and earlier
  // months keep their rate. A rate that is the same changes nothing, so renaming a project adds no history.
  static async update(id, name, hourlyRate, validFrom = `${currentMonth()}-01`) {
    const result = await pool.query(
      'UPDATE projects SET name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING id',
      [name, id]
    );
    if (result.rows.length === 0) return undefined;
    if (hourlyRate !== undefined && hourlyRate !== null) {
      const current = await ProjectRate.effectiveAt(id, validFrom);
      if (current === undefined || Number(current) !== Number(hourlyRate)) {
        await ProjectRate.set(id, validFrom, hourlyRate);
      }
    }
    return Project.getById(id);
  }

  // Archives (true) or restores (false) a project, like Customer.setArchived; answers the project or undefined
  static async setArchived(id, archived) {
    const result = await pool.query(
      `UPDATE projects
       SET archived_at = CASE WHEN $1::boolean THEN COALESCE(archived_at, CURRENT_TIMESTAMP) ELSE NULL END, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 RETURNING *`,
      [archived, id]
    );
    return result.rows[0] && Project.getById(id);
  }

  // Whether time can no longer be added to the project: it is archived or its customer is. Undefined for an unknown project.
  static async isArchived(id) {
    const result = await pool.query(
      `SELECT (p.archived_at IS NOT NULL OR c.archived_at IS NOT NULL) AS archived
       FROM projects p JOIN customers c ON p.customer_id = c.id WHERE p.id = $1`,
      [id]
    );
    return result.rows[0]?.archived;
  }

  static async delete(id) {
    const result = await pool.query('DELETE FROM projects WHERE id = $1 RETURNING *', [id]);
    return result.rows[0];
  }
}

module.exports = Project;
