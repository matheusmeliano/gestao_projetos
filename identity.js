'use strict';
const crypto = require('node:crypto');
const derive = require('node:util').promisify(crypto.pbkdf2);
async function hash(password) {
  const header = Buffer.alloc(13); header[0]=1; header.writeUInt32BE(2,1); header.writeUInt32BE(100000,5); header.writeUInt32BE(16,9);
  const salt = crypto.randomBytes(16);
  return Buffer.concat([header,salt,await derive(password,salt,100000,32,'sha512')]).toString('base64');
}
async function verify(password,encoded) {
  const b=Buffer.from(encoded,'base64'); let offset, size, count, digest;
  if (b[0]===0 && b.length===49) { offset=1; size=16; count=1000; digest='sha1'; }
  else if (b[0]===1 && b.length>=45) { offset=13; size=b.readUInt32BE(9); count=b.readUInt32BE(5); digest=['sha1','sha256','sha512'][b.readUInt32BE(1)]; }
  else return false;
  const key=b.subarray(offset+size);
  if (!digest || !count || count>10000000 || size<16 || key.length<16) return false;
  return crypto.timingSafeEqual(key,await derive(password,b.subarray(offset,offset+size),count,key.length,digest));
}
async function readPassword() {
  const input=process.stdin;
  if (!input.isTTY || !process.stdout.isTTY) throw Error('Terminal interativo obrigatório.');
  process.stdout.write('Senha inicial (12 a 256 caracteres): ');
  input.setRawMode(true); input.setEncoding('utf8'); input.resume();
  try { return await new Promise((resolve,reject)=>{ let s=''; function onData(chunk){ for(const c of chunk){ if(c==='\r'||c==='\n'||c==='\x03'){input.off('data',onData); return c==='\x03'?reject(Error('Cancelado.')):resolve(s);} if(c==='\x7f'||c==='\b')s=s.slice(0,-1); else if(c>=' ' && s.length<257)s+=c; }} input.on('data',onData); }); }
  finally { input.setRawMode(false); input.pause(); process.stdout.write('\n'); }
}
module.exports={hash,verify,readPassword};
