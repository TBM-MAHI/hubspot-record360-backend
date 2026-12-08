import { Router } from 'express';

const router = Router();

// POST /inspection - Record360 inspection webhook (logging only for now)
router.post('/', (req, res) => {
  console.log('--- Record360 inspection webhook received ---');
  console.log('Time:', new Date().toISOString());
  console.log('Content-Type:', req.get('content-type') || '(none)');
  console.log('Body:', JSON.stringify(req.body, null, 2));
  if (!req.body || Object.keys(req.body).length === 0) {
    console.log('Raw body:', req.rawBody || '(empty)');
  }

  res.status(200).json({ received: true });
});

export default router;
