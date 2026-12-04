import { describe, it, expect } from 'vitest'
import {
  ArkSettingsSchema,
  CreateServerRequestSchema,
  GameManifestSchema,
  VolumeMountSchema,
  maxRamFor,
  minRamFor,
} from '@lsm/shared'

const arkSettings = { game: 'ark', SERVER_PASSWORD: 'friends', ADMIN_PASSWORD: 'admin' }

const createRequest = (game_settings: Record<string, unknown>, ram_alloc_mb: number) => ({
  core_settings: {
    name: 'srv',
    game_container: game_settings.game,
    ram_alloc_mb,
    max_num_players: 5,
    created_by: 'me',
  },
  game_settings,
})

describe('ArkSettingsSchema', () => {
  it('applies defaults', () => {
    const parsed = ArkSettingsSchema.parse(arkSettings)
    expect(parsed.SERVER_MAP).toBe('TheIsland')
    expect(parsed.DISABLE_BATTLEYE).toBe(true)
    expect(parsed.GAME_MOD_IDS).toBe('')
  })

  it('requires a server password', () => {
    expect(ArkSettingsSchema.safeParse({ game: 'ark', ADMIN_PASSWORD: 'admin' }).success).toBe(false)
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, SERVER_PASSWORD: '' }).success).toBe(false)
  })

  it('requires an admin password', () => {
    expect(ArkSettingsSchema.safeParse({ game: 'ark', SERVER_PASSWORD: 'x' }).success).toBe(false)
  })

  it('accepts comma-separated workshop ids', () => {
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, GAME_MOD_IDS: '123,456' }).success).toBe(true)
  })

  it.each(['12,', 'abc', '1, 2'])('rejects malformed mod ids %j', (ids) => {
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, GAME_MOD_IDS: ids }).success).toBe(false)
  })

  it('rejects an unknown map', () => {
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, SERVER_MAP: 'Narnia' }).success).toBe(false)
  })

  it.each(['pw?ServerAdminPassword=x', 'two words', 'quo"te', "it's"])('rejects password %j that would break the launch URL', (pw) => {
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, SERVER_PASSWORD: pw }).success).toBe(false)
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, ADMIN_PASSWORD: pw }).success).toBe(false)
  })

  it('accepts passwords with the allowed symbols', () => {
    expect(ArkSettingsSchema.safeParse({ ...arkSettings, SERVER_PASSWORD: 'Dodo_lvl.5!@#%+-' }).success).toBe(true)
  })
})

describe('CreateServerRequestSchema game match', () => {
  it('rejects game_settings for a different game', () => {
    const req = { ...createRequest({ game: 'minecraft' }, 8192), core_settings: { ...createRequest({ game: 'minecraft' }, 8192).core_settings, game_container: 'ark' } }
    const result = CreateServerRequestSchema.safeParse(req)
    expect(result.success).toBe(false)
    expect(result.error!.issues.map(i => i.path)).toContainEqual(['game_settings', 'game'])
  })
})

describe('per-game RAM floor', () => {
  it('reports 8192 MB for ark and 0 for games without a floor', () => {
    expect(minRamFor('ark')).toBe(8192)
    expect(minRamFor('minecraft')).toBe(0)
  })

  it('rejects an ark server below 8 GB on the ram field', () => {
    const result = CreateServerRequestSchema.safeParse(createRequest(arkSettings, 4096))
    expect(result.success).toBe(false)
    expect(result.error!.issues[0].path).toEqual(['core_settings', 'ram_alloc_mb'])
  })

  it('accepts an ark server at 8 GB', () => {
    expect(CreateServerRequestSchema.safeParse(createRequest(arkSettings, 8192)).success).toBe(true)
  })

  it('leaves other games alone', () => {
    const mc = { game: 'minecraft' }
    expect(CreateServerRequestSchema.safeParse(createRequest(mc, 1024)).success).toBe(true)
  })
})

describe('VolumeMountSchema.subPath', () => {
  it('accepts a relative sub path', () => {
    expect(VolumeMountSchema.safeParse({ path: '/app', subPath: 'server/ShooterGame/Saved' }).success).toBe(true)
  })

  it('is optional', () => {
    expect(VolumeMountSchema.safeParse({ path: '/data' }).success).toBe(true)
  })

  it.each(['../x', 'a/../../x', '/abs', '..', ''])('rejects %j', (subPath) => {
    expect(VolumeMountSchema.safeParse({ path: '/app', subPath }).success).toBe(false)
  })
})

describe('GameManifestSchema.stopTimeoutSeconds', () => {
  const base = { image: 'img', env: [], worldVolumes: [] }

  it('is optional', () => {
    expect(GameManifestSchema.parse(base).stopTimeoutSeconds).toBeUndefined()
  })

  it('accepts a positive integer', () => {
    expect(GameManifestSchema.parse({ ...base, stopTimeoutSeconds: 300 }).stopTimeoutSeconds).toBe(300)
  })

  it('rejects zero', () => {
    expect(GameManifestSchema.safeParse({ ...base, stopTimeoutSeconds: 0 }).success).toBe(false)
  })
})

describe('per-game RAM cap', () => {
  it('allows 16 GB for ark and 12 GB for other games', () => {
    expect(maxRamFor('ark')).toBe(16384)
    expect(maxRamFor('minecraft')).toBe(12288)
  })

  it('accepts an ark server at 16 GB', () => {
    expect(CreateServerRequestSchema.safeParse(createRequest(arkSettings, 16384)).success).toBe(true)
  })

  it('rejects 16 GB for other games on the ram field', () => {
    const result = CreateServerRequestSchema.safeParse(createRequest({ game: 'minecraft' }, 16384))
    expect(result.success).toBe(false)
    expect(result.error!.issues[0].path).toEqual(['core_settings', 'ram_alloc_mb'])
    expect(result.error!.issues[0].message).toBe('minecraft can use at most 12 GB of RAM.')
  })
})
