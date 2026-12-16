Minimatch 3.1.5 source and ISC license from the npm release. The only source change reads the named `expand` export from the bounded brace-expansion 5 dependency.

This local package replaces the registry patch because fresh pnpm 11 hoisted installs failed while importing the patched package at nested consumer locations. `scripts/test-transitive-security.cjs` verifies the actual test-exclude consumer bytes, matching behavior and expansion limits.

Source: https://registry.npmjs.org/minimatch/-/minimatch-3.1.5.tgz

Tarball SHA256: `d81817ecf72de3c8c5d3724407752d943c9e1a42af5c437d9cb923be8a72c648`.
