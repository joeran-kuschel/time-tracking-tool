const Customer = require('../models/Customer');
const Project = require('../models/Project');
const ProjectRate = require('../models/ProjectRate');
const ReportStatus = require('../models/ReportStatus');
const TimeEntry = require('../models/TimeEntry');
const { sentReportsAffected } = require('../utils/rateImpact');
const { currentMonth } = require('../utils/period');

// A missing rate is allowed (0 on create, unchanged on update); otherwise a number >= 0
const isValidRate = (rate) => rate === undefined || rate === null || (rate !== '' && Number.isFinite(Number(rate)) && Number(rate) >= 0);

// The month a new rate applies from, as 'YYYY-MM' in the body: { validFrom: 'YYYY-MM-01' } (the current month when the body does
// not name one), or { invalid: true }. A rate starts at the beginning of a month, so a project has one rate in each month.
function parseValidFrom(body) {
  if (body.validFrom === undefined || body.validFrom === null) return { validFrom: `${currentMonth()}-01` };
  const match = typeof body.validFrom === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(body.validFrom) : null;
  // 1970-01 is the "since the beginning" of every project, which a later rate must not replace
  const inRange = match && body.validFrom > '1970-01' && body.validFrom <= '2100-12';
  return inRange ? { validFrom: `${body.validFrom}-01` } : { invalid: true };
}

// The reports already marked sent that a rate starting in the month validFrom reaches (utils/rateImpact.js), for the notice
async function sentReportsOf(project, validFrom, timeZone) {
  const [rates, startTimes, statuses] = await Promise.all([
    ProjectRate.forProject(project.id),
    // A day earlier, so an entry in the month of the time zone but not yet in it in UTC is found too
    TimeEntry.startTimesOfProject(project.id, new Date(Date.parse(`${validFrom}T00:00:00Z`) - 86400000).toISOString()),
    ReportStatus.list(),
  ]);
  const sent = statuses.filter((row) => row.customer_id === project.customer_id && row.status === 'sent');
  return sentReportsAffected({ validFrom, rates, startTimes, sent, timeZone });
}

// A positive whole number that fits Postgres' INTEGER; anything else would only fail in the database with a 500
const isValidId = (id) => ['number', 'string'].includes(typeof id) && /^\d+$/.test(String(id)) && Number(id) <= 2147483647;

exports.getByCustomerId = async (req, res) => {
  try {
    const projects = await Project.getByCustomerId(req.params.customerId);
    res.json(projects);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch projects' });
  }
};

exports.getById = async (req, res) => {
  try {
    const project = await Project.getById(req.params.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
};

exports.create = async (req, res) => {
  try {
    const { customerId, name, hourlyRate } = req.body;

    if (!customerId || !name) {
      return res.status(400).json({ error: 'customerId and name are required' });
    }
    if (!isValidRate(hourlyRate)) {
      return res.status(400).json({ error: 'hourlyRate must be a number of at least 0' });
    }

    if (!isValidId(customerId) || !(await Customer.getById(customerId))) {
      return res.status(400).json({ error: 'Customer not found' });
    }

    const project = await Project.create(customerId, name, hourlyRate || 0);
    res.status(201).json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create project' });
  }
};

exports.update = async (req, res) => {
  try {
    const { name, hourlyRate } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }
    if (!isValidRate(hourlyRate)) {
      return res.status(400).json({ error: 'hourlyRate must be a number of at least 0' });
    }
    const { validFrom, invalid } = parseValidFrom(req.body);
    if (invalid) {
      return res.status(400).json({ error: 'validFrom must be a month as YYYY-MM' });
    }

    // Whether the rate changes from validFrom on, found before it is saved
    const before = hourlyRate === undefined || hourlyRate === null ? undefined : await ProjectRate.effectiveAt(req.params.id, validFrom);
    const project = await Project.update(req.params.id, name, hourlyRate, validFrom);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    const changed = before !== undefined && Number(before) !== Number(hourlyRate);
    const sentReports = changed ? await sentReportsOf(project, validFrom, req.body.tz) : [];
    res.json(sentReports.length > 0 ? { ...project, sentReports } : project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update project' });
  }
};

// The rate history of a project, newest first: [{ validFrom: 'YYYY-MM-DD', hourlyRate: '95.00' }]
exports.getRates = async (req, res) => {
  try {
    if (!isValidId(req.params.id) || !(await Project.getById(req.params.id))) {
      return res.status(404).json({ error: 'Project not found' });
    }
    const rates = await ProjectRate.forProject(req.params.id);
    res.json(rates.map((rate) => ({ validFrom: rate.valid_from, hourlyRate: rate.hourly_rate })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch the rates' });
  }
};

exports.delete = async (req, res) => {
  try {
    // Deleting also deletes the project's entries, so not while one of them runs
    const active = await TimeEntry.getActive();
    if (active && active.project_id === Number(req.params.id)) {
      return res.status(409).json({ error: 'Stop the running timer before deleting' });
    }

    const project = await Project.delete(req.params.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete project' });
  }
};

// Archives or restores a project: it leaves the daily lists, while its entries and reports stay. Not while the running
// timer belongs to it, like deleting.
const setArchived = (archived) => async (req, res) => {
  try {
    if (archived) {
      const active = await TimeEntry.getActive();
      if (active && active.project_id === Number(req.params.id)) {
        return res.status(409).json({ error: 'Stop the running timer before archiving' });
      }
    }

    const project = await Project.setArchived(req.params.id, archived);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: `Failed to ${archived ? 'archive' : 'restore'} project` });
  }
};

exports.archive = setArchived(true);
exports.unarchive = setArchived(false);
