const { withAppBuildGradle } = require('@expo/config-plugins')
const fs = require('node:fs')
const path = require('node:path')

const REQUIRED_KEYS = [
  'MOBILE_RELEASE_STORE_FILE',
  'MOBILE_RELEASE_STORE_PASSWORD',
  'MOBILE_RELEASE_KEY_ALIAS',
  'MOBILE_RELEASE_KEY_PASSWORD',
]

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

function readSigningValues(root) {
  const properties = readSigningProperties(root)
  const values = {}
  for (const key of REQUIRED_KEYS) {
    values[key] = process.env[key] || properties[key] || ''
  }
  values.MOBILE_RELEASE_VERSION_CODE =
    process.env.MOBILE_RELEASE_VERSION_CODE || properties.MOBILE_RELEASE_VERSION_CODE || ''
  return values
}

function findBalancedBlock(contents, startIndex) {
  let depth = 0
  for (let i = startIndex; i < contents.length; i += 1) {
    const char = contents[i]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return { start: startIndex, end: i }
    }
  }
  return null
}

function injectInternalReleaseSigning(contents, storePath = '') {
  if (contents.includes('internalRelease')) return contents

  const androidBlock = findBalancedBlock(contents, contents.indexOf('android {') + 'android '.length)
  if (!androidBlock) throw new Error('Generated Gradle project is missing the android block for internal release signing')

  const androidBody = contents.slice(androidBlock.start, androidBlock.end + 1)
  const buildTypesOffset = androidBody.indexOf('buildTypes')
  if (buildTypesOffset === -1) {
    throw new Error('Generated Gradle project is missing buildTypes for internal release signing')
  }
  const buildTypesBlock = findBalancedBlock(androidBody, androidBody.indexOf('{', buildTypesOffset))
  if (!buildTypesBlock) {
    throw new Error('Generated Gradle project has an unbalanced buildTypes block')
  }
  const buildTypesBody = androidBody.slice(buildTypesBlock.start, buildTypesBlock.end + 1)
  const releaseOffset = buildTypesBody.indexOf('release')
  if (releaseOffset === -1) {
    throw new Error('Generated Gradle project is missing buildTypes.release for internal release signing')
  }
  const releaseBlock = findBalancedBlock(buildTypesBody, buildTypesBody.indexOf('{', releaseOffset))
  if (!releaseBlock) {
    throw new Error('Generated Gradle project has an unbalanced buildTypes.release block')
  }
  const releaseBody = buildTypesBody.slice(releaseBlock.start, releaseBlock.end + 1)

  const signingConfigPattern = /signingConfig\s+signingConfigs\.\w+/
  let updatedReleaseBody
  if (signingConfigPattern.test(releaseBody)) {
    updatedReleaseBody = releaseBody.replace(signingConfigPattern, 'signingConfig signingConfigs.internalRelease')
  } else {
    const insertAt = releaseBlock.start + 'release'.length + 1
    updatedReleaseBody =
      releaseBody.slice(0, insertAt) + '\n            signingConfig signingConfigs.internalRelease' + releaseBody.slice(insertAt)
  }

  const signingConfigsInsert =
    '    signingConfigs {\n' +
    '        internalRelease {\n' +
    `            storeFile file(System.getenv('MOBILE_RELEASE_STORE_FILE') ?: ${JSON.stringify(storePath)})\n` +
    `            storePassword System.getenv('MOBILE_RELEASE_STORE_PASSWORD') ?: ''\n` +
    `            keyAlias System.getenv('MOBILE_RELEASE_KEY_ALIAS') ?: ''\n` +
    `            keyPassword System.getenv('MOBILE_RELEASE_KEY_PASSWORD') ?: ''\n` +
    '        }\n' +
    '    }\n'

  const buildTypesLineStart = androidBody.lastIndexOf('\n', buildTypesOffset) + 1
  const updatedBuildTypes =
    buildTypesBody.slice(0, releaseBlock.start) + updatedReleaseBody + buildTypesBody.slice(releaseBlock.end + 1)
  const updatedAndroid =
    androidBody.slice(0, buildTypesLineStart) +
    signingConfigsInsert +
    androidBody.slice(buildTypesLineStart, buildTypesBlock.start) +
    updatedBuildTypes +
    androidBody.slice(buildTypesBlock.end + 1)

  return contents.slice(0, androidBlock.start) + updatedAndroid + contents.slice(androidBlock.end + 1)
}

function injectVersionCode(contents, versionCode) {
  const pattern = /versionCode\s+\d+/
  if (!pattern.test(contents)) return contents
  return contents.replace(pattern, `versionCode ${versionCode}`)
}

function withInternalReleaseSigning(config) {
  const values = readSigningValues(process.cwd())
  if (!REQUIRED_KEYS.every(key => values[key])) return config

  const storePath = path.resolve(values.MOBILE_RELEASE_STORE_FILE)
  if (!fs.existsSync(storePath)) {
    throw new Error(`MOBILE_RELEASE_STORE_FILE does not exist: ${storePath}`)
  }

  const versionCode = Number.parseInt(values.MOBILE_RELEASE_VERSION_CODE || '', 10)

  return withAppBuildGradle(config, gradleConfig => {
    gradleConfig.modResults.contents = injectInternalReleaseSigning(gradleConfig.modResults.contents, storePath)
    if (Number.isInteger(versionCode) && versionCode > 0) {
      gradleConfig.modResults.contents = injectVersionCode(gradleConfig.modResults.contents, versionCode)
    }
    return gradleConfig
  })
}

module.exports = withInternalReleaseSigning
module.exports.default = withInternalReleaseSigning
module.exports.__testing = { injectInternalReleaseSigning, readSigningValues }
