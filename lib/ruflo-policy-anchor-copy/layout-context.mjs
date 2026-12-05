// Private, locked in-process routing for unchanged native recordAnchor/readLog.
// A staged publication is single-use identity evidence, not serializable data.
export function createAnchorLayoutContexts(atomicSymbol) {
  const contexts = new Map(), publications = new WeakMap();
  function open(file) {
    if (contexts.has(file)) throw new Error('policy-anchor-layout-context-busy');
    let selected, closed = false;
    const scope = {
      select(history) { if (closed) throw new Error('policy-anchor-layout-context-closed'); const old = selected; selected = history; return old; },
      entries: function* () { if (!selected) throw new Error('policy-anchor-layout-history-unselected'); yield* selected.entries(); },
      stage(next, validate) {
        let count = 0, previous = null;
        for (const value of scope.entries()) { count++; previous = value.hash; }
        if (!validate(next, count, previous)) throw new Error('policy-anchor-layout-new-entry');
        const rendered = JSON.stringify(next), entry = JSON.parse(rendered);
        if (Buffer.byteLength(rendered) > 16 * 1024 * 1024 || !validate(entry, count, previous))
          throw new Error('policy-anchor-layout-new-entry');
        const publication = { [atomicSymbol]() { throw new Error('policy-anchor-layout-staged-only'); } };
        publications.set(publication, { entry, scope }); return publication;
      },
      close() { if (!closed) { closed = true; contexts.delete(file); selected = undefined; } },
    };
    contexts.set(file, scope); return scope;
  }
  function take(file, publication) {
    const found = publications.get(publication); publications.delete(publication);
    if (!found || found.scope !== contexts.get(file)) throw new Error('policy-anchor-layout-publication-custody');
    return found.entry;
  }
  return { open, get: file => contexts.get(file), take };
}

// Native recordAnchor remains the sole producer of timestamp/event/by/hash.
// Its actual custom-writer calls are staged; no state or anchor is written here.
export async function rspStageLayoutAnchor(projectRoot, state, event, by, assessedTip) {
  let captured;
  await recordAnchor(projectRoot, state, async () => {}, event, by, async (file, publication) => {
    if (captured) throw new Error('policy-anchor-layout-multiple-native-entries');
    captured = rspTakeLayoutEntry(file, publication);
  }, assessedTip);
  return captured;
}
export async function rspRefreshLayoutMirror(projectRoot, tip, write) {
  try { await write(mirrorPath(projectRoot), tip); }
  catch (error) { process.stderr.write(`[policy] anchor mirror not written: ${error.message}\n`); }
}
