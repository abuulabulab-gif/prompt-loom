// Standard categories come from BLOCKS_DEF. The user creates the categories of a custom block.
export function snapshotBlock(block) {
  const { cats, lastRandomPicks: _picks, ...fields } = block;
  if (block.isCustomBlock && Array.isArray(cats)) fields.cats = cats;
  return fields;
}

// Old snapshots lacked categories, pins and folding state. Only borrow them from the same block.
export function restoreCustomBlock(saved, current) {
  const cats = saved.cats ?? current?.cats;
  return {
    ...current, ...saved,
    cats: Array.isArray(cats) ? cats.filter(c => Array.isArray(c?.t)) : [],
    customTags: saved.customTags ?? current?.customTags ?? [],
    favTags: saved.favTags ?? current?.favTags ?? [],
    lastRandomPicks: saved.lastRandomPicks ?? [],
  };
}
