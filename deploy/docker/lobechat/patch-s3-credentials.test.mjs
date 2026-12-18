import assert from 'node:assert/strict';
import test from 'node:test';

import { patchS3Client } from './patch-s3-credentials.mjs';

const upstreamS3Client = `
if (!file/* fileEnv */.m.S3_ACCESS_KEY_ID || !file/* fileEnv */.m.S3_SECRET_ACCESS_KEY || !file/* fileEnv */.m.S3_BUCKET) throw new Error('S3 environment variables are not set completely, please check your env');
this.bucket = file/* fileEnv */.m.S3_BUCKET;
this.client = new client_s3_.S3Client({
    credentials: {
        accessKeyId: file/* fileEnv */.m.S3_ACCESS_KEY_ID,
        secretAccessKey: file/* fileEnv */.m.S3_SECRET_ACCESS_KEY
    },
    endpoint: file/* fileEnv */.m.S3_ENDPOINT,
    forcePathStyle: file/* fileEnv */.m.S3_ENABLE_PATH_STYLE,
    region: file/* fileEnv */.m.S3_REGION || DEFAULT_S3_REGION,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED'
});
`;

test('allows AWS SDK web identity credentials while requiring an upload bucket', () => {
  const patched = patchS3Client(upstreamS3Client);

  assert.match(patched, /if \(!file\/\* fileEnv \*\/\.m\.S3_BUCKET\) throw new Error\('S3_BUCKET must be set'\)/);
  assert.doesNotMatch(patched, /file\/\* fileEnv \*\/\.m\.S3_ACCESS_KEY_ID/);
  assert.doesNotMatch(patched, /file\/\* fileEnv \*\/\.m\.S3_SECRET_ACCESS_KEY/);
  assert.match(patched, /new client_s3_\.S3Client\(\{\s*endpoint:/);
  assert.match(patched, /forcePathStyle: file\/\* fileEnv \*\/\.m\.S3_ENABLE_PATH_STYLE/);
  assert.match(patched, /region: file\/\* fileEnv \*\/\.m\.S3_REGION/);
});

test('is idempotent for a previously patched bundle', () => {
  const patched = patchS3Client(upstreamS3Client);

  assert.equal(patchS3Client(patched), patched);
});

test('rejects an unknown upstream bundle instead of silently shipping it', () => {
  assert.throws(() => patchS3Client('different LobeChat bundle'), /expected exactly one upstream credential guard/);
});