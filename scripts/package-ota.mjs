import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

const distDir = path.resolve('dist');
const outZip = path.join(distDir, 'ota-bundle.zip');
const versionJsonPath = path.join(distDir, 'version.json');

if (!fs.existsSync(distDir)) {
  process.exit(0);
}

if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

const zip = new AdmZip();
zip.addLocalFolder(distDir);
zip.writeZip(outZip);

const zipBytes = fs.readFileSync(outZip);
const checksum = crypto.createHash('sha256').update(zipBytes).digest('hex');

if (fs.existsSync(versionJsonPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
    manifest.checksum = checksum;
    fs.writeFileSync(versionJsonPath, JSON.stringify(manifest, null, 2) + '\n');
  } catch {
    // Ignore malformed version.json
  }
}

console.log(`Created OTA bundle: ${outZip} (sha256: ${checksum})`);
