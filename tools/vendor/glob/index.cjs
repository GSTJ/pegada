"use strict";

const current = require("glob");

// glob 7 options that glob 14 dropped or replaced.
const legacyOptions = [
  "nonull",
  "nosort",
  "nounique",
  "silent",
  "strict",
  "cache",
  "statCache",
  "symlinks",
  "realpathCache",
  "stat",
  "sync",
];

const options = (legacy) => {
  const next = { ...legacy };
  for (const key of legacyOptions) delete next[key];
  return next;
};

// glob 7 sorted results and returned the pattern itself for nonull.
const finish = (pattern, legacy, results) => {
  const list = legacy?.nosort
    ? results
    : results.sort((a, b) => a.localeCompare(b, "en"));
  return list.length === 0 && legacy?.nonull ? [pattern].flat() : list;
};

const sync = (pattern, legacy) => {
  if (typeof legacy === "function") {
    throw new TypeError("callback provided to sync glob");
  }
  return finish(pattern, legacy, current.globSync(pattern, options(legacy)));
};

const glob = (pattern, legacy, cb) => {
  if (typeof legacy === "function") {
    cb = legacy;
    legacy = {};
  }
  const pending = current
    .glob(pattern, options(legacy))
    .then((results) => finish(pattern, legacy, results));
  if (typeof cb === "function") {
    // Call back outside the promise chain, like glob 7, so a throwing callback
    // surfaces as an exception instead of an unhandled rejection.
    pending
      .then((results) => process.nextTick(cb, null, results))
      .catch((error) => process.nextTick(cb, error));
    return undefined;
  }
  return pending;
};

// glob 7 treated a brace set that expands to several patterns as magic.
const hasMagic = (pattern, legacy) =>
  current.hasMagic(pattern, { ...options(legacy), magicalBraces: true });

module.exports = Object.assign(glob, {
  glob,
  sync,
  hasMagic,
  escape: current.escape,
  unescape: current.unescape,
});
