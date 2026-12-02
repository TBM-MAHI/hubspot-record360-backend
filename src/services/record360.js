const R360_BASE_URL = 'https://api.record360.com/v3';

function authHeaders() {
  const keyId = process.env.RECORD_360_KEYID;
  const keySecret = process.env.RECORD_360_API;
  if (!keyId || !keySecret) throw new Error('RECORD_360_KEYID / RECORD_360_API are not set');
  return { 'api-key-id': keyId, 'api-key-secret': keySecret };
}

// POST /v3/units - https://docs.record360.com/reference/createunit
export async function createUnit(unit) {
  const res = await fetch(`${R360_BASE_URL}/units`, {
    method: 'POST',
    headers: {
      ...authHeaders(),
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify(unit),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
