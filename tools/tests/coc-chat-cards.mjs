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
  "BRP.coc.cardKind.OP": ["对抗检定", "Opposed Roll"],
  "BRP.coc.cardKind.GR": ["联合检定", "Combined Roll"],
  "BRP.coc.cardKind.CO": ["协作检定", "Cooperative Roll"],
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
  "BRP.coc.chat.reason.equal-skill": ["平局", "Draw"],
  "BRP.coc.chat.reason.equal-roll": ["平局", "Draw"],
  "BRP.coc.chat.reason.attacker-penalty-die": ["掩体成功", "Cover taken"],
  "BRP.coc.chat.reason.cover-not-allowed": ["无法扑掩体", "Cannot dive for cover"],
  "BRP.coc.chat.reason.illegal-fightback": ["枪械无法反击", "Firearms cannot fight back"],
  "BRP.coc.chat.reason.unopposed": ["未遭防御", "Undefended"],
  "BRP.coc.chat.reason.band": ["成功等级更高", "Higher success level"],
  "BRP.coc.chat.reason.skill": ["技能更高", "Higher skill"],
  "BRP.coc.chat.reason.lower-roll": ["点数更低", "Lower roll"],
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
  "BRP.coc.chat.awaitingOpponent": ["等待对手加入", "Waiting for an opponent to join"],
  "BRP.coc.chat.closeCheck": ["关闭检定", "Close Check"],
  "BRP.coc.chat.treatmentApplied": ["有效", "Effective"],
  "BRP.coc.chat.treatmentIneffective": ["无效", "No effect"],
  "BRP.coc.chat.groupAllFail": ["全员失败", "Everyone failed"],
  "BRP.coc.chat.groupAllSucceed": ["全员成功", "Everyone succeeded"],
  "BRP.coc.chat.groupPartial": ["部分成功", "Partial success"],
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
  "BRP.coc.chat.verdictWithRollAria": ["{text} {roll}", "{text} {roll}"],

  "BRP.coc.request.target": ["目标 {score}%", "Target {score}%"],
  "BRP.coc.request.difficulty": ["难度：{band}", "Difficulty: {band}"],
  "BRP.coc.request.bonus": ["奖励骰：{n}", "Bonus dice: {n}"],
  "BRP.coc.request.penalty": ["惩罚骰：{n}", "Penalty dice: {n}"],
  "BRP.coc.request.sanLoss": ["SAN 损失：{success}/{fail}", "SAN loss: {success}/{fail}"],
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

const opEntries = () => [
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
// 2. Group cards: OP/CB/GR/CO, verdicts, pending result, seat row, empty
// ==========================================================================
{
  const entries = opEntries();
  const view = viewOf({
    cardType: "OP", rollType: "SK", state: "closed", chatCard: entries,
    coc: { outcome: { winner: "attacker", reason: "band" } },
  });
  check("op.closed.entries",
    view.isGroup && view.dataKind === "op" && view.kindKey === "BRP.coc.cardKind.OP"
    && view.showResult && view.entries.length === 2
    && view.entries.every((entry) => entry.hasStamp && entry.stamp.compact === true)
    && view.entries[0].isWinner && !view.entries[1].isWinner,
    view.entries.map((entry) => ({ winner: entry.isWinner, stamp: entry.hasStamp })));
  check("op.closed.verdict",
    view.verdict && view.verdict.isWin && view.verdict.tone === "is-win"
    && view.verdict.name === "调查员甲" && view.verdict.hasName
    && view.verdict.reasonKey === "BRP.coc.chat.reason.band"
    && view.verdict.winKey === "BRP.coc.chat.win",
    view.verdict);
  check("op.closed.noActions", view.showActions === false && view.actions === null);
  const firstBands = view.entries[0].bands;
  check("op.closed.bands",
    firstBands.cells[0].isRequired && firstBands.cells[1].isAchieved && !firstBands.cells[2].isRequired,
    firstBands.cells);
  check("op.closed.dice.rules",
    view.entries[0].dice === null
    && view.entries[1].dice.hasPenalty && view.entries[1].dice.chosenTens === "2"
    && view.entries[1].dice.units === "1" && view.entries[1].dice.dropped.length === 0,
    view.entries.map((entry) => entry.dice));
}
{
  const entries = opEntries().map((entry) => ({ ...entry, opposedOutcome: undefined }));
  const cases = [
    ["both-failed", "BRP.coc.chat.reason.both-failed", "is-lose"],
    ["both-missed", "BRP.coc.chat.reason.both-missed", "is-lose"],
    ["equal-skill", "BRP.coc.chat.reason.equal-skill", "is-draw"],
    ["equal-roll", "BRP.coc.chat.reason.equal-roll", "is-draw"],
    ["attacker-penalty-die", "BRP.coc.chat.reason.attacker-penalty-die", "is-draw"],
    ["cover-not-allowed", "BRP.coc.chat.reason.cover-not-allowed", "is-lose"],
    ["illegal-fightback", "BRP.coc.chat.reason.illegal-fightback", "is-lose"],
    ["unopposed", "BRP.coc.chat.reason.unopposed", "is-lose"],
    ["some-new-reason", "BRP.coc.chat.reason.unknown", "is-lose"],
  ];
  for (const [reason, reasonKey, tone] of cases) {
    const view = viewOf({
      cardType: "OP", rollType: "SK", state: "closed", chatCard: entries,
      coc: { outcome: { winner: null, reason } },
    });
    check(`verdict.reason.${reason}`,
      view.verdict && view.verdict.isOpposed && !view.verdict.isWin
      && view.verdict.tone === tone && view.verdict.reasonKey === reasonKey,
      view.verdict);
  }
}
{
  const entries = opEntries();
  const view = viewOf({
    cardType: "OP", rollType: "SK", state: "open", chatCard: entries,
    coc: { outcome: { winner: "attacker", reason: "band" } },
  });
  check("op.open.noResult",
    view.showResult === false && view.entries.every((entry) => !entry.hasStamp && entry.dice === null)
    && view.verdict === null);
  check("op.open.actions",
    view.showActions && view.actions.opNotReady === false
    && view.actions.buttons.map((button) => button.preset).join(",") === "resolve-op-card,close-card"
    && view.actions.buttons.every((button) => button.className.includes("gm-visible-only")),
    view.actions);
  check("op.open.remove",
    view.entries.every((entry) => entry.showRemove)
    && view.entries.every((entry, index) => entry.index === index));
  check("op.open.requiredOnly",
    view.entries[0].showBands && view.entries[0].bands.cells[0].isRequired
    && view.entries[0].bands.cells.every((cell) => !cell.isAchieved));
}
{
  const [first] = opEntries();
  const one = viewOf({ cardType: "OP", rollType: "SK", state: "open", chatCard: [first] });
  check("op.seatRow",
    one.showSeat === true && one.showResult === false
    && one.showActions && one.actions.opNotReady === true
    && one.actions.buttons.find((button) => button.preset === "resolve-op-card").className.includes("coc-not-ready")
    && !one.actions.buttons.find((button) => button.preset === "close-card").className.includes("coc-not-ready"),
    { seat: one.showSeat, actions: one.actions });
  const two = viewOf({ cardType: "OP", rollType: "SK", state: "open", chatCard: opEntries() });
  check("op.noSeatWithTwo", two.showSeat === false && two.actions.opNotReady === false);
  const closed = viewOf({ cardType: "OP", rollType: "SK", state: "closed", chatCard: [first] });
  check("op.closedNoSeat", closed.showSeat === false && closed.showResult === true);
  const tie = viewOf({
    cardType: "OP", rollType: "SK", state: "open", chatCard: [first],
    coc: { outcome: { winner: null, reroll: true, reason: "equal-skill" } },
  });
  check("op.tieNoSeat", tie.showSeat === false && tie.showResult === true);
  const gr = viewOf({ cardType: "GR", rollType: "SK", state: "open", chatCard: [first] });
  const cb = viewOf({ cardType: "CB", rollType: "CM", state: "open", chatCard: [first] });
  check("gr.cb.noSeat", gr.showSeat === false && cb.showSeat === false);
  check("gr.actions.ownerOnly",
    gr.showActions
    && gr.actions.buttons.map((button) => button.preset).join(",") === "resolve-gr-card,close-card"
    && gr.actions.buttons[0].className.includes("owner-only")
    && gr.actions.buttons[0].hasPartic
    && gr.actions.buttons[0].particId === "actor-a"
    && gr.actions.buttons[0].particType === "actor"
    && gr.actions.buttons[1].className.includes("owner-only"),
    gr.actions);
  const co = viewOf({
    cardType: "CO", rollType: "SK", state: "open", chatCard: [first],
    initiator: "actor-z", initiatorType: "token",
  });
  check("co.actions",
    co.actions.buttons.map((button) => button.preset).join(",") === "resolve-co-card,close-card"
    && co.actions.buttons[0].particId === "actor-z"
    && co.actions.buttons[0].particType === "token",
    co.actions);
}
{
  // Tie / cover while still open: results render like a closed card, buttons stay.
  const entries = opEntries().map((entry) => ({ ...entry, opposedOutcome: undefined }));
  const tie = viewOf({
    cardType: "OP", rollType: "SK", state: "open", chatCard: entries,
    coc: {
      outcome: { winner: null, reroll: true, reason: "equal-skill" },
      reroll: { reason: "equal-skill", mode: "both" },
    },
  });
  check("op.pending.tie",
    tie.showResult === true && tie.showSeat === false
    && tie.verdict && tie.verdict.isOpposed && tie.verdict.tone === "is-draw"
    && tie.verdict.reasonKey === "BRP.coc.chat.reason.equal-skill"
    && tie.entries.every((entry) => entry.hasStamp && entry.stamp.compact)
    && tie.entries.every((entry) => !entry.isWinner)
    && tie.showActions && tie.actions.buttons.some((button) => button.preset === "resolve-op-card"),
    { verdict: tie.verdict, actions: tie.actions });
  const cover = viewOf({
    cardType: "CB", rollType: "CM", state: "open", chatCard: entries,
    coc: { outcome: { winner: null, reroll: true, reason: "attacker-penalty-die" } },
  });
  check("cb.pending.cover",
    cover.showResult === true && cover.verdict && cover.verdict.tone === "is-draw"
    && cover.verdict.reasonKey === "BRP.coc.chat.reason.attacker-penalty-die"
    && cover.showActions);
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
  const entries = opEntries().slice(0, 1);
  for (const [level, textKey, tone] of [
    [0, "BRP.coc.chat.groupAllFail", "is-fail"],
    [1, "BRP.coc.chat.groupAllSucceed", "is-success"],
    [0.5, "BRP.coc.chat.groupPartial", "is-warn"],
  ]) {
    const view = viewOf({
      cardType: "GR", rollType: "SK", state: "closed", chatCard: entries,
      successLevel: level, rollResult: 42,
    });
    check(`gr.verdict.${level}`,
      view.verdict && view.verdict.isCombined && view.verdict.tone === tone
      && view.verdict.textKey === textKey && view.verdict.hasRoll && view.verdict.roll === "42",
      view.verdict);
  }
  const none = viewOf({
    cardType: "GR", rollType: "SK", state: "closed", chatCard: entries,
    successLevel: -1, rollResult: 42,
  });
  check("gr.verdict.none", none.verdict === null);
  const co = viewOf({
    cardType: "CO", rollType: "SK", state: "closed", chatCard: opEntries(),
    successLevel: 3, successLabel: "困难成功", successRoll: 23,
  });
  check("co.verdict",
    co.verdict && co.verdict.isCooperative && co.verdict.tone === "is-success"
    && co.verdict.hasLabel && co.verdict.label === "困难成功"
    && co.verdict.hasRoll && co.verdict.roll === "23",
    co.verdict);
}
{
  const empty = viewOf({ cardType: "GR", rollType: "SK", state: "closed", chatCard: [] });
  check("empty.closedGroup",
    empty.empty === true && empty.emptyKey === "BRP.coc.chat.cardClosed"
    && empty.entries.length === 0 && empty.showActions === false && empty.verdict === null,
    empty);
  const notEmpty = viewOf({ cardType: "GR", rollType: "SK", state: "open", chatCard: [] });
  check("empty.openGroup", notEmpty.empty === true && notEmpty.showActions === false);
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
    ["systems/brp/templates/chat/roll-opposed.html", "group", "op"],
    ["systems/brp/templates/chat/roll-combined.html", "group", "gr"],
    ["systems/brp/templates/chat/roll-combat.html", "group", "cb"],
    ["systems/brp/templates/chat/roll-cooperative.html", "group", "co"],
    ["systems/brp/templates/chat/roll-result.html", "seal", "check"],
    ["systems/brp/templates/chat/quick-combat.html", "seal", "qc"],
    ["systems/brp/templates/chat/roll-declare.html", "declare", "declare"],
  ];
  for (const [chatTemplate, variant, dataKind] of byTemplate) {
    const cardType = variant === "group" ? dataKind.toUpperCase() : "NO";
    const rollType = variant === "result" ? (dataKind === "armour" ? "AR" : "DM")
      : variant === "seal" ? (dataKind === "qc" ? "QC" : "")
      : variant === "declare" ? "CM" : "SK";
    const view = viewOf({ chatTemplate, cardType, rollType, chatCard: [] });
    check(`variant.${dataKind}`,
      view.variant === variant && view.dataKind === dataKind,
      { variant: view.variant, dataKind: view.dataKind });
  }
  const defaults = viewOf({ chatTemplate: "systems/brp/templates/chat/roll-opposed.html", cardType: "OP" });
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
  "roll-result.html", "roll-opposed.html", "roll-combined.html", "roll-combat.html",
  "roll-cooperative.html", "roll-damage.html", "roll-armour.html", "roll-declare.html",
  "quick-combat.html", "roll-request.html",
];
const CARD_TEMPLATES = TEMPLATES.slice(0, 9);
const templateText = Object.fromEntries(TEMPLATES.map((name) => [name, read(`templates/chat/${name}`)]));
{
  const all = CARD_TEMPLATES.map((name) => templateText[name]).join("\n");
  for (const name of ["madness-perma.html", "itemDescription.html"]) {
    check(`template.untouched.${name}`, existsSync(join(ROOT, "templates/chat", name)));
  }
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
  for (const preset of ["resolve-op-card", "resolve-cb-card", "resolve-gr-card", "resolve-co-card", "close-card", "remove-gr-roll"]) {
    check(`hooks.preset.${preset}`, all.includes(`data-preset="${preset}"`));
  }
  check("hooks.removeGrRollRank", /data-rank="\{\{entry\.index\}\}"[^>]*data-preset="remove-gr-roll"/.test(templateText["roll-opposed.html"]));
  check("hooks.ownerOnlyPartic",
    /class="[^"]*owner-only[^"]*"[^>]*data-partic-id="[^"]*"[^>]*data-partic-type="[^"]*"/.test(templateText["roll-result.html"])
    && /class="[^"]*owner-only[^"]*"[^>]*data-partic-id="\{\{initiator\}\}"[^>]*data-partic-type="\{\{initiatorType\}\}"/.test(templateText["roll-opposed.html"]));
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
    && /data-coc-kind="\{\{dataKind\}\}" data-coc-state="\{\{state\}\}"/.test(templateText["roll-opposed.html"])
    && /\{\{#each entries as \|entry\|\}\}/.test(templateText["roll-result.html"])
    && /\{\{#if verdict\}\}/.test(templateText["roll-opposed.html"])
    && /\{\{#if showSeat\}\}/.test(templateText["roll-opposed.html"])
    && /\{\{#if empty\}\}/.test(templateText["roll-opposed.html"]));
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
    "BRP.coc.chat.awaitingOpponent",
    "BRP.coc.chat.closeCheck",
    "BRP.coc.chat.treatmentApplied",
    "BRP.coc.chat.treatmentIneffective",
    "BRP.coc.chat.groupAllFail",
    "BRP.coc.chat.groupAllSucceed",
    "BRP.coc.chat.groupPartial",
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
}

const passed = Object.values(checks).filter((value) => value === true).length;
const total = Object.keys(checks).filter((name) => name !== "i18nMissing").length;
console.log(`\ncoc-chat-cards: ${passed}/${total} PASS`);
if (errors.length) {
  for (const error of errors) console.log(`  ✘ ${error}`);
  process.exit(1);
}
