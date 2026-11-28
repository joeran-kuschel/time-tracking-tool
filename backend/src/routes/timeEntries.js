const express = require('express');
const router = express.Router();
const timeEntryController = require('../controllers/timeEntryController');

router.get('/active', timeEntryController.getActive);
router.get('/search', timeEntryController.search);
router.get('/tasks/:projectId', timeEntryController.getTasks);
router.get('/project/:projectId', timeEntryController.getByProjectId);
router.get('/customer/:customerId', timeEntryController.getByCustomerId);
router.get('/customer/:customerId/billing', timeEntryController.getBilling);
router.get('/:id', timeEntryController.getById);
router.post('/', timeEntryController.create);
router.post('/:id/resume', timeEntryController.resume);
router.patch('/task', timeEntryController.setTask);
router.patch('/:id', timeEntryController.update);
router.delete('/:id', timeEntryController.delete);

module.exports = router;
