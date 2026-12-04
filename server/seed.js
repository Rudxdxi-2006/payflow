require('dotenv').config();
const { initDb } = require('./database');
const { ensureDemoBusinessSeeded } = require('./services/seedService');

(async () => {
  await initDb();
  const id = await ensureDemoBusinessSeeded();
  console.log(`PAYFLOW demo business ready (business_id=${id}).`);
  console.log('Demo credentials:');
  console.log('  Owner:   demo@payflow.app / PayflowDemo123!');
  console.log('  Manager: manager@payflow.app / PayflowDemo123!');
  console.log('  Staff:   staff@payflow.app / PayflowDemo123!');
  process.exit(0);
})();
