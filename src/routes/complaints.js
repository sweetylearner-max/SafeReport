const express = require('express');
const router = express.Router();
const {
  getComplaints,
  getComplaintDetail,
  updateStatus,
  getStats,
} = require('../controllers/complaintController');
const auth = require('../middleware/auth');

// All routes protected by JWT
router.use(auth);

router.get('/stats', getStats);
router.get('/', getComplaints);
router.get('/:caseId', getComplaintDetail);
router.patch('/:caseId/status', updateStatus);

module.exports = router;
