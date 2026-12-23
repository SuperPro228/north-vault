import test from 'node:test';
import assert from 'node:assert/strict';
import { newWallet, seal, unseal, validateVault } from '../src/vault.js';

test('encrypted vault round trip and rejection of incorrect passwords', async () => {
  const wallet = newWallet();
  const vault = await seal(wallet.privateKey, 'a long test password');
  assert.equal(JSON.stringify(vault).includes(wallet.privateKey), false);
  assert.equal((await unseal(vault, 'a long test password')).address, wallet.address);
  await assert.rejects(unseal(vault, 'wrong password'));
  const damaged = { ...vault, ciphertext: (vault.ciphertext[0] === 'A' ? 'B' : 'A') + vault.ciphertext.slice(1) };
  await assert.rejects(unseal(damaged, 'a long test password'));
});
test('rejects invalid vaults and weak passwords', async () => {
  assert.throws(() => validateVault({ version: 1 }));
  await assert.rejects(seal(newWallet().privateKey, 'short'));
});
