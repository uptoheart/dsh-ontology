import { describe, it, expect } from 'vitest'
import { registerBuiltinApps } from '../apps/index.js'
import { DEFAULT_APP_ID, appIdOfSuite, getAppPack, listAppPacks } from '../kernel/app-registry.js'
import { mappingAxisOfKind } from '../shared-types.js'

describe('app registry', () => {
  it('注册内置应用包（幂等）', () => {
    registerBuiltinApps()
    registerBuiltinApps()
    const ids = listAppPacks().map(p => p.id)
    expect(ids).toContain('pcf')
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('旧套件缺省归属 pcf', () => {
    expect(DEFAULT_APP_ID).toBe('pcf')
    expect(appIdOfSuite(undefined)).toBe('pcf')
    expect(appIdOfSuite({})).toBe('pcf')
    expect(appIdOfSuite({ appId: 'custom-app' })).toBe('custom-app')
  })

  it('未声明的实体类型不参与 APQC 双轴映射', () => {
    expect(mappingAxisOfKind('CUSTOM_KIND' as never)).toBe('none')
    expect(mappingAxisOfKind('ENTITY')).toBe('domain')
    expect(mappingAxisOfKind('ACTIVITY')).toBe('process')
  })

  it('内置 PCF 应用包声明完整', () => {
    const pcf = getAppPack('pcf')
    expect(pcf).not.toBeNull()
    expect(pcf?.kinds.some(k => k.kind === 'ACTIVITY')).toBe(true)
    expect(pcf?.relations.some(r => r.type === 'REFERENCE')).toBe(true)
  })
})
