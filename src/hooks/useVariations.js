import { useState } from "react";
import { splitTags, bareTag, appendTag, removeTag, hasTag, OPTIONAL_CAT_NAMES, RARE_OPT_CAT_NAMES, BLOCK_RANDOM_RULES, TIER3_TAGS, RANDOM_EXCLUDE_TAGS, RANDOM_EXCLUSION_RULES, RANDOM_COMBO_RULES, WEAPON_TAGS, WEAPON_PICK_PROB, HAND_POSE_TAGS } from "../data/constants.js";
import { CONFLICT_MAP } from "../data/conflicts.js";
import { applyMaterialMakerLayer } from "../data/materials.js";
import { applyOutfitStackPenalty, applyColorMakerLayer, applyFeatureMakerLayer, applyAtmosphereLayer } from "../utils/randomLayers.js";

// Reroll blocks in sequential exclusion order (outfit picks constrain feature, etc.)
const VAR_REROLL_ORDER = ['outfit', 'outfit_detail', 'effect', 'composition', 'background', 'lighting'];

// Pick tags for one reroll block.
// sharedExcluded is pre-populated with fixed-block exclusions and previous reroll picks;
// newly picked tags mutate it in place so later blocks see the accumulated exclusions.
function pickForBlock(block, sharedExcluded) {
  const pickedTags = [];
  const rules = BLOCK_RANDOM_RULES[block.id] || {};

  const disabledCats = new Set();
  for (const group of (rules.exclusiveGroups || [])) {
    const present = group.filter(n => block.cats.some(c => c.n === n));
    if (present.length < 2) continue;
    const winner = present[Math.floor(Math.random() * present.length)];
    present.forEach(n => { if (n !== winner) disabledCats.add(n); });
  }

  const coreCats = block.cats.filter(c => !OPTIONAL_CAT_NAMES.has(c.n) && !disabledCats.has(c.n));
  const optCats  = block.cats.filter(c =>  OPTIONAL_CAT_NAMES.has(c.n) && !disabledCats.has(c.n));
  const maxPicks = Math.min(2 + Math.floor(block.cats.length / 3), 6);
  const skippedCats = new Set(disabledCats);

  const tryPick = (cat) => {
    if (pickedTags.length >= maxPicks || skippedCats.has(cat.n)) return;
    const available = cat.t.filter(t => {
      const en = t.en.toLowerCase();
      return !t.excludeFromRandom
        && !RANDOM_EXCLUDE_TAGS.has(t.en)
        && !TIER3_TAGS.has(en)
        && !sharedExcluded.has(en);
    });
    if (available.length === 0) return;
    const normalT = available.filter(t => !t.rareInRandom);
    const rareT   = available.filter(t =>  t.rareInRandom);
    let chosen;
    if (normalT.length === 0) {
      chosen = rareT[Math.floor(Math.random() * rareT.length)];
    } else if (rareT.length > 0 && Math.random() < 0.20) {
      chosen = rareT[Math.floor(Math.random() * rareT.length)];
    } else {
      chosen = normalT[Math.floor(Math.random() * normalT.length)];
    }
    if (!chosen) return;
    if (WEAPON_TAGS.has(chosen.en.toLowerCase()) && Math.random() > WEAPON_PICK_PROB) return;
    pickedTags.push(chosen.en);
    if (WEAPON_TAGS.has(chosen.en.toLowerCase())) {
      HAND_POSE_TAGS.forEach(t => sharedExcluded.add(t.toLowerCase()));
    }
    const newExcl = RANDOM_EXCLUSION_RULES.get(chosen.en.toLowerCase());
    if (newExcl) newExcl.forEach(e => sharedExcluded.add(e.toLowerCase()));
    const cfMap = CONFLICT_MAP.get(chosen.en.toLowerCase());
    if (cfMap) cfMap.forEach(e => sharedExcluded.add(e));
    (rules.skipIfPicked?.[cat.n] || []).forEach(n => skippedCats.add(n));
  };

  for (const cat of coreCats) tryPick(cat);
  const shuffledOpt = [...optCats].sort(() => Math.random() - 0.5);
  for (const cat of shuffledOpt) {
    if (pickedTags.length >= maxPicks || skippedCats.has(cat.n)) break;
    const prob = RARE_OPT_CAT_NAMES.has(cat.n) ? 0.15 : 0.40;
    if (Math.random() < prob) tryPick(cat);
  }

  return pickedTags.join(', ');
}

// Apply cross-block combo rules to rerolled blocks using the full RANDOM_COMBO_RULES set.
// fixedTags = bareTag list from fixed blocks so species/environment triggers fire correctly.
// Fixed blocks are NOT in rerolledMap, so addCombo silently skips them.
function applyVariationCombos(rerolledMap, fixedTags = []) {
  const allTags = [...fixedTags];
  for (const text of Object.values(rerolledMap)) {
    splitTags(text).forEach(seg => allTags.push(bareTag(seg).toLowerCase()));
  }

  const addCombo = (blockId, tag) => {
    if (rerolledMap[blockId] === undefined) return;
    if (!hasTag(rerolledMap[blockId], tag)) {
      rerolledMap[blockId] = appendTag(rerolledMap[blockId], tag, '1.0');
    }
    const excl = RANDOM_EXCLUSION_RULES.get(tag.toLowerCase());
    if (excl) {
      for (const ct of excl) {
        if (hasTag(rerolledMap[blockId], ct)) rerolledMap[blockId] = removeTag(rerolledMap[blockId], ct);
      }
    }
    const cfMap = CONFLICT_MAP.get(tag.toLowerCase());
    if (cfMap) {
      for (const ct of cfMap) {
        if (hasTag(rerolledMap[blockId], ct)) rerolledMap[blockId] = removeTag(rerolledMap[blockId], ct);
      }
    }
  };

  for (const rule of RANDOM_COMBO_RULES) {
    if (!allTags.includes(rule.trigger.toLowerCase())) continue;
    if (rerolledMap[rule.blockId] === undefined) continue;
    if (rule.prob !== undefined && Math.random() > rule.prob) continue;
    addCombo(rule.blockId, rule.tag);
    if (WEAPON_TAGS.has(rule.trigger.toLowerCase())) {
      for (const blockId of Object.keys(rerolledMap)) {
        for (const handTag of HAND_POSE_TAGS) {
          if (hasTag(rerolledMap[blockId], handTag)) rerolledMap[blockId] = removeTag(rerolledMap[blockId], handTag);
        }
      }
    }
  }
}

const CHARDESIGN_SKIP_REROLL = new Set(['effect', 'lighting']);

// Only store the fields that can change. Preview, apply and restore all honor today's locks.
export function useVariations(blocks, charId, mode) {
  const [batch, setBatch] = useState(null);
  const current = batch?.charId === charId && batch.mode === mode ? batch : null;
  const canVary = b => b.enabled !== false && !b.locked && b.cats?.length &&
    VAR_REROLL_ORDER.includes(b.id) && !(mode === 'chardesign' && CHARDESIGN_SKIP_REROLL.has(b.id));
  const variable = blocks.filter(canVary);
  const capture = () => Object.fromEntries(variable.map(b => [b.id, b.text]));

  const generate = () => {
    const variants = [];
    const fixedTags = [];
    for (const block of blocks.filter(b => b.enabled !== false && b.id !== 'negative' && !canVary(b))) {
      splitTags(block.text || '').forEach(seg => fixedTags.push(bareTag(seg).toLowerCase()));
    }

    for (let v = 0; v < 3; v++) {
      // Initialize sequential excluded from all fixed-block tags
      const sequentialExcluded = new Set(fixedTags);
      for (const tag of fixedTags) {
        const excl = RANDOM_EXCLUSION_RULES.get(tag);
        if (excl) excl.forEach(e => sequentialExcluded.add(e.toLowerCase()));
        const cfMap = CONFLICT_MAP.get(tag);
        if (cfMap) cfMap.forEach(e => sequentialExcluded.add(e));
      }

      const rerolledMap = {};
      for (const id of VAR_REROLL_ORDER) {
        const block = variable.find(b => b.id === id);
        if (block) rerolledMap[id] = pickForBlock(block, sequentialExcluded);
      }

      // Apply cross-block combo rules (fixedTags lets species from attribute trigger combos)
      applyVariationCombos(rerolledMap, fixedTags);

      // Simple background → suppress lighting and effect (environmental FX clash with plain BG)
      const SIMPLE_BG_TAGS = ['white background', 'simple background', 'gradient background', 'bokeh background', 'abstract background'];
      if (SIMPLE_BG_TAGS.some(t => hasTag(rerolledMap['background'] || '', t))) {
        if (rerolledMap['effect']   !== undefined) rerolledMap['effect']   = '';
        if (rerolledMap['lighting'] !== undefined) rerolledMap['lighting'] = '';
      }

      const varBlockMap = new Map(variable.map(b => [b.id, { ...b, text: rerolledMap[b.id] }]));
      applyOutfitStackPenalty(varBlockMap);
      applyColorMakerLayer(varBlockMap, mode);
      applyMaterialMakerLayer(varBlockMap, mode);
      applyFeatureMakerLayer(varBlockMap);
      applyAtmosphereLayer(varBlockMap, mode);
      variants.push(Object.fromEntries([...varBlockMap].map(([id, block]) => [id, block.text])));
    }

    setBatch({ charId, mode, variants, original: capture(), active: null, open: true });
  };

  const preview = index => {
    if (!current || index === current.active) return blocks;
    const patch = index === null ? current.original : current.variants[index];
    return blocks.map(b => canVary(b) && patch[b.id] !== undefined ? { ...b, text: patch[b.id] } : b);
  };

  const select = index => {
    const { active, variants, original } = current;
    const saved = capture();
    setBatch({ ...current, active: index, open: false,
      original: active === null ? saved : original,
      variants: variants.map((v, i) => i === active ? saved : v),
    });
    return preview(index);
  };

  return {
    available: variable.length > 0, current, generate, select, preview,
    show: () => current ? setBatch({ ...current, open: true }) : generate(),
    close: () => setBatch({ ...current, open: false }),
  };
}
