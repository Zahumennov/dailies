// Electron Forge configuration: how `npm run make` turns this folder into
// Dailies.app and a .dmg. We ship a macOS build only, so there is one maker.

const fs = require('fs')
const path = require('path')
const plink = require('pear-link')

const pkg = require('./package.json')

const packagerConfig = {
  icon: 'build/icon',
  // Registers dailies:// links with the operating system.
  protocols: [{ name: pkg.productName, schemes: [pkg.name] }],
  derefSymlinks: true,
  // Folders and files the running app never reads. Leaving them out keeps
  // the download small for everyone who installs or updates over P2P.
  ignore: [
    /^\/design($|\/)/,
    /^\/test($|\/)/,
    /^\/cli($|\/)/,
    /^\/docs($|\/)/,
    /^\/LICENSE$/,
    /^\/out($|\/)/,
    /^\/build($|\/)/,
    /^\/(README|CHANGELOG)\.md$/,
    /^\/forge\.config\.js$/,
    /^\/\.[a-z]/
  ]
}

// Signing and notarization are opt-in: they need an Apple Developer account.
// Without these variables the build gets an ad-hoc signature only.
if (process.env.MAC_CODESIGN_IDENTITY) {
  packagerConfig.osxSign = {
    identity: process.env.MAC_CODESIGN_IDENTITY,
    optionsForFile: () => ({
      entitlements: path.join(__dirname, 'build', 'entitlements.mac.plist')
    })
  }
  packagerConfig.osxNotarize = {
    tool: 'notarytool',
    keychainProfile: process.env.KEYCHAIN_PROFILE
  }
}

function assertUpgradeLink(packageJson) {
  try {
    plink.parse(packageJson.upgrade)
  } catch {
    throw new Error('package.json#upgrade must be a pear:// link. Create one with `pear touch`.')
  }
  return packageJson
}

function removeOldInstallers() {
  fs.rmSync(path.join(__dirname, 'out', 'make'), { recursive: true, force: true })
}

module.exports = {
  packagerConfig,

  makers: [{ name: '@electron-forge/maker-dmg', platforms: ['darwin'], config: {} }],

  hooks: {
    // Forge awaits these hooks, so plain functions returning a promise are fine.
    readPackageJson: (forgeConfig, packageJson) => Promise.resolve(assertUpgradeLink(packageJson)),
    preMake: () => Promise.resolve(removeOldInstallers())
  },

  // The Bare worker uses native addons shipped as prebuilds. These plugins keep
  // only the prebuilds for the platform we are building.
  plugins: [
    { name: 'electron-forge-plugin-universal-prebuilds', config: {} },
    { name: 'electron-forge-plugin-prune-prebuilds', config: {} }
  ]
}
