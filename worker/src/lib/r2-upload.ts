export async function uploadObject(
  bucket: R2Bucket,
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<void> {
  await bucket.put(key, body, {
    httpMetadata: { contentType },
  });
}

export function getPublicUrl(publicBucketUrl: string, key: string): string {
  return `${publicBucketUrl}/${key}`;
}
