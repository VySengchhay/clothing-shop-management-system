import { AppLogger } from './app-logger.js';

describe('AppLogger (JSON)', () => {
  it('adds a Cloud Logging severity to each line', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const writeErr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const logger = new AppLogger({ json: true, colors: false });
      logger.log('hello', 'Test');
      logger.warn('careful', 'Test');
      logger.error('broken', undefined, 'Test');
      const lines = [...write.mock.calls, ...writeErr.mock.calls].map(([line]) =>
        JSON.parse(String(line)),
      );
      expect(lines.map((l) => [l.message, l.severity])).toEqual(
        expect.arrayContaining([
          ['hello', 'INFO'],
          ['careful', 'WARNING'],
          ['broken', 'ERROR'],
        ]),
      );
    } finally {
      write.mockRestore();
      writeErr.mockRestore();
    }
  });
});
