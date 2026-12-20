'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const inline = /<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi;
let match;
let count = 0;
const failures = [];

while ((match = inline.exec(html))) {
  if (/\\bsrc\\s*=/.test(match[1])) continue;
  count += 1;
  try {
    new vm.Script(match[2], { filename: 'index.html:inline-script-' + count });
  } catch (error) {
    failures.push(error);
  }
}

for (const file of ['hr-adjustments.js', 'leave-management.js', 'identity-ocr-enhancements.js']) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  try {
    new vm.Script(source, { filename: file });
  } catch (error) {
    failures.push(error);
  }
}

if (count < 2) failures.push(new Error('Expected inline application scripts were not found.'));
if (failures.length) {
  for (const error of failures) console.error(error.stack || error);
  process.exitCode = 1;
} else {
  console.log('Bella ERP JavaScript syntax check passed (' + count + ' inline scripts + 3 external modules).');
}
