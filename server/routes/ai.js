const express = require('express');
const { getDb } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { answerBusinessQuery } = require('../services/aiService');

const router = express.Router();

router.post('/ask', requireAuth, async (req, res) => {
  try {
    const { question } = req.body;
    const db = getDb();
    const result = await answerBusinessQuery(db, req.business.id, question, req.business.currency || 'USD');
    res.json(result);
  } catch (err) {
    console.error('AI assistant error:', err);
    res.status(500).json({ error: 'PAYFLOW AI encountered an error querying your data.' });
  }
});

module.exports = router;
