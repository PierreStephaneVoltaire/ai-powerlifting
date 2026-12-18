import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const credentialGuard = "if (!file/* fileEnv */.m.S3_ACCESS_KEY_ID || !file/* fileEnv */.m.S3_SECRET_ACCESS_KEY || !file/* fileEnv */.m.S3_BUCKET) throw new Error('S3 environment variables are not set completely, please check your env');";
const staticCredentialBlock = /credentials:\s*\{\s*accessKeyId: file\/\* fileEnv \*\/\.m\.S3_ACCESS_KEY_ID,\s*secretAccessKey: file\/\* fileEnv \*\/\.m\.S3_SECRET_ACCESS_KEY\s*\},\s*/;

export const patchS3Client = (bundle) => {
  if (!bundle.includes(credentialGuard) && !bundle.includes('S3_BUCKET must be set')) {
    throw new Error('expected exactly one upstream credential guard');
  }

  const guardCount = bundle.split(credentialGuard).length - 1;
  const staticCredentialCount = (bundle.match(new RegExp(staticCredentialBlock.source, 'g')) ?? []).length;

  if (guardCount === 0 && staticCredentialCount === 0) return bundle;
  assert.equal(guardCount, 1, 'expected exactly one upstream credential guard');
  assert.equal(staticCredentialCount, 1, 'expected exactly one upstream static credential block');

  return bundle
    .replace(credentialGuard, "if (!file/* fileEnv */.m.S3_BUCKET) throw new Error('S3_BUCKET must be set');")
    .replace(staticCredentialBlock, '');
};

const bundlePath = process.argv[2];

if (bundlePath) {
  const source = await readFile(bundlePath, 'utf8');
  await writeFile(bundlePath, patchS3Client(source));
}