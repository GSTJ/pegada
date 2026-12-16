const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");

// Exercise both major lines through their installed build-tool consumers.
for (const [consumer, version] of [
  ["@babel/core", "6.3.2"],
  ["@expo/config", "7.8.6"],
]) {
  const consumerRequire = createRequire(require.resolve(consumer));
  const modulePath = consumerRequire.resolve("semver");
  assert.equal(consumerRequire("semver/package.json").version, version);
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    const assert = require('node:assert/strict');
    const semver = require(${JSON.stringify(modulePath)});
    for (const prefix of ['=', 'v']) {
      assert.equal(semver.validRange(prefix.repeat(128000) + '!'), null);
    }
    assert.equal(semver.satisfies('1.5.0', '^1.2.3'), true);
    assert.equal(semver.satisfies('2.0.0', '^1.2.3'), false);
  `,
    ],
    { timeout: 3000, encoding: "utf8" },
  );
  assert.equal(result.error, undefined, `${consumer}: ${result.error}`);
  assert.equal(result.status, 0, result.stderr);
  console.log(
    `PASS ${consumer} semver ${version} bounds adversarial ranges and preserves valid comparisons`,
  );
}
