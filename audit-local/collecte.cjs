const fs = require('node:fs');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const data = zlib.gzipSync(fs.readFileSync('observations.json'));
const body = Buffer.concat([cipher.update(data), cipher.final()]);
const wrapper = crypto.publicEncrypt({key:fs.readFileSync('audit-local/lecture.pub'),oaepHash:'sha256'},key);
fs.writeFileSync('observations.chiffrees.json', JSON.stringify({key:wrapper.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),body:body.toString('base64')}));
