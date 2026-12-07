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

// POST /api/users/one_time_user (legacy API, token auth)
// Creates (or updates) a user that can create one inspection; R360 texts/emails the launch link.
export async function createOneTimeUser(payload) {
  const token = process.env.RECORD_360_TOKEN;
  if (!token) throw new Error('RECORD_360_TOKEN is not set');

  const res = await fetch('https://api.record360.com/api/users/one_time_user', {
    method: 'POST',
    headers: {
      Accept: 'application/json; version=1',
      'Content-Type': 'application/json',
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
