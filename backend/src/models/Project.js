const pool = require('../config/database');

class Project {
  static async getByCustomerId(customerId) {
    const result = await pool.query(
      'SELECT * FROM projects WHERE customer_id = $1 ORDER BY name ASC',
      [customerId]
    );
    return result.rows;
  }

  // All projects with their customer's name and whether the customer is archived (customer_archived_at), ordered by
  // customer, then project
  static async getAllWithCustomer() {
    const result = await pool.query(
      `SELECT p.*, c.name as customer_name, c.archived_at AS customer_archived_at
       FROM projects p
       JOIN customers c ON p.customer_id = c.id
       ORDER BY c.name, p.name`
    );
    return result.rows;
  }

  static async getById(id) {
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [id]);
    return result.rows[0];
  }

  static async create(customerId, name, hourlyRate) {
    const result = await pool.query(
      'INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, $3) RETURNING *',
      [customerId, name, hourlyRate || 0]
    );
    return result.rows[0];
  }

  // Leaving out the hourly rate keeps the stored one
  static async update(id, name, hourlyRate) {
    const result = await pool.query(
      'UPDATE projects SET name = $1, hourly_rate = COALESCE($2::numeric, hourly_rate), updated_at = CURRENT_TIMESTAMP WHERE id = $3 RETURNING *',
      [name, hourlyRate ?? null, id]
    );
    return result.rows[0];
  }

  // Archives (true) or restores (false) a project, like Customer.setArchived; answers the project or undefined
  static async setArchived(id, archived) {
    const result = await pool.query(
      `UPDATE projects
       SET archived_at = CASE WHEN $1::boolean THEN COALESCE(archived_at, CURRENT_TIMESTAMP) ELSE NULL END, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 RETURNING *`,
      [archived, id]
    );
    return result.rows[0];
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
