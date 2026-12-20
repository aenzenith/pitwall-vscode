import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, expect, it, vi } from 'vitest';

import { Registry } from '../registry';

vi.mock('fs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fs')>();

    return { ...actual, fsyncSync: vi.fn(actual.fsyncSync), renameSync: vi.fn(actual.renameSync) };
});

const synced = vi.mocked(fs.fsyncSync);
const renamed = vi.mocked(fs.renameSync);

let root: string;
let registry: Registry | undefined;

afterEach(() => {
    registry?.dispose();
    registry = undefined;
    synced.mockClear();
    renamed.mockClear();
    fs.rmSync(root, { recursive: true, force: true });
});

// Taşımadan önce senkronlanmayan bir liste elektrik kesintisinde NUL baytlarla dolabilir ve
// favoriler geri gelmez. Sık yazılan pencere ve pid kayıtları ise senkronlanmaz.
it('yalnız favorites.json yerine taşınmadan önce diske senkronlanır', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pitwall-durable-'));
    registry = new Registry(root, 'test');
    registry.recordPids([{ path: '/p/a', pid: 1 }]);

    expect(renamed.mock.calls.map(([, to]) => path.basename(path.dirname(String(to))))).toEqual(['windows', 'pids']);
    expect(synced).not.toHaveBeenCalled();
    renamed.mockClear();

    expect(registry.toggleFavorite({ path: '/p/a', name: 'a' })).toBe(true);
    expect(renamed.mock.calls.map(([, to]) => to)).toEqual([path.join(root, 'favorites.json')]);
    expect(synced.mock.invocationCallOrder[0]).toBeLessThan(renamed.mock.invocationCallOrder[0]);
    expect(registry.readFavorites()).toEqual([{ path: '/p/a', name: 'a' }]);
});

it('senkronlanamayan liste yazılmaz, eskisi kalır', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pitwall-durable-'));
    registry = new Registry(root, 'test');
    registry.toggleFavorite({ path: '/p/a', name: 'a' });
    synced.mockImplementationOnce(() => {
        throw new Error('EIO');
    });

    expect(registry.toggleFavorite({ path: '/p/b', name: 'b' })).toBe(false);
    expect(registry.readFavorites()).toEqual([{ path: '/p/a', name: 'a' }]);
    expect(fs.readdirSync(root).filter((name) => name.endsWith('.tmp'))).toEqual([]);
});
