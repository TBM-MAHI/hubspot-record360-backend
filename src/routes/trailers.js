import { Router } from 'express';
import { getCustomObjectRecord } from '../services/hubspot.js';
import { createUnit } from '../services/record360.js';

const router = Router();

const TRAILER_OBJECT_TYPE_ID = '2-63928455';

const emptyToNull = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());

function toYear(v) {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n >= 1800 && n <= 9999 ? n : null;
}

// HubSpot Trailer properties -> Record360 unit payload
export function mapTrailerToUnit(p) {
  const vin = emptyToNull(p.vin);
  const make = emptyToNull(p.make);
  const model = emptyToNull(p.model);
  const year = toYear(p.year);
  const serial = emptyToNull(p.reefer_serial_number);
  const category = emptyToNull(p.trailer_type);

  return {
    reference_number: emptyToNull(p.trailer_number),
    make,
    model,
    year,
    extended_data: {
      VIN: vin,
      MAKE: make,
      YEAR: year === null ? null : String(year),
      CATEGORY: category,
      'SERIAL NUMBER': serial,
    },
  };
}

async function handleTrailerCreated(event) {
  const { objectTypeId, objectId } = event;

  console.log(`Fetching HubSpot trailer record ${objectTypeId}/${objectId}`);
  const record = await getCustomObjectRecord(objectTypeId, objectId);
  console.log('Fetched trailer properties:', JSON.stringify(record.properties, null, 2));

  const unit = mapTrailerToUnit(record.properties);
  if (!unit.reference_number) {
    console.error(`Trailer ${objectId} has no trailer_number; skipping Record360 unit creation`);
    return;
  }

  console.log('Creating Record360 unit:', JSON.stringify(unit, null, 2));
  const result = await createUnit(unit);
  console.log(`Record360 create unit response (${result.status}):`, JSON.stringify(result.body, null, 2));

  if (!result.ok) {
    throw new Error(`Record360 create unit failed for trailer ${objectId}: ${result.status}`);
  }
}

// POST /webhooks/trailers - HubSpot custom object (Trailer) webhook
router.post('/', (req, res) => {
  const events = Array.isArray(req.body) ? req.body : [req.body];

  // Acknowledge right away: HubSpot retries if it doesn't get a 2xx within 5 seconds
  res.status(200).json({ received: true, count: events.length });

  for (const event of events) {
    if (event?.subscriptionType !== 'object.creation') {
      console.log(`Ignoring event ${event?.eventId}: subscriptionType=${event?.subscriptionType}`);
      continue;
    }
    if (event.objectTypeId !== TRAILER_OBJECT_TYPE_ID) {
      console.log(`Ignoring event ${event.eventId}: objectTypeId ${event.objectTypeId} is not the Trailer object`);
      continue;
    }
    if (!event.objectId) {
      console.error(`Event ${event.eventId} has no objectId`);
      continue;
    }

    handleTrailerCreated(event).catch((err) => {
      console.error(`Failed to process trailer creation (event ${event.eventId}, object ${event.objectId}):`, err.message);
    });
  }
});

export default router;
