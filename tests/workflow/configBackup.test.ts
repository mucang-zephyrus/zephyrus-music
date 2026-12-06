import { webcrypto } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { decryptBackup, encryptBackup } from '@/utils/configBackupCrypto';
import {
  commitBackupChanges,
  mergeFields,
  sanitizeGeneral,
  sanitizePlayer,
  sanitizeRules
} from '@/utils/configBackupSchema';

describe('configuration archive', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
  });

  it('encrypts the whole payload with an independently generated key and IV', async () => {
    const payload = {
      accounts: [{ cookie: 'synthetic test session' }],
      general: { autoTheme: true }
    };
    const first = await encryptBackup(payload);
    const second = await encryptBackup(payload);
    expect(first.recoveryKey).not.toBe(second.recoveryKey);
    expect(JSON.parse(first.content).iv).not.toBe(JSON.parse(second.content).iv);
    expect(first.content).not.toContain(payload.accounts[0].cookie);
    expect(first.content).not.toContain(first.recoveryKey);
    await expect(decryptBackup(first.content, first.recoveryKey)).resolves.toEqual(payload);
    await expect(decryptBackup(first.content, second.recoveryKey)).rejects.toThrow();
    const envelope = JSON.parse(first.content);
    envelope.data = (envelope.data.startsWith('A') ? 'B' : 'A') + envelope.data.slice(1);
    await expect(decryptBackup(JSON.stringify(envelope), first.recoveryKey)).rejects.toThrow();
    envelope.version = 100;
    await expect(decryptBackup(JSON.stringify(envelope), first.recoveryKey)).rejects.toThrow(
      'Unsupported backup version'
    );
    await expect(decryptBackup('{', first.recoveryKey)).rejects.toThrow();
  });

  it('only applies recognised values and retains other device settings', () => {
    expect(
      mergeFields(
        { autoTheme: false, manualTheme: 'dark' },
        sanitizeGeneral({
          autoTheme: true,
          manualTheme: 'bad',
          arbitrary: 'secret',
          downloadPath: 'device-local'
        })
      )
    ).toEqual({ autoTheme: true, manualTheme: 'dark' });
    expect(
      sanitizePlayer({
        fontSize: 26,
        backgroundImage: 'image contents',
        customFontData: 'font contents'
      })
    ).toEqual({ fontSize: 26 });
    expect(
      sanitizeRules({
        'local:track1': {
          enabled: true,
          source: 'local',
          offset: 0,
          sections: ['outro:1:3', 'outro:1:3', 'climax:4:3'],
          assetId: 'local-asset'
        }
      })
    ).toEqual({
      'local:track1': {
        enabled: true,
        source: 'local',
        offset: 0,
        sections: ['outro:1:3'],
        assetId: 'local-asset'
      }
    });
  });

  it('preserves dynamic climax selection separately from a saved empty selection', () => {
    const rules = {
      'netease:10': { enabled: false, source: 'mv', offset: 2, sections: [], followClimax: true },
      'netease:11': { enabled: true, source: 'mv', offset: 0, sections: [] }
    };
    expect(sanitizeRules(rules)).toEqual(rules);
  });

  it('rolls back the local state if the IndexedDB transaction aborts', async () => {
    localStorage.setItem('general', 'old value');
    const changes = new Map([
      ['general', 'new value'],
      ['player', 'new setting']
    ]);
    await expect(
      commitBackupChanges(localStorage, changes, async () => {
        throw new Error('Aborted');
      })
    ).rejects.toThrow('Aborted');
    expect(localStorage.getItem('general')).toBe('old value');
    expect(localStorage.getItem('player')).toBeNull();
  });

  it('rolls back keys written before a storage quota error without attempting the rule transaction', async () => {
    const state = new Map([['general', 'original']]);
    const storage = {
      getItem: (key: string) => state.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === 'player') throw new Error('Quota');
        state.set(key, value);
      },
      removeItem: (key: string) => state.delete(key)
    } as unknown as Storage;
    const writeRules = vi.fn(async () => {});
    await expect(
      commitBackupChanges(
        storage,
        new Map([
          ['general', 'replacement'],
          ['player', 'new']
        ]),
        writeRules
      )
    ).rejects.toThrow('Quota');
    expect([...state]).toEqual([['general', 'original']]);
    expect(writeRules).not.toHaveBeenCalled();
  });
});
