import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const outZip = path.join(distDir, 'ota-bundle.zip');

if (!fs.existsSync(distDir)) {
  process.exit(0);
}

if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

if (process.platform === 'win32') {
  execSync(
    `powershell -NoProfile -Command "Compress-Archive -Path '${distDir}\\*' -DestinationPath '${outZip}' -Force"`,
    { stdio: 'inherit' }
  );
} else {
  execSync(`cd "${distDir}" && zip -rq "${outZip}" .`, { stdio: 'inherit' });
}

console.log(`Created OTA bundle: ${outZip}`);
