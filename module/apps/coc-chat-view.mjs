// CoC chat-card view model (pure: no DOM, no game/foundry, importable from Node).
//
// Mirrors the frontend presentation layer that used to rebuild the chat card
// from `msg.flags.brp`: the same variant/kind resolution, difficulty ladder,
// dice chips, result stamp, SAN strip, status chips, luck footer, group verdict,
// seat row and closed-card empty state — but as plain data with i18n keys, so
// the owner's own Handlebars templates render the final card.

const CARD_TYPE_LABEL_KEYS = Object.freeze({
  CD: "BRP.coc.cardKind.CD",
  CM: "BRP.coc.cardKind.CM",
  SN: "BRP.coc.cardKind.SN",
  LK: "BRP.coc.cardKind.LK",
  CH: "BRP.coc.cardKind.CH",
  QC: "BRP.coc.cardKind.QC",
  SK: "BRP.coc.cardKind.SK",
  RE: "BRP.coc.cardKind.RE",
  PP: "BRP.coc.cardKind.PP",
  OP: "BRP.coc.cardKind.OP",
  GR: "BRP.coc.cardKind.GR",
  CO: "BRP.coc.cardKind.CO",
  CB: "BRP.coc.cardKind.CB",
  DM: "BRP.coc.cardKind.DM",
  IM: "BRP.coc.cardKind.IM",
  AR: "BRP.coc.cardKind.AR",
  CHECK: "BRP.coc.cardKind.CHECK",
});

const GROUP_CARD_TYPES = new Set(["OP", "GR", "CO", "CB"]);
const RESULT_ROLL_TYPES = new Set(["DM", "IM", "AR"]);
const CHECK_ROLL_TYPES = new Set(["CM", "SN", "LK", "CH", "QC", "SK"]);
const KNOWN_CARD_TYPES = new Set(["NO", "RE", "PP", "OP", "GR", "CO", "CB", "CD"]);
const KNOWN_KIND_CODES = new Set(["RE", "PP", ...CHECK_ROLL_TYPES, ...RESULT_ROLL_TYPES]);

const BAND_KEYS = Object.freeze({
  regular: "BRP.coc.chat.band.regular",
  hard: "BRP.coc.chat.band.hard",
  extreme: "BRP.coc.chat.band.extreme",
});

const REASON_KEYS = Object.freeze({
  "both-failed": "BRP.coc.chat.reason.both-failed",
  "both-missed": "BRP.coc.chat.reason.both-missed",
  "equal-skill": "BRP.coc.chat.reason.equal-skill",
  "equal-roll": "BRP.coc.chat.reason.equal-roll",
  "attacker-penalty-die": "BRP.coc.chat.reason.attacker-penalty-die",
  "cover-not-allowed": "BRP.coc.chat.reason.cover-not-allowed",
  "illegal-fightback": "BRP.coc.chat.reason.illegal-fightback",
  "unopposed": "BRP.coc.chat.reason.unopposed",
  band: "BRP.coc.chat.reason.band",
  skill: "BRP.coc.chat.reason.skill",
  "lower-roll": "BRP.coc.chat.reason.lower-roll",
  "attacker-higher": "BRP.coc.chat.reason.attacker-higher",
  "defender-higher": "BRP.coc.chat.reason.defender-higher",
  dodged: "BRP.coc.chat.reason.dodged",
  "dodge-tie": "BRP.coc.chat.reason.dodge-tie",
  "fightback-tie": "BRP.coc.chat.reason.fightback-tie",
  hit: "BRP.coc.chat.reason.hit",
});
const REASON_UNKNOWN_KEY = "BRP.coc.chat.reason.unknown";
const REROLL_REASONS = new Set(["equal-skill", "equal-roll", "attacker-penalty-die"]);

const upper = (value) => String(value ?? "").trim().toUpperCase();
const trim = (value) => String(value ?? "").trim();

function finite(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function firstText(...values) {
  for (const value of values) {
    const text = trim(value);
    if (text) return text;
  }
  return "";
}

function resolveVariant({ cardType, rollType, template, declare }) {
  if (cardType === "CD" || declare === true || /roll-declare\.html/.test(template)) {
    return { name: "declare", className: "coc-declare" };
  }
  if (RESULT_ROLL_TYPES.has(rollType) || /roll-(?:damage|armour)\.html/.test(template)) {
    return { name: "result", className: "coc-result" };
  }
  if (GROUP_CARD_TYPES.has(cardType) || /roll-(?:opposed|combined|combat|cooperative)\.html/.test(template)) {
    return { name: "group", className: "coc-group" };
  }
  if (CHECK_ROLL_TYPES.has(rollType) || KNOWN_CARD_TYPES.has(cardType)
    || /roll-result\.html|quick-combat\.html/.test(template)) {
    return { name: "seal", className: "coc-seal" };
  }
  return null;
}

function resolveKindCode(cardType, rollType, variantName) {
  if (variantName === "declare" || cardType === "CD") return "CD";
  if (cardType === "OP") return "OP";
  if (cardType === "GR") return "GR";
  if (cardType === "CO") return "CO";
  if (cardType === "CB") return "CB";
  if (cardType === "RE") return "RE";
  if (cardType === "PP") return "PP";
  if (CHECK_ROLL_TYPES.has(rollType)) return rollType;
  if (RESULT_ROLL_TYPES.has(rollType)) return rollType;
  if (KNOWN_KIND_CODES.has(cardType)) return cardType;
  if (variantName === "result") return "DM";
  return "CHECK";
}

function resolveCardMeta(data, variant) {
  const cardType = upper(data.cardType);
  const rollType = upper(data.rollType);
  const variantName = variant?.name ?? null;
  const kindCode = resolveKindCode(cardType, rollType, variantName);
  const kindKey = CARD_TYPE_LABEL_KEYS[kindCode] ?? "BRP.coc.cardKind.CHECK";
  let dataKind;
  if (variantName === "declare") dataKind = "declare";
  else if (variantName === "result") dataKind = kindCode === "AR" ? "armour" : "damage";
  else if (variantName === "group") dataKind = cardType ? cardType.toLowerCase() : kindCode.toLowerCase();
  else dataKind = kindCode === "CHECK" ? "check" : kindCode.toLowerCase();
  const defaultState = variantName === "group" ? "open" : "closed";
  const state = firstText(data.state, defaultState);
  return { kindCode, kindKey, dataKind, state, cardType, rollType };
}

function normalizeBand(raw) {
  const text = trim(raw).toLowerCase();
  if (!text) return null;
  if (text === "average" || text === "regular") return "regular";
  if (text === "difficult" || text === "hard") return "hard";
  if (text === "extreme") return "extreme";
  if (text === "critical") return "critical";
  if (text === "fumble") return "fumble";
  if (text === "fail" || text === "failure") return "fail";
  if (text.includes("极难")) return "extreme";
  if (text.includes("困难")) return "hard";
  if (text.includes("常规")) return "regular";
  if (text.includes("大失败")) return "fumble";
  if (text.includes("失败")) return "fail";
  if (text.includes("大成功")) return "critical";
  return null;
}

function normalizeRequiredBand(entry) {
  const direct = normalizeBand(entry?.requiredBand);
  if (direct === "regular" || direct === "hard" || direct === "extreme") return direct;
  const fromLabel = normalizeBand(entry?.requiredBandLabel);
  if (fromLabel === "regular" || fromLabel === "hard" || fromLabel === "extreme") return fromLabel;
  return null;
}

function achievedBand(entry) {
  const band = normalizeBand(entry?.band);
  if (band === "regular" || band === "hard" || band === "extreme") return band;
  if (band === "critical") return "extreme";
  if (band === "fail" || band === "fumble") return null;
  const level = finite(entry?.resultLevel);
  if (level === 3 || level === 4) return "extreme";
  return null;
}

function bandThresholds(target) {
  return {
    regular: Math.max(0, Math.floor(target)),
    hard: Math.max(0, Math.floor(target / 2)),
    extreme: Math.max(0, Math.floor(target / 5)),
  };
}

function buildBandsView(target, required, achieved) {
  const thresholds = bandThresholds(target);
  const cells = [
    { key: "regular", labelKey: BAND_KEYS.regular, value: thresholds.regular },
    { key: "hard", labelKey: BAND_KEYS.hard, value: thresholds.hard },
    { key: "extreme", labelKey: BAND_KEYS.extreme, value: thresholds.extreme },
  ].map((cell) => ({
    ...cell,
    isRequired: required === cell.key,
    isAchieved: achieved === cell.key,
  }));
  return {
    regular: thresholds.regular,
    hard: thresholds.hard,
    extreme: thresholds.extreme,
    requiredKey: required ? BAND_KEYS[required] : null,
    achievedKey: achieved ? BAND_KEYS[achieved] : null,
    cells,
  };
}

function faceDigit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.abs(Math.floor(number)) % 10;
}

function buildDiceView(entry) {
  const detail = entry?.diceDetail;
  if (!detail || typeof detail !== "object") return null;
  const rawFaces = Array.isArray(detail.faces) ? detail.faces.slice() : [];
  const faces = rawFaces.filter((face) => finite(face) !== null);
  const bonus = Math.max(0, Math.floor(finite(detail.bonus) ?? 0));
  const penalty = Math.max(0, Math.floor(finite(detail.penalty) ?? 0));
  const show = bonus > 0 || penalty > 0 || faces.length > 1;
  if (!show || !faces.length) return null;
  const units = faces[0];
  const tensFaces = faces.slice(1);
  let chosenDigit = finite(detail.chosenTens);
  if (chosenDigit !== null) chosenDigit = Math.abs(Math.floor(chosenDigit)) % 10;
  else {
    const rollVal = finite(entry?.rollVal);
    chosenDigit = rollVal !== null ? Math.floor(rollVal / 10) % 10 : null;
  }
  let chosenIndex = -1;
  if (chosenDigit !== null) {
    chosenIndex = tensFaces.findIndex((face) => faceDigit(face) === chosenDigit);
  }
  if (tensFaces.length && chosenIndex < 0) chosenIndex = 0;
  const dropped = [];
  tensFaces.forEach((face, index) => {
    if (index === chosenIndex) return;
    dropped.push(face);
  });
  const chosenTens = chosenIndex >= 0 ? tensFaces[chosenIndex] : null;
  const result = finite(entry?.rollVal) ?? finite(detail.rollVal);
  const chosenTensRaw = detail.chosenTens;
  const hasChosenTens = chosenTensRaw !== undefined && chosenTensRaw !== null && String(chosenTensRaw) !== "";
  return {
    bonus,
    penalty,
    hasBonus: bonus > 0,
    hasPenalty: penalty > 0,
    units: String(units),
    hasTens: tensFaces.length > 0,
    tensText: tensFaces.join("、"),
    hasChosenTens,
    chosenTensRaw: hasChosenTens ? String(chosenTensRaw) : "",
    chosenTens: chosenTens === null ? null : String(chosenTens),
    hasChosen: chosenTens !== null,
    dropped: dropped.map(String),
    hasDropped: dropped.length > 0,
    result: result === null ? null : String(result),
    hasResult: result !== null,
  };
}

function buildSanView(entry) {
  const settlement = entry?.sanitySettlement;
  const sanAfter = finite(entry?.sanAfter);
  const loss = finite(entry?.sanLoss);
  const formula = trim(entry?.sanLossFormulaUsed);
  const lossText = loss === null ? "—" : String(loss);
  if (sanAfter === null) {
    return {
      pending: true,
      loss: lossText,
      hasLoss: loss !== null,
      formula,
      hasFormula: !!formula,
      before: "",
      after: "",
    };
  }
  let before = finite(settlement?.sanBefore);
  if (before === null) before = loss !== null ? sanAfter + loss : sanAfter;
  return {
    pending: false,
    loss: lossText,
    hasLoss: loss !== null,
    formula,
    hasFormula: !!formula,
    before: String(before),
    after: String(sanAfter),
  };
}

function buildStatusChipsView(entry) {
  const chips = [];
  const treatment = entry?.cocTreatment;
  if (treatment && typeof treatment === "object") {
    const skill = trim(treatment.skill);
    if (skill === "first-aid" || skill === "medicine") {
      const labelKey = skill === "first-aid" ? "BRP.coc.firstAid" : "BRP.coc.medicine";
      const applied = treatment.applied === true;
      const healed = finite(entry?.healing) ?? finite(treatment.healing);
      let tailKey = null;
      let tail = "";
      if (applied) {
        if (healed !== null && healed > 0) tail = `+${healed}`;
        else if (trim(treatment.formula)) tail = `+${trim(treatment.formula)}`;
        else tailKey = "BRP.coc.chat.treatmentApplied";
      } else {
        tailKey = "BRP.coc.chat.treatmentIneffective";
      }
      chips.push({
        className: `coc-chip ${applied ? "is-success" : "is-danger"}`,
        labelKey,
        hasTail: tailKey !== null || tail !== "",
        tailKey,
        tail,
      });
    }
  }
  const malfunction = finite(entry?.malfunction);
  if (malfunction !== null && malfunction < 0) {
    chips.push({ className: "coc-chip is-danger", labelKey: "BRP.malfunction", hasTail: false, tailKey: null, tail: "" });
  }
  if (entry?.permaInsane === true) {
    chips.push({ className: "coc-chip is-danger", labelKey: "BRP.madness.permaInsane", hasTail: false, tailKey: null, tail: "" });
  }
  return chips;
}

function stampValueText(entry) {
  const value = finite(entry?.rollVal) ?? finite(entry?.rollResult);
  return value === null ? "—" : String(value);
}

function isCriticalLabel(label) {
  return label === "大成功" || label.toLowerCase() === "critical";
}

function checkStamp(entry) {
  const resultLevel = finite(entry?.resultLevel);
  const band = normalizeBand(entry?.band);
  const resultLabel = trim(entry?.resultLabel);
  const bandLabel = trim(entry?.bandLabel);
  const taskSuccess = entry?.taskSuccess;
  const isFumble = band === "fumble" || resultLevel === 0;
  const isCritical = band === "critical" || (resultLevel === 4 && isCriticalLabel(resultLabel));
  let label = "";
  let labelKey = null;
  if (isFumble) {
    if (resultLabel) label = resultLabel;
    else labelKey = "BRP.cocBand.fumble";
  } else if (isCritical) {
    if (resultLabel) label = resultLabel;
    else labelKey = "BRP.cocBand.critical";
  } else if (taskSuccess === false) {
    labelKey = "BRP.resultLevel.1";
  } else if (resultLabel) {
    label = resultLabel;
  } else if (bandLabel) {
    label = bandLabel;
  } else {
    label = "—";
  }
  let tone;
  if (isFumble) tone = "is-fumble";
  else if (isCritical) tone = "is-critical";
  else if (taskSuccess === false
    || (resultLevel !== null && resultLevel <= 1)
    || band === "fail" || band === "fumble") tone = "is-fail";
  else if (taskSuccess === true
    || (resultLevel !== null && resultLevel >= 2)
    || band === "regular" || band === "hard" || band === "extreme" || band === "critical") tone = "is-success";
  else tone = "is-success";
  return { label, labelKey, tone, value: stampValueText(entry) };
}

function buildDeclareStampView(entry) {
  const resultLevel = finite(entry?.resultLevel);
  const band = normalizeBand(entry?.band);
  const resultLabel = trim(entry?.resultLabel);
  const bandLabel = trim(entry?.bandLabel);
  let tone;
  if (band === "fumble" || resultLevel === 0) tone = "is-fumble";
  else if (band === "critical" || (resultLevel === 4 && isCriticalLabel(resultLabel))) tone = "is-critical";
  else if ((resultLevel !== null && resultLevel >= 2)
    || band === "regular" || band === "hard" || band === "extreme" || band === "critical") tone = "is-success";
  else tone = "is-fail";
  const first = firstText(bandLabel, resultLabel);
  const label = first;
  const labelKey = first ? null : "BRP.coc.hit";
  return { label, labelKey, tone, value: stampValueText(entry) };
}

function buildLuckView(entry, index) {
  const rawOriginal = finite(entry?.originalRawScore);
  const luck = entry?.luck && typeof entry.luck === "object" ? entry.luck : null;
  if (!luck && rawOriginal === null) return null;
  const value = luck ? finite(luck.value) : null;
  const max = luck ? finite(luck.max) : null;
  const hasBalance = !!luck && (value !== null || max !== null);
  const buttons = !!luck && entry?.permaInsane !== true && value !== null && value > 0;
  const particId = entry?.particId;
  const particType = entry?.particType;
  return {
    index,
    hasBalance,
    hasValue: value !== null,
    value: value === null ? "" : String(value),
    hasMax: max !== null,
    max: max === null ? "" : String(max),
    hasOriginal: rawOriginal !== null,
    original: rawOriginal === null ? "" : String(rawOriginal),
    buttons,
    particId: particId !== undefined && particId !== null ? String(particId) : "",
    particType: particType !== undefined && particType !== null ? String(particType) : "",
  };
}

function entryCommon(entry, index) {
  const name = firstText(entry?.particName, "?");
  const src = firstText(entry?.particImg);
  return {
    index,
    raw: entry && typeof entry === "object" ? entry : {},
    name,
    avatar: {
      src,
      hasSrc: !!src,
      fallback: ([...String(name || "?").trim()][0] ?? "?").toUpperCase(),
    },
    particId: entry?.particId ?? "",
    particType: entry?.particType ?? "",
  };
}

const STAT_CODE_LABELS = Object.freeze({
  str: Object.freeze(["BRP.StatsStr", "力量"]),
  con: Object.freeze(["BRP.StatsCon", "体质"]),
  siz: Object.freeze(["BRP.StatsSiz", "体型"]),
  dex: Object.freeze(["BRP.StatsDex", "敏捷"]),
  app: Object.freeze(["BRP.StatsCha", "外貌"]),
  cha: Object.freeze(["BRP.StatsCha", "外貌"]),
  int: Object.freeze(["BRP.StatsInt", "智力"]),
  pow: Object.freeze(["BRP.StatsPow", "意志"]),
  edu: Object.freeze(["BRP.StatsEdu", "教育"]),
});

function localizeCharacteristicCode(rawLabel, entry) {
  const text = trim(rawLabel);
  const candidate = text || trim(entry?.characteristic);
  if (!candidate) return text;
  const hit = STAT_CODE_LABELS[candidate.toLowerCase()];
  if (!hit) return text;
  try {
    const localized = globalThis.game?.i18n?.localize?.(hit[0]);
    if (typeof localized === "string" && localized.trim() !== "" && localized !== hit[0]) return localized;
  } catch { /* 无 game 环境回退中文 */ }
  return hit[1];
}

function buildSealEntryView(entry, index, data, meta) {
  const common = entryCommon(entry, index);
  const target = finite(entry?.targetScore);
  const required = normalizeRequiredBand(entry);
  const achieved = achievedBand(entry);
  const bandNorm = normalizeBand(entry?.band);
  const showBands = target !== null && (required !== null || bandNorm !== null || achieved !== null);
  const entryRollType = upper(entry?.rollType || data.rollType || meta.rollType);
  const rawLabel = trim(entry?.label);
  const label = entryRollType === "CH" ? localizeCharacteristicCode(rawLabel, entry) : rawLabel;
  const san = entryRollType === "SN" ? buildSanView(entry) : null;
  const chips = buildStatusChipsView(entry);
  return {
    ...common,
    label,
    labelKey: meta.kindKey,
    target,
    showBands,
    showTarget: !showBands && target !== null,
    bands: showBands ? buildBandsView(target, required, achieved) : null,
    dice: buildDiceView(entry),
    san,
    hasSan: !!san,
    chips,
    hasChips: chips.length > 0,
    stamp: checkStamp(entry),
    luck: buildLuckView(entry, index),
    hasLuck: !!(entry?.luck && typeof entry.luck === "object") || finite(entry?.originalRawScore) !== null,
    showResistance: meta.kindCode === "RE" || meta.kindCode === "PP",
  };
}

function buildDamageChipView(entry) {
  const damage = entry?.damage && typeof entry.damage === "object" ? entry.damage : null;
  if (!damage) return null;
  const total = finite(damage.total);
  const formula = trim(damage.formula);
  if (total === null && !formula) return null;
  const tier = trim(damage.tier ?? entry?.tier).toLowerCase();
  const spec = firstText(damage.specLabel, entry?.specLabel);
  return {
    tagKey: "BRP.coc.damageRoll",
    isMuted: damage.applied === false,
    hasTotal: total !== null,
    total: total === null ? "" : String(total),
    hasFormula: formula !== "",
    formula,
    isExtreme: tier === "extreme",
    extremeKey: BAND_KEYS.extreme,
    hasSpec: spec !== "",
    spec,
  };
}

function buildWoundChipsView(entry) {
  const wounds = entry?.wounds && typeof entry.wounds === "object" ? entry.wounds : null;
  if (!wounds) return [];
  const chips = [];
  const hpValue = finite(wounds.hpValue);
  const hpMax = finite(wounds.hpMax);
  if (hpValue !== null || hpMax !== null) {
    chips.push({
      className: "coc-chip coc-hp-chip",
      hp: true,
      text: `HP ${hpValue === null ? "—" : String(hpValue)}/${hpMax === null ? "—" : String(hpMax)}`,
      labelKey: null,
    });
  }
  if (wounds.majorWound) chips.push({ className: "coc-chip is-warn", labelKey: "BRP.coc.majorWound" });
  if (wounds.dying) chips.push({ className: "coc-chip is-danger", labelKey: "BRP.coc.dying" });
  if (wounds.dead) chips.push({ className: "coc-chip is-danger", labelKey: "BRP.coc.dead" });
  if (wounds.unconscious) chips.push({ className: "coc-chip is-warn", labelKey: "BRP.coc.unconscious" });
  return chips;
}

function buildResultEntryView(entry, index, meta) {
  const common = entryCommon(entry, index);
  const label = trim(entry?.label);
  const formula = trim(entry?.rollFormula);
  const tier = trim(entry?.tier).toLowerCase();
  const spec = trim(entry?.specLabel);
  const chips = [];
  if (formula) chips.push({ className: "coc-chip coc-formula-chip", labelKey: null, text: formula });
  if (tier === "extreme") chips.push({ className: "coc-chip is-danger", labelKey: BAND_KEYS.extreme, text: "" });
  if (spec) chips.push({ className: "coc-chip", labelKey: null, text: spec });
  return {
    ...common,
    label,
    labelKey: meta.kindKey,
    chips,
    hasChips: chips.length > 0,
    stamp: {
      tone: "is-neutral",
      label: "",
      labelKey: meta.kindCode === "AR" ? "BRP.armour" : "BRP.coc.damageRoll",
      value: stampValueText(entry),
    },
  };
}

function buildDeclareEntryView(entry, index, meta) {
  const common = entryCommon(entry, index);
  const label = trim(entry?.label);
  const target = finite(entry?.targetScore);
  const detail = entry?.diceDetail;
  const dice = buildDiceView(entry);
  const detailPresent = !!detail && typeof detail === "object";
  const damage = entry?.damage && typeof entry.damage === "object" ? entry.damage : null;
  const total = finite(damage?.total);
  const formula = trim(damage?.formula);
  const faces = Array.isArray(damage?.faces)
    ? damage.faces.filter((face) => finite(face) !== null)
    : [];
  return {
    ...common,
    label,
    labelKey: meta.kindKey,
    target,
    hasTarget: target !== null,
    dice: { ...(dice ?? {}), visible: !!dice, detailPresent },
    damage: {
      hasTotal: total !== null,
      total: total === null ? "" : String(total),
      hasFormula: formula !== "",
      formula,
      faces: faces.map(String),
      hasFaces: faces.length > 0,
      facesText: faces.join("、"),
    },
    noteKey: "BRP.coc.declareNote",
    stamp: buildDeclareStampView(entry),
  };
}

function findWinnerEntry(entries, winner) {
  const roleOf = (entry, index) => {
    const role = trim(entry?.opposed?.role).toLowerCase();
    if (role === "attacker" || role === "defender") return role;
    return index === 0 ? "attacker" : "defender";
  };
  for (let index = 0; index < entries.length; index += 1) {
    if (roleOf(entries[index], index) === winner) return entries[index];
  }
  return null;
}

function resolveOpposedOutcome(data, entries) {
  const cocOutcome = data?.coc?.outcome && typeof data.coc.outcome === "object" ? data.coc.outcome : null;
  const entryOutcome = entries.find((entry) => entry?.opposedOutcome && typeof entry.opposedOutcome === "object")?.opposedOutcome ?? null;
  const reroll = data?.coc?.reroll && typeof data.coc.reroll === "object" ? data.coc.reroll : null;
  const outcome = cocOutcome ?? entryOutcome ?? (reroll ? { winner: null, reason: reroll.reason ?? null } : null);
  if (!outcome) return null;
  const reason = trim(outcome.reason ?? reroll?.reason);
  const winner = outcome.winner === "attacker" || outcome.winner === "defender" ? outcome.winner : null;
  return {
    reason,
    winner,
    winnerEntry: winner ? findWinnerEntry(entries, winner) : null,
    reroll: outcome.reroll === true,
  };
}

function reasonKeyOf(reason) {
  return REASON_KEYS[trim(reason)] ?? REASON_UNKNOWN_KEY;
}

function buildOpposedVerdictView(resolved) {
  if (!resolved) return null;
  const { reason, winner, winnerEntry, reroll } = resolved;
  const reasonKey = reasonKeyOf(reason);
  if (winner) {
    const name = trim(winnerEntry?.particName);
    return {
      isWin: true,
      isOpposed: false,
      isCombined: false,
      isCooperative: false,
      tone: "is-win",
      name,
      hasName: !!name,
      nameKey: winner === "attacker" ? "BRP.coc.chat.attacker" : "BRP.coc.chat.defender",
      reasonKey,
      winKey: "BRP.coc.chat.win",
    };
  }
  const draw = REROLL_REASONS.has(reason) || reroll;
  return {
    isWin: false,
    isOpposed: true,
    isCombined: false,
    isCooperative: false,
    tone: draw ? "is-draw" : "is-lose",
    reasonKey,
  };
}

function buildVerdictView(data, entries, meta, opposed) {
  if (meta.kindCode === "OP" || meta.kindCode === "CB") {
    return buildOpposedVerdictView(opposed);
  }
  if (meta.kindCode === "GR") {
    const level = finite(data?.successLevel);
    if (level === null || level === -1) return null;
    let textKey;
    let tone;
    if (level === 0) { textKey = "BRP.coc.chat.groupAllFail"; tone = "is-fail"; }
    else if (level === 1) { textKey = "BRP.coc.chat.groupAllSucceed"; tone = "is-success"; }
    else { textKey = "BRP.coc.chat.groupPartial"; tone = "is-warn"; }
    const rollResult = finite(data?.rollResult);
    return {
      isWin: false,
      isOpposed: false,
      isCombined: true,
      isCooperative: false,
      tone,
      textKey,
      hasRoll: rollResult !== null,
      roll: rollResult === null ? "" : String(rollResult),
    };
  }
  if (meta.kindCode === "CO") {
    const label = trim(data?.successLabel);
    const roll = finite(data?.successRoll);
    if (!label && roll === null) return null;
    const level = finite(data?.successLevel);
    const tone = level !== null && level >= 2 ? "is-success" : "is-fail";
    return {
      isWin: false,
      isOpposed: false,
      isCombined: false,
      isCooperative: true,
      tone,
      hasLabel: !!label,
      label,
      hasRoll: roll !== null,
      roll: roll === null ? "" : String(roll),
    };
  }
  return null;
}

function buildActionsView(meta, state, entries, data) {
  if (state === "closed") return null;
  const kind = meta.kindCode;
  if (!["OP", "CB", "GR", "CO"].includes(kind)) return null;
  const initiator = data?.initiator ?? entries[0]?.particId ?? "";
  const initiatorType = data?.initiatorType ?? entries[0]?.particType ?? "";
  const buttons = [];
  if (kind === "OP" || kind === "CB") {
    buttons.push({
      preset: kind === "OP" ? "resolve-op-card" : "resolve-cb-card",
      className: `cardbutton gm-visible-only${kind === "OP" && entries.length < 2 ? " coc-not-ready" : ""}`,
      labelKey: "BRP.resolveCard",
    });
    buttons.push({ preset: "close-card", className: "cardbutton gm-visible-only", labelKey: "BRP.coc.chat.closeCheck" });
  } else {
    buttons.push({
      preset: kind === "GR" ? "resolve-gr-card" : "resolve-co-card",
      className: "cardbutton owner-only",
      labelKey: "BRP.resolveCard",
      hasPartic: true,
      particId: initiator === undefined || initiator === null ? "" : String(initiator),
      particType: initiatorType === undefined || initiatorType === null ? "" : String(initiatorType),
    });
    buttons.push({ preset: "close-card", className: "cardbutton owner-only", labelKey: "BRP.coc.chat.closeCheck" });
  }
  return { opNotReady: kind === "OP" && entries.length < 2, buttons };
}

function buildGroupEntriesView(entries, ctx) {
  const { showResult, meta, opposed, state } = ctx;
  const multi = entries.length > 1;
  return entries.map((entry, index) => {
    const common = entryCommon(entry, index);
    const target = finite(entry?.targetScore);
    const required = normalizeRequiredBand(entry);
    const achieved = showResult ? achievedBand(entry) : null;
    const bandNorm = normalizeBand(entry?.band);
    const showBands = target !== null
      && (required !== null || (showResult && (bandNorm !== null || achieved !== null)));
    const rawLabel = trim(entry?.label);
    const entryRollType = upper(entry?.rollType || data?.rollType);
    const label = entryRollType === "CH" ? localizeCharacteristicCode(rawLabel, entry) : rawLabel;
    const damageChip = showResult ? buildDamageChipView(entry) : null;
    const wounds = showResult ? buildWoundChipsView(entry) : [];
    return {
      ...common,
      label,
      hasLabel: !!label,
      target,
      showBands,
      showTarget: !showBands && target !== null,
      bands: showBands ? buildBandsView(target, required, achieved) : null,
      dice: showResult ? buildDiceView(entry) : null,
      damageChip,
      hasDamageChip: !!damageChip,
      wounds,
      hasChips: !!damageChip || wounds.length > 0,
      stamp: showResult ? { ...checkStamp(entry), compact: true } : null,
      hasStamp: showResult,
      isWinner: !!(showResult && multi && opposed?.winnerEntry && opposed.winnerEntry === entry),
      showRemove: state !== "closed",
    };
  });
}

function buildGroupView(data, entries, meta) {
  const closed = meta.state === "closed";
  const opposed = (meta.kindCode === "OP" || meta.kindCode === "CB")
    ? resolveOpposedOutcome(data, entries)
    : null;
  // Tie / cover: the system wrote an outcome but keeps the card open. Render
  // rolls, stamps and the verdict exactly like a closed card; keep buttons.
  const pending = !closed && !!opposed && (opposed.reroll === true || REROLL_REASONS.has(opposed.reason));
  const showResult = closed || pending;
  const empty = entries.length === 0;
  const entryViews = buildGroupEntriesView(entries, { showResult, meta, opposed, state: meta.state });
  const verdict = showResult ? buildVerdictView(data, entries, meta, opposed) : null;
  const actions = empty ? null : buildActionsView(meta, meta.state, entries, data);
  return {
    entries: entryViews,
    showResult,
    empty,
    emptyKey: "BRP.coc.chat.cardClosed",
    showSeat: !showResult && meta.kindCode === "OP" && entries.length === 1,
    awaitingKey: "BRP.coc.chat.awaitingOpponent",
    verdict,
    actions,
    showActions: !!actions,
  };
}

export function buildChatCardView(chatMsgData) {
  const data = chatMsgData && typeof chatMsgData === "object" ? chatMsgData : {};
  const cardType = upper(data.cardType);
  const rollType = upper(data.rollType);
  const template = String(data.chatTemplate ?? "");
  const declare = data.declare === true || cardType === "CD" || /roll-declare\.html/.test(template);
  const variant = resolveVariant({ cardType, rollType, template, declare });
  const meta = resolveCardMeta(data, variant);
  const entries = Array.isArray(data.chatCard) ? data.chatCard : [];

  let entryViews = [];
  let group = null;
  if (variant?.name === "declare") {
    entryViews = entries.map((entry, index) => buildDeclareEntryView(entry, index, meta));
  } else if (variant?.name === "result") {
    entryViews = entries.map((entry, index) => buildResultEntryView(entry, index, meta));
  } else if (variant?.name === "group") {
    group = buildGroupView(data, entries, meta);
    entryViews = group.entries;
  } else if (variant?.name === "seal") {
    entryViews = entries.map((entry, index) => buildSealEntryView(entry, index, data, meta));
  }

  const initiator = data.initiator ?? entries[0]?.particId ?? "";
  const initiatorType = data.initiatorType ?? entries[0]?.particType ?? "";

  return {
    ...data,
    variant: variant?.name ?? null,
    variantClass: variant?.className ?? "",
    cardClass: variant ? `coc-card ${variant.className}` : "coc-card",
    kindCode: meta.kindCode,
    kindKey: meta.kindKey,
    dataKind: meta.dataKind,
    state: meta.state,
    closed: meta.state === "closed",
    cardType: meta.cardType,
    rollType: meta.rollType,
    isSeal: variant?.name === "seal",
    isGroup: variant?.name === "group",
    isResult: variant?.name === "result",
    isDeclare: variant?.name === "declare",
    entries: entryViews,
    hasEntries: entryViews.length > 0,
    showResult: group ? group.showResult : false,
    empty: group ? group.empty : false,
    emptyKey: group?.emptyKey ?? "BRP.coc.chat.cardClosed",
    showSeat: group ? group.showSeat : false,
    awaitingKey: group?.awaitingKey ?? "BRP.coc.chat.awaitingOpponent",
    verdict: group ? group.verdict : null,
    actions: group ? group.actions : null,
    showActions: group ? group.showActions : false,
    initiator,
    initiatorType,
    madness: data.madness ?? null,
  };
}

export const COC_CHAT_VIEW_KEYS = Object.freeze({
  cardTypes: CARD_TYPE_LABEL_KEYS,
  bands: BAND_KEYS,
  reasons: REASON_KEYS,
  reasonUnknown: REASON_UNKNOWN_KEY,
});
