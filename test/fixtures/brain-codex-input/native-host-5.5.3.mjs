export function hasCodexHost(codexDir = codexHomeDir()) {
  try {
    const st = fs.statSync(codexDir);
    if (!st.isDirectory()) return false;
    const entries = fs.readdirSync(codexDir).filter((name) => !isVolumeMetadata(name));
    if (entries.length > 0 && entries.every((name) => name === 'tmp' || name === '.tmp')) return false;
    return true;
  } catch { return false; }
}
