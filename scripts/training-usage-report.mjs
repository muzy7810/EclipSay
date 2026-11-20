import { readFileSync, writeFileSync } from 'node:fs';
import { jsonScalar } from './data/cloud.mjs';
import { formatUsageCsv } from './data/training-usage-report.mjs';

const [target, output, ...extra] = process.argv.slice(2);
if (target !== '--production' || !output || !output.toLowerCase().endsWith('.csv') || extra.length) {
  console.error('Usage: node scripts/training-usage-report.mjs --production <new-file.csv>');
  process.exitCode = 1;
} else {
  try {
    const reportSql = readFileSync(new URL('./data/training-usage-report.sql', import.meta.url), 'utf8');
    const csv = formatUsageCsv(jsonScalar(reportSql));
    writeFileSync(output, csv, { flag: 'wx', mode: 0o600 });
    console.log('Training usage CSV created.');
  } catch {
    console.error('Could not export training usage. Check CloudBase CLI access and choose a new writable output file. Database details were withheld.');
    process.exitCode = 1;
  }
}
