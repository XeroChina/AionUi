// Sanity-check GitHub Actions workflow YAML without pulling in a CI-only tool.
const fs = require('node:fs');
const yaml = require('js-yaml');

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: node scripts/validate-ci-workflows.js <workflow.yml> [...]');
  process.exit(2);
}

for (const file of files) {
  yaml.load(fs.readFileSync(file, 'utf8'));
  console.log('ok', file);
}
