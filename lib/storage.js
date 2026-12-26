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
    async scan(prefix) {
      const records = [];
      let cursor;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        for (const blob of page.blobs) {
          const record = await this.read(blob.pathname);
          if (record) records.push(record);
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return records;
    }
  };
}
