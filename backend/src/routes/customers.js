const express = require('express');
const router = express.Router();
const customerController = require('../controllers/customerController');

router.get('/', customerController.getAll);
router.get('/:id', customerController.getById);
router.post('/', customerController.create);
router.put('/:id', customerController.update);
router.post('/:id/archive', customerController.archive);
router.post('/:id/unarchive', customerController.unarchive);
router.delete('/:id', customerController.delete);

module.exports = router;
