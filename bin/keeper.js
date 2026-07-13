#!/usr/bin/env node
// Repo Keeper CLI entry.
import { run } from '../src/cli.js';

run(process.argv.slice(2))
  .then((code) => process.exit(code ?? 0))
  .catch((err) => {
    console.error(`keeper: ${err?.message || err}`);
    process.exit(1);
  });
