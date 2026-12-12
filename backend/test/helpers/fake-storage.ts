/** In-memory stand-in for StorageService (S3) in e2e tests. */
export class FakeStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  enabled = true;
  publicBaseUrl: string | undefined = undefined;
  failNextPut = false;

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error('S3 is down');
    }
    this.objects.set(key, { body, contentType });
  }

  async deleteMany(keys: string[]): Promise<void> {
    for (const key of keys) this.objects.delete(key);
  }

  async signedUrl(key: string): Promise<string> {
    return `http://localhost:9000/test-bucket/${key}?X-Amz-Signature=fake`;
  }
}
