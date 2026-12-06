const fs = require('fs')
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const typesRoot = fs.realpathSync(path.resolve(projectRoot, '..', 'dependencies', 'types'))

const config = getDefaultConfig(projectRoot)

config.watchFolders = [projectRoot, typesRoot]
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')]
config.resolver.assetExts = [...config.resolver.assetExts, 'wasm']

module.exports = config