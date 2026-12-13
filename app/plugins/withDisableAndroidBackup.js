const fs = require('node:fs/promises')
const path = require('node:path')
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins')

const FULL_BACKUP_CONTENT_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <exclude domain="root" path="." />
  <exclude domain="file" path="." />
  <exclude domain="database" path="." />
  <exclude domain="sharedpref" path="." />
  <exclude domain="external" path="." />
</full-backup-content>
`

const DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
  </cloud-backup>
  <device-transfer>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
  </device-transfer>
</data-extraction-rules>
`

/**
 * Expo config plugin that disables Android cloud backup and device-to-device transfer:
 * - Sets `android:allowBackup="false"`
 * - Wires `android:fullBackupContent="@xml/no_backup_rules"` (API < 31)
 * - Wires `android:dataExtractionRules="@xml/data_extraction_rules"` (API 31+)
 * - Writes both XML rule files excluding every backup domain
 */
function withDisableAndroidBackup(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults
    manifest.manifest.$ = manifest.manifest.$ || {}
    manifest.manifest.$['xmlns:tools'] = manifest.manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools'

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest)
    app.$['android:allowBackup'] = 'false'
    app.$['android:fullBackupContent'] = '@xml/no_backup_rules'
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules'

    const existingReplace = (app.$['tools:replace'] || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const requiredReplace = ['android:allowBackup', 'android:fullBackupContent', 'android:dataExtractionRules']
    for (const attr of requiredReplace) {
      if (!existingReplace.includes(attr)) {
        existingReplace.push(attr)
      }
    }
    app.$['tools:replace'] = existingReplace.join(',')
    return mod
  })

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const xmlDir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml')
      await fs.mkdir(xmlDir, { recursive: true })
      await Promise.all([
        fs.writeFile(path.join(xmlDir, 'no_backup_rules.xml'), FULL_BACKUP_CONTENT_XML, 'utf8'),
        fs.writeFile(path.join(xmlDir, 'data_extraction_rules.xml'), DATA_EXTRACTION_RULES_XML, 'utf8'),
      ])
      return mod
    },
  ])

  return config
}

module.exports = withDisableAndroidBackup
module.exports.FULL_BACKUP_CONTENT_XML = FULL_BACKUP_CONTENT_XML
module.exports.DATA_EXTRACTION_RULES_XML = DATA_EXTRACTION_RULES_XML
