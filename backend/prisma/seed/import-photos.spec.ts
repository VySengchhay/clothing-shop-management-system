import { describe, expect, it } from 'vitest';
import { photoFiles } from './import-photos.js';

describe('photoFiles', () => {
  it('orders 1, 2 … 10 by number, keeps only images, skips hidden files', () => {
    expect(
      photoFiles(['10.jpg', '2.jpg', 'notes.txt', '1.jpg', '.DS_Store', 'side.png', '3.webp']),
    ).toEqual(['1.jpg', '2.jpg', '3.webp', '10.jpg', 'side.png']);
  });
});
