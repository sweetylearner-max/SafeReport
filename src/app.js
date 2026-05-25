const express = require('express');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const complaintRoutes = require('./routes/complaints');
const whatsappRoutes = require('./routes/whatsapp');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.use(cors({
  origin: '*',
  credentials: true ,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'SafeReport API', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/citizen', require('./routes/citizen'));

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 SafeReport backend running on port ${PORT}`);
  console.log(`📡 WhatsApp webhook: POST /api/whatsapp/webhook`);
  console.log(`🔐 Dashboard API: /api/complaints (JWT protected)`);
});

module.exports = app;