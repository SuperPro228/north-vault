// Enable the Cloud Firestore API with the existing Firebase CLI session.
// Credentials stay in memory and are never printed or written by this script.
const fs = require('node:fs');
const path = require('node:path');
const project = process.argv[2];
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '')) throw new Error('Invalid project ID');
const cache = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
const candidates = fs.readdirSync(cache).map(n => path.join(cache, n, 'node_modules', 'firebase-tools', 'lib', 'auth.js'));
const authPath = candidates.find(p => fs.existsSync(p));
if (!authPath) throw new Error('Run npx firebase-tools login first');
const auth = require(authPath);
async function main() {
  const account = auth.getGlobalDefaultAccount();
  if (!account) throw new Error('Sign in to Firebase CLI first');
  const token = await auth.getAccessToken(account.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform']);
  const headers = { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' };
  const base = 'https://serviceusage.googleapis.com/v1/';
  async function request(url, options) {
    const response = await fetch(url, { ...options, headers });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message || 'Service Usage request failed');
    return body;
  }
  let operation = await request(base + 'projects/' + project + '/services/firestore.googleapis.com:enable', { method: 'POST', body: '{}' });
  for (let i = 0; !operation.done && i < 90; i++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    operation = await request(base + operation.name, { method: 'GET' });
  }
  if (operation.error) throw new Error(operation.error.message);
  if (!operation.done) throw new Error('Timed out enabling Firestore API');
  console.log('Cloud Firestore API enabled.');
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
