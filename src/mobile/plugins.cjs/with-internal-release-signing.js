const { withAppBuildGradle } = require('@expo/config-plugins')
const fs = require('node:fs')
const path = require('node:path')

function readSigningProperties(root) {
  const file = path.join(root, 'mobile-release.properties')
  if (!fs.existsSync(file)) return {}
  const properties = {}
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = /^\s*([\w-]+)\s*=\s*(.*)$/.exec(line)
    if (!match) continue
    properties[match[1]] = match[2].trim()
  }
  return properties
}

function withInternalReleaseSigning(config) {
  const storeFile =
    process.env.MOBILE_RELEASE_STORE_FILE ?? readSigningProperties(process.cwd()).MOBILE_RELEASE_STORE_FILE
  const storePassword = process.env.MOBILE_RELEASE_STORE_PASSWORD
  const keyAlias = process.env.MOBILE_RELEASE_KEY_ALIAS
  const keyPassword = process.env.MOBILE_RELEASE_KEY_PASSWORD
  if (!storeFile || !storePassword || !keyAlias || !keyPassword) return config

  return withAppBuildGradle(config, gradleConfig => {
    if (!gradleConfig.modResults.contents.includes('android {')) {
      throw new Error('Generated Gradle project is missing the android block for internal release signing')
    }
    gradleConfig.modResults.contents = gradleConfig.modResults.contents.replace(
      'android {',
      `android {
    signingConfigs {
        internalRelease {
            storeFile file("${storeFile}")
            storePassword "${storePassword}"
            keyAlias "${keyAlias}"
            keyPassword "${keyPassword}"
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.internalRelease
        }
    }`,
    )
    return gradleConfig
  })
}

module.exports = withInternalReleaseSigning
module.exports.default = withInternalReleaseSigning