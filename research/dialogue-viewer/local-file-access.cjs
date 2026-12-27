// Resolve requests within an explicitly configured local directory.
const fs = require('node:fs');
const path = require('node:path');

function isLoopbackHost(host) {
  return typeof host === 'string' && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
}

function requestPath(url) {
  try {
    const decoded = decodeURIComponent(url.split('?')[0]);
    if (!decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0') ||
        decoded.split('/').some(part => part === '..' || part.includes(':'))) return null;
    return decoded;
  } catch { return null; }
}

function localFile(root, relative) {
  if (!root || root.startsWith('<') || typeof relative !== 'string' ||
      relative.includes('\\') || relative.includes('\0') ||
      relative.split('/').some(part => part === '..' || part.includes(':')) ||
      path.isAbsolute(relative)) return null;
  try {
    const base = fs.realpathSync(root);
    const file = fs.realpathSync(path.resolve(base, relative));
    const rel = path.relative(base, file);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) ||
        !fs.statSync(file).isFile()) return null;
    return file;
  } catch { return null; }
}
function appendLocalFile(root, name, data) {
  if (path.basename(name) !== name || name.includes(':')) throw new Error('invalid name');
  const base = fs.realpathSync(root);
  const dest = path.join(base, name);
  let prior;
  try { prior = fs.lstatSync(dest); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (prior && (!prior.isFile() || prior.isSymbolicLink() || prior.nlink !== 1 ||
      path.dirname(fs.realpathSync(dest)) !== base)) throw new Error('unsafe destination');
  const fd = fs.openSync(dest, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT |
    (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(dest);
    if (!opened.isFile() || opened.nlink !== 1 || current.isSymbolicLink() ||
        opened.dev !== current.dev || opened.ino !== current.ino ||
        path.dirname(fs.realpathSync(dest)) !== base) throw new Error('unsafe destination');
    fs.writeFileSync(fd, data);
  } finally { fs.closeSync(fd); }
}
module.exports = { requestPath, localFile, isLoopbackHost, appendLocalFile };
