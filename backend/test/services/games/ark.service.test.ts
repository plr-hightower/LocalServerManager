import { describe, it, expect } from 'vitest'
import { GameService } from '../../../src/services/games/ark.service.js'
import type { ServerSettingsS, ArkSettingsS } from '@lsm/shared'

const baseServer: ServerSettingsS = {
  core_settings: {
    server_id: 1,
    name: 'dino-island',
    game_container: 'ark',
    container_id: 'abc123def456abc123def456abc123def456abc123def456abc123def456abc1',
    ram_alloc_mb: 8192,
    max_num_players: 6,
    status: 'stopped',
    host_port: 7780,
    default_host_port: '7777',
    created_by: 'admin',
    created_at: new Date('2026-01-01'),
  },
  game_settings: {
    game: 'ark',
    SERVER_MAP: 'Ragnarok',
    SERVER_PASSWORD: 'friends',
    ADMIN_PASSWORD: 'boss',
    GAME_MOD_IDS: '',
    DISABLE_BATTLEYE: true,
  },
}

const withSettings = (over: Partial<ArkSettingsS>): ServerSettingsS => ({
  ...baseServer,
  game_settings: { ...baseServer.game_settings, ...over } as ArkSettingsS,
})

describe('GameService (ark)', () => {
  describe('ports', () => {
    it('defaults to 7777', () => {
      expect(GameService.getDefaultPort()).toBe('7777')
    })

    it('starts at 7777 when nothing is used', () => {
      expect(GameService.getHostPort(new Set())).toBe(7777)
    })

    it('skips a block whose query port (P+2) is taken', () => {
      expect(GameService.getHostPort(new Set([7779]))).toBe(7780)
    })

    it('skips a block whose raw port (P+1) is taken', () => {
      expect(GameService.getHostPort(new Set([7778]))).toBe(7780)
    })

    it('gives a second server the next block of three', () => {
      expect(GameService.getHostPort(new Set([7777, 7778, 7779]))).toBe(7780)
    })
  })

  describe('getGameManifest', () => {
    it('uses the pinned hermsi image', async () => {
      const m = await GameService.getGameManifest(baseServer)
      expect(m.image).toBe('hermsi/ark-server:latest-1796035238')
    })

    it('passes the game and query ports derived from host_port', async () => {
      const { env } = await GameService.getGameManifest(baseServer)
      expect(env).toContain('GAME_CLIENT_PORT=7780')
      expect(env).toContain('SERVER_LIST_PORT=7782')
    })

    it('leaves RCON at the image default (not published)', async () => {
      const { env } = await GameService.getGameManifest(baseServer)
      expect(env.some(e => e.startsWith('RCON_PORT='))).toBe(false)
    })

    it('maps core and game settings to env', async () => {
      const { env } = await GameService.getGameManifest(baseServer)
      expect(env).toEqual(expect.arrayContaining([
        'SESSION_NAME=dino-island',
        'SERVER_MAP=Ragnarok',
        'SERVER_PASSWORD=friends',
        'ADMIN_PASSWORD=boss',
        'MAX_PLAYERS=6',
        'DISABLE_BATTLEYE=true',
        'PUID=1000',
        'PGID=1000',
        'UPDATE_ON_START=true',
        'WARN_ON_STOP=false',
      ]))
    })

    it('pins the frozen pre-Aquatica Steam branch (server v358.24)', async () => {
      const { env } = await GameService.getGameManifest(baseServer)
      expect(env).toContain('BETA=preaquatica')
      expect(env.some(e => e.startsWith('BETA_ACCESSCODE='))).toBe(false)
    })

    it('renders DISABLE_BATTLEYE=false when BattlEye is wanted', async () => {
      const { env } = await GameService.getGameManifest(withSettings({ DISABLE_BATTLEYE: false }))
      expect(env).toContain('DISABLE_BATTLEYE=false')
    })

    it('omits GAME_MOD_IDS when no mods are set', async () => {
      const { env } = await GameService.getGameManifest(baseServer)
      expect(env.some(e => e.startsWith('GAME_MOD_IDS='))).toBe(false)
    })

    it('passes GAME_MOD_IDS when mods are set', async () => {
      const { env } = await GameService.getGameManifest(withSettings({ GAME_MOD_IDS: '731604991,1404697612' }))
      expect(env).toContain('GAME_MOD_IDS=731604991,1404697612')
    })

    it('publishes three UDP ports bound to themselves', async () => {
      const m = await GameService.getGameManifest(baseServer)
      expect(m.protocols).toEqual(['udp'])
      expect(m.extraPorts).toEqual([1, 2])
      expect(m.useHostPort).toBe(true)
    })

    it('roots the world at the Saved folder inside /app', async () => {
      const m = await GameService.getGameManifest(baseServer)
      expect(m.worldVolumes).toEqual([{ path: '/app', subPath: 'server/ShooterGame/Saved' }])
      expect(m.supportVolumes).toEqual([])
    })

    it('gives the world save five minutes on stop', async () => {
      const m = await GameService.getGameManifest(baseServer)
      expect(m.stopTimeoutSeconds).toBe(300)
    })
  })

  it('uses core max players', () => {
    expect(GameService.getMaxPlayers(baseServer.game_settings)).toBeNull()
  })

  it('owns files as the steam user', () => {
    expect(GameService.getFileOwner()).toEqual({ uid: 1000, gid: 1000 })
  })
})
