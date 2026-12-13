import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withDisableAndroidBackup = require('./withDisableAndroidBackup')

describe('withDisableAndroidBackup Expo config plugin', () => {
  it('sets allowBackup=false, fullBackupContent, dataExtractionRules, and tools:replace on AndroidManifest and writes exclude-all XML files', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tailpay-backup-plugin-'))
    try {
      const baseConfig = {
        mods: {},
        name: 'tailpay',
        slug: 'tap-swap-pay',
      }
      const updated = withDisableAndroidBackup(baseConfig)

      // Execute the registered android manifest mod directly
      const manifestMod = updated.mods.android.manifest
      const manifestResult = await manifestMod({
        modRequest: { platformProjectRoot: tmpDir },
        modResults: {
          manifest: {
            $: {},
            application: [
              {
                $: {
                  'android:allowBackup': 'true',
                  'android:name': '.MainApplication',
                },
              },
            ],
          },
        },
      })

      const appAttrs = manifestResult.modResults.manifest.application[0].$
      expect(appAttrs['android:allowBackup']).toBe('false')
      expect(appAttrs['android:fullBackupContent']).toBe('@xml/no_backup_rules')
      expect(appAttrs['android:dataExtractionRules']).toBe('@xml/data_extraction_rules')
      expect(appAttrs['tools:replace']).toContain('android:allowBackup')
      expect(appAttrs['tools:replace']).toContain('android:fullBackupContent')
      expect(appAttrs['tools:replace']).toContain('android:dataExtractionRules')

      // Execute the registered dangerous mod directly and check XML files
      const dangerousMod = updated.mods.android.dangerous
      await dangerousMod({
        modRequest: { platformProjectRoot: tmpDir },
        modResults: null,
      })

      const xmlDir = path.join(tmpDir, 'app', 'src', 'main', 'res', 'xml')
      const fullBackupXml = await fs.readFile(path.join(xmlDir, 'no_backup_rules.xml'), 'utf8')
      const extractionXml = await fs.readFile(path.join(xmlDir, 'data_extraction_rules.xml'), 'utf8')

      expect(fullBackupXml).toContain('<full-backup-content>')
      expect(fullBackupXml).toContain('<exclude domain="root" path="." />')
      expect(fullBackupXml).toContain('<exclude domain="sharedpref" path="." />')
      expect(extractionXml).toContain('<cloud-backup>')
      expect(extractionXml).toContain('<device-transfer>')
      expect(extractionXml).toContain('<exclude domain="database" path="." />')
    } finally {
      await fs.rm(tmpDir, { force: true, recursive: true })
    }
  })

  it('is wired in app.json plugins list', async () => {
    const appJson = JSON.parse(await fs.readFile(path.resolve(__dirname, '..', 'app.json'), 'utf8'))
    expect(appJson.expo.plugins).toContain('./plugins/withDisableAndroidBackup')
  })
})
