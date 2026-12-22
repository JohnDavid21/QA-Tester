import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = process.env.QA_DATA_DIR ? path.resolve(process.env.QA_DATA_DIR) : path.join(ROOT, 'data');
export const SHOTS = path.join(DATA, 'screenshots');
export const TMP = path.join(DATA, 'tmp');
for (const dir of [DATA, SHOTS, TMP]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
