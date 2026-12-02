const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { transform, loadBindings } = require('next/dist/build/swc');
const bindings = loadBindings();
async function load(provider) {
  await bindings;
  const { code } = await transform(fs.readFileSync(path.join(__dirname, '../lib/action-key.ts'), 'utf8'), {
    filename: 'action-key.ts', jsc: { target: 'es2022', parser: { syntax: 'typescript' } }, module: { type: 'commonjs' },
  });
  const context = { crypto: provider, module: { exports: {} } };
  context.exports = context.module.exports;
  vm.runInNewContext(code, context);
  return context.module.exports.createActionKey;
}
const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
test('uses native randomUUID with the correct Crypto receiver', async () => {
  const provider = { randomUUID() { assert.equal(this, provider); return '00000000-0000-4000-8000-000000000001'; } };
  assert.equal((await load(provider))(), '00000000-0000-4000-8000-000000000001');
});
test('missing randomUUID produces an RFC UUID v4 from getRandomValues', async () => {
  const create = await load({ getRandomValues(bytes) { for (let i = 0; i < bytes.length; i++) bytes[i] = i; return bytes; } });
  assert.equal(create(), '00010203-0405-4607-8809-0a0b0c0d0e0f');
});
test('fallback keys have valid version/variant bits and are distinct', async () => {
  const create = await load({ getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  const keys = new Set();
  for (let i = 0; i < 1000; i++) { const key = create(); assert.match(key, pattern); keys.add(key); }
  assert.equal(keys.size, 1000);
});
test('unavailable cryptography reports a useful error instead of a TypeError', async () => {
  for (const provider of [undefined, {}]) assert.throws(await load(provider), /cannot create a submission key/);
});
