import { get, put, list } from '@vercel/blob';

export function createBlobStore() {
  return {
    async read(path) {
      const result = await get(path, { access: 'private', useCache: false });
      if (!result || result.statusCode === 404) return null;
      if (result.statusCode !== 200 || !result.stream) throw new Error('Storage read failed.');
      return JSON.parse(await new Response(result.stream).text());
    },
    async write(path, value) {
      await put(path, JSON.stringify(value), {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: false
      });
    },
    async latest(prefix) {
      const page = await list({ prefix, limit: 1 });
      if (!page.blobs.length) return null;
      const record = await this.read(page.blobs[0].pathname);
      if (!record) throw new Error('Latest snapshot is not readable yet.');
      return record;
    },
    async scan(prefix) {
      const records = [];
      let cursor;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        for (let i = 0; i < page.blobs.length; i += 10) {
          const batch = page.blobs.slice(i, i + 10);
          const values = await Promise.all(batch.map(blob => this.read(blob.pathname)));
          records.push(...values.filter(Boolean));
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return records;
    }
  };
}
