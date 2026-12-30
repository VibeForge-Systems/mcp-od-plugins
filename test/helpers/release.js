'use strict';

// Signs an archive from build/ with a key made for the run, as the marketplace signs an approved release.

const crypto = require('node:crypto');
const path = require('node:path');

const AdmZip = require('adm-zip');

const ROOT = path.resolve(__dirname, '../..');
const KEY_ID = 'test-key';

function releaseSigner() {
  const keys = crypto.generateKeyPairSync('ed25519');
  return {
    keyId: KEY_ID,
    /** The settings that make a server trust the key. */
    env: {
      VIBEFORGE_PUBLIC_KEY_ID: KEY_ID,
      VIBEFORGE_PUBLIC_KEY_PEM: keys.publicKey.export({ type: 'spki', format: 'pem' }),
    },
    /** Writes the archive of a plugin into `dir`, signed or as it was built, and returns its path. */
    write(dir, name, version, signed = true) {
      const zip = new AdmZip(path.join(ROOT, 'build', `${name}@${version}.zip`));
      if (signed) {
        const manifest = JSON.parse(zip.readAsText('mcp-plugin.json'));
        const signature = crypto.sign(null, Buffer.from(manifest.dist.hash), keys.privateKey).toString('base64');
        manifest.signatures = [{ alg: 'Ed25519', keyId: KEY_ID, signature }];
        zip.updateFile('mcp-plugin.json', Buffer.from(JSON.stringify(manifest)));
      }
      const file = path.join(dir, `${name}-${signed ? 'signed' : 'unsigned'}.zip`);
      zip.writeZip(file);
      return file;
    },
  };
}

module.exports = { releaseSigner };
