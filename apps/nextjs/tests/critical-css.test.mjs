import assert from "node:assert/strict";
import { test } from "node:test";

import Critters from "critters";

test("Critters keeps styles that match the parsed document", async () => {
  // Critters extends Element.prototype. A second copy of domhandler leaves
  // the elements created by htmlparser2 without those methods.
  const critters = new Critters({ logLevel: "silent" });
  const html = await critters.process(
    "<html><head><style>.card{color:red}.unused{color:blue}</style></head>" +
      '<body><article class="card">Pegada</article></body></html>',
  );

  assert.match(html, /\.card\s*\{\s*color:\s*red/);
  assert.doesNotMatch(html, /\.unused/);
});
