import { expect, test } from 'vitest';
import { albumName, readAlbumLink } from '../../src/utils/album.js';

test('a shared album link is found in pasted text', () => {
  expect(readAlbumLink('Goa trip! https://photos.app.goo.gl/AbC123 see you').url).toBe('https://photos.app.goo.gl/AbC123');
  expect(readAlbumLink('https://photos.google.com/share/AF1?key=k').url).toBe('https://photos.google.com/share/AF1?key=k');
  expect(albumName(readAlbumLink('https://drive.google.com/drive/folders/1a?usp=sharing').url)).toBe('Google Drive');
});
test('private and unrelated links are explained', () => {
  expect(readAlbumLink('https://photos.google.com/u/0/album/AF1').problem).toBe('private');
  expect(readAlbumLink('https://example.com/a').problem).toBe('unknown');
  expect(readAlbumLink('https://photos.app.goo.gl.evil.example/x').problem).toBe('unknown');
});
