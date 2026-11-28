const express = require('express');
const router = express.Router();
const projectController = require('../controllers/projectController');

router.get('/customer/:customerId', projectController.getByCustomerId);
router.get('/:id/rates', projectController.getRates);
router.get('/:id', projectController.getById);
router.post('/', projectController.create);
router.put('/:id', projectController.update);
router.post('/:id/archive', projectController.archive);
router.post('/:id/unarchive', projectController.unarchive);
router.delete('/:id', projectController.delete);

module.exports = router;
