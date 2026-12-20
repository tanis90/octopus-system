// CoC chat-card presentation regressions (pure Node, no jsdom / Foundry).
//
//   node tools/tests/coc-chat-cards.mjs
//
// Covers:
//   1. module/apps/coc-chat-view.mjs view-model parity with the frontend
//      presentation layer (variant/kind, difficulty ladder, dice order, stamp
//      tones, SAN strip, chips, luck footer, group verdicts, tie/cover pending
//      result without closing, seat row, closed-card empty state, declare data)
//   2. the ten chat templates render from the view model and keep the legacy
//      owner hooks (form.brp.gr-card, ol.gr-list, dice-roll/actor-roll,
//      open-actor, cardbutton presets, owner-only/gm-visible-only,
//      data-mt-declare-*)
//   3. static i18n gate: every literal BRP.coc.* key in templates/chat/*.html
//      and the view model, plus every COC_CHAT_VIEW_KEYS table entry, exists as
//      a non-empty string in both lang/zh-CN.json and lang/en.json; NEW_KEYS
//      must be landed verbatim
//   4. css/coc-chat.css registration + token fallbacks + scoped hidden rule
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildChatCardView, COC_CHAT_VIEW_KEYS } from "../../module/apps/coc-chat-view.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");

const checks = {};
const errors = [];
const check = (name, ok, detail) => {
  const passed = ok === true;
  checks[name] = passed ? true : { ok: false, detail: detail ?? ok };
  if (!passed) errors.push(`${name}: ${JSON.stringify(detail ?? ok)}`);
};

// Landed zh-CN / en text for the keys added under BRP.coc in lang/*.json.
const NEW_KEYS = {
  "BRP.coc.cardKind.CD": ["攻击宣言", "Attack Declaration"],
  "BRP.coc.cardKind.CM": ["攻击检定", "Attack Roll"],
  "BRP.coc.cardKind.SN": ["理智检定", "Sanity Roll"],
  "BRP.coc.cardKind.LK": ["幸运检定", "Luck Roll"],
  "BRP.coc.cardKind.CH": ["特征检定", "Characteristic Roll"],
  "BRP.coc.cardKind.QC": ["快速战斗", "Quick Combat"],
  "BRP.coc.cardKind.SK": ["技能检定", "Skill Roll"],
  "BRP.coc.cardKind.RE": ["抵抗检定", "Resistance Roll"],
  "BRP.coc.cardKind.PP": ["意志对抗", "POW v POW"],
  "BRP.coc.cardKind.CB": ["战斗检定", "Combat Roll"],
  "BRP.coc.cardKind.DM": ["伤害掷骰", "Damage Roll"],
  "BRP.coc.cardKind.IM": ["伤害掷骰", "Damage Roll"],
  "BRP.coc.cardKind.AR": ["护甲掷骰", "Armor Roll"],
  "BRP.coc.cardKind.CHECK": ["检定", "Check"],

  "BRP.coc.chat.band.regular": ["常规", "Regular"],
  "BRP.coc.chat.band.hard": ["困难", "Hard"],
  "BRP.coc.chat.band.extreme": ["极难", "Extreme"],

  "BRP.coc.chat.reason.both-failed": ["双方均失败", "Both failed"],
  "BRP.coc.chat.reason.both-missed": ["双方均未命中", "Both missed"],
  "BRP.coc.chat.reason.attacker-penalty-die": ["掩体成功", "Cover taken"],
  "BRP.coc.chat.reason.cover-not-allowed": ["无法扑掩体", "Cannot dive for cover"],
  "BRP.coc.chat.reason.illegal-fightback": ["枪械无法反击", "Firearms cannot fight back"],
  "BRP.coc.chat.reason.unopposed": ["未遭防御", "Undefended"],
  "BRP.coc.chat.reason.attacker-higher": ["攻击方等级更高", "Attacker higher"],
  "BRP.coc.chat.reason.defender-higher": ["防守方等级更高", "Defender higher"],
  "BRP.coc.chat.reason.dodged": ["闪避成功", "Dodged"],
  "BRP.coc.chat.reason.dodge-tie": ["闪避平局", "Dodge tie"],
  "BRP.coc.chat.reason.fightback-tie": ["反击平局", "Fightback tie"],
  "BRP.coc.chat.reason.hit": ["命中", "Hit"],
  "BRP.coc.chat.reason.unknown": ["未决", "Undecided"],

  "BRP.coc.chat.win": ["胜", "wins"],
  "BRP.coc.chat.attacker": ["攻击方", "Attacker"],
  "BRP.coc.chat.defender": ["防守方", "Defender"],
  "BRP.coc.chat.cardClosed": ["卡片已关闭", "Card closed"],
  "BRP.coc.chat.closeCheck": ["关闭检定", "Close Check"],
  "BRP.coc.chat.retiredCheck": ["该检定已停用。", "This check is retired."],
  "BRP.coc.chat.treatmentApplied": ["有效", "Effective"],
  "BRP.coc.chat.treatmentIneffective": ["无效", "No effect"],
  "BRP.coc.chat.luckOrigin": ["原 {value}", "Was {value}"],
  "BRP.coc.chat.luckOriginTitle": ["幸运调整前骰值", "Die result before Luck adjustment"],

  "BRP.coc.chat.ariaSep": ["；", "; "],
  "BRP.coc.chat.bandsAria": [
    "目标：常规 ≤{regular}，困难 ≤{hard}，极难 ≤{extreme}",
    "Target: Regular ≤{regular}, Hard ≤{hard}, Extreme ≤{extreme}",
  ],
  "BRP.coc.chat.bandsAriaRequired": ["需要{band}", "needs {band}"],
  "BRP.coc.chat.bandsAriaAchieved": ["结果{band}", "result {band}"],
  "BRP.coc.chat.diceModBonus": ["奖励 +{n}", "Bonus +{n}"],
  "BRP.coc.chat.diceModPenalty": ["惩罚 -{n}", "Penalty -{n}"],
  "BRP.coc.chat.diceAriaBonus": ["奖励骰 +{n}", "Bonus die +{n}"],
  "BRP.coc.chat.diceAriaPenalty": ["惩罚骰 -{n}", "Penalty die -{n}"],
  "BRP.coc.chat.diceAriaUnits": ["个位 {units}", "Units {units}"],
  "BRP.coc.chat.diceAriaTens": ["十位 {tens}", "Tens {tens}"],
  "BRP.coc.chat.diceAriaChosenTens": ["采用十位 {tens}", "Chosen tens {tens}"],
  "BRP.coc.chat.diceAriaResult": ["结果 {result}", "Result {result}"],
  "BRP.coc.chat.sanPending": ["理智损失 {loss} 待结算", "SAN loss {loss} pending settlement"],
  "BRP.coc.chat.sanPendingFormula": [
    "理智损失 {loss} 待结算（{formula}）",
    "SAN loss {loss} pending settlement ({formula})",
  ],
  "BRP.coc.chat.sanAria": ["理智：{before} → {after}", "SAN: {before} → {after}"],
  "BRP.coc.chat.sanAriaLoss": [
    "理智：{before} → {after}，损失 {loss}",
    "SAN: {before} → {after}, loss {loss}",
  ],
  "BRP.coc.chat.sanAriaFormula": [
    "理智：{before} → {after}（{formula}）",
    "SAN: {before} → {after} ({formula})",
  ],
  "BRP.coc.chat.sanAriaLossFormula": [
    "理智：{before} → {after}，损失 {loss}（{formula}）",
    "SAN: {before} → {after}, loss {loss} ({formula})",
  ],
  "BRP.coc.chat.damageFacesAria": ["伤害骰面 {faces}", "Damage die faces {faces}"],
  "BRP.coc.chat.verdictWinAria": ["{name} 胜：{reason}", "{name} wins: {reason}"],

  "BRP.coc.request.target": ["目标 {score}%", "Target {score}%"],
  "BRP.coc.request.difficulty": ["难度：{band}", "Difficulty: {band}"],
  "BRP.coc.request.bonus": ["奖励骰：{n}", "Bonus dice: {n}"],
  "BRP.coc.request.penalty": ["惩罚骰：{n}", "Penalty dice: {n}"],
  "BRP.coc.request.sanLoss": ["理智损失：{success}/{fail}", "SAN loss: {success}/{fail}"],
  "BRP.coc.request.roll": ["进行检定", "Roll"],
};

const deepFreeze = (value) => {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};
const viewOf = (data) => buildChatCardView(deepFreeze(data));

const sealEntry = (overrides = {}) => ({
  rollType: "SK",
  particName: "调查员甲",
  particId: "actor-a",
  particType: "actor",
  particImg: "/img/actor-a.png",
  label: "侦查",
  targetScore: 25,
  rawScore: 25,
  band: "regular",
  bandRank: 2,
  bandLabel: "常规成功",
  resultLevel: 2,
  resultLabel: "常规成功",
  rollVal: 17,
  rollResult: 17,
  requiredBand: "hard",
  requiredBandLabel: "困难成功",
  taskSuccess: true,
  diceDetail: { formula: "3D10", faces: [4, 3, 4], units: 4, tens: 3, chosenTens: 3, bonus: 1, penalty: 0 },
  luck: { value: 40, max: 50 },
  originalRawScore: 31,
  healing: 0,
  healingLabel: "",
  malfunction: 0,
  permaInsane: false,
  ...overrides,
});

const duelEntries = () => [
  {
    rollType: "SK", particName: "调查员甲", particId: "actor-a", particType: "actor", particImg: "/img/a.png",
    label: "侦查", targetScore: 60, rawScore: 60, band: "hard", bandRank: 3, bandLabel: "困难成功",
    resultLevel: 3, resultLabel: "困难成功", rollVal: 24, requiredBand: "regular", requiredBandLabel: "常规成功",
    taskSuccess: true,
    diceDetail: { formula: "1D100", faces: [24], units: 4, tens: 2, chosenTens: 2, bonus: 0, penalty: 0 },
  },
  {
    rollType: "SK", particName: "调查员乙", particId: "actor-b", particType: "actor", particImg: "/img/b.png",
    label: "闪避", targetScore: 50, rawScore: 50, band: "regular", bandRank: 2, bandLabel: "常规成功",
    resultLevel: 2, resultLabel: "常规成功", rollVal: 31, requiredBand: "regular", requiredBandLabel: "常规成功",
    taskSuccess: true,
    diceDetail: { formula: "2D10", faces: [1, 2], units: 1, tens: 2, chosenTens: 2, bonus: 0, penalty: 1 },
    opposedOutcome: { winner: "attacker", reason: "band" },
  },
];

// ==========================================================================
// 1. Seal card: ladder / dice / stamp / luck / SAN / chips
// ==========================================================================
{
  const entry = sealEntry();
  const view = viewOf({ rollType: "SK", cardType: "NO", state: "closed", chatCard: [entry] });
  check("seal.variant", view.variant === "seal" && view.cardClass === "coc-card coc-seal"
    && view.kindCode === "SK" && view.kindKey === "BRP.coc.cardKind.SK"
    && view.dataKind === "sk" && view.state === "closed"
    && view.cardType === "NO" && view.rollType === "SK");
  const item = view.entries[0];
  const cellText = (cell) => `${cell.value}`;
  check("seal.bands.thresholds",
    item.showBands && item.bands.regular === 25 && item.bands.hard === 12 && item.bands.extreme === 5
    && item.bands.cells.map(cellText).join(",") === "25,12,5",
    item.bands);
  check("seal.bands.classes",
    item.bands.cells[0].isAchieved && !item.bands.cells[0].isRequired
    && item.bands.cells[1].isRequired && !item.bands.cells[1].isAchieved
    && !item.bands.cells[2].isRequired && !item.bands.cells[2].isAchieved,
    item.bands.cells);
  check("seal.bands.ariaKeys",
    item.bands.requiredKey === "BRP.coc.chat.band.hard"
    && item.bands.achievedKey === "BRP.coc.chat.band.regular"
    && item.bands.cells.every((cell) => cell.labelKey.startsWith("BRP.coc.chat.band.")));
  // required == achieved: both classes are set exactly like the frontend; CSS makes achieved win.
  const overlap = viewOf({ rollType: "SK", cardType: "NO", state: "closed", chatCard: [sealEntry({ requiredBand: "regular" })] });
  check("seal.bands.requiredAndAchievedOverlap",
    overlap.entries[0].bands.cells[0].isRequired === true
    && overlap.entries[0].bands.cells[0].isAchieved === true);
  check("seal.title.targetOnlyWithoutBands",
    item.showTarget === false && item.target === 25
    && viewOf({ rollType: "SK", cardType: "NO", state: "closed", chatCard: [sealEntry({ band: null, resultLevel: 1, requiredBand: null, requiredBandLabel: null, taskSuccess: null, bandLabel: null })] }).entries[0].showTarget === true);

  const dice = item.dice;
  check("seal.dice.order",
    dice.hasBonus && dice.bonus === 1 && !dice.hasPenalty
    && dice.hasChosen && dice.chosenTens === "3" && dice.units === "4"
    && dice.dropped.length === 1 && dice.dropped[0] === "4" && dice.hasDropped
    && dice.tensText === "3、4" && dice.chosenTensRaw === "3"
    && dice.result === "17" && dice.hasResult,
    dice);
  const penaltyEntry = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ diceDetail: { faces: [4, 3, 4], chosenTens: 4, bonus: 0, penalty: 2 } })],
  }).entries[0].dice;
  check("seal.dice.chosenTensBeforeUnitsAndDroppedAfter",
    penaltyEntry.hasPenalty && penaltyEntry.penalty === 2 && !penaltyEntry.hasBonus
    && penaltyEntry.chosenTens === "4" && penaltyEntry.units === "4"
    && penaltyEntry.dropped.join(",") === "3",
    penaltyEntry);
  check("seal.dice.hiddenWhenNothingToShow",
    viewOf({
      rollType: "SK", cardType: "NO", state: "closed",
      chatCard: [sealEntry({ diceDetail: { faces: [17], chosenTens: 1, bonus: 0, penalty: 0 } })],
    }).entries[0].dice === null);

  const stamp = item.stamp;
  check("seal.stamp.success",
    stamp.tone === "is-success" && stamp.label === "常规成功" && stamp.labelKey === null && stamp.value === "17",
    stamp);
  const failView = viewOf({ rollType: "SK", cardType: "NO", state: "closed", chatCard: [sealEntry({ taskSuccess: false })] });
  check("seal.stamp.taskFailed",
    failView.entries[0].stamp.tone === "is-fail"
    && failView.entries[0].stamp.labelKey === "BRP.resultLevel.1"
    && failView.entries[0].stamp.label === "");
  const fumbleView = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ band: "fumble", resultLevel: 0, resultLabel: "大失败", bandLabel: "大失败", taskSuccess: false })],
  });
  check("seal.stamp.fumble",
    fumbleView.entries[0].stamp.tone === "is-fumble" && fumbleView.entries[0].stamp.label === "大失败");
  const fumbleFallback = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ band: "fumble", resultLevel: 0, resultLabel: "", bandLabel: "", taskSuccess: false })],
  });
  check("seal.stamp.fumbleLabelKey",
    fumbleFallback.entries[0].stamp.labelKey === "BRP.cocBand.fumble");
  const criticalView = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ band: "critical", resultLevel: 4, resultLabel: "大成功", bandLabel: "大成功", taskSuccess: true })],
  });
  check("seal.stamp.critical",
    criticalView.entries[0].stamp.tone === "is-critical" && criticalView.entries[0].stamp.label === "大成功");
  const plainFail = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ band: "fail", resultLevel: 1, resultLabel: "失败", bandLabel: "失败", taskSuccess: false })],
  });
  check("seal.stamp.plainFail",
    plainFail.entries[0].stamp.tone === "is-fail"
    && plainFail.entries[0].stamp.labelKey === "BRP.resultLevel.1");

  check("seal.luck",
    item.hasLuck && item.luck.hasBalance && item.luck.value === "40" && item.luck.max === "50"
    && item.luck.hasOriginal && item.luck.original === "31" && item.luck.buttons
    && item.luck.index === 0 && item.luck.particId === "actor-a" && item.luck.particType === "actor",
    item.luck);
  const noLuck = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ luck: null, originalRawScore: null })],
  });
  check("seal.luck.absent", noLuck.entries[0].hasLuck === false && noLuck.entries[0].luck === null);
  const permaLuck = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ permaInsane: true })],
  });
  check("seal.luck.permaInsaneNoButtons", permaLuck.entries[0].luck.buttons === false);

  const avatarless = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({ particImg: "", particName: "ab" })],
  }).entries[0].avatar;
  check("seal.avatar.fallback", avatarless.hasSrc === false && avatarless.fallback === "A");
}
{
  const entry = sealEntry({
    rollType: "SN", label: "理智", targetScore: 60, band: "regular", bandLabel: "常规成功",
    resultLevel: 2, resultLabel: "常规成功", requiredBand: "regular", requiredBandLabel: "常规成功",
    taskSuccess: true, rollVal: 23, rollResult: 23, diceDetail: null, luck: null, originalRawScore: null,
    sanLoss: 3, sanAfter: 62, sanLossFormulaUsed: "1D6",
    sanitySettlement: { status: "applied", loss: 3, sanBefore: 65, sanAfter: 62 },
  });
  const view = viewOf({ rollType: "SN", cardType: "NO", state: "closed", chatCard: [entry] });
  const item = view.entries[0];
  check("san.settled",
    item.hasSan && !item.san.pending && item.san.before === "65" && item.san.after === "62"
    && item.san.hasLoss && item.san.loss === "3" && item.san.hasFormula && item.san.formula === "1D6"
    && view.kindKey === "BRP.coc.cardKind.SN",
    item.san);
  const pending = viewOf({
    rollType: "SN", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      rollType: "SN", label: "理智", sanLoss: 4, sanAfter: null, sanLossFormulaUsed: "1D4",
      sanitySettlement: null, diceDetail: null, luck: null, originalRawScore: null,
    })],
  }).entries[0];
  check("san.pending",
    pending.hasSan && pending.san.pending && pending.san.hasLoss && pending.san.loss === "4"
    && pending.san.hasFormula && pending.san.formula === "1D4"
    && pending.san.before === "" && pending.san.after === "",
    pending.san);
  const settledNoBefore = viewOf({
    rollType: "SN", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      rollType: "SN", sanLoss: 3, sanAfter: 62, sanLossFormulaUsed: "",
      sanitySettlement: { status: "applied" }, bandLabel: "常规成功",
    })],
  }).entries[0].san;
  check("san.settledReconstructsBefore",
    settledNoBefore.pending === false && settledNoBefore.before === "65" && settledNoBefore.after === "62");
}
{
  const treated = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      band: "regular", bandLabel: "常规成功", resultLevel: 2, resultLabel: "常规成功", taskSuccess: true,
      diceDetail: null, cocTreatment: { skill: "first-aid", applied: true, formula: "1" },
      healing: 1, malfunction: -5, permaInsane: true, luck: null, originalRawScore: null,
    })],
  }).entries[0].chips;
  check("chips.treatmentMalfunctionPerma",
    treated.length === 3
    && treated[0].className === "coc-chip is-success" && treated[0].labelKey === "BRP.coc.firstAid"
    && treated[0].hasTail && treated[0].tail === "+1"
    && treated[1].labelKey === "BRP.malfunction" && treated[1].className.includes("is-danger")
    && treated[2].labelKey === "BRP.madness.permaInsane" && treated[2].className.includes("is-danger"),
    treated);
  const ineffective = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      band: "fail", bandLabel: "失败", resultLevel: 1, resultLabel: "失败", taskSuccess: false,
      diceDetail: null, cocTreatment: { skill: "medicine", applied: false }, healing: 0,
      luck: null, originalRawScore: null,
    })],
  }).entries[0].chips[0];
  check("chips.medicineIneffective",
    ineffective.labelKey === "BRP.coc.medicine" && ineffective.className === "coc-chip is-danger"
    && ineffective.hasTail && ineffective.tailKey === "BRP.coc.chat.treatmentIneffective",
    ineffective);
  const effective = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      diceDetail: null, luck: null, originalRawScore: null,
      cocTreatment: { skill: "medicine", applied: true, formula: "" }, healing: 0,
    })],
  }).entries[0].chips[0];
  check("chips.treatmentEffectiveFallback",
    effective.hasTail && effective.tailKey === "BRP.coc.chat.treatmentApplied",
    effective);
  const formulaHeal = viewOf({
    rollType: "SK", cardType: "NO", state: "closed",
    chatCard: [sealEntry({
      diceDetail: null, luck: null, originalRawScore: null,
      cocTreatment: { skill: "first-aid", applied: true, formula: "1D3" }, healing: 0,
    })],
  }).entries[0].chips[0];
  check("chips.treatmentFormulaTail", formulaHeal.tail === "+1D3", formulaHeal);
}

// ==========================================================================
// 2. Combat group card (CB): verdicts, pending cover result, empty state
// ==========================================================================
{
  const entries = duelEntries();
  const view = viewOf({
    cardType: "CB", rollType: "CM", state: "closed", chatCard: entries,
    coc: { outcome: { winner: "attacker", reason: "attacker-higher" } },
  });
  check("cb.closed.entries",
    view.isGroup && view.dataKind === "cb" && view.kindKey === "BRP.coc.cardKind.CB"
    && view.showResult && view.entries.length === 2
    && view.entries.every((entry) => entry.hasStamp && entry.stamp.compact === true)
    && view.entries[0].isWinner && !view.entries[1].isWinner,
    view.entries.map((entry) => ({ winner: entry.isWinner, stamp: entry.hasStamp })));
  check("cb.closed.verdict",
    view.verdict && view.verdict.isWin && view.verdict.tone === "is-win"
    && view.verdict.name === "调查员甲" && view.verdict.hasName
    && view.verdict.reasonKey === "BRP.coc.chat.reason.attacker-higher"
    && view.verdict.winKey === "BRP.coc.chat.win",
    view.verdict);
  check("cb.closed.noActions", view.showActions === false && view.actions === null);
  const firstBands = view.entries[0].bands;
  check("cb.closed.bands",
    firstBands.cells[0].isRequired && firstBands.cells[1].isAchieved && !firstBands.cells[2].isRequired,
    firstBands.cells);
  check("cb.closed.dice.rules",
    view.entries[0].dice === null
    && view.entries[1].dice.hasPenalty && view.entries[1].dice.chosenTens === "2"
    && view.entries[1].dice.units === "1" && view.entries[1].dice.dropped.length === 0,
    view.entries.map((entry) => entry.dice));
}
{
  const entries = duelEntries().map((entry) => ({ ...entry, opposedOutcome: undefined }));
  const cases = [
    ["both-failed", "BRP.coc.chat.reason.both-failed", "is-lose"],
    ["both-missed", "BRP.coc.chat.reason.both-missed", "is-lose"],
    ["attacker-penalty-die", "BRP.coc.chat.reason.attacker-penalty-die", "is-draw"],
    ["cover-not-allowed", "BRP.coc.chat.reason.cover-not-allowed", "is-lose"],
    ["illegal-fightback", "BRP.coc.chat.reason.illegal-fightback", "is-lose"],
    ["unopposed", "BRP.coc.chat.reason.unopposed", "is-lose"],
    ["attacker-higher", "BRP.coc.chat.reason.attacker-higher", "is-lose"],
    ["defender-higher", "BRP.coc.chat.reason.defender-higher", "is-lose"],
    ["dodged", "BRP.coc.chat.reason.dodged", "is-lose"],
    ["dodge-tie", "BRP.coc.chat.reason.dodge-tie", "is-lose"],
    ["fightback-tie", "BRP.coc.chat.reason.fightback-tie", "is-lose"],
    ["hit", "BRP.coc.chat.reason.hit", "is-lose"],
    ["some-new-reason", "BRP.coc.chat.reason.unknown", "is-lose"],
  ];
  for (const [reason, reasonKey, tone] of cases) {
    const view = viewOf({
      cardType: "CB", rollType: "CM", state: "closed", chatCard: entries,
      coc: { outcome: { winner: null, reason } },
    });
    check(`verdict.reason.${reason}`,
      view.verdict && !view.verdict.isWin
      && view.verdict.tone === tone && view.verdict.reasonKey === reasonKey,
      view.verdict);
  }
}
{
  const entries = duelEntries();
  const view = viewOf({
    cardType: "CB", rollType: "CM", state: "open", chatCard: entries,
    coc: { outcome: { winner: "attacker", reason: "attacker-higher" } },
  });
  check("cb.open.noResult",
    view.showResult === false && view.entries.every((entry) => !entry.hasStamp && entry.dice === null)
    && view.verdict === null);
  check("cb.open.actions",
    view.showActions
    && view.actions.buttons.map((button) => button.preset).join(",") === "resolve-cb-card,close-card"
    && view.actions.buttons.every((button) => button.className.includes("gm-visible-only"))
    && view.actions.opNotReady === undefined,
    view.actions);
  check("cb.open.remove",
    view.entries.every((entry) => entry.showRemove)
    && view.entries.every((entry, index) => entry.index === index));
  check("cb.open.requiredOnly",
    view.entries[0].showBands && view.entries[0].bands.cells[0].isRequired
    && view.entries[0].bands.cells.every((cell) => !cell.isAchieved));
}
{
  const [first] = duelEntries();
  const one = viewOf({ cardType: "CB", rollType: "CM", state: "open", chatCard: [first] });
  check("cb.open.singleEntryNoSeat",
    !("showSeat" in one) && !("awaitingKey" in one)
    && one.showResult === false && one.showActions
    && one.actions.buttons.map((button) => button.preset).join(",") === "resolve-cb-card,close-card"
    && one.actions.buttons.every((button) => !button.className.includes("coc-not-ready")),
    { actions: one.actions });
  const closed = viewOf({ cardType: "CB", rollType: "CM", state: "closed", chatCard: [first] });
  check("cb.closed.singleEntryNoSeat", !("showSeat" in closed) && closed.showResult === true);
  for (const retiredType of ["OP", "GR", "CO"]) {
    const retired = viewOf({ cardType: retiredType, rollType: "SK", state: "open", chatCard: [first] });
    check(`retired.view.${retiredType}`,
      retired.variant !== "group" && retired.kindKey !== `BRP.coc.cardKind.${retiredType}`
      && retired.actions === null && retired.verdict === null
      && !("showSeat" in retired),
      { variant: retired.variant, kindKey: retired.kindKey, actions: retired.actions });
  }
}
{
  // Cover while still open: results render like a closed card, buttons stay.
  const entries = duelEntries().map((entry) => ({ ...entry, opposedOutcome: undefined }));
  const cover = viewOf({
    cardType: "CB", rollType: "CM", state: "open", chatCard: entries,
    coc: {
      outcome: { winner: null, reroll: true, reason: "attacker-penalty-die" },
      reroll: { reason: "attacker-penalty-die", mode: "attacker", penaltyDice: 1 },
    },
  });
  check("cb.pending.cover",
    cover.showResult === true && cover.verdict && cover.verdict.tone === "is-draw"
    && cover.verdict.reasonKey === "BRP.coc.chat.reason.attacker-penalty-die"
    && cover.entries.every((entry) => entry.hasStamp && entry.stamp.compact)
    && cover.showActions
    && cover.actions.buttons.some((button) => button.preset === "resolve-cb-card"),
    { verdict: cover.verdict, actions: cover.actions });
}
{
  const entries = [
    {
      rollType: "CM", particName: "攻击者", particId: "actor-atk", particType: "actor", particImg: "/img/atk.png",
      label: "格斗", targetScore: 50, rawScore: 50, band: "regular", bandRank: 2, bandLabel: "常规成功",
      resultLevel: 2, resultLabel: "常规成功", rollVal: 40, requiredBand: "regular", requiredBandLabel: "常规成功",
      taskSuccess: true, opposed: { role: "attacker", choice: "dodge", kind: "melee" },
      diceDetail: null, opposedOutcome: { winner: "defender", reason: "dodged" },
    },
    {
      rollType: "SK", particName: "防守者", particId: "actor-def", particType: "actor", particImg: "/img/def.png",
      label: "闪避", targetScore: 60, rawScore: 60, band: "hard", bandRank: 3, bandLabel: "困难成功",
      resultLevel: 3, resultLabel: "困难成功", rollVal: 22, requiredBand: "regular", requiredBandLabel: "常规成功",
      taskSuccess: true, opposed: { role: "defender", choice: "dodge" },
      diceDetail: null, opposedOutcome: { winner: "defender", reason: "dodged" },
      damage: { total: 5, formula: "1D6+2", tier: "extreme", specLabel: "穿透", applied: false },
      wounds: { hpValue: 3, hpMax: 12, majorWound: true, dying: false, dead: false, unconscious: false },
    },
  ];
  const view = viewOf({
    cardType: "CB", rollType: "CM", state: "closed", chatCard: entries,
    coc: { outcome: { winner: "defender", reason: "dodged" } },
  });
  const defender = view.entries[1];
  check("cb.damageChip",
    defender.hasDamageChip && defender.damageChip.isMuted
    && defender.damageChip.tagKey === "BRP.coc.damageRoll"
    && defender.damageChip.total === "5" && defender.damageChip.hasFormula
    && defender.damageChip.formula === "1D6+2" && defender.damageChip.isExtreme
    && defender.damageChip.extremeKey === "BRP.coc.chat.band.extreme"
    && defender.damageChip.spec === "穿透" && defender.damageChip.hasSpec,
    defender.damageChip);
  check("cb.wounds",
    defender.hasChips && defender.wounds.length === 2
    && defender.wounds[0].hp && defender.wounds[0].text === "HP 3/12"
    && defender.wounds[1].labelKey === "BRP.coc.majorWound"
    && defender.wounds[1].className.includes("is-warn"),
    defender.wounds);
  check("cb.verdict.roleWinner",
    view.verdict && view.verdict.isWin && view.verdict.name === "防守者"
    && view.verdict.reasonKey === "BRP.coc.chat.reason.dodged"
    && view.kindKey === "BRP.coc.cardKind.CB",
    view.verdict);
  const dead = viewOf({
    cardType: "CB", rollType: "CM", state: "closed",
    chatCard: [{ ...entries[1], damage: null, wounds: { hpValue: 0, hpMax: 12, majorWound: true, dying: true, dead: true, unconscious: true } }],
  }).entries[0].wounds;
  check("cb.wounds.allStates",
    dead.map((chip) => chip.labelKey).join(",") === ",BRP.coc.majorWound,BRP.coc.dying,BRP.coc.dead,BRP.coc.unconscious"
    && dead[0].hp && dead[0].text === "HP 0/12"
    && dead[3].className.includes("is-danger") && dead[4].className.includes("is-warn"),
    dead);
}
{
  const empty = viewOf({ cardType: "CB", rollType: "CM", state: "closed", chatCard: [] });
  check("empty.closedGroup",
    empty.empty === true && empty.emptyKey === "BRP.coc.chat.cardClosed"
    && empty.entries.length === 0 && empty.showActions === false && empty.verdict === null,
    empty);
  const open = viewOf({ cardType: "CB", rollType: "CM", state: "open", chatCard: [] });
  check("empty.openGroup", open.empty === true && open.showActions === false);
}

// ==========================================================================
// 3. Result / declare cards + variant resolution
// ==========================================================================
{
  const entry = {
    rollType: "DM", particName: "调查员甲", particId: "actor-a", particType: "actor", particImg: "/img/a.png",
    label: "左轮手枪", rollFormula: "1D6+2", rollVal: 6, rollResult: 6, tier: "extreme", specLabel: "穿透",
    resultLevel: 4, resultLabel: "极难成功",
  };
  const view = viewOf({ cardType: "DM", rollType: "DM", state: "closed", chatCard: [entry] });
  const item = view.entries[0];
  check("damage.card",
    view.variant === "result" && view.dataKind === "damage"
    && view.kindKey === "BRP.coc.cardKind.DM"
    && item.hasChips && item.chips.map((chip) => chip.text || chip.labelKey).join("|") === "1D6+2|BRP.coc.chat.band.extreme|穿透"
    && item.stamp.tone === "is-neutral"
    && item.stamp.labelKey === "BRP.coc.damageRoll" && item.stamp.value === "6"
    && !item.showBands && item.bands == null,
    item);
  const armour = viewOf({
    cardType: "AR", rollType: "AR", state: "closed",
    chatCard: [{
      rollType: "AR", particName: "调查员乙", particId: "actor-b", particType: "actor", particImg: "/img/b.png",
      label: "皮甲", rollFormula: "1D4", rollVal: 4, rollResult: 4, tier: "regular", specLabel: "",
    }],
  });
  check("armour.card",
    armour.variant === "result" && armour.dataKind === "armour"
    && armour.kindKey === "BRP.coc.cardKind.AR"
    && armour.entries[0].stamp.tone === "is-neutral"
    && armour.entries[0].stamp.labelKey === "BRP.armour"
    && armour.entries[0].stamp.value === "4",
    armour.entries[0]);
}
{
  const entry = {
    rollType: "CM", particName: "调查员甲", particId: "actor-a", particType: "actor", particImg: "/img/a.png",
    label: "左轮", targetScore: 45, rollVal: 34, rollResult: 34,
    band: "regular", bandRank: 2, bandLabel: "常规成功", resultLevel: 2, resultLabel: "常规成功",
    diceDetail: { formula: "1D100", faces: [34], units: 4, tens: 3, chosenTens: 3, bonus: 0, penalty: 0 },
    damage: { formula: "1D6+2", total: 5, faces: [3, 2], tier: "regular", applied: false },
  };
  const view = viewOf({ cardType: "CD", rollType: "CM", state: "closed", declare: true, chatCard: [entry] });
  const item = view.entries[0];
  check("declare.card",
    view.variant === "declare" && view.isDeclare && view.dataKind === "declare"
    && view.kindCode === "CD" && view.kindKey === "BRP.coc.cardKind.CD"
    && item.dice.visible === false && item.dice.detailPresent === true
    && item.damage.hasTotal && item.damage.total === "5"
    && item.damage.hasFormula && item.damage.formula === "1D6+2"
    && item.damage.hasFaces && item.damage.faces.join(",") === "3,2"
    && item.damage.facesText === "3、2"
    && item.stamp.tone === "is-success" && item.stamp.label === "常规成功" && item.stamp.value === "34"
    && item.noteKey === "BRP.coc.declareNote"
    && item.target === 45 && item.hasTarget === true,
    item);
  const bonus = viewOf({
    cardType: "CD", rollType: "CM", state: "closed", declare: true,
    chatCard: [{
      ...entry,
      diceDetail: { formula: "3D10", faces: [4, 3, 4], units: 4, tens: 3, chosenTens: 3, bonus: 1, penalty: 0 },
      damage: { formula: "1D6+2", total: 5, faces: [], tier: "regular", applied: false },
    }],
  }).entries[0];
  check("declare.diceAndEmptyFaces",
    bonus.dice.visible && bonus.dice.hasBonus && bonus.dice.chosenTens === "3"
    && bonus.dice.units === "4" && bonus.dice.dropped.join(",") === "4"
    && bonus.damage.hasFaces === false && bonus.damage.facesText === "",
    bonus);
  const failDeclare = viewOf({
    cardType: "CD", rollType: "CM", state: "closed", declare: true,
    chatCard: [{ rollType: "CM", label: "棍棒", targetScore: 40, rollVal: 90, band: null, resultLevel: 1, resultLabel: "", bandLabel: "" }],
  }).entries[0].stamp;
  check("declare.stamp.fallbackHit", failDeclare.tone === "is-fail" && failDeclare.labelKey === "BRP.coc.hit");
  const fumbleDeclare = viewOf({
    cardType: "CD", rollType: "CM", state: "closed", declare: true,
    chatCard: [{ rollType: "CM", label: "棍棒", targetScore: 40, rollVal: 96, band: "fumble", resultLevel: 0, bandLabel: "大失败" }],
  }).entries[0].stamp;
  check("declare.stamp.fumble", fumbleDeclare.tone === "is-fumble" && fumbleDeclare.label === "大失败");
}
{
  const byTemplate = [
    ["systems/brp/templates/chat/roll-damage.html", "result", "damage"],
    ["systems/brp/templates/chat/roll-armour.html", "result", "armour"],
    ["systems/brp/templates/chat/roll-combat.html", "group", "cb"],
    ["systems/brp/templates/chat/roll-result.html", "seal", "check"],
    ["systems/brp/templates/chat/quick-combat.html", "seal", "qc"],
    ["systems/brp/templates/chat/roll-declare.html", "declare", "declare"],
  ];
  for (const [chatTemplate, variant, dataKind] of byTemplate) {
    const cardType = variant === "group" ? dataKind.toUpperCase() : "NO";
    const rollType = variant === "result" ? (dataKind === "armour" ? "AR" : "DM")
      : variant === "seal" ? (dataKind === "qc" ? "QC" : "")
      : variant === "declare" ? "CM" : variant === "group" ? "CM" : "SK";
    const view = viewOf({ chatTemplate, cardType, rollType, chatCard: [] });
    check(`variant.${dataKind}`,
      view.variant === variant && view.dataKind === dataKind,
      { variant: view.variant, dataKind: view.dataKind });
  }
  const defaults = viewOf({ chatTemplate: "systems/brp/templates/chat/roll-combat.html", cardType: "CB", rollType: "CM" });
  check("state.defaultByVariant", defaults.state === "open"
    && viewOf({ chatTemplate: "systems/brp/templates/chat/roll-result.html", cardType: "NO", rollType: "SK" }).state === "closed");
  const re = viewOf({ cardType: "RE", rollType: "SK", chatCard: [] });
  const pp = viewOf({ cardType: "PP", rollType: "SK", chatCard: [] });
  check("kind.resistance", re.kindCode === "RE" && pp.kindCode === "PP"
    && re.kindKey === "BRP.coc.cardKind.RE" && pp.kindKey === "BRP.coc.cardKind.PP");
  const unknown = viewOf({ cardType: "ZZ", rollType: "ZZ", chatCard: [] });
  check("variant.unrecognised", unknown.variant === null && unknown.kindCode === "CHECK");
}

// ==========================================================================
// 4. Templates: view-model fields + legacy hooks
// ==========================================================================
const TEMPLATES = [
  "roll-result.html", "roll-combat.html", "roll-damage.html", "roll-armour.html",
  "roll-declare.html", "quick-combat.html", "roll-request.html",
];
const CARD_TEMPLATES = TEMPLATES.slice(0, -1);
const templateText = Object.fromEntries(TEMPLATES.map((name) => [name, read(`templates/chat/${name}`)]));
{
  const all = CARD_TEMPLATES.map((name) => templateText[name]).join("\n");
  for (const name of ["madness-perma.html", "itemDescription.html"]) {
    check(`template.untouched.${name}`, existsSync(join(ROOT, "templates/chat", name)));
  }
  check("retired.templatesAbsent",
    ["roll-opposed.html", "roll-combined.html", "roll-cooperative.html"]
      .every((name) => !existsSync(join(ROOT, "templates/chat", name))));
  check("hooks.formBrpGrCard", CARD_TEMPLATES.every((name) => /class="brp gr-card[^"]*"/.test(templateText[name])));
  check("hooks.grList", CARD_TEMPLATES.every((name) => /<ol class="gr-list[^"]*"/.test(templateText[name])));
  check("hooks.diceRollExpand",
    CARD_TEMPLATES.every((name) => /class="dice-roll[^"]*"/.test(templateText[name])
      && /data-action="expandRoll"/.test(templateText[name])));
  check("hooks.actorRoll", CARD_TEMPLATES.every((name) => /<li class="actor-roll"/.test(templateText[name])));
  check("hooks.openActorTooltip",
    CARD_TEMPLATES.every((name) => /class="open-actor coc-avatar[^"]*"/.test(templateText[name])
      && /data-tooltip="\{\{entry\.name\}\}"/.test(templateText[name])));
  check("hooks.luckButtons",
    /data-preset="luck-spend-1" data-index="\{\{entry\.index\}\}"/.test(templateText["roll-result.html"])
    && /data-preset="luck-spend-5" data-index="\{\{entry\.index\}\}"/.test(templateText["roll-result.html"])
    && /data-preset="luck-spend-10" data-index="\{\{entry\.index\}\}"/.test(templateText["roll-result.html"])
    && /data-preset="luck-spend-custom" data-index="\{\{entry\.index\}\}"/.test(templateText["roll-result.html"]));
  for (const preset of ["resolve-cb-card", "close-card", "remove-gr-roll"]) {
    check(`hooks.preset.${preset}`, all.includes(`data-preset="${preset}"`));
  }
  check("hooks.noRetiredPresets",
    ["resolve-op-card", "resolve-gr-card", "resolve-co-card"].every((preset) => !all.includes(`data-preset="${preset}"`)));
  check("hooks.removeGrRollRank", /data-rank="\{\{entry\.index\}\}"[^>]*data-preset="remove-gr-roll"/.test(templateText["roll-combat.html"]));
  check("hooks.ownerOnlyPartic",
    /class="[^"]*owner-only[^"]*"[^>]*data-partic-id="[^"]*"[^>]*data-partic-type="[^"]*"/.test(templateText["roll-result.html"])
    && /class="[^"]*owner-only[^"]*"[^>]*data-partic-id="\{\{entry\.raw\.particId\}\}"/.test(templateText["roll-combat.html"]));
  check("hooks.gmVisibleOnly", /gm-visible-only/.test(all));
  check("hooks.declareDataAttrs",
    ["data-mt-declare-card", "data-mt-declare-entry", "data-mt-declare-hit", "data-mt-declare-dice",
      "data-mt-declare-damage", "data-mt-declare-damage-faces", "data-mt-declare-note"]
      .every((attr) => templateText["roll-declare.html"].includes(attr)));
  check("template.requestCard",
    /class="coc-request-card"/.test(templateText["roll-request.html"])
    && /class="coc-request-actor">\{\{record\.actorName\}\}/.test(templateText["roll-request.html"])
    && /class="coc-request-label">\{\{record\.label\}\}/.test(templateText["roll-request.html"])
    && /class="coc-request-target"/.test(templateText["roll-request.html"])
    && /class="coc-request-meta"/.test(templateText["roll-request.html"])
    && /class="coc-request-san"/.test(templateText["roll-request.html"])
    && /class="cardbutton coc-request-roll" data-preset="coc-request-roll">/.test(templateText["roll-request.html"])
    && !templateText["roll-request.html"].includes("data-request-id"));
  check("template.viewFields",
    /data-coc-kind="\{\{dataKind\}\}" data-coc-state="\{\{state\}\}"/.test(templateText["roll-result.html"])
    && /data-coc-kind="\{\{dataKind\}\}" data-coc-state="\{\{state\}\}"/.test(templateText["roll-combat.html"])
    && /\{\{#each entries as \|entry\|\}\}/.test(templateText["roll-result.html"])
    && /\{\{#if verdict\}\}/.test(templateText["roll-combat.html"])
    && /\{\{#if empty\}\}/.test(templateText["roll-combat.html"])
    && !templateText["roll-combat.html"].includes("showSeat"));
}

// ==========================================================================
// 5. Static i18n check (reports missing keys; lang files are not touched)
// ==========================================================================
{
  const flat = (object, prefix = "") => {
    const out = {};
    for (const [key, value] of Object.entries(object)) {
      const full = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object") Object.assign(out, flat(value, full));
      else out[full] = value;
    }
    return out;
  };
  const en = flat(JSON.parse(read("lang/en.json")));
  const zh = flat(JSON.parse(read("lang/zh-CN.json")));

  const literalKeys = new Set();
  for (const name of TEMPLATES) {
    for (const match of templateText[name].matchAll(/\blocalize\s+'([^']+)'/g)) literalKeys.add(match[1]);
  }
  const dynamicKeys = new Set([
    ...Object.values(COC_CHAT_VIEW_KEYS.cardTypes),
    ...Object.values(COC_CHAT_VIEW_KEYS.bands),
    ...Object.values(COC_CHAT_VIEW_KEYS.reasons),
    COC_CHAT_VIEW_KEYS.reasonUnknown,
    "BRP.coc.chat.win",
    "BRP.coc.chat.attacker",
    "BRP.coc.chat.defender",
    "BRP.coc.chat.cardClosed",
    "BRP.coc.chat.closeCheck",
    "BRP.coc.chat.treatmentApplied",
    "BRP.coc.chat.treatmentIneffective",
    "BRP.coc.chat.luckOrigin",
    "BRP.coc.chat.luckOriginTitle",
    "BRP.coc.firstAid",
    "BRP.coc.medicine",
    "BRP.malfunction",
    "BRP.madness.permaInsane",
    "BRP.coc.majorWound",
    "BRP.coc.dying",
    "BRP.coc.dead",
    "BRP.coc.unconscious",
    "BRP.armour",
    "BRP.coc.damageRoll",
    "BRP.coc.hit",
    "BRP.cocBand.fumble",
    "BRP.cocBand.critical",
    "BRP.resultLevel.1",
    "BRP.coc.declareNote",
    "BRP.luck.label",
  ]);
  const used = new Set([...literalKeys, ...dynamicKeys]);

  const missingBoth = [];
  const missingOne = [];
  const unexpectedMissing = [];
  for (const key of [...used].sort()) {
    const hasEn = key in en;
    const hasZh = key in zh;
    if (!hasEn && !hasZh) {
      missingBoth.push(key);
      if (!(key in NEW_KEYS)) unexpectedMissing.push(key);
    } else if (!hasEn || !hasZh) {
      missingOne.push(`${key}:${hasEn ? "zh" : "en"}`);
      if (!(key in NEW_KEYS)) unexpectedMissing.push(key);
    }
  }
  const staleProposals = Object.keys(NEW_KEYS).filter((key) => key in en && key in zh);
  check("i18n.noUnexpectedMissingKeys", unexpectedMissing.length === 0, unexpectedMissing);
  check("i18n.singleLanguageDrift", missingOne.length === 0, missingOne);
  check("i18n.literalKeyListNonEmpty", literalKeys.size > 40, literalKeys.size);
  check("i18n.newKeysHaveProposals",
    Object.values(NEW_KEYS).every((pair) => Array.isArray(pair) && pair.length === 2
      && typeof pair[0] === "string" && typeof pair[1] === "string"),
    Object.keys(NEW_KEYS).length);
  // Lang coverage gate: every literal BRP.coc.* key in the templates and the
  // view model, plus every dynamic key table exported by the view model, must
  // exist as a non-empty string in both lang files.
  const langKeySet = new Set(["BRP.coc.chat.reason.", "BRP.coc.cardKind."]);
  const collectCocKeys = (text) => {
    for (const match of text.matchAll(/['"](BRP\.coc\.[A-Za-z0-9_.-]+)['"]/g)) {
      const key = match[1];
      if (key.endsWith(".") || langKeySet.has(key)) continue;
      literalCocKeys.add(key);
    }
  };
  var literalCocKeys = new Set();
  for (const name of TEMPLATES) collectCocKeys(templateText[name]);
  collectCocKeys(read("module/apps/coc-chat-view.mjs"));
  const missingLang = [];
  for (const key of [...literalCocKeys].sort()) {
    if (typeof en[key] !== "string" || en[key].trim() === "") missingLang.push(`en:${key}`);
    if (typeof zh[key] !== "string" || zh[key].trim() === "") missingLang.push(`zh:${key}`);
  }
  check("i18n.literalCocKeysPresent", missingLang.length === 0, missingLang);
  check("i18n.literalCocKeyListNonEmpty", literalCocKeys.size > 30, literalCocKeys.size);
  const viewKeyTable = [
    ...Object.values(COC_CHAT_VIEW_KEYS.cardTypes),
    ...Object.values(COC_CHAT_VIEW_KEYS.bands),
    ...Object.values(COC_CHAT_VIEW_KEYS.reasons),
    COC_CHAT_VIEW_KEYS.reasonUnknown,
  ];
  const missingViewKeys = [];
  for (const key of viewKeyTable) {
    if (typeof en[key] !== "string" || en[key].trim() === "") missingViewKeys.push(`en:${key}`);
    if (typeof zh[key] !== "string" || zh[key].trim() === "") missingViewKeys.push(`zh:${key}`);
  }
  check("i18n.viewKeyTableComplete", missingViewKeys.length === 0, missingViewKeys);
  const newKeyMismatches = [];
  for (const [key, [zhText, enText]] of Object.entries(NEW_KEYS)) {
    if (zh[key] !== zhText) newKeyMismatches.push(`zh:${key}`);
    if (en[key] !== enText) newKeyMismatches.push(`en:${key}`);
  }
  check("i18n.newKeysLandedVerbatim", newKeyMismatches.length === 0, newKeyMismatches);
  check("i18n.closeCardMatchesCloseCheck",
    zh["BRP.closeCard"] === zh["BRP.coc.chat.closeCheck"]
    && en["BRP.closeCard"] === en["BRP.coc.chat.closeCheck"],
    { zh: zh["BRP.closeCard"], en: en["BRP.closeCard"] });
  const skillHints = ["en", "zh-CN", "fr", "es"].map((lang) => JSON.parse(read(`lang/${lang}.json`)).BRP?.skillHint ?? "");
  check("i18n.retiredShortcutHintsClean",
    skillHints.every((text) => text.length > 0)
    && skillHints.every((text) => !/CTRL|ALT|对抗检定|联合检定|协作检定|opposed|combined|cooperative|oppos|combin|coop/i.test(text)),
    skillHints);
  // Informative, non-silent report.
  console.log(`\n== i18n static check ==`);
  console.log(`templates use ${literalKeys.size} literal keys + ${dynamicKeys.size} view-model keys = ${used.size} total`);
  console.log(`BRP.coc literal keys in templates+view: ${literalCocKeys.size}; view key table: ${viewKeyTable.length}`);
  console.log(`missing from both lang files: ${missingBoth.length}`);
  if (missingBoth.length) {
    for (const key of missingBoth) {
      const [zhText, enText] = NEW_KEYS[key] ?? ["", ""];
      console.log(`  - ${key}  zh="${zhText}"  en="${enText}"`);
    }
  }
  if (staleProposals.length) console.log(`already present in lang (keep as-is): ${staleProposals.length} keys`);
  checks.i18nMissing = missingBoth.length;
}

// ==========================================================================
// 6. CSS registration / fallbacks / hidden rule
// ==========================================================================
{
  const system = JSON.parse(read("system.json"));
  const styles = Array.isArray(system.styles) ? system.styles : [];
  check("css.registered", styles.includes("css/coc-chat.css")
    && styles.indexOf("css/coc-check.css") === styles.indexOf("css/coc-chat.css") + 1
    && styles.indexOf("css/coc-check.css") === styles.length - 1
    && existsSync(join(ROOT, "css/coc-chat.css")) && existsSync(join(ROOT, "css/coc-check.css")));
  const css = read("css/coc-chat.css");
  check("css.noLegacyPrefix", !css.includes("#app-chat") && !css.includes("mt-coc-"));
  check("css.rootAndParts", css.includes(".gr-card.coc-card {") && css.includes(".coc-stamp")
    && css.includes(".coc-bands") && css.includes(".coc-verdict") && css.includes(".coc-request-card"));
  check("css.darkSkinLift", css.includes(':root[data-mt-skin="dark"] .gr-card.coc-card .coc-stamp.is-success')
    && css.includes(':root[data-mt-skin="dark"] .gr-card.coc-card .coc-stamp.is-fumble'));
  check("css.hiddenScoped", /\.gr-card\.coc-card \[hidden\] \{ display:none !important; \}/.test(css));
  // 卡片根是 width:100% + 2px 边框：必须自己 box-sizing:border-box，否则撑出 4px，
  // .chat-log overflow-x:auto 会画出水平滚动条（dev 实测 scrollWidth 362 / clientWidth 358）。
  check("css.cardRootBorderBox",
    /\.gr-card\.coc-card, \.gr-card\.coc-card \* \{ box-sizing:border-box; \}/.test(css)
    && /\.coc-request-card, \.coc-request-card \* \{ box-sizing:border-box; \}/.test(css));
  const shellRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selectorList, body]) => ({
      selectors: selectorList.split(",").map((s) => s.trim()).filter(Boolean),
      body: body.trim(),
    }))
    .filter((rule) => rule.selectors.some((s) => s.includes(".chat-message:has(.coc-card)")));
  const shellCoversRequest = shellRules.length === 4 && shellRules.every((rule) => rule.selectors.every((s) => (
    !s.includes(".chat-message:has(.coc-card)")
    || rule.selectors.includes(s.replaceAll(".coc-card", ".coc-request-card"))
  )));
  check("css.shellResetCoversRequestCard", shellCoversRequest, shellRules.map((rule) => rule.selectors));
  // 特异性门：宿主 `#app-chat .chat-message`（id+class=(1,1,0)）压过本选择器（0,2,0），
  // 所以消息壳 reset 必须带 !important 才真的生效（dev 实测：不带时请求卡下会留下灰带）。
  const shellReset = shellRules.find((rule) => rule.selectors.some((s) => s.includes(".chat-message:has(.coc-card)")
    && !s.includes(".mt-msg-header")) && /background:transparent/.test(rule.body));
  check("css.shellResetImportant", !!shellReset
    && /background:transparent !important;/.test(shellReset.body)
    && /border:none !important;/.test(shellReset.body)
    && /padding:0 !important;/.test(shellReset.body)
    && shellRules.filter((rule) => /display:none/.test(rule.body)).every((rule) => /display:none !important;/.test(rule.body)),
    shellReset?.body);
  const bareVars = [...css.matchAll(/var\(--av-[a-z0-9-]+\)/g)].map((match) => match[0]);
  check("css.tokenFallbacks", bareVars.length === 0, bareVars.slice(0, 8));
  const literalColors = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((match) => match[0].toLowerCase());
  const allowed = new Set(["#eae3d0", "#f2ede1", "#faf7ee", "#16130f", "#57503f", "#7a2e22",
    "#3f5a3a", "#6b4f24", "#fffdf8"]);
  check("css.noNewLiteralColors", literalColors.every((color) => allowed.has(color)),
    [...new Set(literalColors.filter((color) => !allowed.has(color)))]);
  const checkCss = read("css/coc-check.css");
  check("css.checkScoped", checkCss.includes(".coc-check-dialog") && checkCss.includes(".coc-check-window")
    && checkCss.includes(".coc-check-summary") && checkCss.includes(".coc-check-field")
    && checkCss.includes(".coc-check-pair") && !checkCss.includes("mt-coc-"));
  const checkBareVars = [...checkCss.matchAll(/var\(--av-[a-z0-9-]+(?!,)\)/g)].map((match) => match[0]);
  check("css.checkTokenFallbacks", checkBareVars.length === 0, checkBareVars.slice(0, 8));
  const checkColors = [...checkCss.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((match) => match[0].toLowerCase());
  check("css.checkNoNewLiteralColors", checkColors.every((color) => allowed.has(color)),
    [...new Set(checkColors.filter((color) => !allowed.has(color)))]);
  check("css.retiredRulesRemoved",
    !css.includes("resolve-gr-card") && !css.includes("resolve-op-card") && !css.includes("resolve-co-card")
    && !css.includes(".coc-seat") && !css.includes("coc-not-ready")
    && !css.includes(".coc-verdict-roll") && !css.includes(".coc-verdict.is-success")
    && !css.includes(".coc-verdict.is-warn") && !css.includes(".coc-verdict.is-fail")
    && css.includes('resolve-cb-card'));
}

// ==========================================================================
// 7. Legacy OP/GR/CO messages stay frozen: buttons and cocResolve no-op
// ==========================================================================
{
  const baseFoundry = () => ({
    applications: {
      api: {
        DialogV2: class {},
        ApplicationV2: class {},
        DocumentSheetV2: class {},
        HandlebarsApplicationMixin: (base) => class extends base {},
      },
      handlebars: { renderTemplate: async () => "" },
      sheets: { ActorSheetV2: class {}, ItemSheetV2: class {} },
      ux: { ContextMenu: { implementation: class {} } },
    },
    utils: { deepClone: (value) => value },
  });
  globalThis.foundry = baseFoundry();
  globalThis.CONST = { CHAT_MESSAGE_STYLES: { OTHER: 0 } };
  globalThis.ActiveEffect = class {};
  globalThis.Actor = class {};
  globalThis.Item = class {};
  const renders = [];
  const warns = [];
  globalThis.ui = {
    notifications: { warn(message) { warns.push(message); } },
    chat: { scrollBottom() {} },
  };
  const legacyMessages = new Map();
  const victim = {
    id: "a2", name: "乙", type: "character", isOwner: true,
    system: { attribs: { hp: { value: 10, max: 10 } } }, items: new Map(),
  };
  globalThis.game = {
    user: { id: "gm", name: "GM", isGM: true },
    i18n: { localize: (k) => k, format: (k) => k },
    settings: { get: () => 0 },
    users: { activeGM: { id: "gm" } },
    actors: new Map([["a2", victim]]),
    messages: legacyMessages,
  };
  globalThis.foundry.applications.handlebars.renderTemplate = async (template) => {
    renders.push(template);
    return "<div></div>";
  };
  globalThis.ChatMessage = {
    async create(data) {
      renders.push("chat-create");
      return { id: "created", ...data };
    },
  };
  const { BRPCheck } = await import("../../module/apps/check.mjs");
  const makeLegacy = (id, cardType) => {
    const message = {
      id,
      _id: id,
      content: `<div class="legacy-${cardType}">stored</div>`,
      timestamp: Date.now(),
      updates: [],
      flags: {
        brp: {
          cardType,
          state: "open",
          chatCard: [
            { particId: "a1", particType: "actor", targetScore: 60, rawScore: 60, band: "regular", bandRank: 2, rollVal: 20, taskSuccess: true },
            { particId: "a2", particType: "actor", targetScore: 50, rawScore: 50, band: "regular", bandRank: 2, rollVal: 30, taskSuccess: true },
          ],
        },
      },
      getFlag(scope, key) { return scope === "brp" ? this.flags.brp?.[key] : this.flags?.[scope]?.[key]; },
      async setFlag() {},
      async update(changes) { this.updates.push(changes); return this; },
    };
    legacyMessages.set(id, message);
    return message;
  };
  const presets = ["resolve-op-card", "resolve-gr-card", "resolve-co-card", "close-card", "remove-gr-roll", "resolve-cb-card"];
  for (const cardType of ["OP", "GR", "CO"]) {
    const old = makeLegacy(`legacy-${cardType}`, cardType);
    for (const presetType of presets) {
      let threw = false;
      let result;
      try {
        result = await BRPCheck.handleChatButton({
          presetType, targetChatId: old.id, origin: "gm", originGM: true, dataset: { rank: "0" },
        });
      } catch { threw = true; }
      check(`legacy.button.${cardType}.${presetType}`,
        !threw && result?.error === "unsupported-card-type"
        && old.updates.length === 0 && old.flags.brp.state === "open"
        && old.content === `<div class="legacy-${cardType}">stored</div>`
        && renders.length === 0,
        { threw, result, updates: old.updates.length, renders });
    }
    const resolved = await BRPCheck.cocResolve({ messageId: old.id });
    check(`legacy.cocResolve.${cardType}`,
      resolved?.error === "unsupported-card-type" && old.updates.length === 0
      && old.flags.brp.state === "open" && victim.system.attribs.hp.value === 10
      && old.content === `<div class="legacy-${cardType}">stored</div>`
      && renders.length === 0,
      { resolved, updates: old.updates.length, hp: victim.system.attribs.hp.value, renders });
  }
  check("legacy.warnsRetired", warns.length > 0);
}

const passed = Object.values(checks).filter((value) => value === true).length;
const total = Object.keys(checks).filter((name) => name !== "i18nMissing").length;
console.log(`\ncoc-chat-cards: ${passed}/${total} PASS`);
if (errors.length) {
  for (const error of errors) console.log(`  ✘ ${error}`);
  process.exit(1);
}
