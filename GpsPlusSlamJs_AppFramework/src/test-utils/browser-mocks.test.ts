/**
 * Browser mock tests.
 *
 * Why these tests matter:
 * - Mock geolocation serializers should match native browser behavior closely.
 * - Returning plain data keeps snapshots and debug logging predictable.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import {
  createMockGeoPosition,
  MockOPFSDirectoryHandle,
} from './browser-mocks';

describe('browser mocks', () => {
  describe('createMockGeoPosition', () => {
    it('returns plain data from geolocation serializers', () => {
      // Why this test matters: native GeolocationPosition serializers return
      // serializable data objects, not the original live instances.
      const position = createMockGeoPosition(50, 8.27, 100, 5);

      const coordsJson = position.coords.toJSON();
      const positionJson = position.toJSON();

      expect(coordsJson).toEqual({
        latitude: 50,
        longitude: 8.27,
        altitude: 100,
        accuracy: 5,
        altitudeAccuracy: 5,
        heading: null,
        speed: null,
      });
      expect(coordsJson).not.toBe(position.coords);
      expect('toJSON' in (coordsJson as object)).toBe(false);

      expect(positionJson).toEqual({
        coords: coordsJson,
        timestamp: position.timestamp,
      });
      expect(positionJson).not.toBe(position);
      expect('toJSON' in (positionJson as object)).toBe(false);
      expect(JSON.parse(JSON.stringify(position))).toEqual(positionJson);
    });
  });

  describe('MockOPFSDirectoryHandle.removeEntry', () => {
    it('takes a folder with something in it only when told to', async () => {
      // Why this test matters: a browser refuses to delete a folder that is
      // not empty. A fake that does it anyway keeps code green that leaves
      // recordings behind on every phone.
      const root = new MockOPFSDirectoryHandle('root');
      const folder = await root.getDirectoryHandle('a', { create: true });
      await folder.getFileHandle('one.txt', { create: true });
      await expect(root.removeEntry('a')).rejects.toThrow('not empty');
      await expect(
        root.removeEntry('a', { recursive: false })
      ).rejects.toMatchObject({ name: 'InvalidModificationError' });
      await expect(root.getDirectoryHandle('a')).resolves.toBe(folder);
      await root.removeEntry('a', { recursive: true });
      await expect(root.getDirectoryHandle('a')).rejects.toThrow('not found');
    });

    it('takes a file and an empty folder without being told', async () => {
      const root = new MockOPFSDirectoryHandle('root');
      await root.getDirectoryHandle('empty', { create: true });
      await root.getFileHandle('one.txt', { create: true });
      await root.removeEntry('empty');
      await root.removeEntry('one.txt');
      await expect(root.getDirectoryHandle('empty')).rejects.toThrow();
      await expect(root.getFileHandle('one.txt')).rejects.toThrow();
    });
  });
});
