import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

const distDir = path.resolve('dist');
const outZip = path.join(distDir, 'ota-bundle.zip');

if (!fs.existsSync(distDir)) {
  process.exit(0);
}

if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

const zip = new AdmZip();
zip.addLocalFolder(distDir);
zip.writeZip(outZip);

console.log(`Created OTA bundle: ${outZip}`);
