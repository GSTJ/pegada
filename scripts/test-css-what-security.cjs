const assert = require("node:assert/strict");
const { createRequire } = require("node:module");

// Resolve from the SVG optimizer used by react-native-svg-transformer. Checking
// a separately installed parser would miss an unpatched nested dependency.
const svgoRequire = createRequire(require.resolve("svgo"));
const selectRequire = createRequire(svgoRequire.resolve("css-select"));
const parser = selectRequire("css-what");
assert.equal(
  svgoRequire.resolve("css-what"),
  selectRequire.resolve("css-what"),
);

const nested = `${":not(".repeat(10000)}a${")".repeat(10000)}`;
assert.doesNotThrow(() => parser.parse(nested));
console.log("PASS installed css-select parser handles 10,000 nested selectors");

let ast = [[{ type: "tag", name: "a", namespace: null }]];
for (let i = 0; i < 10000; i++) {
  ast = [[{ type: "pseudo", name: "not", data: ast }]];
}
assert.equal(parser.stringify(ast), nested);
console.log("PASS installed SVGO stringifier handles 10,000 nested selectors");

assert.throws(() => parser.parse(".scope }body{color:red}x"));
assert.equal(
  parser.stringify(parser.parse(String.raw`.scope\{\} body`)),
  String.raw`.scope\{\} body`,
);
console.log(
  "PASS raw CSS rule delimiters rejected and escaped delimiters preserved",
);

// Keep the existing CommonJS consumers working across the parser's major bump.
const select = svgoRequire("css-select");
const { parseDocument } = require("htmlparser2");

const document = parseDocument(
  '<svg><path class="keep"/><path class="drop"/></svg>',
);
assert.equal(
  select.selectAll("svg > path.keep:not(.drop)", document).length,
  1,
);
assert.equal(select.selectAll("svg > path.missing", document).length, 0);
const { optimize } = require("svgo");

const result = optimize(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><style>.red{fill:red}</style><path class="red" d="M0 0h10v10H0z"/></svg>',
);
assert.equal(result.error, undefined);
assert.match(result.data, /style="fill:red"/);
assert.doesNotMatch(result.data, /<style/);
console.log("PASS real css-select matching and SVGO stylesheet optimization");
