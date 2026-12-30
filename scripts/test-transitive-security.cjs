const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { promisify } = require("node:util");

const expoRequire = createRequire(require.resolve("@expo/config/package.json"));
const modernGlob = expoRequire("glob");
const globRequire = createRequire(expoRequire.resolve("glob"));
const modernMinimatch = globRequire("minimatch");
assert.equal(globRequire("minimatch/package.json").version, "11.0.25");
const options = JSON.parse('{"__proto__":{"nocase":true}}');
const cachePattern = "pegada-own-proto-key";
assert.equal(
  new modernMinimatch.Minimatch(cachePattern, options).match(
    cachePattern.toUpperCase(),
  ),
  false,
);
assert.equal(
  modernMinimatch.minimatch(cachePattern.toUpperCase(), cachePattern, options),
  false,
);
assert.equal(
  modernMinimatch.minimatch(cachePattern.toUpperCase(), cachePattern),
  false,
);
console.log("PASS Expo matcher cache rejects own prototype options");

// expo-device and fbjs pin different lines. Check the parser each one loads.
for (const [consumer, version] of [
  ["expo-device", "0.7.42"],
  ["fbjs", "1.0.42"],
]) {
  const load = createRequire(require.resolve(`${consumer}/package.json`));
  assert.equal(load("ua-parser-js/package.json").version, version);
  const UAParser = load("ua-parser-js");
  const { device, os } = new UAParser(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
  ).getResult();
  assert.equal(device.type, "mobile");
  assert.equal(os.name, "iOS");
  console.log(`PASS ${consumer} ua-parser-js ${version} recognizes mobile iOS`);
}

const merge = require("deepmerge");
const forge = require("node-forge");

const keys = forge.pki.rsa.generateKeyPair(512);
const digest = forge.md.sha256.create();
digest.update("pegada-regression");
const signature = keys.privateKey.sign(digest);
assert.equal(keys.publicKey.verify(digest.digest().bytes(), signature), true);
console.log("PASS node-forge signature round trip");

// GHSA-w3gc-668g-rf8f: Windows batch commands that are quoted or contain
// separators skipped batch escaping before 7.1.1.
assert.equal(require("cross-spawn/package.json").version, "7.1.2");

// Null-prototype inputs bypassed the old source-key guard. Also protect the
// initial target copy and the independently shipped UMD entry point.
for (const deepmerge of [merge, require("deepmerge/dist/umd.js")]) {
  const poison = JSON.parse('{"__proto__":{"poisoned":true}}');
  for (const result of [
    deepmerge(Object.create(null), poison),
    deepmerge(poison, {}),
    deepmerge({}, { nested: poison }),
  ]) {
    assert.equal(result.poisoned, undefined);
    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.equal(result.nested?.poisoned, undefined);
  }
  assert.deepEqual(
    deepmerge({ a: [1], b: { x: 1 } }, { a: [2], b: { y: 2 } }),
    {
      a: [1, 2],
      b: { x: 1, y: 2 },
    },
  );
}

// Bound regressions in separate processes: a vulnerable parser must fail the
// check without freezing the test runner itself.
for (const [name, script] of [
  [
    "URI decoder",
    `const decode = require('decode-uri-component').default;
    let input = ''; for(let i=0;i<32000;i++) input += '%' + (i>>8).toString(16).padStart(2,'0') + '%' + (i%256).toString(16).padStart(2,'0') + 'x';
    decode(input + '%zz');`,
  ],
  [
    "Joi multiple emails",
    `const Joi = require('joi');
    if (!Joi.string().email({multiple:true}).validate(' '.repeat(200000)).error) process.exit(1);`,
  ],
  [
    "legacy minimatch",
    // test-exclude is a remaining minimatch 3 consumer. glob 7 now resolves to
    // tools/vendor/glob, so the hoisted minimatch can be the modern line.
    `const legacy = require('node:module').createRequire(require.resolve('test-exclude/package.json'));
    if (!legacy('minimatch/package.json').version.startsWith('3.')) process.exit(1);
    const source = require('node:fs').readFileSync(legacy.resolve('minimatch'));
    const sha = require('node:crypto').createHash('sha256').update(source).digest('hex');
    console.log('test-exclude minimatch installed SHA256 ' + sha);
    if (sha !== 'eb3f9437b022e70a4d64db166aa7e453186fc09943c034c0b71ac764e031acfd') process.exit(1);
    const {Minimatch} = legacy('minimatch');
    new Minimatch('**/../'.repeat(100), {optimizationLevel:2});
    if (!legacy('minimatch')('dog.jpg','*.{jpg,png}')) process.exit(1);
    if (legacy('minimatch')('dog.txt','*.{jpg,png}')) process.exit(1);
    const assert = require('node:assert/strict');
    assert.equal(legacy('minimatch')('dog.jpg', '{a,b}'.repeat(30)), false);`,
  ],
  [
    "modern minimatch",
    `const {createRequire}=require('node:module');
    const r=createRequire(require.resolve('@expo/config/package.json'));
    const {Minimatch}=createRequire(r.resolve('glob'))('minimatch');
    new Minimatch(Array(32000).fill('*').join('/'));
    try {new Minimatch('**/../'.repeat(100),{optimizationLevel:2});}
    catch(error) {if (!(error instanceof RangeError)) throw error;}`,
  ],
]) {
  const result = spawnSync(process.execPath, ["-e", script], { timeout: 2000 });
  process.stdout.write(result.stdout);
  assert.equal(result.status, 0, `${name}: ${result.error || result.stderr}`);
  console.log(`PASS ${name}`);
}
assert.equal(typeof modernMinimatch.minimatch, "function");

async function checkAbort() {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "pegada-glob-abort-"));
  try {
    for (let index = 0; index < 20; index++) {
      fs.mkdirSync(path.join(fixture, String(index)));
      fs.writeFileSync(path.join(fixture, String(index), "dog.txt"), "dog");
    }
    const controller = new AbortController();
    let reads = 0;
    const instrumentedFs = {
      ...fs,
      readdir: (...args) => {
        reads++;
        controller.abort(new Error("probe-abort"));
        return fs.readdir(...args);
      },
    };
    await assert.rejects(
      modernGlob.glob("**/*", {
        cwd: fixture,
        signal: controller.signal,
        fs: instrumentedFs,
      }),
      /probe-abort/,
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    assert.equal(reads, 1, "no directory traversal after cancellation");
    console.log("PASS glob cancellation stops traversal");
  } finally {
    fs.rmSync(fixture, { recursive: true });
  }
}
// glob 7 has no fixed release for GHSA-c6wh-w8c3-cv3g, so every glob 7
// consumer must resolve the adapter over the patched glob 14.
async function checkLegacyGlob() {
  for (const consumer of [
    "jest-config",
    "jest-runtime",
    "@jest/reporters",
    "test-exclude",
    "rimraf",
    "react-native",
  ]) {
    const fromConsumer = createRequire(
      require.resolve(`${consumer}/package.json`),
    );
    assert.equal(
      fromConsumer("glob/package.json").name,
      "@pegada/glob-compat",
      consumer,
    );
    const legacyGlob = fromConsumer("glob");
    const fromAdapter = createRequire(fromConsumer.resolve("glob"));
    assert.equal(fromAdapter("glob/package.json").version, "14.0.6");
    assert.equal(legacyGlob.__esModule, undefined);
  }
  const legacyGlob = createRequire(require.resolve("rimraf/package.json"))(
    "glob",
  );
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pegada-glob-{a,b}-"));
  try {
    for (const file of ["b.js", "a.js", "skip.log"]) {
      fs.writeFileSync(path.join(cwd, file), "");
    }
    // An absolute ignore must survive braces in cwd.
    const options = { cwd, root: cwd, ignore: "/skip.log" };
    assert.deepEqual(legacyGlob.sync("*", options), ["a.js", "b.js"]);
    const files = await promisify(legacyGlob)("*", options);
    assert.deepEqual(files, ["a.js", "b.js"]);
    assert.deepEqual(legacyGlob.sync("*.css", { cwd, nonull: true }), [
      "*.css",
    ]);
    assert.equal(legacyGlob.hasMagic("a{b,c}"), true);
    assert.equal(legacyGlob.hasMagic("plain.js"), false);
    console.log("PASS glob 7 consumers use the adapter over patched glob 14");
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
checkLegacyGlob().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

checkAbort().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function checkPongsAndSources() {
  const WebSocket = require("ws");
  const server = new WebSocket.Server({ host: "127.0.0.1", port: 0 });
  await new Promise((resolve) => {
    server.once("listening", resolve);
  });
  const connection = new Promise((resolve) => {
    server.once("connection", resolve);
  });
  const client = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
  const peer = await connection;
  await new Promise((resolve) => {
    client.once("open", resolve);
  });
  try {
    const received = new Promise((resolve) => {
      client.once("message", resolve);
    });
    peer.send("ordinary development traffic");
    const message = await received;
    assert.equal(message.toString(), "ordinary development traffic");
    for (let index = 0; index < 61; index++)
      peer._receiver.emit("ping", Buffer.alloc(125));
    assert.notEqual(peer.readyState, WebSocket.OPEN);
    assert.equal(peer._pendingAutoPongs, 60);
    console.log("PASS websocket traffic and bounded automatic pong queue");
  } finally {
    peer.terminate();
    client.terminate();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
  const { minify } = require("terser");
  const result = await minify(
    { "input.js": "console.log(1);" },
    {
      sourceMap: {
        content: {
          version: 3,
          sources: ["original.js"],
          names: [],
          mappings: "AAAA",
          sourcesContent: ["private source"],
        },
        includeSources: false,
      },
    },
  );
  assert.equal(JSON.parse(result.map).sourcesContent, undefined);
  assert.ok(result.code.includes("console.log"));
  console.log("PASS minifier excludes original source content when requested");
}
checkPongsAndSources().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
