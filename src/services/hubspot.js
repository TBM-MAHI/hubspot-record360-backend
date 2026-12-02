const HUBSPOT_BASE_URL = 'https://api.hubapi.com';

export const TRAILER_PROPERTIES = [
  'vin',
  'make',
  'model',
  'year',
  'reefer_serial_number',
  'trailer_number',
  'trailer_type',
];

// GET a single custom object record with the requested properties
export async function getCustomObjectRecord(objectTypeId, objectId, properties = TRAILER_PROPERTIES) {
  const token = process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token) throw new Error('HUBSPOT_ACCESS_TOKEN is not set');

  const url = new URL(`${HUBSPOT_BASE_URL}/crm/v3/objects/${objectTypeId}/${objectId}`);
  url.searchParams.set('properties', properties.join(','));

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const body = await res.json().catch(() => null);

  if (!res.ok) {
    const err = new Error(`HubSpot GET ${objectTypeId}/${objectId} failed: ${res.status} ${JSON.stringify(body)}`);
    err.status = res.status;
    throw err;
  }
  return body;
}
