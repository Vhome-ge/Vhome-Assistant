// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const host = process.argv[2];
const origin = 'chrome-extension://' + 'a'.repeat(32) + '/';
function run(sender, data, length) {
  const payload = Buffer.from(data);
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(length ?? payload.length);
  const result = spawnSync(host, [sender], {
    input: Buffer.concat([prefix, payload]), timeout: 5000, windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

// Exercise the real binary without contacting GitHub or touching an installation.
const request = JSON.stringify({ action: 'unsupported' });
const result = run(origin, request);
assert.equal(result.status, 0);
assert.equal(result.stdout.readUInt32LE(), result.stdout.length - 4);
assert.deepEqual(JSON.parse(result.stdout.subarray(4).toString()), { state: 'error' });
console.log('PASS native host returns a framed JSON error');
for (const [name, sender, length] of [
  ['invalid origin', 'https://example.invalid/', undefined],
  ['oversized frame', origin, 1025],
  ['truncated frame', origin, request.length + 1],
]) {
  const rejected = run(sender, request, length);
  assert.equal(rejected.status, 1);
  assert.equal(rejected.stdout.length, 0);
  console.log('PASS native host rejects ' + name);
}
