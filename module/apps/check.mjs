import { BRPactorDetails } from "./actorDetails.mjs"
import { BRPSelectLists } from "./select-lists.mjs"
import { BRPCombatRoll } from "../combat/combat-roll.mjs"
import { BRPDamage } from "../combat/damage.mjs"
import { GRCard } from "../cards/combined-card.mjs"
import { OPCard } from "../cards/opposed-card.mjs"
import { COCard } from "../cards/cooperative-card.mjs"
import { CBCard } from "../cards/combat-card.mjs"
import { BRPMadness } from "./madness.mjs"
import { BRPSanity, bindSanityCheck } from "./sanity.mjs"
import { BRPLuck } from "./luck.mjs"
import BRPDialog from '../setup/brp-dialog.mjs';
import { Rules } from '../rules/index.mjs';
import {
  resolveWeaponSkill as resolveWeaponSkillItem,
  weaponAttackScore,
  weaponSkillReferences,
} from '../rules/coc-weapon-skill.mjs';
import {
  skillNoXP,
  skillTickUpdate,
  skillTotal,
} from '../rules/coc-skill-fields.mjs';
import { buildChatCardView } from './coc-chat-view.mjs';

const GESTURE_SAN_PRESETS = Object.freeze(["0/0", "1/1D3", "1/1D6", "1/1D10", "1D6/1D20"]);
const GESTURE_BAND_KEYS = Object.freeze({
  regular: "BRP.coc.chat.band.regular",
  hard: "BRP.coc.chat.band.hard",
  extreme: "BRP.coc.chat.band.extreme",
});
const GESTURE_BAND_FALLBACKS = Object.freeze({ regular: "常规", hard: "困难", extreme: "极难" });
const GESTURE_BAND_MAP = Object.freeze({
  regular: "regular",
  average: "regular",
  hard: "hard",
  difficult: "hard",
  extreme: "extreme",
});
const REQUEST_CARD_TEMPLATE = "systems/brp/templates/chat/roll-request.html";
const CHAT_VIEW_TEMPLATES = new Set([
  "roll-result.html",
  "roll-opposed.html",
  "roll-combined.html",
  "roll-combat.html",
  "roll-cooperative.html",
  "roll-damage.html",
  "roll-armour.html",
  "roll-declare.html",
  "quick-combat.html",
  "roll-request.html",
]);

const gestureWarn = (...args) => {
  try {
    if (typeof globalThis.mtLog?.warn === "function") {
      globalThis.mtLog.warn("coc", ...args);
      return;
    }
  } catch { /* 日志面不影响主流程 */ }
  try { console.warn(...args); } catch { /* 控制台缺席也不影响主流程 */ }
};

function gestureText(key, fallbackZh) {
  try {
    const localized = globalThis.game?.i18n?.localize?.(key);
    if (typeof localized === "string" && localized.trim() !== "" && localized !== key) return localized;
  } catch { /* 没有 game（Node 测试）时用中文兜底 */ }
  return fallbackZh;
}

function gestureBandLabel(band) {
  return gestureText(GESTURE_BAND_KEYS[band], GESTURE_BAND_FALLBACKS[band] ?? band);
}

function gestureSanPresets() {
  try {
    const presets = BRPCheck.sanLossPresets?.();
    if (isPlainObject(presets)) {
      const keys = Object.keys(presets).filter((key) => key !== "custom" && String(key).trim() !== "");
      if (keys.length) return keys;
    }
  } catch { /* game.i18n 未就绪时回落到常量名册 */ }
  return GESTURE_SAN_PRESETS;
}

const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

const cleanFormula = (value) => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

function toInt(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function clampInt(value, min, max, fallback = 0) {
  const n = toInt(value, fallback);
  return Math.min(max, Math.max(min, n));
}

function normalizeRequiredBand(value, fallback = "regular") {
  const key = String(value ?? "").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(GESTURE_BAND_MAP, key)) return GESTURE_BAND_MAP[key];
  const fb = String(fallback ?? "").trim().toLowerCase();
  return GESTURE_BAND_MAP[fb] ?? "regular";
}

function normalizeFallbackPair(fallback) {
  if (typeof fallback === "string" && fallback.includes("/")) {
    const [success, fail] = fallback.split("/");
    return {
      success: cleanFormula(success) || "1",
      fail: cleanFormula(fail) || "1D6",
    };
  }
  if (isPlainObject(fallback)) {
    return {
      success: cleanFormula(fallback.sanLossSuccess ?? fallback.success ?? fallback[0]) || "1",
      fail: cleanFormula(fallback.sanLossFail ?? fallback.fail ?? fallback[1]) || "1D6",
    };
  }
  return { success: "1", fail: "1D6" };
}

function inferSanPreset(pair, explicit) {
  const presets = gestureSanPresets();
  if (typeof explicit === "string") {
    const preset = explicit.trim();
    if (preset === "custom" || presets.includes(preset)) return preset;
  }
  const pairText = `${pair.sanLossSuccess}/${pair.sanLossFail}`;
  return presets.includes(pairText) ? pairText : "custom";
}

function escapeHtml(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return text.replace(/[&<>"']/g, (ch) => (
    ch === "&" ? "&amp;"
      : ch === "<" ? "&lt;"
        : ch === ">" ? "&gt;"
          : ch === '"' ? "&quot;"
            : "&#39;"
  ));
}

function normalizeModifiers(input) {
  const src = input && typeof input === "object" ? input : {};
  const type = typeof src.type === "string" ? src.type.toLowerCase() : "";
  let button = null;
  if (src.button !== undefined && src.button !== null && src.button !== "" && Number.isFinite(Number(src.button))) {
    button = Math.trunc(Number(src.button));
  }
  if (button === null) button = type === "contextmenu" ? 2 : 0;
  return {
    shiftKey: !!src.shiftKey,
    altKey: !!src.altKey,
    ctrlKey: !!src.ctrlKey,
    metaKey: !!src.metaKey,
    button,
  };
}

function parseSanLossPair({ preset, success, fail, fallback } = {}) {
  const fb = normalizeFallbackPair(fallback);
  const presetText = cleanFormula(preset);
  if (presetText && presetText !== "custom" && presetText.includes("/")) {
    const [ok, bad] = presetText.split("/");
    return {
      sanLossSuccess: cleanFormula(ok) || fb.success,
      sanLossFail: cleanFormula(bad) || fb.fail,
    };
  }
  if (presetText && presetText !== "custom") {
    return { sanLossSuccess: fb.success, sanLossFail: fb.fail };
  }
  return {
    sanLossSuccess: cleanFormula(success) || fb.success,
    sanLossFail: cleanFormula(fail) || fb.fail,
  };
}

function resolveBasePair(base) {
  const rec = isPlainObject(base) ? base : {};
  const preset = cleanFormula(rec.sanLossPreset);
  if (preset) {
    return parseSanLossPair({
      preset,
      success: rec.sanLossSuccess,
      fail: rec.sanLossFail,
      fallback: "1/1D6",
    });
  }
  const hasCustom = rec.sanLossSuccess !== undefined || rec.sanLossFail !== undefined;
  return parseSanLossPair({
    preset: hasCustom ? "custom" : "",
    success: rec.sanLossSuccess,
    fail: rec.sanLossFail,
    fallback: "1/1D6",
  });
}

function readActorSanPair(actor) {
  const special = actor?.system?.special?.sanLoss;
  if (!isPlainObject(special)) return null;
  const pick = (...values) => {
    for (const value of values) {
      const text = cleanFormula(value);
      if (text && text !== "—" && text !== "-") return text;
    }
    return "";
  };
  const success = pick(special.checkPassed, special.checkSuccess, special.success);
  const fail = pick(special.checkFailled, special.checkFailed, special.checkFail, special.fail);
  if (!success && !fail) return null;
  return { sanLossSuccess: success || "1", sanLossFail: fail || "1D6" };
}

// Explicit caller values (e.g. the sheet form) win; then the actor's native
// keeper-entered loss pair; then the CoC core default 1/1D6.
function resolveGestureSanPair(base, actor) {
  const src = isPlainObject(base) ? base : {};
  const preset = cleanFormula(src.sanLossPreset);
  const hasCustom = src.sanLossSuccess !== undefined || src.sanLossFail !== undefined;
  if (preset || hasCustom) return resolveBasePair(src);
  const actorPair = readActorSanPair(actor);
  if (actorPair) return actorPair;
  return { sanLossSuccess: "1", sanLossFail: "1D6" };
}

const CHARACTERISTIC_LANG_KEYS = Object.freeze({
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

function characteristicLabel(characteristic) {
  const raw = characteristic === null || characteristic === undefined ? "" : String(characteristic).trim();
  if (!raw) return "";
  const entry = CHARACTERISTIC_LANG_KEYS[raw.toLowerCase()];
  if (entry) return gestureText(entry[0], entry[1]);
  return raw.toUpperCase();
}

function defaultLabel(rollType, characteristic) {
  if (rollType === "SN") return "理智";
  if (rollType === "LK") return "幸运";
  if (rollType === "CH" && characteristic) return characteristicLabel(characteristic);
  return "";
}

function resolveGestureLabel(src, actor) {
  const label = src.label ?? defaultLabel(src.rollType, src.characteristic);
  if (label !== undefined && label !== null && String(label).trim() !== "") return label;
  const skillId = src.skillId;
  if (!skillId) return label;
  try {
    const name = actor?.items?.get?.(skillId)?.name;
    if (typeof name === "string" && name.trim() !== "") return name;
  } catch { /* actor.items 缺席或查询失败时回退原 label */ }
  return label;
}

function resolveGestureTargetScore(src, actor) {
  const pickFinite = (value) => {
    if (value === undefined || value === null || String(value).trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  };
  const explicit = pickFinite(src.targetScore) ?? pickFinite(src.rawScore);
  if (explicit !== null) return explicit;
  if (!actor) return src.targetScore;
  try {
    if (src.rollType === "SK" && src.skillId) {
      const item = actor.items?.get?.(src.skillId);
      if (item) {
        const direct = pickFinite(item.system?.total);
        if (direct !== null) return direct;
        const computed = pickFinite(skillTotal(item.system, {
          skillcategory: actor.system?.skillcategory ?? null,
        }));
        if (computed !== null) return computed;
      }
    }
    if (src.rollType === "CH" && src.characteristic) {
      const stat = actor.system?.characteristics?.[src.characteristic];
      const val = pickFinite(stat?.total) ?? pickFinite(stat?.value) ?? pickFinite(stat);
      if (val !== null) return val;
    }
    if (src.rollType === "SN") {
      const san = pickFinite(actor.system?.attribs?.san?.value);
      if (san !== null) return san;
    }
    if (src.rollType === "LK") {
      const lck = pickFinite(actor.system?.attribs?.lck?.value);
      if (lck !== null) return lck;
    }
  } catch { /* actor 属性缺席时回退原 targetScore */ }
  return src.targetScore;
}

const GESTURE_DIE_SVG = '<svg class="coc-check-die" width="56" height="56" viewBox="0 0 64 64" aria-hidden="true">'
  + '<polygon class="coc-check-die-fill" points="32,4 58,24 47,58 17,58 6,24"/>'
  + '<g class="coc-check-die-edges"><polygon points="32,17 46,35 32,53 18,35"/>'
  + '<path d="M32,4V17M58,24L46,35M47,58L32,53M17,58L32,53M6,24L18,35"/></g></svg>';

const GESTURE_HEADER_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">'
  + '<rect x="0.8" y="5.3" width="8.4" height="8.4" fill="none" stroke="currentColor" stroke-width="1.6"/>'
  + '<rect x="6.8" y="1.8" width="8.4" height="8.4" fill="var(--av-bg-deep, #eae3d0)" stroke="currentColor" stroke-width="1.6"/>'
  + '<g fill="currentColor"><circle cx="9" cy="4" r="0.9"/><circle cx="13" cy="4" r="0.9"/>'
  + '<circle cx="11" cy="6" r="0.9"/><circle cx="9" cy="8" r="0.9"/><circle cx="13" cy="8" r="0.9"/>'
  + '<circle cx="3" cy="7.5" r="0.9"/><circle cx="5" cy="11" r="0.9"/></g></svg>';

function computeBandThreshold(baseScore, band) {
  const n = Number(baseScore);
  if (!Number.isFinite(n)) return null;
  const base = Math.trunc(n);
  if (band === "hard") return Math.floor(base / 2);
  if (band === "extreme") return Math.floor(base / 5);
  return base;
}

function formatNetDiceTag(net, bonusTpl, penaltyTpl) {
  if (!net) return "";
  const tpl = net > 0 ? bonusTpl : penaltyTpl;
  return `\u00b7 ${String(tpl).replaceAll("{count}", String(Math.abs(net)))}`;
}

function renderGestureDialogHTML(model = {}) {
  const m = isPlainObject(model) ? model : {};
  const defaults = isPlainObject(m.defaults) ? m.defaults : {};
  const lossOnly = m.lossOnly === true;
  const showSanLoss = lossOnly
    || m.showSanLoss === true
    || (m.showSanLoss === undefined && m.rollType === "SN");
  const showDifficulty = lossOnly
    ? false
    : (m.showDifficulty === true || (m.showDifficulty === undefined && m.rollType !== "SN"));

  const requiredBand = normalizeRequiredBand(defaults.requiredBand, "regular");
  const bonusDice = clampInt(defaults.bonusDice, 0, 2, 0);
  const penaltyDice = clampInt(defaults.penaltyDice, 0, 2, 0);
  const pair = parseSanLossPair({
    preset: defaults.sanLossPreset,
    success: defaults.sanLossSuccess,
    fail: defaults.sanLossFail,
    fallback: "1/1D6",
  });
  const preset = inferSanPreset(pair, defaults.sanLossPreset);

  const actorText = m.actorName !== undefined && m.actorName !== null ? String(m.actorName) : "";
  const labelText = m.label !== undefined && m.label !== null ? String(m.label) : "";
  const hasTarget = m.targetScore !== undefined && m.targetScore !== null && String(m.targetScore).trim() !== ""
    && Number.isFinite(Number(m.targetScore));
  const baseScore = hasTarget ? Math.trunc(Number(m.targetScore)) : null;

  const summaryBits = [];
  if (actorText !== "") {
    summaryBits.push(`<span class="coc-check-actor">${escapeHtml(actorText)}</span>`);
  }
  if (labelText !== "") {
    summaryBits.push(`<span class="coc-check-label">${escapeHtml(labelText)}</span>`);
  }
  if (m.targetScore !== undefined && m.targetScore !== null && String(m.targetScore) !== "") {
    summaryBits.push(`<span class="coc-check-target">${escapeHtml(m.targetScore)}%</span>`);
  }
  const summary = `<div class="coc-check-summary">${summaryBits.join("")}</div>`;

  const bonusTpl = gestureText("BRP.coc.dialog.bonusTag", "+{count} 奖");
  const penaltyTpl = gestureText("BRP.coc.dialog.penaltyTag", "-{count} 惩");
  const initialThreshold = hasTarget ? computeBandThreshold(baseScore, requiredBand) : null;
  const netDice = showDifficulty ? (bonusDice - penaltyDice) : 0;
  const modText = formatNetDiceTag(netDice, bonusTpl, penaltyTpl);
  const modCls = netDice > 0 ? " is-bonus" : (netDice < 0 ? " is-penalty" : "");
  const readingHtml = initialThreshold !== null
    ? `<div class="coc-check-reading">`
      + `<span class="coc-check-threshold" data-coc-threshold>\u2264 ${escapeHtml(initialThreshold)}%</span>`
      + `<span class="coc-check-mod${modCls}" data-coc-mod${netDice === 0 ? " hidden" : ""}>${escapeHtml(modText)}</span>`
      + `</div>`
    : "";
  const hero = `<section class="coc-check-hero">`
    + `<div class="coc-check-dice-stack">${GESTURE_DIE_SVG}<span class="coc-check-die-badge">d100</span></div>`
    + readingHtml
    + `</section>`;

  const parts = [summary, hero];

  if (showDifficulty) {
    const bands = ["regular", "hard", "extreme"];
    const difficultyOptions = bands.map((band) => (
      `<option value="${band}"${band === requiredBand ? " selected" : ""}>${escapeHtml(gestureBandLabel(band))}</option>`
    )).join("");
    const difficultyButtons = bands.map((band) => (
      `<button type="button" data-value="${band}" aria-pressed="${band === requiredBand ? "true" : "false"}">${escapeHtml(gestureBandLabel(band))}</button>`
    )).join("");
    const dieOptions = (selected) => [0, 1, 2].map((n) => (
      `<option value="${n}"${n === selected ? " selected" : ""}>${n}</option>`
    )).join("");
    const dieButtons = (selected) => [0, 1, 2].map((n) => (
      `<button type="button" data-value="${n}" aria-pressed="${n === selected ? "true" : "false"}">${n}</button>`
    )).join("");

    const configLegend = gestureText("BRP.coc.dialog.config", "配置");
    const difficultyLabel = gestureText("BRP.coc.dialog.difficulty", "难度");
    const bonusLabel = gestureText("BRP.coc.dialog.bonusDice", "奖励骰");
    const penaltyLabel = gestureText("BRP.coc.dialog.penaltyDice", "惩罚骰");

    const cfgRows = [
      `<div class="coc-check-field"><span class="coc-check-row-label">${escapeHtml(difficultyLabel)}</span>`
        + `<div class="coc-check-seg" role="group" aria-label="${escapeHtml(difficultyLabel)}" data-coc-seg="difficulty">${difficultyButtons}</div>`
        + `<select name="difficulty" aria-label="${escapeHtml(difficultyLabel)}" class="coc-check-native-select" tabindex="-1">${difficultyOptions}</select></div>`,
      `<div class="coc-check-field"><span class="coc-check-row-label">${escapeHtml(bonusLabel)}</span>`
        + `<div class="coc-check-seg is-num" role="group" aria-label="${escapeHtml(bonusLabel)}" data-coc-seg="bonusDice">${dieButtons(bonusDice)}</div>`
        + `<select name="bonusDice" aria-label="${escapeHtml(bonusLabel)}" class="coc-check-native-select" tabindex="-1">${dieOptions(bonusDice)}</select></div>`,
      `<div class="coc-check-field"><span class="coc-check-row-label">${escapeHtml(penaltyLabel)}</span>`
        + `<div class="coc-check-seg is-num" role="group" aria-label="${escapeHtml(penaltyLabel)}" data-coc-seg="penaltyDice">${dieButtons(penaltyDice)}</div>`
        + `<select name="penaltyDice" aria-label="${escapeHtml(penaltyLabel)}" class="coc-check-native-select" tabindex="-1">${dieOptions(penaltyDice)}</select></div>`,
    ];
    parts.push(`<fieldset class="coc-check-cfg coc-check-fields"><legend>${escapeHtml(configLegend)}</legend>${cfgRows.join("")}</fieldset>`);
  }

  if (showSanLoss) {
    const sanPresets = gestureSanPresets();
    const presetOptions = sanPresets.map((value) => (
      `<option value="${escapeHtml(value)}"${value === preset ? " selected" : ""}>${escapeHtml(value)}</option>`
    )).concat(`<option value="custom"${preset === "custom" ? " selected" : ""}>${escapeHtml(gestureText("BRP.coc.dialog.custom", "自定义"))}</option>`).join("");
    const presetChips = sanPresets.map((value) => (
      `<button type="button" class="coc-check-chip" data-coc-san-chip="${escapeHtml(value)}" aria-pressed="${value === preset ? "true" : "false"}">${escapeHtml(value)}</button>`
    )).join("");

    const sanLegend = gestureText("BRP.coc.dialog.sanLossLegend", "理智损失");
    const presetLabel = gestureText("BRP.coc.dialog.sanLossPreset", "损失预设");
    const pairLabel = gestureText("BRP.coc.dialog.sanLossPair", "成功 / 失败");
    const successLabel = gestureText("BRP.coc.dialog.sanLossSuccess", "成功损失");
    const failLabel = gestureText("BRP.coc.dialog.sanLossFail", "失败损失");
    const successShort = gestureText("BRP.coc.dialog.sanLossSuccessShort", "成功扣");
    const failShort = gestureText("BRP.coc.dialog.sanLossFailShort", "失败扣");
    const commonLabel = gestureText("BRP.coc.dialog.sanLossCommon", "常用");

    const sanBody = `<span class="coc-check-sr">${escapeHtml(presetLabel)} ${escapeHtml(pairLabel)}</span>`
      + `<select name="sanLossPreset" aria-label="${escapeHtml(presetLabel)}" class="coc-check-native-select" tabindex="-1">${presetOptions}</select>`
      + `<div class="coc-check-pair">`
      + `<label class="coc-check-loss-col"><span class="coc-check-loss-cap">${escapeHtml(successShort)}</span>`
      + `<input type="text" name="sanLossSuccess" value="${escapeHtml(pair.sanLossSuccess)}" aria-label="${escapeHtml(successLabel)}"></label>`
      + `<span class="coc-check-loss-slash" aria-hidden="true">/</span>`
      + `<label class="coc-check-loss-col is-fail"><span class="coc-check-loss-cap">${escapeHtml(failShort)}</span>`
      + `<input type="text" name="sanLossFail" value="${escapeHtml(pair.sanLossFail)}" aria-label="${escapeHtml(failLabel)}"></label>`
      + `</div>`
      + `<div class="coc-check-presets"><span class="coc-check-presets-label">${escapeHtml(commonLabel)}</span>`
      + `<div class="coc-check-chips" role="group" aria-label="${escapeHtml(presetLabel)}">${presetChips}</div></div>`;
    parts.push(`<fieldset class="coc-check-cfg coc-check-san"><legend>${escapeHtml(sanLegend)}</legend>${sanBody}</fieldset>`);
  }

  const dataAttrs = [
    `data-actor-name="${escapeHtml(actorText)}"`,
    `data-base-score="${baseScore !== null ? escapeHtml(baseScore) : ""}"`,
    `data-bonus-tpl="${escapeHtml(bonusTpl)}"`,
    `data-penalty-tpl="${escapeHtml(penaltyTpl)}"`,
  ].join(" ");
  return `<div class="coc-check-dialog" ${dataAttrs}>${parts.join("")}</div>`;
}

function wireGestureDialog(dialog) {
  const frame = dialog?.element ?? dialog ?? null;
  if (!frame || typeof frame.querySelector !== "function") return;
  const root = frame.classList?.contains?.("coc-check-dialog")
    ? frame
    : frame.querySelector(".coc-check-dialog");
  if (!root) return;

  const header = frame.querySelector?.(":scope > .window-header") ?? frame.querySelector?.(".window-header");
  if (header) {
    const titleEl = header.querySelector(".window-title");
    if (titleEl && !header.querySelector(".coc-check-header-icon")) {
      const iconWrap = header.ownerDocument.createElement("span");
      iconWrap.className = "coc-check-header-icon";
      iconWrap.setAttribute("aria-hidden", "true");
      iconWrap.innerHTML = GESTURE_HEADER_ICON_SVG;
      titleEl.before(iconWrap);
    }
    const actorName = root.getAttribute("data-actor-name") ?? "";
    if (titleEl && actorName.trim() !== "") {
      let subEl = header.querySelector(".coc-check-header-actor");
      if (!subEl) {
        subEl = header.ownerDocument.createElement("span");
        subEl.className = "window-subtitle coc-check-header-actor";
        titleEl.after(subEl);
      }
      subEl.textContent = actorName.trim();
    }
  }

  if (root.__cocCheckWired) return;
  root.__cocCheckWired = true;

  const baseRaw = root.getAttribute("data-base-score") ?? "";
  const hasBase = baseRaw !== "" && Number.isFinite(Number(baseRaw));
  const baseScore = hasBase ? Math.trunc(Number(baseRaw)) : null;
  const bonusTpl = root.getAttribute("data-bonus-tpl") || "+{count} 奖";
  const penaltyTpl = root.getAttribute("data-penalty-tpl") || "-{count} 惩";

  const refreshHero = () => {
    const thresholdEl = root.querySelector("[data-coc-threshold]");
    const modEl = root.querySelector("[data-coc-mod]");
    const diffSel = root.querySelector('select[name="difficulty"]');
    const bonSel = root.querySelector('select[name="bonusDice"]');
    const penSel = root.querySelector('select[name="penaltyDice"]');
    const band = normalizeRequiredBand(diffSel?.value, "regular");
    if (thresholdEl && baseScore !== null) {
      const nextThreshold = computeBandThreshold(baseScore, band);
      if (nextThreshold !== null) thresholdEl.textContent = `\u2264 ${nextThreshold}%`;
    }
    if (modEl) {
      const net = (bonSel || penSel)
        ? (clampInt(bonSel?.value, 0, 2, 0) - clampInt(penSel?.value, 0, 2, 0))
        : 0;
      if (net === 0) {
        modEl.textContent = "";
        modEl.classList.remove("is-bonus", "is-penalty");
        modEl.setAttribute("hidden", "");
      } else {
        modEl.textContent = formatNetDiceTag(net, bonusTpl, penaltyTpl);
        modEl.classList.toggle("is-bonus", net > 0);
        modEl.classList.toggle("is-penalty", net < 0);
        modEl.removeAttribute("hidden");
      }
    }
  };

  const syncSegButtons = (fieldName, value) => {
    const group = root.querySelector(`[data-coc-seg="${fieldName}"]`);
    if (!group) return;
    for (const btn of group.querySelectorAll("button[data-value]")) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-value") === String(value) ? "true" : "false");
    }
  };

  const syncSanChips = () => {
    const okIn = root.querySelector('input[name="sanLossSuccess"]');
    const failIn = root.querySelector('input[name="sanLossFail"]');
    const presetSel = root.querySelector('select[name="sanLossPreset"]');
    if (!okIn || !failIn) return;
    const pairText = `${okIn.value.trim()}/${failIn.value.trim()}`;
    let matched = "";
    for (const chip of root.querySelectorAll("[data-coc-san-chip]")) {
      const val = chip.getAttribute("data-coc-san-chip") ?? "";
      const active = val !== "" && val === pairText;
      chip.setAttribute("aria-pressed", active ? "true" : "false");
      if (active) matched = val;
    }
    if (presetSel) {
      presetSel.value = matched || "custom";
    }
  };

  root.addEventListener("click", (event) => {
    const target = event.target && typeof event.target.closest === "function" ? event.target : null;
    if (!target) return;
    const segBtn = target.closest("[data-coc-seg] > button[data-value]");
    if (segBtn && root.contains(segBtn)) {
      const group = segBtn.parentElement;
      const fieldName = group?.getAttribute("data-coc-seg");
      const val = segBtn.getAttribute("data-value");
      if (fieldName && val !== null) {
        const sel = root.querySelector(`select[name="${fieldName}"]`);
        if (sel) sel.value = val;
        syncSegButtons(fieldName, val);
        refreshHero();
      }
      return;
    }
    const chipBtn = target.closest("[data-coc-san-chip]");
    if (chipBtn && root.contains(chipBtn)) {
      const presetVal = chipBtn.getAttribute("data-coc-san-chip") ?? "";
      if (presetVal.includes("/")) {
        const [ok, bad] = presetVal.split("/");
        const okIn = root.querySelector('input[name="sanLossSuccess"]');
        const failIn = root.querySelector('input[name="sanLossFail"]');
        if (okIn) okIn.value = ok.trim();
        if (failIn) failIn.value = bad.trim();
        syncSanChips();
      }
    }
  });

  root.addEventListener("change", (event) => {
    const el = event.target;
    const name = el?.getAttribute?.("name");
    if (name === "difficulty" || name === "bonusDice" || name === "penaltyDice") {
      syncSegButtons(name, el.value);
      refreshHero();
    }
  });

  root.addEventListener("input", (event) => {
    const name = event.target?.getAttribute?.("name");
    if (name === "sanLossSuccess" || name === "sanLossFail") {
      syncSanChips();
    }
  });
}

function normalizeGestureDialogResult(raw, model) {
  const m = isPlainObject(model) ? model : {};
  const defaults = isPlainObject(m.defaults) ? m.defaults : {};
  const fallbackPair = parseSanLossPair({
    preset: defaults.sanLossPreset,
    success: defaults.sanLossSuccess,
    fail: defaults.sanLossFail,
    fallback: "1/1D6",
  });
  const fallbackText = `${fallbackPair.sanLossSuccess}/${fallbackPair.sanLossFail}`;

  const requiredBand = normalizeRequiredBand(raw.difficulty ?? defaults.requiredBand, defaults.requiredBand ?? "regular");
  const bonusDice = clampInt(raw.bonusDice ?? defaults.bonusDice, 0, 2, 0);
  const penaltyDice = clampInt(raw.penaltyDice ?? defaults.penaltyDice, 0, 2, 0);
  const flatMod = clampInt(raw.flatMod ?? defaults.flatMod, -99, 99, 0);

  const showSanLoss = m.lossOnly === true
    || m.showSanLoss === true
    || (m.showSanLoss === undefined && m.rollType === "SN");
  const has = (key) => Object.prototype.hasOwnProperty.call(raw, key);
  const hasPreset = has("sanLossPreset") && raw.sanLossPreset !== undefined && raw.sanLossPreset !== null && String(raw.sanLossPreset).trim() !== "";
  let pair;
  if (!showSanLoss) {
    pair = fallbackPair;
  } else if (hasPreset) {
    pair = parseSanLossPair({
      preset: raw.sanLossPreset,
      success: raw.sanLossSuccess,
      fail: raw.sanLossFail,
      fallback: fallbackText,
    });
  } else if (has("sanLossSuccess") || has("sanLossFail")) {
    pair = parseSanLossPair({
      preset: "custom",
      success: raw.sanLossSuccess ?? fallbackPair.sanLossSuccess,
      fail: raw.sanLossFail ?? fallbackPair.sanLossFail,
      fallback: fallbackText,
    });
  } else {
    pair = fallbackPair;
  }

  return {
    requiredBand,
    bonusDice,
    penaltyDice,
    flatMod,
    sanLossSuccess: pair.sanLossSuccess,
    sanLossFail: pair.sanLossFail,
  };
}

async function openGestureDialog(model, { dialogApi } = {}) {
  const m = isPlainObject(model) ? model : {};
  const api = dialogApi ?? globalThis.foundry?.applications?.api?.DialogV2;
  if (!api || typeof api.input !== "function") return null;
  const title = typeof m.title === "string" && m.title.trim()
    ? m.title.trim()
    : (m.label
      ? gestureText("BRP.coc.dialog.titleWithLabel", "{label} 检定").replaceAll("{label}", m.label)
      : gestureText("BRP.coc.dialog.title", "检定"));
  const config = {
    window: { title },
    classes: ["dialog", "coc-check-window"],
    content: renderGestureDialogHTML(m),
    ok: { label: gestureText("BRP.coc.dialog.ok", "检定"), icon: "" },
    cancel: { label: gestureText("BRP.coc.dialog.cancel", "取消"), icon: "" },
    position: { width: 372 },
    render: (_event, dialog) => wireGestureDialog(dialog),
  };
  let raw;
  try {
    raw = await api.input(config);
  } catch (e) {
    gestureWarn("检定对话框失败：", e?.message ?? e);
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return normalizeGestureDialogResult(raw, m);
}

function buildGestureBasePayload(base, label) {
  const src = isPlainObject(base) ? base : {};
  const out = { ...src };
  if (isPlainObject(src.extraParams)) Object.assign(out, src.extraParams);
  out.label = label;
  return out;
}

function buildGestureRollParams(base, { cardType, choice, isSan, joinMessageId }) {
  const src = isPlainObject(base) ? base : {};
  const out = buildGestureBasePayload(src, choice.label ?? undefined);
  const label = src.label ?? defaultLabel(src.rollType, src.characteristic);
  out.rollType = src.rollType;
  out.cardType = cardType;
  out.label = label;
  out.requiredBand = choice.requiredBand;
  out.bonusDice = choice.bonusDice;
  out.penaltyDice = choice.penaltyDice;
  out.flatMod = choice.flatMod;
  out.shiftKey = true;
  if (isSan) {
    out.sanLossSuccess = choice.sanLossSuccess;
    out.sanLossFail = choice.sanLossFail;
  }
  if (src.omitRawTarget === true) {
    delete out.rawScore;
    delete out.targetScore;
  }
  if (joinMessageId) out.joinMessageId = joinMessageId;
  else delete out.joinMessageId;
  return out;
}

function buildGestureRequestRecord(base, choice, askDialogOnClick) {
  const src = isPlainObject(base) ? base : {};
  const isSan = src.rollType === "SN";
  const label = src.label ?? defaultLabel(src.rollType, src.characteristic);
  const record = buildGestureRollParams(src, { cardType: "NO", choice, isSan, joinMessageId: null });
  record.label = label;
  record.cardType = "NO";
  if (src.omitRawTarget === true && src.targetScore !== undefined && src.targetScore !== null) {
    record.targetScore = src.targetScore;
    if (src.rawScore !== undefined && src.rawScore !== null) record.rawScore = src.rawScore;
  }
  if (isSan) record.sanLossPreset = inferSanPreset(choice, undefined);
  record.askDialogOnClick = askDialogOnClick === true;
  return record;
}

function buildTriggerParamsFromRecord(record, choice, isSan) {
  const rec = isPlainObject(record) ? record : {};
  const out = { ...rec };
  if (isPlainObject(rec.extraParams)) Object.assign(out, rec.extraParams);
  const cardType = isSan ? "NO" : (rec.cardType ?? "NO");
  const label = rec.label ?? defaultLabel(rec.rollType, rec.characteristic);
  out.rollType = rec.rollType;
  out.cardType = cardType;
  out.label = label;
  out.requiredBand = choice.requiredBand;
  out.bonusDice = choice.bonusDice;
  out.penaltyDice = choice.penaltyDice;
  out.flatMod = choice.flatMod;
  out.shiftKey = true;
  if (isSan) {
    out.sanLossSuccess = choice.sanLossSuccess;
    out.sanLossFail = choice.sanLossFail;
  }
  if (rec.omitRawTarget === true) {
    delete out.rawScore;
    delete out.targetScore;
  }
  delete out.askDialogOnClick;
  return out;
}

function readRequestRecord(message) {
  const direct = message?.flags?.brp?.coc?.request;
  if (isPlainObject(direct)) return direct;
  try {
    if (typeof message?.getFlag === "function") {
      const coc = message.getFlag("brp", "coc");
      if (isPlainObject(coc?.request)) return coc.request;
    }
  } catch { /* fall through */ }
  return null;
}

const gestureCheckApi = () => globalThis.game?.brp?.BRPCheck ?? BRPCheck;

export class BRPCheck {

  //Roll Types
  //CH = Characteristic
  //SK = Skill
  //SN = Sanity
  //DM = Damage
  //CM = Combat
  //AR = Armour (Random)
  //AL = Allegiance Roll
  //PA - Passion Roll
  //PT - Personality Trait Roll
  //RP - Reputation Roll
  //IM - Spell Impact Roll
  //QC - Quick Combat

  //Card Types
  //NO = Normnal Roll
  //RE = Resistance Roll (CH only)
  //PP = POW v POW (CH only)
  //GR = Combined (Group) Roll
  //CO = Cooperative Roll
  //OP = Opposed Roll
  //CB = Combat Roll


  // The last SN start refusal (pending settlement). Diagnostic only: the card
  // reads `game.brp.sanity.pending` for the real recovery state.
  static lastSanityGuard = null;

  //Start to prepare the config
  static async _trigger(options = {}) {
    let config = await BRPCheck.normaliseRequest(options)
    if (config === false) { return false }
    // CoC: one in-flight settlement per actor. Refuse before the dialog and
    // before any new d100/loss die: a second SN must not roll a fresh set that
    // has nowhere to settle.
    if (config.rollType === 'SN' && Rules.for('coc').sanity?.core) {
      const guardActor = await BRPactorDetails._getParticipant(config.particId, config.particType)
      const guard = guardActor ? BRPSanity.canStart(guardActor) : null
      if (guard && guard.allowed === false) {
        BRPCheck.lastSanityGuard = {
          actorId: guardActor.id,
          reason: guard.reason,
          settleId: guard.settleId ?? null,
        }
        ui.notifications?.warn?.(game.i18n.localize('BRP.coc.settlementPending'))
        return false
      }
    }
    BRPCheck.lastSanityGuard = null
    return BRPCheck.startCheck(config)
  }


  // Resolve the skill a weapon attacks with. CoC7 stores the live Item in
  // `system.skill.main`; that single channel is shared by the card, CM and the
  // public adapter.
  static weaponSkill(actor, weapon) {
    return resolveWeaponSkillItem(actor, weapon)
  }

  // Attack score for the CM/declare paths. The live skill total is the score;
  // an unresolved weapon is an error, not a silent 0.
  static weaponAttackScore(actor, weapon) {
    return weaponAttackScore(actor, weapon, {
      skillcategory: actor?.system?.skillcategory ?? null,
    })
  }

  //Check the request and build out the config
  static async normaliseRequest(options) {
    //Set Basic Config
    let partic = await BRPactorDetails._getParticipantId(options.token, options.actor)
    let particImg = await BRPactorDetails.getParticImg(partic.particId, partic.particType)
    let particActor = await BRPactorDetails._getParticipant(partic.particId, partic.particType)
    let target = await BRPactorDetails._getTargetId()
    //Explicit target wins over the canvas selection (CoC attack/defence calls
    //pass the defender by id so the chain never depends on a token selection).
    if (options.targetId) {
      target = {
        targetId: options.targetId,
        targetType: options.targetType ?? 'actor',
        targetName: options.targetName ?? target.targetName,
      }
    }
    let weapon = ""
    let skill = ""
    let config = {
      rollType: options.rollType,
      cardType: options.cardType,
      dialogTemplate: 'systems/brp/templates/dialog/difficulty.hbs',
      chatTemplate: 'systems/brp/templates/chat/roll-result.html',
      state: options.state ?? "open",
      wait: options.wait ?? false,
      successLevel: -1,
      chatType: options.chatType,
      particName: partic.particName,
      particId: partic.particId,
      particType: partic.particType,
      particImg,
      targetName: target.targetName,
      targetId: target.targetId,
      targetType: target.targetType,
      characteristic: options.characteristic ?? false,
      skillId: options.skillId ?? false,
      skillBrpid: options.skillBrpid ?? null,
      itemId: options.itemId ?? false,
      addStat: options.addStat ?? "none",
      targetScore: options.targetScore ?? 0,
      rawScore: options.rawScore ?? 0,
      resistance: options.resistance ?? 0,
      diff: options.diff ?? "average",
      diffVal: options.diffVal ?? 1,
      //CoC's difficulty is a required band, not a target multiplier, so the
      //BRP numeric-difficulty setting must not replace the band dropdown.
      useDiffValue: Rules.for('coc').check.requiredBand?.() ? false : game.settings.get('brp', 'diffValue'),
      rollFormula: options.rollFormula ?? "1D100",
      flatMod: options.flatMod ?? 0,
      diceMod: options.diceMod ?? 0,
      bonusDice: options.bonusDice ?? 0,
      penaltyDice: options.penaltyDice ?? 0,
      requiredBand: options.requiredBand ?? null,
      requiredBandLabel: null,
      minimumRank: 0,
      taskSuccess: null,
      band: null,
      bandRank: 0,
      diceDetail: null,
      opposed: options.opposed ?? null,
      tier: options.tier ?? null,
      damage: null,
      joinMessageId: options.joinMessageId ?? null,
      bandLabel: null,
      weaponId: options.itemId ?? null,
      weaponProfile: null,
      resultLevel: options.resultLevel ?? 0,
      malfunction: options.malfunction ?? 0,
      shiftKey: options.shiftKey ?? false,
      needDiff: options.needDiff ?? true,
      label: options.label ?? "",
      specLabel: options.specLabel ?? "",
      opp: options.opp ?? "false",
      description: "",
      askHand: false,
      askRange: false,
      handOptions: {},
      rangeOptions: {},
      handsUsed: "",
      rangeUsed: "dmg1",
      dmgCrit: 0,
      dmgSpec: 0,
      dmgNorm: 0,
      dmgCritForm: "",
      dmgSpecForm: "",
      dmgNormForm: "",
      healing: 0,
      healingLabel: "",
      sanLossSuccess: options.sanLossSuccess ?? "1",
      sanLossFail: options.sanLossFail ?? "1D6",
      sanLossFormulaUsed: "",
      sanLoss: 0,
      sanAfter: null,
      permaInsane: false,
      madness: null
    }

    //A Sanity check is always a plain roll card
    if (options.rollType === 'SN') { options.cardType = 'NO' }

    //Adjust Config based on roll type
    switch (options.rollType) {
      case 'CH': {
        const rawOptLabel = typeof options.label === 'string' ? options.label.trim() : ''
        const isBareKey = rawOptLabel !== '' && Object.prototype.hasOwnProperty.call(CHARACTERISTIC_LANG_KEYS, rawOptLabel.toLowerCase())
        config.label = (rawOptLabel !== '' && !isBareKey)
          ? rawOptLabel
          : characteristicLabel(config.characteristic)
        config.rawScore = particActor.system.characteristics?.[config.characteristic]?.value ?? 0
        config.targetScore = Rules.for('coc').check.characteristicTarget(config.rawScore)
        break
      }
      case 'SK':
        skill = particActor.items.get(config.skillId)
        config.label = skill.name ?? ""
        config.skillBrpid = skill.flags?.brp?.brpidFlag?.id ?? null
        // Skill scores come from the canonical resolver (base + adjustments),
        // never from a persisted `total`; a legacy flat-score document reads the
        // same way instead of producing NaN.
        config.rawScore = skill.type === 'skill' ? skillTotal(skill.system) : skill.system.total
        config.targetScore = config.rawScore
        if (skill.type === 'spell') {
          config.description = String(skill.system.description?.value ?? "").replace(/(<([^>]+)>)/g, "");
        }

        break
      case 'AL':
      case 'PA':
      case 'RP':
        skill = particActor.items.get(config.skillId)
        config.label = skill.name ?? ""
        config.rawScore = skill.system.total
        config.targetScore = skill.system.total
        break
      case 'PT':
        skill = particActor.items.get(config.skillId)
        config.label = skill.name ?? ""
        config.rawScore = skill.system.total
        config.targetScore = skill.system.total
        if (config.opp === 'true') {
          config.label = skill.system.oppName ?? ""
          config.rawScore = skill.system.opptotal
          config.targetScore = skill.system.opptotal
        }
        break;
      case 'SN':
        //Sanity check: target is the current SAN value itself (characteristic-style
        //channel, not a skill). Lazy creation snapshot for actors built by raw updates.
        await particActor.initSanity()
        config.label = game.i18n.localize('BRP.sanity')
        config.rawScore = particActor.system.attribs.san.value
        config.targetScore = particActor.system.attribs.san.value
        break
      case 'LK':
        //Luck check: plain d100 against current Luck (the sheet buttons pass
        //label/rawScore/targetScore explicitly). Callers may omit the scores and
        //let the engine read the live attribs instead.
        config.label = options.label || game.i18n.localize('BRP.luck.label')
        config.rawScore = Number(options.rawScore ?? particActor.system.attribs?.lck?.value ?? 0) || 0
        config.targetScore = Number(options.targetScore ?? config.rawScore) || 0
        break
      case 'DM':
      case 'IM':
        weapon = particActor.items.get(config.itemId)
        config.label = weapon.name ?? ""
        if (options.rollType === 'IM') {
          config.label = config.label + " [" + game.i18n.localize('BRP.' + weapon.system.impact) + "] "
        }
        let damageData = await BRPCombatRoll.damageFormula(weapon, particActor, options.rollType, "")
        if (options.rollType === 'DM') {
          config.specLabel = weapon.system.description?.special ?? ''
        } else {
          config.specLabel = ""
        }
        config.rollFormula = damageData.damage
        config.resultLevel = damageData.success
        config.tier = Rules.for('coc').combat?.damageTier
          ? (damageData.success === "4" ? 'extreme' : 'regular')
          : null
        config.shiftKey = true
        config.chatTemplate = 'systems/brp/templates/chat/roll-damage.html'
        break
      case 'CM':
        weapon = particActor.items.get(config.itemId)
        config.label = weapon.name ?? ""
        {
          const attack = BRPCheck.weaponAttackScore(particActor, weapon)
          if (attack.error) {
            ui.notifications.error(game.i18n.localize('BRP.weaponNeedsSkill'))
            return false
          }
          skill = attack.skill
          config.rawScore = attack.score
          config.targetScore = attack.score
          config.label = skill?.name ?? weapon.name ?? ""
          config.skillId = skill?._id ?? config.skillId
          config.skillBrpid = skill?.flags?.brp?.brpidFlag?.id ?? null
        }
        config.malfunction = weapon.system.mal
        // CoC closes the attack: which defence the target declared and the
        // strike's own dice pool are decided here, not on a chat button.
        if (Rules.for('coc').combat?.weaponProfile) {
          config.weaponProfile = Rules.for('coc').combat.weaponProfile(weapon)
          config.weaponId = weapon._id
        }
        break
      case 'AR':
        config.label = options.label
        config.rollFormula = options.AVform
        config.shiftKey = true
        config.chatTemplate = 'systems/brp/templates/chat/roll-armour.html'
        break
      case 'QC':
        weapon = particActor.items.get(config.itemId)
        config.label = weapon.name ?? ""
        {
          const attack = BRPCheck.weaponAttackScore(particActor, weapon)
          if (attack.error) {
            ui.notifications.error(game.i18n.localize('BRP.weaponNeedsSkill'))
            return false
          }
          skill = attack.skill
          config.rawScore = attack.score
          config.targetScore = attack.score
          config.label = skill?.name ?? weapon.name ?? ""
          config.skillId = skill?._id ?? config.skillId
        }
        if (weapon.system.hands === "1-2H") {
          config.handOptions = Object.assign(config.handOptions, await BRPCombatRoll.getHandOptions(weapon));
          config.askHands = true
        }
        config.rangeOptions = Object.assign(config.rangeOptions, await BRPCombatRoll.getRangeOptions(weapon));
        if (Object.keys(config.rangeOptions).length > 1) { config.askRange = true }
        config.malfunction = weapon.system.mal
        config.chatTemplate = 'systems/brp/templates/chat/quick-combat.html'
        config.specLabel = game.i18n.localize('BRP.' + weapon.system.special)

        break
      default:
        ui.notifications.error(options.rollType + ": " + game.i18n.format('BRP.errorRollInvalid'))
        return false


    }

    //Adjust Config based on card type
    switch (options.cardType) {
      case 'NO':
        config.state = 'closed'
        break
      case 'RE':
      case 'PP':
        config.needDiff = false
        config.shiftKey = false
        config.state = 'closed'
        break
      case 'GR':
        config.wait = true
        config.chatType = CONST.CHAT_MESSAGE_STYLES.OTHER
        config.chatTemplate = 'systems/brp/templates/chat/roll-combined.html'
        break
      case 'OP':
        config.chatType = CONST.CHAT_MESSAGE_STYLES.OTHER
        config.chatTemplate = 'systems/brp/templates/chat/roll-opposed.html'
        break
      case 'CO':
        config.chatType = CONST.CHAT_MESSAGE_STYLES.OTHER
        config.chatTemplate = 'systems/brp/templates/chat/roll-cooperative.html'
        break
      case 'CB':
        config.chatType = CONST.CHAT_MESSAGE_STYLES.OTHER
        config.chatTemplate = 'systems/brp/templates/chat/roll-combat.html'
        break
      default:
        ui.notifications.error(options.cardType + ": " + game.i18n.format('BRP.errorCardInvalid'))
        return false
    }
    return config
  }


  //Start the check now that the config has been prepared
  static async startCheck(config) {
    let actor = await BRPactorDetails._getParticipant(config.particId, config.particType)
    //If Shift key has been held then accept the defaults above otherwise call a Dialog box for Difficulty, Modifier etc
    if (config.shiftKey) {
    } else {
      let usage = await BRPCheck.RollDialog(config)
      if (usage) {
        config.diff = usage.difficulty
        config.addStat = usage.addStat
        config.resistance = Number(usage.resistance)
        config.flatMod = Number(usage.flatMod)
        config.diffVal = Number(usage.diffVal)
        if (config.askHands) {
          config.handsUsed = usage.hands
        }
        if (config.askRange) {
          config.rangeUsed = usage.range
        }
        if (config.rollType === 'SN') {
          //Loss pair: a pure-formula preset wins unless the keeper customised it
          if (usage.sanLossPreset && usage.sanLossPreset !== 'custom') {
            const pair = String(usage.sanLossPreset).split('/')
            config.sanLossSuccess = pair[0] ?? '0'
            config.sanLossFail = pair[1] ?? '0'
          } else {
            config.sanLossSuccess = usage.sanLossSuccess ?? config.sanLossSuccess
            config.sanLossFail = usage.sanLossFail ?? config.sanLossFail
          }
        }

      } else {
        return
      }
    }

    //If this is a resistance roll and a second characteristic has been added updated chances and label
    if (config.addStat != 'none' && config.cardType === 'RE') {
      config.label = config.label + ' & ' + config.addStat.toUpperCase()
      const add = actor.system.characteristics?.[config.addStat]?.value ?? 0
      config.targetScore = config.targetScore + Rules.for('coc').check.characteristicTarget(add)
    }

    //Adjust the targetScore for Difficulty.
    //CoC turns difficulty into a required success band and never multiplies the
    //target - doing both would count the half/fifth thresholds twice.
    const requiredBand = config.requiredBand ?? Rules.for('coc').check.requiredBand?.(config.diff)
    if (requiredBand) {
      config.requiredBand = requiredBand
      config.minimumRank = Rules.for('coc').combat?.bandRank
        ? Rules.for('coc').combat.bandRank(requiredBand)
        : (config.resultLevel ?? 0)
      if (Number(config.flatMod)) { config.targetScore = Number(config.targetScore) + Number(config.flatMod) }
    } else if (config.useDiffValue) {
      if (config.rollType === 'CH') {
        config.targetScore = Math.ceil(config.targetScore * config.diffVal / 5)
      } else {
        config.targetScore = Math.ceil(config.targetScore * config.diffVal)
      }
    } else {
      switch (config.diff) {
        case "easy":
          config.targetScore = config.targetScore * 2
          break
        case "tricky":
          config.targetScore = Math.ceil(config.targetScore * 0.8)
          break
        case "awkward":
          config.targetScore = Math.ceil(config.targetScore * 0.6)
          break
        case "difficult":
          config.targetScore = Math.ceil(config.targetScore * 0.5)
          break
        case "hard":
          config.targetScore = Math.ceil(config.targetScore * 0.4)
          break
        case "extreme":
          config.targetScore = Math.ceil(config.targetScore * 0.2)
          break
        case "impossible":
          config.targetScore = 1
          break
      }
      //If this is not an impossible roll then add the flatModifier.
      if (config.diff != 'impossible') {
        config.targetScore = Number(config.targetScore) + Number(config.flatMod)
      }
    }

    //For Resistance and PvP recalc the Targetscore
    if (config.cardType === 'RE' || config.cardType === 'PP') {
      if (requiredBand) {
        // CoC has no resistance table: a POW-vs-POW contest is an opposed roll.
        // Keeping the BRP arithmetic here would fold a x5 target back into a
        // /5 step and invent a number, so the card stays a plain
        // characteristic test and the opposed comparison does the work.
        config.targetScore = Math.max(config.rawScore, 0)
        config.resistanceUnsupported = 'coc-resistance-use-opposed'
      } else {
        config.targetScore = (((config.targetScore / 5) - config.resistance) * 5) + 50
        //Change target score bases on game setting options
        if (game.settings.get('brp', 'resistRoll')) {
          config.targetScore = Math.max(config.targetScore, 1)
          config.targetScore = Math.min(config.targetScore, 99)
        } else {
          config.targetScore = Math.max(config.targetScore, 0)
          config.targetScore = Math.min(config.targetScore, 100)
        }
      }
    }

    if (!config.wait) {
      await BRPCheck.makeRoll(config)
    }

    //Sanity check settlement: write the paired loss back (success = small value,
    //failure = large value), accumulate the daily loss and drive the madness
    //state machine (tempInsane at TIS, permaInsane at zero).
    //CoC settles *after* the card exists: the write belongs to the active GM and
    //it rewrites this card's flags and content in one go (see _settleCoCSanity).
    const cocSanity = config.rollType === 'SN' && !!Rules.for('coc').sanity?.core
    if (config.rollType === 'SN' && !cocSanity) {
      await BRPCheck._settleSanity(config, actor)
    }

    //CoC First Aid / Medicine: a successful roll itself is the treatment. The
    //write goes through the active GM when the patient is not owned by the
    //roller, and the card records what was applied.
    if (config.rollType === 'SK') {
      await BRPCheck._settleCoCMedical(config, actor)
    }

    //Format the data so it's in the same format as will be held in the Chat Message when saved
    let diffLabel = game.i18n.localize('BRP.' + config.diff)
    if (!config.diff) { diffLabel = config.diffVal }
    //CoC difficulty is a required band, so label it with the band wording.
    if (BRPCheck.isCoC() && config.requiredBand) {
      diffLabel = game.i18n.localize('BRP.cocBand.' + config.requiredBand)
    }

    let chatMsgData = {
      rollType: config.rollType,
      cardType: config.cardType,
      chatType: config.chatType,
      chatTemplate: config.chatTemplate,
      state: config.state,
      wait: config.wait,
      rolls: config.roll,
      successLevel: config.successLevel,
      rollResult: config.rollResult,
      chatCard: [{
        rollType: config.rollType,
        particName: config.particName,
        particId: config.particId,
        particType: config.particType,
        particImg: config.particImg,
        targetName: config.targetName,
        targetId: config.targetId,
        targetType: config.targetType,
        characteristic: config.characteristic ?? false,
        label: config.label,
        skillId: config.skillId,
        itemId: config.itemId,
        addStat: config.addStat,
        targetScore: config.targetScore,
        rawScore: config.rawScore,
        resistance: config.resistance,
        diff: config.diff,
        diffVal: config.diffVal,
        useDiffValue: config.useDiffValue,
        diffLabel: diffLabel,
        rollFormula: config.rollFormula,
        flatMod: config.flatMod,
        diceMod: config.diceMod,
        malfunction: config.malfunction,
        rollResult: config.rollResult,
        rollVal: config.rollVal,
        roll: config.roll,
        diceRolled: config.diceRolled,
        resultLevel: config.resultLevel,
        resultLabel: BRPCheck.resultLabel(config),
        band: config.band,
        bandRank: config.bandRank,
        bandLabel: config.bandLabel,
        diceDetail: config.diceDetail,
        requiredBand: config.requiredBand,
        requiredBandLabel: config.requiredBandLabel ?? null,
        minimumRank: config.minimumRank,
        taskSuccess: config.taskSuccess,
        opposed: config.opposed,
        tier: config.tier,
        damage: config.damage,
        cocTreatment: config.cocTreatment ?? null,
        weaponProfile: config.weaponProfile ?? null,
        specLabel: config.specLabel,
        opp: config.opp,
        description: config.description,
        dmgCrit: config.dmgCrit,
        dmgSpec: config.dmgSpec,
        dmgNorm: config.dmgNorm,
        dmgCritForm: config.dmgCritForm,
        dmgSpecForm: config.dmgSpecForm,
        dmgNormForm: config.dmgNormForm,
        healing: config.healing,
        healingLabel: config.healingLabel,
        sanLossSuccess: config.sanLossSuccess,
        sanLossFail: config.sanLossFail,
        sanLossFormulaUsed: config.sanLossFormulaUsed,
        sanLoss: config.sanLoss,
        sanAfter: config.sanAfter,
        permaInsane: config.permaInsane,
        luck: BRPLuck.cardLuck(actor, config.chatTemplate, {
          rollType: config.rollType,
          cardType: config.cardType,
          // The card is built after the roll, so the snapshot carries the
          // natural die/band. CoC then refuses a button on a fumble, a natural
          // 01, a Sanity/loss card or a damage/malfunction card; octopus ignores
          // these values and keeps its historical unrestricted spend.
          rollVal: Number.isFinite(Number(config.rollVal)) ? Number(config.rollVal) : null,
          band: config.band ?? null,
          pushed: config.pushed === true,
        }),
        luckSpent: 0
      }],
      madness: config.madness
    }


    //Create the ChatMessage and Roll Dice
    //A defence/injury roll joins an existing CoC card instead of opening another
    //message: one card, one comparison, one damage resolution.
    if (config.joinMessageId) {
      await GRCard.GRAdd({ ...chatMsgData, cocJoin: true }, config.joinMessageId)
      return config.joinMessageId
    }

    //CoC: an attack card is the attacker's own open card only when it is the
    //same attacker and still waiting for a defender. `checkNewMsg` matches on
    //card type alone, which would silently graft a second attacker's strike
    //onto an unrelated open card, so the reuse is gated on identity here.
    if (BRPCheck.isCoC() && config.cardType === 'CB') {
      const openId = await BRPCheck.checkNewMsg(chatMsgData)
      const open = openId ? await game.messages.get(openId) : null
      const sameInitiator = open?.flags?.brp?.chatCard?.length === 1
        && open.flags.brp.chatCard[0].particId === chatMsgData.chatCard[0].particId
        && open.flags.brp.chatCard[0].opposed?.role === 'attacker'
      if (sameInitiator && open.flags.brp.cardType === 'CB') {
        await GRCard.GRAdd({ ...chatMsgData, cocJoin: true }, openId)
        return openId
      }
    } else if (['GR', 'OP', 'CO', 'CB'].includes(config.cardType)) {
      let checkMsgId = await BRPCheck.checkNewMsg(chatMsgData)
      if (checkMsgId != false) {
        //Trigger adding check to the card.
        await GRCard.GRAdd({ ...chatMsgData, cocJoin: BRPCheck.isCoC() }, checkMsgId)
        return checkMsgId
      }
    }


    const html = await BRPCheck.startChat(chatMsgData)
    let msgId = await BRPCheck.showChat(html, chatMsgData)

    //CoC SAN: settle through the single writer, which rewrites this card. The
    //card exists first so the GM has a message id to patch in one write.
    if (cocSanity) {
      config.pendingMessageId = msgId
      await BRPCheck._settleSanity(config, actor)
    }

    //Check for adding Improvement tick depending on autoXP game setting
    if (actor.type === 'character' && ["1", "2"].includes(game.settings.get('brp', 'autoXP'))) {
      await BRPCheck.tickXP(chatMsgData)
    }

    return msgId
  }

  //Call Dice Roll, calculate Result and store original results in rollVal
  static async makeRoll(config) {
    const rules = Rules.for('coc')
    // CoC bonus/penalty dice: one units die + (1 + net) tens dice in a single
    // real Roll; the percentile value is read from the faces (never from the
    // summed total, which is not a d100).
    const percentilePool = rules.check.supportsBonusDice && !['DM', 'AR', 'IM'].includes(config.rollType)
      ? rules.check.dice?.dicePool({ bonus: config.bonusDice, penalty: config.penaltyDice }) ?? null
      : null
    // The dice pool itself decides the formula; a plain check stays 1D100.
    if (percentilePool) {
      config.rollFormula = rules.check.d100Formula({ bonus: config.bonusDice, penalty: config.penaltyDice })
    }

    let roll = new Roll(config.rollFormula)
    await roll.evaluate()
    config.roll = roll
    config.rollResult = Number(roll.total)
    config.rollVal = Number(config.rollResult)

    const faceValues = []
    let diceRolled = ""
    for (let diceRoll = 0; diceRoll < roll.dice.length; diceRoll++) {
      for (let thisDice = 0; thisDice < roll.dice[diceRoll].values.length; thisDice++) {
        if (thisDice != 0 || diceRoll != 0) {
          diceRolled = diceRolled + ", "
        }
        diceRolled = diceRolled + roll.dice[diceRoll].values[thisDice]
        faceValues.push(Number(roll.dice[diceRoll].values[thisDice]))
      }
    }
    config.diceRolled = diceRolled

    if (percentilePool && percentilePool.tensDice > 1) {
      const resolved = rules.check.dice.resolveD100({
        results: faceValues,
        bonus: config.bonusDice,
        penalty: config.penaltyDice,
      })
      config.rollVal = resolved.rollVal
      config.diceDetail = {
        formula: config.rollFormula,
        faces: faceValues,
        units: resolved.units,
        tens: resolved.tens,
        chosenTens: resolved.chosenTens,
        candidates: resolved.candidates,
        bonus: resolved.bonus,
        penalty: resolved.penalty,
        choose: resolved.choose,
      }
    } else if (percentilePool) {
      // 1D100 reads as its own face (01-100); the tens/units pair is kept for
      // display and audit so the card shows the same faces the die had.
      const face = faceValues[0]
      const rollVal = Number.isFinite(face) ? face : Number(config.rollResult)
      const tens = Math.floor(rollVal / 10) % 10
      config.rollVal = rollVal
      config.diceDetail = {
        formula: config.rollFormula,
        faces: [face],
        units: rollVal % 10,
        tens,
        chosenTens: tens,
        candidates: [{ tens, value: rollVal }],
        bonus: 0,
        penalty: 0,
        choose: 'lowest',
      }
    }

    //Don't need success levels in some cases
    if (['DM', 'AR', 'IM'].includes(config.rollType)) { return }

    //Get the level of Success
    config.resultLevel = await BRPCheck.successLevel(config)
    const bandInfo = BRPCheck.successBand(config)
    config.band = bandInfo.band
    config.bandRank = rules.combat?.bandRank ? rules.combat.bandRank(bandInfo.band) : config.resultLevel
    // CoC shows the full band label; octopus keeps its historical 0-4 labels.
    config.bandLabel = BRPCheck.isCoC() && config.band
      ? game.i18n.localize('BRP.cocBand.' + config.band)
      : null
    // CoC difficulty is a required band: the task succeeds only if the roll
    // reached it. The roll keeps its own band either way.
    if (config.requiredBand) {
      config.taskSuccess = config.bandRank >= rules.combat.bandRank(config.requiredBand)
      config.requiredBandLabel = BRPCheck.isCoC()
        ? game.i18n.localize('BRP.cocBand.' + config.requiredBand)
        : null
    }

    //If a Sanity Roll then roll the paired loss formula (small on success, large on failure)
    if (config.rollType === 'SN') {
      const formula = (config.resultLevel >= 2) ? String(config.sanLossSuccess) : String(config.sanLossFail)
      config.sanLossFormulaUsed = formula
      const loss = await BRPCheck._rollSanLoss(formula)
      config.sanLoss = loss
    }

    //If a Combat Roll and with a malfunction chance > 0 then make the check
    if (config.rollType === 'CM' && config.malfunction > 0 && config.rollVal >= config.malfunction) {
      config.malfunction = -config.malfunction
    }

    //If Resistance roll and not using detailed results then change result to simple Success/Failure
    if ((config.cardType === 'RE' || config.cardType === 'PP') && !game.settings.get('brp', 'resistLevels')) {
      if (config.resultLevel > 2) { config.resultLevel = 2 }
      if (config.resultLevel < 1) { config.resultLevel = 1 }
    }

    //If Successful Quick Combat Roll then get the damage scores
    if (config.rollType === 'QC' && config.resultLevel > 1) {
      let actor = await BRPactorDetails._getParticipant(config.particId, config.particType)
      let weapon = await actor.items.get(config.itemId)
      let damBon = await BRPCombatRoll.getDamageBonus(actor, weapon, config.handsUsed)
      let damForm = weapon.system[config.rangeUsed]

      config.dmgCritForm = await BRPCombatRoll.damageAssess(weapon, damForm, damBon, "4", "DM")
      config.dmgSpecForm = await BRPCombatRoll.damageAssess(weapon, damForm, damBon, "3", "DM")
      config.dmgNormForm = await BRPCombatRoll.damageAssess(weapon, damForm, damBon, "2", "DM")

      let critRoll = new Roll(config.dmgCritForm)
      await critRoll.evaluate()
      config.dmgCrit = Number(critRoll.total)
      let specRoll = new Roll(config.dmgSpecForm)
      await specRoll.evaluate()
      config.dmgSpec = Number(specRoll.total)
      let normRoll = new Roll(config.dmgNormForm)
      await normRoll.evaluate()
      config.dmgNorm = Number(normRoll.total)
    }

    return
  }



  //Evaluate one side of a sanity loss formula; invalid/empty formulas cost nothing
  static async _rollSanLoss(formula) {
    if (!formula || Number(formula) === 0) { return 0 }
    try {
      const roll = new Roll(formula)
      await roll.evaluate()
      return Math.max(0, Math.floor(Number(roll.total) || 0))
    } catch {
      return 0
    }
  }

  //Apply a sanity loss to the actor: clamp at zero, never below, accumulate the
  //daily loss and return the resulting state
  static async _applySanLoss(actor, loss) {
    const san = actor.system.attribs.san
    const applied = Math.max(0, Math.min(Math.floor(Number(loss) || 0), san.value))
    const value = san.value - applied
    const dailyLoss = (Number(san.dailyLoss) || 0) + applied
    await actor.update({
      'system.attribs.san.value': value,
      'system.attribs.san.dailyLoss': dailyLoss
    })
    return { loss: applied, value, dailyLoss, tis: null }
  }

  //SN settlement after the roll. Octopus keeps the historical inline path (TIS
  //daily-loss threshold -> episode, zero -> permaInsane). CoC delegates to the
  //single-writer settlement in module/apps/sanity.mjs: loss >= 5 needs a real INT
  //roll and only then a 1D10h episode; the per-game-day fifth is the separate
  //indefinite state.
  static async _settleSanity(config, actor) {
    if (!Rules.for('coc').settings.useSAN()) { return }
    if (Rules.for('coc').sanity?.core) {
      return BRPCheck._settleCoCSanity(config, actor)
    }
    const result = await BRPCheck._applySanLoss(actor, config.sanLoss)
    config.sanLoss = result.loss
    config.sanAfter = result.value

    //SAN reached zero - permanent insanity, no interaction beyond the announcement
    if (result.value <= 0) {
      config.permaInsane = true
      await BRPMadness.applyPermaInsane(actor)
      return
    }

    //Daily loss reached the TIS threshold - a madness episode joins this card
    if (result.dailyLoss >= result.tis) {
      const madness = await BRPMadness.resolveMadness(actor)
      await BRPMadness.applyTempInsane(actor, madness)
      config.madness = BRPMadness.madnessFlag(actor, madness)
    }
    return
  }

  //CoC SAN settlement. The roll itself already happened on this client and the
  //card exists. The writer is decided by ownership inside BRPSanity: an owned PC
  //is written by its card owner's client (GM online or offline is irrelevant);
  //a keeper/other player only leaves the pending card; an unowned NPC keeps the
  //active-GM relay. `settleId` makes the whole settlement idempotent.
  static async _settleCoCSanity(config, actor) {
    const cardMessageId = config.pendingMessageId ?? null
    const settleId = BRPSanity.settleIdFor(cardMessageId)
    //Projection first: the rolled loss is visible as pending even if the writer
    //never runs, so a refresh shows "loss N · unsettled" instead of a settled SAN.
    const card = await BRPSanity.beginCardSettlement({
      cardMessageId,
      actor,
      loss: config.sanLoss,
      settleId,
    })
    config.settleId = settleId
    config.sanityCardPending = card?.written === true
    const result = await BRPSanity.settle({
      actor,
      loss: config.sanLoss,
      cardMessageId,
      settleId,
      reason: 'sanity-roll',
    })
    if (result?.pending) {
      //The card keeps the pending record and the owner's client retries it; this
      //client must not write the actor, and an owned PC is never relayed to GM.
      config.sanityPending = { settleId: result.settleId ?? settleId, by: result.by ?? null, loss: config.sanLoss }
      config.reown = true
      return result
    }
    if (result?.queued) {
      //The GM applies the loss and rewrites the card; this client must not also
      //write, or two clients would both settle the same roll.
      config.sanityQueued = { by: result.by, loss: result.loss, settleId: result.settleId ?? settleId }
      config.reown = true
      return result
    }
    if (result?.error) {
      config.sanityError = result.error
      return result
    }
    if (result?.applied === false) {
      config.permaInsane = result.reason === 'permanent-insanity'
      return result
    }
    config.sanLoss = result.loss
    config.sanAfter = result.sanAfter
    config.permaInsane = result.permanent === true
    config.sanitySettlement = {
      settleId: result.settleId ?? settleId,
      status: 'applied',
      loss: result.loss,
      sanBefore: result.sanBefore,
      sanAfter: result.sanAfter,
    }
    config.sanity = {
      value: result.sanAfter,
      singleLoss: result.singleLoss,
      dailyLoss: result.dailyLoss,
      dayId: result.dayId,
      dayStartSan: result.dayStartSan,
      intCheck: result.intCheck,
      temporary: result.temporary,
      indefinite: result.indefinite,
      permanent: result.permanent,
    }
    if (result.temporary?.active === true) {
      config.madness = {
        actorId: actor.id,
        particName: actor.name,
        ruleset: 'coc',
        manifestation: {
          index: result.temporary.bout.index,
          key: result.temporary.bout.id,
          name: game.i18n.localize(`BRP.coc.madness.bouts.${result.temporary.bout.id}`),
          description: game.i18n.localize(`BRP.coc.madness.boutsDesc.${result.temporary.bout.id}`),
        },
        duration: {
          key: `${result.temporary.hours}h`,
          hours: result.temporary.hours,
          label: game.i18n.localize('BRP.coc.madness.durationHours').replace('{hours}', String(result.temporary.hours)),
        },
        bout: result.temporary.rounds,
        intCheck: result.intCheck,
        expiresAt: result.temporary.expiresAt,
        ended: false,
      }
    }
    return result
  }

  //Function to call the Difficulty & Modifier Dialog box
  static async RollDialog(options) {
    let data = ""
    const addStatOptions = await BRPSelectLists.addStatOptions(options.characteristic)
    const difficultyOptions = await BRPSelectLists.getDifficultyOptions()
    switch (options.rollType) {
      case 'DM':
      case 'IM':
        data = {
          type: options.rollType,
          rangeOptions: options.rangeOptions,
          handOptions: options.handOptions,
          successOptions: options.successOptions,
          label: options.label,
          askHands: options.askHands,
          askRange: options.askRange,
          askSuccess: options.askSuccess,
          askLevel: options.askLevel
        }
        break
      case 'CH':
        const difficultyCHOptions = await BRPSelectLists.getCHDifficultyOptions()
        data = {
          type: options.rollType,
          addStat: options.addStat,
          diffVal: options.diffVal,
          cardType: options.cardType,
          needDiff: options.needDiff,
          useDiffValue: options.useDiffValue,
          label: options.label,
          diff: options.diff,
          difficultyOptions: difficultyCHOptions,
          addStatOptions,
        }
        break
      case 'QC':
        data = {
          type: options.rollType,
          diffVal: options.diffVal,
          cardType: options.cardType,
          needDiff: options.needDiff,
          useDiffValue: options.useDiffValue,
          label: options.label,
          diff: options.diff,
          difficultyOptions: difficultyOptions,
          askHands: options.askHands,
          askRange: options.askRange,
          rangeOptions: options.rangeOptions,
          handOptions: options.handOptions,
        }
        break
      case 'SN':
        data = {
          type: options.rollType,
          diffVal: options.diffVal,
          cardType: options.cardType,
          needDiff: options.needDiff,
          useDiffValue: options.useDiffValue,
          label: options.label,
          diff: options.diff,
          difficultyOptions: difficultyOptions,
          sanLossPresets: BRPCheck.sanLossPresets(),
          sanLossSuccess: options.sanLossSuccess,
          sanLossFail: options.sanLossFail
        }
        break

      default:

        data = {
          type: options.rollType,
          addStat: options.addStat,
          diffVal: options.diffVal,
          cardType: options.cardType,
          needDiff: options.needDiff,
          useDiffValue: options.useDiffValue,
          label: options.label,
          diff: options.diff,
          difficultyOptions,
          addStatOptions
        }
        break
    }
    const html = await foundry.applications.handlebars.renderTemplate(options.dialogTemplate, data)
    const dlg = await BRPDialog.input({
      window: {title: game.i18n.localize('BRP.diceRoll')},
      content: html,
      ok: {
        label: game.i18n.localize('BRP.proceed')
      }
    })
    return dlg
  }

  //Paired sanity loss formula presets - pure formulas only, the keeper pairs
  //them with the source of horror at the table (no table text is bundled)
  static sanLossPresets() {
    const pairs = ['0/1', '0/1D4', '1/1D4', '1/1D6', '1D3/1D10', '1D4/1D20']
    const presets = { custom: game.i18n.localize('BRP.sanLossPresets.custom') }
    for (const p of pairs) { presets[p] = p }
    return presets
  }

  // Calculate Success Level. Delegated to the active ruleset: the default
  // octopus implementation is the original BRP arithmetic, while CoC uses its
  // own official band thresholds.
  //
  static async successLevel(config) {
    return Rules.for('coc').check.successLevel(config)
  }

  // Full band label for callers that need CoC's Regular/Hard/Extreme split.
  static successBand(config) {
    return Rules.for('coc').check.successBand(config)
  }

  // CoC is the only ruleset with the band vocabulary and the contact sheet is
  // the ruleset seam for it; every CoC-only branch goes through this gate.
  static isCoC() {
    return Rules.activeId() === 'coc'
  }

  // Label for the roll's own band. Octopus keeps its 0-4 wording byte-for-byte.
  static resultLabel(config) {
    if (BRPCheck.isCoC() && config?.rollType === 'DM' && config.tier) {
      return game.i18n.localize('BRP.cocBand.' + config.tier)
    }
    if (BRPCheck.isCoC() && config?.band) {
      return game.i18n.localize('BRP.cocBand.' + config.band)
    }
    return game.i18n.localize('BRP.resultLevel.' + config.resultLevel)
  }


  // Prep the chat card
  static async startChat(chatMsgData) {
    const templateFile = String(chatMsgData?.chatTemplate ?? "").split(/[\\/]/).pop() ?? ""
    let renderData = chatMsgData
    if (CHAT_VIEW_TEMPLATES.has(templateFile)) {
      try {
        renderData = buildChatCardView(chatMsgData)
      } catch (e) {
        gestureWarn("聊天卡视图构建失败，回落原始数据：", e?.message ?? e)
        renderData = chatMsgData
      }
    }
    let html = await foundry.applications.handlebars.renderTemplate(chatMsgData.chatTemplate, renderData)
    return html
  }


  // Display the chat card and roll the dice
  static async showChat(html, chatMsgData) {
    let chatData = {}
    chatData = {
      author: game.user.id,
      type: chatMsgData.chatType,
      content: html,
      flags: {
        'brp': {
          initiator: chatMsgData.chatCard[0].particId,
          initiatorType: chatMsgData.chatCard[0].particType,
          chatTemplate: chatMsgData.chatTemplate,
          state: chatMsgData.state,
          cardType: chatMsgData.cardType,
          rollType: chatMsgData.rollType,
          wait: chatMsgData.wait,
          successLevel: chatMsgData.successLevel,
          chatCard: chatMsgData.chatCard,
          opp: chatMsgData.opp,
          madness: chatMsgData.madness,
        }
      },
      speaker: {
        actor: chatMsgData.chatCard[0].particId,
        alias: chatMsgData.chatCard[0].particName,
      },
    }
    if (['NO', 'RE', 'PP'].includes(chatMsgData.cardType)) {
      chatData.rolls = [chatMsgData.rolls]
    } else if (BRPCheck.isCoC() && chatMsgData.rolls) {
      //CoC combat/opposed cards carry the real Roll too, so the dice shown are
      //the dice that were rolled (Dice So Nice reads rolls, not the stored faces).
      chatData.rolls = [chatMsgData.rolls]
    }

    let msg = await ChatMessage.create(chatData)
    return msg._id
  }


  //Handle XP tickbox
  static async tickXP(msg) {
    let item = ""
    let actor = ""
    let autoXP = game.settings.get('brp', 'autoXP')
    //Auto-tick only exists for the two "on success"/"on failure" settings;
    //card resolves call this unconditionally, so keep "off" truly off.
    if (!['1', '2'].includes(String(autoXP))) { return }
    //CoC: only a success earns a tick. "Tick on failure" is a BRP option, so it
    //is read as the success-only setting here instead of ticking failures.
    const growth = Rules.for('coc').growth
    if (growth?.ticksOnFailure === false && String(autoXP) === '2') { autoXP = '1' }
    //Don't do XP check until card is closed
    if (msg.state != 'closed') { return }
    if (!msg.chatCard?.length) { return }
    switch (msg.cardType) {
      case "RE":
        //No checks for a resist card
        return
      case "PP":
        //CoC has no POW improvement: a POW-vs-POW card never ticks a stat.
        if (growth?.allowPowImprovement === false) { return }
        //If a POW v POW check target POW greater than current POW
        actor = await BRPactorDetails._getParticipant(msg.chatCard[0].particId, msg.chatCard[0].particType)
        //Only characters get XP checks (NPCs have no development phase)
        if (!actor || actor.type !== 'character') { return }
        if (msg.chatCard[0].resistance <= actor.system.characteristics.pow.value) { return }
        if (String(autoXP) === '1' && msg.chatCard[0].resultLevel < 2) { return }
        if (String(autoXP) === '2' && msg.chatCard[0].resultLevel > 1) { return }
        await actor.update({ 'system.characteristics.pow.improve': true })
        break
      case "NO":
      case "GR":
      case "OP":
      case "CB":
      case "CO":
        //Allow checks for Normal,Combined and Oppossed cards, unless it's a Characteristic or Allegiance Check or a Damage Roll or an Impact Roll
        if (['CH', 'SN', 'AL', 'DM', 'IM'].includes(msg.rollType)) { return }
        for (let i of msg.chatCard) {
          //CoC has no difficulty multiplication; only octopus skips easy/raised
          //rolls. A CoC roll that missed its required band never ticks.
          if (Rules.for('coc').check.xpSkipsRaisedDifficulty === true && (i.diff === 'easy' || i.diffVal > 1)) { continue }
          if (i.taskSuccess === false) { continue }
          if (String(autoXP) === '1' && i.resultLevel < 2) { continue }
          if (String(autoXP) === '2' && i.resultLevel > 1) { continue }
          actor = await BRPactorDetails._getParticipant(i.particId, i.particType)
          //Only characters get XP checks (NPCs have no development phase), and
          //NPC weapon/combat entries carry no skillId - nothing to tick there
          if (!actor || actor.type !== 'character') { continue }
          item = await actor.items.get(i.skillId)
          if (!item) { continue }
          //Canonical no-growth marker (`properties.noxpgain`), legacy `noXP`
          //read as a fallback. The Mythos skill can never be improved.
          const noXP = skillNoXP(item.system)
          if (Rules.for('coc').check.xpSkipsNoXP === true && noXP) { continue }
          //CoC: the decision core owns the tick condition - a success, no Luck
          //spent on it, no noXP marker, and only skill rolls.
          if (growth?.canTick) {
            const decision = growth.canTick({
              rollType: msg.rollType,
              resultLevel: Number(i.resultLevel),
              band: i.band ?? null,
              luckSpent: Number(i.luckSpent ?? 0),
              noXP,
              actorType: actor.type,
            })
            if (decision?.allowed !== true) { continue }
          }
          if (item.type === 'skill') {
            //Canonical growth surface: only `flags.developement` is written,
            //so an un-migrated `system.improve` can never disagree with it.
            await item.update(skillTickUpdate(true))
          }
        }
        break
    }
    return
  }


  //Function when Chat Message buttons activated to call socket
  static async triggerChatButton(event) {
    const targetElement = event.currentTarget
    const presetType = targetElement.dataset?.preset
    const dataset = targetElement.dataset
    const targetChat = $(targetElement).closest('.message')
    let targetChatId = targetChat[0].dataset.messageId
    let origin = game.user.id
    let originGM = game.user.isGM

    // A roll-request card is executed on the clicking client so the frontend's
    // permission rule (`game.user.isGM || actor.isOwner`) is evaluated against
    // the user who actually clicked, not the active GM it would be relayed to.
    if (presetType === 'coc-request-roll') {
      await BRPCheck.rollRequest(targetChatId, { isGM: game.user?.isGM === true })
      return
    }

    //Single writer: Foundry's activeGM is deterministic among active GMs
    //(highest role, then lowest user id, core users.mjs). Every client routes
    //chat-button work to it; that client's BRPLuck._spendChain serializes the
    //read-modify-write, so two GMs cannot spend against the same stale budget.
    const writer = game.users.activeGM
    if (!writer) {
      ui.notifications.warn(game.i18n.localize('BRP.noAvailableGM'))
      return
    }
    if (game.user.id === writer.id) {
      await BRPCheck.handleChatButton({ presetType, targetChatId, origin, originGM, event, dataset })
    } else {
      game.socket.emit('system.brp', {
        type: 'chatUpdate',
        to: writer.id,
        //DOM event is not serializable; the handler does not read it
        value: { presetType, targetChatId, origin, originGM, dataset: { ...dataset } }
      })
    }
  }


  //Handle changes to Cards based on the presetType value - will be carried out by a GM
  static async handleChatButton(data) {
    //Defence in depth: only the designated GM acts, even if a client calls this
    //directly instead of going through triggerChatButton.
    const writer = game.users.activeGM
    if (!writer || game.user.id !== writer.id) { return }
    const presetType = data.presetType
    let targetMsg = await game.messages.get(data.targetChatId)

    switch (presetType) {
      case "coc-request-roll": {
        const message = targetMsg ?? await game.messages.get(data.targetChatId)
        const actor = BRPCheck._actorById(message?.flags?.brp?.coc?.request?.actorId)
        const gm = data.originGM === true
        if (!(gm || actor?.isOwner === true)) {
          ui.notifications?.warn?.(gestureText("BRP.coc.request.noPermission", "没有权限执行此检定请求。"))
          return
        }
        return await BRPCheck.rollRequest(data.targetChatId, { actor, isGM: true })
      }
      case "close-card":
        await GRCard.GRClose(data)
        break
      case "remove-gr-roll":
        await GRCard.GRRemove(data)
        break
      case "resolve-gr-card":
        await GRCard.GRResolve(data)
        break
      case "resolve-op-card":
        await OPCard.OPResolve(data)
        break
      case "resolve-cb-card":
        await CBCard.CBResolve(data)
        break
      case "resolve-co-card":
        await COCard.COResolve(data)
        break
      case "madness-reroll-manifestation":
        await BRPMadness.rerollManifestation(data)
        break
      case "madness-reroll-duration":
        await BRPMadness.rerollDuration(data)
        break
      case "madness-set-duration":
        await BRPMadness.setDuration(data)
        break
      case "madness-end":
        await BRPMadness.endMadness(data)
        break
      case "luck-spend-1":
      case "luck-spend-5":
      case "luck-spend-10":
        await BRPLuck.spendFromCard({ ...data, amount: Number(presetType.split('-').pop()) })
        break
      case "luck-spend-custom":
        await BRPLuck.spendCustom(data)
        break
      case "madness-add-trait":
        await BRPMadness.addTrait(data)
        break
      default:
        return
    }
    const pushhtml = await BRPCheck.startChat(targetMsg.flags.brp)
    await targetMsg.update({ content: pushhtml })

    return
  }


  static _messageFlag(message, key) {
    try {
      if (typeof message?.getFlag === "function") {
        const value = message.getFlag('brp', key)
        if (value !== undefined) return value
      }
    } catch { /* fall through */ }
    return message?.flags?.brp?.[key]
  }

  static _isStaleCard(message) {
    // Timestamps that are missing/invalid compare false (NaN > limit), so a
    // timestamp-less card counts as fresh — same as `new Date(undefined)`.
    const ageSec = (Date.now() - new Date(message?.timestamp).getTime()) / 1000
    return Number.isFinite(ageSec) && ageSec > 60 * 60 * 24
  }

  // Single scan behind both checkNewMsg and checkFromGesture: first open card
  // of the type in collection order (never "most recent"), GR only by initiator.
  static _scanOpenCards(config) {
    const result = { firstMessage: null, firstId: null, firstStale: false, freshCount: 0 }
    const cardType = config?.cardType
    if (!cardType) return result
    const collection = ui?.chat?.collection
    if (!collection || typeof collection.filter !== 'function') return result
    const initiator = config?.chatCard?.[0]?.particId ?? null
    const messages = collection.filter(message => {
      if (
        cardType === BRPCheck._messageFlag(message, 'cardType') &&
        BRPCheck._messageFlag(message, 'state') !== 'closed'
      ) {
        if (cardType === 'GR') {
          return BRPCheck._messageFlag(message, 'initiator') === initiator
        }
        return true
      }
      return false
    })
    if (!messages.length) return result
    result.firstMessage = messages[0]
    result.firstId = messages[0].id ?? messages[0]._id ?? null
    result.firstStale = BRPCheck._isStaleCard(messages[0])
    for (const message of messages) {
      if (!BRPCheck._isStaleCard(message)) result.freshCount += 1
    }
    return result
  }

  //Check to see if there is an open card that matches the cardTyoe that's not more than a day old
  static async checkNewMsg(config) {
    //Each CoC attack is its own card: joining an older open attack would merge
    //two unrelated fights into one comparison. Generic opposed (OP) cards keep
    //the native "one open card, add the opponent" flow.
    if (BRPCheck.isCoC() && config.cardType === 'CB') { return false }
    const scan = BRPCheck._scanOpenCards(config)
    if (!scan.firstMessage) { return false }
    // Old messages can't be used if message is more than a day old mark it as resolved
    if (scan.firstStale) {
      await scan.firstMessage.setFlag('brp', 'state', 'closed')
      return false
    }
    return scan.firstId
  }

  static _actorById(actorId) {
    if (!actorId) return null
    const actors = globalThis.game?.actors
    if (!actors) return null
    const tokens = actors.tokens
    if (tokens) {
      if (typeof tokens.get === 'function') {
        try { const tokenActor = tokens.get(actorId); if (tokenActor) return tokenActor } catch { /* fall through */ }
      }
      if (Object.prototype.hasOwnProperty.call(tokens, actorId)) return tokens[actorId]
    }
    if (typeof actors.get === 'function') {
      try { const actor = actors.get(actorId); if (actor) return actor } catch { /* fall through */ }
    }
    if (Array.isArray(actors)) return actors.find(actor => (actor?.id ?? actor?._id) === actorId) ?? null
    if (Array.isArray(actors.contents)) return actors.contents.find(actor => (actor?.id ?? actor?._id) === actorId) ?? null
    if (typeof actors === 'object') return actors[actorId] ?? null
    return null
  }

  static async _requestMessage(messageId) {
    if (!messageId) return null
    if (typeof messageId === 'object') return messageId
    const messages = globalThis.game?.messages
    if (!messages) return null
    if (typeof messages.get === 'function') {
      try { return await messages.get(messageId) ?? null } catch { return null }
    }
    if (Array.isArray(messages)) return messages.find(message => (message?.id ?? message?._id) === messageId) ?? null
    if (Array.isArray(messages.contents)) {
      return messages.contents.find(message => (message?.id ?? message?._id) === messageId) ?? null
    }
    if (typeof messages === 'object') return messages[messageId] ?? null
    return null
  }

  // Single decision machine for every CoC gesture surface: the caller only
  // forwards modifiers. Left click asks, Shift+left quick-rolls, right click
  // opposes, Alt+right combines, GM Ctrl/Meta+left creates a roll request; SAN
  // always stays a normal card and its Alt/Shift branches adjust the loss pair.
  static async checkFromGesture(base, { modifiers = {}, isGM, dialogApi = null, actor = null } = {}) {
    const gm = isGM === true || (isGM === undefined && globalThis.game?.user?.isGM === true)
    const src = isPlainObject(base) ? base : {}
    let resolvedActor = actor ?? (isPlainObject(src.actor) ? src.actor : null)
    if (!resolvedActor) resolvedActor = BRPCheck._actorById(src.actorId ?? src.particId)
    const update = await BRPCheck._prepareCheckGesture(src, { modifiers, isGM: gm, dialogApi, actor: resolvedActor })
    if (!update) return null
    if (update.kind === 'request') {
      const message = await BRPCheck.createRequestCard(update.record, { actor: resolvedActor })
      return { kind: 'request', record: update.record, message }
    }
    const check = gestureCheckApi()
    if (typeof check?._trigger !== 'function') {
      gestureWarn("BRPCheck._trigger 缺席，检定未执行")
      return null
    }
    const result = await check._trigger({
      ...update.params,
      shiftKey: true,
      actor: resolvedActor,
      token: resolvedActor?.token ?? null,
    })
    if (update.autoResolve === true) {
      await BRPCheck._autoResolveOpposed(check, update.params.joinMessageId)
    }
    return {
      kind: 'roll',
      cardType: update.cardType,
      params: update.params,
      autoResolve: update.autoResolve === true,
      result,
      messageId: result,
    }
  }

  // Thin sheet-facing entry: normalise a DOM click/contextmenu event's
  // modifiers and hand the same payload to the single gesture machine.
  static wireGestureDialog(target) {
    wireGestureDialog(target)
  }

  static async checkFromSheetAction(base, event, { actor = null, isGM, dialogApi = null } = {}) {
    const modifiers = normalizeModifiers(event ?? {})
    if (event?.type === 'contextmenu') modifiers.button = 2
    return await BRPCheck.checkFromGesture(base, { modifiers, isGM, dialogApi, actor })
  }

  static async _prepareCheckGesture(base, { modifiers = {}, isGM = false, dialogApi = null, actor = null } = {}) {
    const src = isPlainObject(base) ? base : {}
    const mods = normalizeModifiers(modifiers)
    const rightClick = mods.button === 2
    const ctrl = mods.ctrlKey || mods.metaKey
    const shift = mods.shiftKey
    const alt = mods.altKey
    const isSan = src.rollType === 'SN'
    const requestMode = !rightClick && isGM === true && ctrl

    const actorName = src.actorName ?? actor?.name ?? ''
    const label = resolveGestureLabel(src, actor)
    const pair = resolveGestureSanPair(src, actor)
    const defaults = {
      requiredBand: 'regular',
      bonusDice: 0,
      penaltyDice: 0,
      flatMod: clampInt(src.flatMod, -99, 99, 0),
      sanLossPreset: inferSanPreset(pair, src.sanLossPreset),
      sanLossSuccess: pair.sanLossSuccess,
      sanLossFail: pair.sanLossFail,
    }

    const defaultChoice = () => ({
      requiredBand: defaults.requiredBand,
      bonusDice: defaults.bonusDice,
      penaltyDice: defaults.penaltyDice,
      flatMod: defaults.flatMod,
      sanLossSuccess: defaults.sanLossSuccess,
      sanLossFail: defaults.sanLossFail,
    })

    const runDialog = async ({ showDifficulty, showSanLoss, lossOnly = false }) => {
      const model = {
        actorName,
        label,
        targetScore: resolveGestureTargetScore(src, actor),
        rollType: src.rollType,
        showDifficulty: lossOnly ? false : showDifficulty,
        showSanLoss: lossOnly ? true : showSanLoss,
        lossOnly: lossOnly === true,
        defaults: {
          requiredBand: defaults.requiredBand,
          bonusDice: defaults.bonusDice,
          penaltyDice: defaults.penaltyDice,
          flatMod: defaults.flatMod,
          sanLossPreset: defaults.sanLossPreset,
          sanLossSuccess: defaults.sanLossSuccess,
          sanLossFail: defaults.sanLossFail,
        },
      }
      return await openGestureDialog(model, { dialogApi })
    }

    const makeRequest = (choice, askDialogOnClick) => {
      const record = buildGestureRequestRecord(src, choice, askDialogOnClick)
      record.label = label
      if (!record.actorName && actor?.name) record.actorName = actor.name
      if (!record.actorId && (actor?.id ?? actor?._id)) record.actorId = actor.id ?? actor._id
      return { kind: 'request', record }
    }

    const makeRoll = async (cardType, choice) => {
      let scan = null
      let joinMessageId = null
      if (cardType === 'OP' || cardType === 'GR') {
        const joinConfig = {
          cardType,
          chatCard: [{ particId: src.actorId ?? src.particId ?? null }],
        }
        const openId = await BRPCheck.checkNewMsg(joinConfig)
        joinMessageId = openId || null
        scan = BRPCheck._scanOpenCards(joinConfig)
      }
      const params = buildGestureRollParams(src, { cardType, choice, isSan, joinMessageId })
      if (src.label === undefined) params.label = label
      // Second participant joining an opposed card auto-resolves, but only when
      // exactly one open OP card existed at gesture time (two or more make the
      // join target itself ambiguous). GR never auto-resolves: one roll against
      // up to five skills is the keeper's call.
      const autoResolve = cardType === 'OP' && !!joinMessageId && scan?.freshCount === 1
      return { kind: 'roll', cardType, params, autoResolve }
    }

    if (requestMode) {
      if (isSan) {
        if (shift && alt) {
          const picked = await runDialog({ showDifficulty: false, showSanLoss: true, lossOnly: true })
          if (!picked) return null
          return makeRequest({
            ...defaultChoice(),
            sanLossSuccess: picked.sanLossSuccess,
            sanLossFail: picked.sanLossFail,
          }, false)
        }
        if (alt) {
          const picked = await runDialog({ showDifficulty: true, showSanLoss: true })
          if (!picked) return null
          return makeRequest(picked, false)
        }
        if (shift) {
          return makeRequest(defaultChoice(), true)
        }
        const picked = await runDialog({ showDifficulty: true, showSanLoss: false })
        if (!picked) return null
        return makeRequest(picked, false)
      }
      if (shift) {
        return makeRequest(defaultChoice(), true)
      }
      const picked = await runDialog({ showDifficulty: true, showSanLoss: false })
      if (!picked) return null
      return makeRequest(picked, false)
    }

    let cardType
    if (isSan) cardType = 'NO'
    else if (rightClick) cardType = alt ? 'GR' : 'OP'
    else cardType = src.cardType ?? 'NO'

    if (isSan) {
      if (shift && alt) {
        const picked = await runDialog({ showDifficulty: false, showSanLoss: true, lossOnly: true })
        if (!picked) return null
        return makeRoll('NO', {
          ...defaultChoice(),
          sanLossSuccess: picked.sanLossSuccess,
          sanLossFail: picked.sanLossFail,
        })
      }
      if (alt && !shift) {
        const picked = await runDialog({ showDifficulty: true, showSanLoss: true })
        if (!picked) return null
        return makeRoll('NO', picked)
      }
      if (shift) {
        return makeRoll('NO', defaultChoice())
      }
      const picked = await runDialog({ showDifficulty: true, showSanLoss: false })
      if (!picked) return null
      return makeRoll('NO', picked)
    }

    if (shift) {
      return makeRoll(cardType, defaultChoice())
    }
    const picked = await runDialog({ showDifficulty: true, showSanLoss: false })
    if (!picked) return null
    return makeRoll(cardType, picked)
  }

  // Second participant joined: poll briefly for the joined entry (a player's
  // join is written by the active GM and syncs back), then call the system
  // cocResolve. Give up silently if it never arrives, leaving manual resolution.
  static async _autoResolveOpposed(check, messageId) {
    if (typeof check?.cocResolve !== 'function' || !messageId) return null
    const entryCount = () => {
      try {
        const flags = globalThis.game?.messages?.get?.(messageId)?.flags?.brp
        if (!flags || flags.cardType !== 'OP' || flags.state === 'closed') return -1
        return Array.isArray(flags.chatCard) ? flags.chatCard.length : 0
      } catch { return -1 }
    }
    let count = entryCount()
    for (let attempt = 0; attempt < 12 && count >= 0 && count < 2; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      count = entryCount()
    }
    if (count !== 2) return null
    try {
      return await check.cocResolve({ messageId, applyDamage: false })
    } catch (e) {
      gestureWarn("对抗检定自动结算失败：", e?.message ?? e)
      return null
    }
  }

  static async createRequestCard(record, { actor = null } = {}) {
    const rec = isPlainObject(record) ? record : {}
    const alias = actor?.name ?? rec.actorName ?? globalThis.game?.user?.name ?? ""
    const chat = globalThis.ChatMessage
    if (typeof chat?.create !== "function") {
      gestureWarn("ChatMessage.create 缺席，检定请求卡未创建")
      return null
    }
    let content = ""
    const render = globalThis.foundry?.applications?.handlebars?.renderTemplate
    if (typeof render === "function") {
      try {
        const rendered = await render(REQUEST_CARD_TEMPLATE, { ...rec, record: rec })
        if (typeof rendered === "string") content = rendered
      } catch (e) {
        gestureWarn("检定请求卡渲染失败：", e?.message ?? e)
      }
    }
    return await chat.create({
      content,
      speaker: { alias },
      flags: { brp: { coc: { request: rec } } },
    })
  }

  static async rollRequest(messageId, { actor = null, isGM, dialogApi = null } = {}) {
    const message = await BRPCheck._requestMessage(messageId)
    const rec = readRequestRecord(message)
    if (!rec) return null
    let resolvedActor = actor ?? (isPlainObject(rec.actor) ? rec.actor : null)
    if (!resolvedActor) resolvedActor = BRPCheck._actorById(rec.actorId)
    const gm = isGM === true || (isGM === undefined && globalThis.game?.user?.isGM === true)
    if (!(gm || resolvedActor?.isOwner === true)) {
      try { globalThis.ui?.notifications?.warn?.(gestureText("BRP.coc.request.noPermission", "没有权限执行此检定请求。")) } catch { /* 通知面缺席 */ }
      gestureWarn("无权限执行检定请求")
      return null
    }
    const isSan = rec.rollType === 'SN'
    const pair = resolveGestureSanPair(rec, resolvedActor)
    const recordDefaults = {
      requiredBand: normalizeRequiredBand(rec.requiredBand, "regular"),
      bonusDice: clampInt(rec.bonusDice, 0, 2, 0),
      penaltyDice: clampInt(rec.penaltyDice, 0, 2, 0),
      flatMod: clampInt(rec.flatMod, -99, 99, 0),
      sanLossSuccess: pair.sanLossSuccess,
      sanLossFail: pair.sanLossFail,
    }
    let choice = recordDefaults
    if (rec.askDialogOnClick === true) {
      const model = {
        actorName: rec.actorName ?? resolvedActor?.name ?? "",
        label: rec.label ?? defaultLabel(rec.rollType, rec.characteristic),
        targetScore: rec.targetScore,
        rollType: rec.rollType,
        showDifficulty: true,
        showSanLoss: isSan,
        lossOnly: false,
        defaults: {
          requiredBand: recordDefaults.requiredBand,
          bonusDice: recordDefaults.bonusDice,
          penaltyDice: recordDefaults.penaltyDice,
          flatMod: recordDefaults.flatMod,
          sanLossPreset: inferSanPreset(pair, rec.sanLossPreset),
          sanLossSuccess: pair.sanLossSuccess,
          sanLossFail: pair.sanLossFail,
        },
      }
      const picked = await openGestureDialog(model, { dialogApi })
      if (!picked) return null
      choice = { ...recordDefaults, ...picked }
    }
    const params = buildTriggerParamsFromRecord(rec, choice, isSan)
    const check = gestureCheckApi()
    if (typeof check?._trigger !== "function") {
      gestureWarn("BRPCheck._trigger 缺席，检定请求未执行")
      return null
    }
    return await check._trigger({ ...params, shiftKey: true, actor: resolvedActor, token: resolvedActor?.token ?? null })
  }

  // -------------------------------------------------------------------------
  // CoC M3 combat chain (native, callable without any chat DOM):
  //   cocAttack -> cocDefend -> cocResolve -> BRPDamage.applyCoCDamage
  // Every entry point accepts plain ids so a frontend adapter or a macro can
  // drive the same chain the sheet uses. Dice are always real Rolls; when a
  // rule asks for a new roll (tie, dive for cover) the result says `reroll`
  // instead of choosing a winner from dice that are already on the table.
  // -------------------------------------------------------------------------

  static async _cocActor({ actor, actorId, actorType } = {}) {
    if (actor) { return actor }
    if (!actorId) { return null }
    return BRPactorDetails._getParticipant(actorId, actorType ?? 'actor')
  }

  static _cocActorRef(actor) {
    return { actorId: actor.id, actorType: actor.token ? 'token' : 'actor' }
  }

  // Printed damage bonus for a CoC actor. The native schema stores it in
  // `attribs.db` (auto-derived from STR+SIZ or keeper-entered); BRP-era actors
  // kept `system.dmgBonus`. Reading only the legacy slot silently dropped the
  // bonus (unarmed stayed 1D3 with STR+SIZ 130); the rules module owns the
  // precedence and the half-DB rule.
  static cocDamageBonus(actor) {
    let derived = null
    try {
      derived = Rules.for('coc').deriveSecondary({ actorData: actor, systemData: actor?.system })?.dmgBonus ?? null
    } catch {
      derived = null
    }
    return Rules.for('coc').combat.resolveDamageBonus({
      db: actor?.system?.attribs?.db ?? null,
      derived,
      legacy: actor?.system?.dmgBonus ?? null,
    })
  }

  // Cross-owner writes go through Foundry's deterministic active GM; an owner
  // writing their own actor stays local.
  static async _cocWrite(fn, value = {}) {
    const target = await BRPCheck._cocActor(value)
    if (!target) { return { error: 'actor-missing' } }
    if (BRPDamage.cocWriteAllowed(target)) {
      const { actor, actorId, actorType, ...rest } = value
      return BRPDamage[fn](target, rest)
    }
    const writer = game.users?.activeGM
    if (!writer) { return { error: 'no-active-gm' } }
    const { actor: _actor, ...payload } = value
    game.socket.emit('system.brp', { type: 'cocWrite', to: writer.id, value: { fn, origin: game.user?.id, ...payload } })
    return { queued: true, by: writer.id }
  }

  // The active GM is the only writer for a card resolution (it touches both
  // combatants). Other clients hand the request over and return `queued`.
  static async _cocGmOnly(type, value) {
    const writer = game.users?.activeGM
    if (!writer) { return { error: 'no-active-gm' } }
    if (game.user?.id === writer.id) { return null }
    game.socket.emit('system.brp', { type, to: writer.id, value })
    return { queued: true, by: writer.id }
  }

  // Attacker side. Params:
  //   actor/actorId, itemId (weapon), skillId (optional; brpid is authoritative)
  //   targetId/targetType (defaults to the selected token)
  //   bonusDice/penaltyDice, requiredBand, flatMod
  //   shots, distanceFeet (only when the caller knows them)
  //   maneuver {defenderBuild}, outnumbered {defenderActedThisRound}
  static async cocAttack(options = {}) {
    if (!BRPCheck.isCoC()) { return { error: 'ruleset-not-coc' } }
    const actor = await BRPCheck._cocActor(options)
    if (!actor) { return { error: 'actor-missing' } }
    if (!game.user?.isGM && actor.isOwner !== true) { return { error: 'not-authorised' } }
    const weapon = actor.items.get(options.itemId)
    if (!weapon) { return { error: 'weapon-missing' } }
    // Resolve the attack score up front so an unverified weapon fails here
    // instead of silently rolling at 0. The CoC7 native skill.main channel is
    // the only source of the attack score.
    const attack = BRPCheck.weaponAttackScore(actor, weapon)
    if (attack.error) {
      return {
        error: 'weapon-skill-missing',
        brpid: attack.skill?.flags?.brp?.brpidFlag?.id ?? null,
        reference: attack.reference ?? weaponSkillReferences(weapon)[0] ?? null,
      }
    }
    const combat = Rules.for('coc').combat
    const profile = combat.weaponProfile(weapon)
    let bonus = Math.max(0, Number(options.bonusDice ?? 0))
    let penalty = Math.max(0, Number(options.penaltyDice ?? 0))

    if (profile.ranged) {
      penalty += combat.shotsPenalty({ shots: options.shots ?? 0 })
      if (options.distanceFeet !== undefined && options.distanceFeet !== null) {
        bonus += combat.pointBlankBonus({ distanceFeet: options.distanceFeet, dex: actor.system?.stats?.dex?.total ?? 0 })
      }
    }
    let maneuver = null
    if (options.maneuver && options.maneuver.defenderBuild !== undefined) {
      if (profile.ranged) { return { error: 'maneuver-needs-melee' } }
      maneuver = combat.maneuverPenalty({ attackerBuild: actor.system?.build ?? 0, defenderBuild: options.maneuver.defenderBuild })
      if (!maneuver.effective) { return { error: 'maneuver-ineffective', maneuver } }
      penalty += maneuver.penalty
    }
    if (options.outnumbered?.defenderActedThisRound) {
      bonus += combat.outnumberedBonus({ defenderActedThisRound: true, ranged: profile.ranged })
    }

    const target = options.targetId
      ? {
        targetId: options.targetId,
        targetType: options.targetType ?? (game.actors.get(options.targetId) ? 'actor' : 'token'),
        targetName: options.targetName,
      }
      : {}
    const messageId = await BRPCheck._trigger({
      rollType: 'CM',
      cardType: 'CB',
      itemId: options.itemId,
      skillId: attack.skill?._id ?? options.skillId ?? false,
      shiftKey: true,
      actor,
      token: actor.token ?? null,
      bonusDice: bonus,
      penaltyDice: penalty,
      requiredBand: options.requiredBand ?? null,
      flatMod: options.flatMod ?? 0,
      ...target,
      opposed: {
        role: 'attacker',
        kind: profile.kind,
        ranged: profile.ranged,
        maneuver: !!maneuver,
        maneuverData: maneuver,
        defense: null,
      },
    })
    return { messageId, profile, bonusDice: bonus, penaltyDice: penalty, maneuver }
  }

  // Mobile declaration attack: the player only says "I attack with this
  // weapon". Target, required band, shots and defence are the keeper's call,
  // so this entry takes no target and never resolves an opposed test. It rolls
  // the strike (real percentile pool with bonus/penalty dice) and the damage
  // the system would deal (weapon profile + DB, extreme on an extreme band) as
  // two real Rolls on one closed, read-only card. No actor is written.
  // Params: actor/actorId, itemId (weapon), bonusDice, penaltyDice.
  static async cocDeclareAttack(options = {}) {
    if (!BRPCheck.isCoC()) { return { error: 'ruleset-not-coc' } }
    const actor = await BRPCheck._cocActor(options)
    if (!actor) { return { error: 'actor-missing' } }
    if (!game.user?.isGM && actor.isOwner !== true) { return { error: 'not-authorised' } }
    const weapon = actor.items.get(options.itemId)
    if (!weapon) { return { error: 'weapon-missing' } }
    // Same resolution as CM: the live skill total wins; no skill is an error,
    // never a silent 0.
    const attack = BRPCheck.weaponAttackScore(actor, weapon)
    if (attack.error) {
      return {
        error: 'weapon-skill-missing',
        brpid: attack.skill?.flags?.brp?.brpidFlag?.id ?? null,
        reference: attack.reference ?? weaponSkillReferences(weapon)[0] ?? null,
      }
    }
    const skill = attack.skill
    const combat = Rules.for('coc').combat
    const profile = combat.weaponProfile(weapon)
    const bonus = Math.max(0, Math.floor(Number(options.bonusDice ?? 0)))
    const penalty = Math.max(0, Math.floor(Number(options.penaltyDice ?? 0)))
    const rawScore = attack.score
    const config = {
      rollType: 'CM',
      cardType: 'CD',
      rollFormula: '1D100',
      bonusDice: bonus,
      penaltyDice: penalty,
      flatMod: 0,
      requiredBand: null,
      targetScore: rawScore,
      rawScore,
      malfunction: Number(weapon.system?.mal ?? 0),
      label: skill?.name ?? weapon.name ?? '',
      skillId: skill?._id ?? null,
      itemId: weapon._id,
      diff: 'average',
      diffVal: 1,
      useDiffValue: false,
    }
    // Same real percentile pipeline as _trigger: bonus/penalty dice become one
    // real Nd10 pool and the percentile value is read from its faces.
    await BRPCheck.makeRoll(config)

    const tier = combat.damageTier
      ? combat.damageTier({ rank: Number(config.bandRank ?? 0), role: 'attacker' })
      : null
    const db = BRPCheck.cocDamageBonus(actor)
    const dbFormula = combat.damageBonusFor({
      dbFull: db.full,
      dbHalf: db.half,
      mode: profile?.dbMode ?? 'none',
    })
    const weaponFormula = profile.formula ?? weapon.system?.dmg1 ?? '1D3'
    let formula
    let damageRoll
    let damageTotal
    const damageFaces = []
    try {
      formula = combat.damageFormula({
        weaponFormula,
        dbFormula,
        impaling: profile.impaling === true,
        tier: tier ?? 'regular',
      })
      damageRoll = new Roll(formula)
      await damageRoll.evaluate()
      damageTotal = Math.max(0, Math.floor(Number(damageRoll.total) || 0))
      for (const die of damageRoll.dice ?? []) {
        for (const value of die.values ?? []) { damageFaces.push(Number(value)) }
      }
    } catch (thrown) {
      return { error: 'invalid-damage-formula', detail: String(thrown?.message ?? thrown) }
    }

    const particImg = await BRPactorDetails.getParticImg(actor.id, 'actor')
    const entry = {
      rollType: 'CM',
      particName: actor.name,
      particId: actor.id,
      particType: 'actor',
      particImg,
      // No target identity at all: the keeper decides what this strike hits.
      characteristic: false,
      label: config.label,
      skillId: config.skillId,
      itemId: weapon._id,
      addStat: 'none',
      targetScore: rawScore,
      rawScore,
      resistance: 0,
      diff: 'average',
      diffVal: 1,
      useDiffValue: false,
      diffLabel: game.i18n.localize('BRP.average'),
      rollFormula: config.rollFormula,
      flatMod: 0,
      diceMod: 0,
      malfunction: config.malfunction,
      rollResult: config.rollResult,
      rollVal: config.rollVal,
      diceRolled: config.diceRolled,
      resultLevel: config.resultLevel,
      resultLabel: BRPCheck.resultLabel(config),
      band: config.band,
      bandRank: config.bandRank,
      bandLabel: config.bandLabel,
      diceDetail: config.diceDetail,
      requiredBand: null,
      requiredBandLabel: null,
      minimumRank: 0,
      taskSuccess: null,
      opposed: null,
      tier: tier ?? 'regular',
      damage: {
        formula,
        total: damageTotal,
        faces: damageFaces,
        tier: tier ?? 'regular',
        applied: false,
      },
      cocTreatment: null,
      weaponProfile: profile,
      weaponId: weapon._id,
      specLabel: '',
      opp: 'false',
      description: '',
      healing: 0,
      healingLabel: '',
      luck: null,
      luckSpent: 0,
      declare: true,
    }
    const chatTemplate = 'systems/brp/templates/chat/roll-declare.html'
    const chatMsgData = {
      rollType: 'CM',
      cardType: 'CD',
      chatTemplate,
      state: 'closed',
      chatCard: [entry],
      declare: true,
    }
    const html = await BRPCheck.startChat(chatMsgData)
    const message = await ChatMessage.create({
      author: game.user.id,
      type: CONST.CHAT_MESSAGE_STYLES.OTHER,
      content: html,
      rolls: [config.roll, damageRoll],
      speaker: { actor: actor.id, alias: actor.name },
      flags: {
        brp: {
          initiator: actor.id,
          initiatorType: 'actor',
          chatTemplate,
          state: 'closed',
          cardType: 'CD',
          rollType: 'CM',
          wait: false,
          successLevel: -1,
          chatCard: [entry],
          opp: 'false',
          madness: null,
          declare: true,
          coc: {
            declare: {
              targetScore: rawScore,
              rollVal: config.rollVal,
              band: config.band,
              bandRank: config.bandRank,
              bonusDice: bonus,
              penaltyDice: penalty,
              damageFormula: formula,
              damageTotal,
              damageTier: tier ?? 'regular',
            },
          },
        },
      },
    })
    return {
      messageId: message._id ?? message.id,
      profile,
      bonusDice: bonus,
      penaltyDice: penalty,
      hitBand: config.band,
      hitBandRank: config.bandRank,
      hitBandLabel: config.bandLabel,
      hitRoll: config.rollVal,
      hitTarget: rawScore,
      damageFormula: formula,
      damageTotal,
      damageTier: tier ?? 'regular',
      declare: true,
    }
  }

  // Defender side: declares dodge / fightback / dive-for-cover and rolls into
  // the attacker's card. Params:
  //   messageId, actor/actorId, choice, itemId (fightback weapon), skillId (dodge)
  static async cocDefend(options = {}) {
    if (!BRPCheck.isCoC()) { return { error: 'ruleset-not-coc' } }
    const messageId = options.messageId
    if (!messageId) { return { error: 'message-missing' } }
    const message = await game.messages.get(messageId)
    if (!message) { return { error: 'message-missing' } }
    if (message.flags?.brp?.state === 'closed') { return { error: 'card-closed' } }
    const entries = message.flags?.brp?.chatCard ?? []
    if (entries.length >= 2) { return { error: 'card-full' } }
    const attacker = entries.find((entry) => entry.opposed?.role === 'attacker') ?? entries[0]
    if (!attacker) { return { error: 'attacker-entry-missing' } }

    const actor = await BRPCheck._cocActor(options)
    if (!actor) { return { error: 'actor-missing' } }
    if (!game.user?.isGM && actor.isOwner !== true) { return { error: 'not-authorised' } }
    if (!game.users?.activeGM) { return { error: 'no-active-gm' } }
    const kind = attacker.opposed?.kind ?? attacker.weaponProfile?.kind ?? 'melee'
    // A card names its target; a non-GM can only add the declared defender.
    const targetId = attacker.targetId ?? attacker.opposed?.targetId
    const defenderIds = [actor.id, actor.token?.id, actor.token?.document?.id].filter(Boolean)
    if (targetId && !defenderIds.includes(targetId) && !game.user?.isGM) {
      return { error: 'not-the-target' }
    }
    const choice = options.choice ?? 'dodge'
    const combat = Rules.for('coc').combat
    const dodgeItem = [...actor.items].find((item) => item.type === 'skill'
      && (item.flags?.brp?.brpidFlag?.id === 'i.skill.coc.dodge' || item.flags?.brp?.coc?.key === 'dodge'))
    const allowed = combat.defenseOptions({ kind, defenderHasDodge: !!dodgeItem })
    if (!allowed.includes(choice)) { return { error: 'defense-not-allowed', allowed } }

    let rollType = 'SK'
    let itemId = options.itemId ?? false
    let skillId = options.skillId ?? dodgeItem?._id ?? false
    let profile = null
    if (choice === 'fightback') {
      const weapon = actor.items.get(itemId)
      if (!weapon) { return { error: 'fightback-weapon-missing' } }
      profile = combat.weaponProfile(weapon)
      if (profile.ranged) { return { error: 'fightback-needs-melee-weapon', kind: profile.kind } }
      const attack = BRPCheck.weaponAttackScore(actor, weapon)
      if (attack.error) {
        return {
          error: 'weapon-skill-missing',
          brpid: attack.skill?.flags?.brp?.brpidFlag?.id ?? null,
          reference: attack.reference ?? weaponSkillReferences(weapon)[0] ?? null,
        }
      }
      skillId = attack.skill?._id ?? skillId
      rollType = 'CM'
    } else if (choice === 'dodge' || choice === 'cover') {
      if (!dodgeItem) { return { error: 'dodge-skill-missing' } }
      if (!skillId) { skillId = dodgeItem._id }
    }

    const joined = await BRPCheck._trigger({
      rollType,
      cardType: 'CB',
      itemId: rollType === 'CM' ? itemId : false,
      skillId,
      shiftKey: true,
      actor,
      token: actor.token ?? null,
      bonusDice: Math.max(0, Number(options.bonusDice ?? 0)),
      penaltyDice: Math.max(0, Number(options.penaltyDice ?? 0)),
      requiredBand: options.requiredBand ?? null,
      joinMessageId: messageId,
      opposed: {
        role: 'defender',
        choice,
        kind: profile?.kind ?? kind,
        weaponProfile: profile,
        weaponId: rollType === 'CM' ? itemId : null,
        maneuver: false,
      },
    })
    return { messageId: joined ?? messageId, choice }
  }

  // Resolve one CoC card (attacker + defender entries) on the active GM.
  // Returns the comparison, the real damage roll and the wound state.
  static async cocResolve(options = {}) {
    if (!BRPCheck.isCoC()) { return { error: 'ruleset-not-coc' } }
    const messageId = options.messageId ?? options.targetChatId
    const relay = await BRPCheck._cocGmOnly('cocResolve', { messageId, applyDamage: options.applyDamage !== false })
    if (relay) { return relay }
    const message = await game.messages.get(messageId)
    if (!message) { return { error: 'message-missing' } }
    if (message.flags?.brp?.state === 'closed') {
      return { error: 'card-closed', result: message.flags?.brp?.coc?.result ?? null }
    }
    const entries = [...(message.flags?.brp?.chatCard ?? [])]
    // A close-combat card can resolve with a single attacker entry when the
    // target declared no defence; a generic opposed card needs both sides.
    if (entries.length < 2 && message.flags?.brp?.cardType !== 'CB') {
      return { error: 'need-two-entries' }
    }
    const combat = Rules.for('coc').combat
    const applyDamage = options.applyDamage !== false
    // A roll that missed the task's required band counts as a failure for the
    // comparison (CoC difficulty is a required band, never a target multiplier).
    const sideOf = (entry) => ({
      band: entry.band,
      rank: entry.taskSuccess === false ? 0 : Number(entry.bandRank ?? 0),
      skill: Number(entry.targetScore ?? entry.rawScore ?? 0),
      rollVal: entry.rollVal,
    })

    if (message.flags?.brp?.cardType === 'OP') {
      const aSide = sideOf(entries[0])
      const dSide = sideOf(entries[1])
      // Both failed the required band: no one succeeds and no winner is made up.
      const outcome = (aSide.rank === 0 && dSide.rank === 0)
        ? { winner: null, reroll: false, reason: 'both-failed' }
        : combat.compareOpposed(aSide, dSide)
      if (outcome.reroll) {
        await message.update({
          'flags.brp.coc.reroll': { reason: outcome.reason, mode: 'both' },
          'flags.brp.coc.outcome': outcome,
        })
        return { reroll: true, outcome, mode: 'both' }
      }
      const updated = entries.map((entry, index) => ({
        ...entry,
        opposedOutcome: { ...outcome, role: index === 0 ? 'attacker' : 'defender' },
      }))
      await message.update({
        'flags.brp.chatCard': updated,
        'flags.brp.state': 'closed',
        'flags.brp.coc.outcome': outcome,
      })
      await BRPCheck._rerender(message)
      await BRPCheck.tickXP({ ...(message.flags?.brp ?? {}), state: 'closed', chatCard: updated })
      return { outcome, winner: outcome.winner, reason: outcome.reason }
    }

    const attacker = entries.find((entry) => entry.opposed?.role === 'attacker') ?? entries[0]
    const defender = entries.find((entry) => entry !== attacker) ?? null
    // No declared defence: the attack resolves on its own band (the CoC tables
    // let a target simply not respond). `dodge` is never assumed on their behalf.
    const choice = defender?.opposed?.choice ?? 'none'
    const kind = attacker.opposed?.kind ?? attacker.weaponProfile?.kind ?? 'melee'
    const outcome = combat.resolveCloseCombat(
      sideOf(attacker),
      defender ? sideOf(defender) : { rank: 0, band: null, skill: 0, rollVal: null },
      { choice, kind },
    )

    if (outcome.illegal) {
      await message.update({ 'flags.brp.coc.outcome': outcome })
      return { error: outcome.reason, outcome }
    }
    if (outcome.reroll) {
      // Dive for cover: the attacker must roll again with a penalty die; the
      // defender forfeits the next attack. No winner is invented here.
      await message.update({
        'flags.brp.coc.reroll': {
          reason: outcome.reason,
          mode: 'attacker',
          penaltyDice: outcome.attackerPenaltyDice ?? 1,
          defenderForfeitsNextAttack: outcome.defenderForfeitsNextAttack === true,
        },
        'flags.brp.coc.outcome': outcome,
      })
      await BRPCheck._rerender(message)
      return { reroll: true, outcome, mode: 'attacker', penaltyDice: outcome.attackerPenaltyDice ?? 1 }
    }

    let summary = { outcome, winner: outcome.winner, reason: outcome.reason, choice, kind }
    if (outcome.winner) {
      const winnerEntry = outcome.winner === 'attacker' ? attacker : defender
      const loserEntry = outcome.winner === 'attacker' ? defender : attacker
      const winnerActor = await BRPactorDetails._getParticipant(winnerEntry.particId, winnerEntry.particType)
      // The target actor comes from the defender entry, or from the attacker's
      // declared target when the defender did not answer at all.
      const loserActor = loserEntry
        ? await BRPactorDetails._getParticipant(loserEntry.particId, loserEntry.particType)
        : (attacker.targetId
          ? await BRPactorDetails._getParticipant(attacker.targetId, attacker.targetType ?? 'actor')
          : null)
      const isManeuver = attacker.opposed?.maneuver === true
      // A maneuver win deals no damage; a dodge win deals no damage; only a
      // fight-back win hurts the attacker. A failed maneuver can still be
      // punished by a successful fight back.
      const dealsDamage = (outcome.winner === 'attacker' && !isManeuver)
        || (outcome.winner === 'defender' && choice === 'fightback')

      if (dealsDamage && (!winnerActor || !loserActor)) {
        return { error: 'actor-missing', outcome, winner: outcome.winner }
      }
      if (dealsDamage && winnerActor && loserActor) {
        const winnerRole = outcome.winner === 'attacker' ? 'attacker' : 'defender'
        const winnerWeapon = winnerActor.items.get(winnerEntry.opposed?.weaponId ?? winnerEntry.weaponId ?? winnerEntry.itemId)
        const profile = winnerEntry.opposed?.weaponProfile
          ?? winnerEntry.weaponProfile
          ?? (winnerWeapon ? combat.weaponProfile(winnerWeapon) : null)
        if (!profile) { return { error: 'weapon-missing', outcome, winner: outcome.winner } }
        const tier = outcome.damageTier ?? combat.damageTier({ rank: Number(winnerEntry.bandRank ?? 0), role: winnerRole })
        const weaponFormula = options.damageFormula
          ?? profile.formula
          ?? winnerWeapon?.system?.dmg1
          ?? '1D3'
        const winnerDb = BRPCheck.cocDamageBonus(winnerActor)
        const dbFormula = combat.damageBonusFor({
          dbFull: winnerDb.full,
          dbHalf: winnerDb.half,
          mode: profile?.dbMode ?? 'none',
        })
        let formula
        let damageRoll
        let total
        try {
          formula = options.damageFormula
            ? combat.normalizeFormula(options.damageFormula)
            : combat.damageFormula({ weaponFormula, dbFormula, impaling: profile?.impaling === true, tier: tier ?? 'regular' })
          damageRoll = new Roll(formula)
          await damageRoll.evaluate()
          total = Math.max(0, Math.floor(Number(damageRoll.total) || 0))
        } catch (thrown) {
          return { error: 'invalid-damage-formula', detail: String(thrown?.message ?? thrown), outcome }
        }
        const applied = applyDamage && total > 0
          ? await BRPDamage.applyCoCDamage(loserActor, {
            damage: total,
            conCheck: true,
            source: { kind: 'coc-combat', messageId, tier: tier ?? 'regular', formula, rollVal: total },
          })
          : null

        Object.assign(winnerEntry, {
          tier: tier ?? 'regular',
          damageFormula: formula,
          damageTotal: total,
          damageRollVal: total,
          opposedOutcome: { winner: outcome.winner, reason: outcome.reason, notes: outcome.notes },
        })
        if (loserEntry) {
          Object.assign(loserEntry, {
            damage: { total, formula, tier: tier ?? 'regular', applied: !!applied?.applied },
            wounds: applied?.state ?? loserEntry.wounds ?? null,
            opposedOutcome: { winner: outcome.winner, reason: outcome.reason, notes: outcome.notes },
          })
        } else {
          // Undefended attack: the damage lands on the declared target and the
          // attacker entry records what hit them.
          Object.assign(winnerEntry, {
            damage: { total, formula, tier: tier ?? 'regular', applied: !!applied?.applied },
            wounds: applied?.state ?? null,
          })
        }
        summary = {
          ...summary,
          tier: tier ?? 'regular',
          formula,
          damage: total,
          damageRoll,
          wounds: applied?.state ?? null,
          hpAfter: applied?.hpAfter ?? null,
          instantDeath: applied?.instantDeath === true,
          majorWound: applied?.majorWound === true,
          dying: applied?.state?.dying === true,
          conCheck: applied?.conCheck ?? null,
        }
      } else {
        Object.assign(attacker, { opposedOutcome: { winner: outcome.winner, reason: outcome.reason, notes: outcome.notes, maneuver: isManeuver } })
        if (defender) {
          Object.assign(defender, { opposedOutcome: { winner: outcome.winner, reason: outcome.reason, notes: outcome.notes, maneuver: isManeuver } })
        }
        summary = { ...summary, damage: 0, maneuver: isManeuver }
      }
    } else {
      Object.assign(attacker, { opposedOutcome: { winner: null, reason: outcome.reason, notes: outcome.notes } })
      if (defender) {
        Object.assign(defender, { opposedOutcome: { winner: null, reason: outcome.reason, notes: outcome.notes } })
      }
      summary = { ...summary, damage: 0 }
    }

    const rolls = Array.isArray(message.rolls) ? [...message.rolls] : []
    if (summary.damageRoll) { rolls.push(summary.damageRoll) }
    const updatedEntries = defender ? [attacker, defender] : [attacker]
    await message.update({
      'flags.brp.chatCard': updatedEntries,
      'flags.brp.state': 'closed',
      'flags.brp.coc.outcome': outcome,
      'flags.brp.coc.result': summary,
      ...(rolls.length ? { rolls } : {}),
    })
    await BRPCheck._rerender(message)
    await BRPCheck.tickXP({ ...(message.flags?.brp ?? {}), state: 'closed', chatCard: updatedEntries })
    const { damageRoll, ...returned } = summary
    return { ...returned, damageRoll }
  }

  static async _rerender(message) {
    try {
      const html = await BRPCheck.startChat(message.flags.brp)
      await message.update({ content: html })
    } catch { /* rendering is best-effort; flags are the source of truth */ }
    return message
  }

  // One percentile pool as a real Roll. Used by the tie re-roll, which must not
  // recycle the dice that produced the tie.
  static async _cocRollPool({ formula = '1D100', bonus = 0, penalty = 0 } = {}) {
    const dice = Rules.for('coc').check.dice
    const pool = dice.dicePool({ bonus, penalty })
    const usedFormula = dice.d100Formula({ bonus, penalty })
    const roll = new Roll(usedFormula)
    await roll.evaluate()
    const faces = []
    for (const die of roll.dice) { for (const value of die.values) { faces.push(Number(value)) } }
    let detail
    let rollVal
    if (pool.tensDice > 1) {
      const resolved = dice.resolveD100({ results: faces, bonus, penalty })
      rollVal = resolved.rollVal
      detail = {
        formula: usedFormula, faces, units: resolved.units, tens: resolved.tens,
        chosenTens: resolved.chosenTens, candidates: resolved.candidates,
        bonus: resolved.bonus, penalty: resolved.penalty, choose: resolved.choose,
      }
    } else {
      const face = faces[0]
      const tens = Math.floor(face / 10) % 10
      rollVal = Number.isFinite(face) ? face : Number(roll.total)
      detail = {
        formula: usedFormula, faces: [face], units: rollVal % 10, tens, chosenTens: tens,
        candidates: [{ tens, value: rollVal }], bonus: 0, penalty: 0, choose: 'lowest',
      }
    }
    return { roll, rollVal, detail, formula: usedFormula }
  }

  // Tie re-roll for a generic opposed card: both sides roll again and the lower
  // d100 wins (equal rolls ask for another re-roll). A combat card's dive for
  // cover asks the attacker to declare a new attack with the returned penalty
  // die instead - it is not resolved from the old dice.
  static async cocReroll(options = {}) {
    if (!BRPCheck.isCoC()) { return { error: 'ruleset-not-coc' } }
    const messageId = options.messageId ?? options.targetChatId
    const relay = await BRPCheck._cocGmOnly('cocReroll', { messageId })
    if (relay) { return relay }
    const message = await game.messages.get(messageId)
    if (!message) { return { error: 'message-missing' } }
    if (message.flags?.brp?.state === 'closed') { return { error: 'card-closed' } }
    if (message.flags?.brp?.cardType !== 'OP') {
      const reroll = message.flags?.brp?.coc?.reroll ?? {}
      return {
        error: 'combat-reroll-needs-new-attack',
        penaltyDice: reroll.penaltyDice ?? 0,
        defenderForfeitsNextAttack: reroll.defenderForfeitsNextAttack === true,
      }
    }
    const entries = [...(message.flags?.brp?.chatCard ?? [])]
    if (entries.length < 2) { return { error: 'need-two-entries' } }
    const updated = []
    const rolls = Array.isArray(message.rolls) ? [...message.rolls] : []
    for (const entry of entries) {
      const pool = await BRPCheck._cocRollPool({
        formula: entry.rollFormula,
        bonus: Number(entry.diceDetail?.bonus ?? 0),
        penalty: Number(entry.diceDetail?.penalty ?? 0),
      })
      const bandInfo = Rules.for('coc').check.successBand({ rollVal: pool.rollVal, targetScore: entry.targetScore })
      const bandRank = Rules.for('coc').combat.bandRank(bandInfo.band)
      rolls.push(pool.roll)
      updated.push({
        ...entry,
        roll: pool.roll,
        rollResult: Number(pool.roll.total),
        rollVal: pool.rollVal,
        diceRolled: pool.detail.faces.join(', '),
        diceDetail: pool.detail,
        rollFormula: pool.formula,
        band: bandInfo.band,
        bandRank,
        bandLabel: game.i18n.localize('BRP.cocBand.' + bandInfo.band),
        resultLevel: bandInfo.level,
        resultLabel: game.i18n.localize('BRP.cocBand.' + bandInfo.band),
        taskSuccess: bandRank >= Number(entry.minimumRank ?? 2),
      })
    }
    const outcome = Rules.for('coc').combat.compareOpposedReroll(updated[0], updated[1])
    if (outcome.reroll) {
      await message.update({
        'flags.brp.chatCard': updated,
        'flags.brp.coc.reroll': { reason: outcome.reason, mode: 'both' },
        'flags.brp.coc.outcome': outcome,
        ...(rolls.length ? { rolls } : {}),
      })
      await BRPCheck._rerender(message)
      return { reroll: true, outcome, mode: 'both' }
    }
    await message.update({
      'flags.brp.chatCard': updated,
      'flags.brp.state': 'closed',
      'flags.brp.coc.outcome': outcome,
      'flags.brp.coc.reroll': null,
      ...(rolls.length ? { rolls } : {}),
    })
    await BRPCheck._rerender(message)
    return { outcome, winner: outcome.winner, rerolled: true }
  }

  // Public wound helpers (frontend/macro callable). Each routes to the active
  // GM when the actor is not owned by the caller.
  static async cocApplyDamage(options = {}) {
    return BRPCheck._cocWrite('applyCoCDamage', {
      ...options,
      actorId: options.actorId ?? options.actor?.id,
      damage: Number(options.damage ?? 0),
    })
  }

  static async cocFirstAid(options = {}) {
    return BRPCheck._cocWrite('cocFirstAid', { ...options, actorId: options.actorId ?? options.actor?.id })
  }

  static async cocMedicine(options = {}) {
    return BRPCheck._cocWrite('cocMedicine', { ...options, actorId: options.actorId ?? options.actor?.id })
  }

  static async cocWeeklyHeal(options = {}) {
    return BRPCheck._cocWrite('cocWeeklyHeal', { ...options, actorId: options.actorId ?? options.actor?.id })
  }

  static async cocNaturalHeal(options = {}) {
    return BRPCheck._cocWrite('cocNaturalHeal', { ...options, actorId: options.actorId ?? options.actor?.id })
  }

  static async cocDyingRound(options = {}) {
    return BRPCheck._cocWrite('cocDyingRound', { ...options, actorId: options.actorId ?? options.actor?.id })
  }

  // Current wound state for a UI (does not write anything).
  static cocState(actor) {
    const wounds = actor?.flags?.brp?.coc?.wounds ?? {}
    const { hpValue, hpMax } = BRPDamage._cocHp(actor)
    const state = Rules.for('coc').wounds?.woundState?.({
      hpValue,
      hpMax,
      majorWound: wounds.majorWound === true,
      dying: wounds.dying === true,
      dead: wounds.dead === true,
      unconscious: wounds.unconscious === true,
    }) ?? null
    return { ...state, flags: wounds }
  }

  // A successful First Aid / Medicine skill roll is the treatment. The skill's
  // brpid decides which one; the patient is the selected target or the roller.
  static async _settleCoCMedical(config, rollActor) {
    if (!BRPCheck.isCoC() || !config.skillBrpid) { return }
    const isFirstAid = config.skillBrpid === 'i.skill.coc.first-aid'
    const isMedicine = config.skillBrpid === 'i.skill.coc.medicine'
    if (!isFirstAid && !isMedicine) { return }
    if (config.bandRank < 2) { return }
    const patient = config.targetId && config.targetId !== config.particId
      ? await BRPactorDetails._getParticipant(config.targetId, config.targetType)
      : rollActor
    if (!patient) { return }
    const value = {
      actorId: patient.id,
      actorType: patient.token ? 'token' : 'actor',
      band: config.band,
      rank: config.bandRank,
      healer: config.particId,
    }
    const result = isFirstAid
      ? await BRPCheck._cocWrite('cocFirstAid', value)
      : await BRPCheck._cocWrite('cocMedicine', value)
    config.healing = Number(result?.healing?.applied ?? 0)
    config.healingLabel = result?.effect?.formula ?? (isFirstAid && result?.applied ? '1' : '')
    config.cocTreatment = {
      skill: isFirstAid ? 'first-aid' : 'medicine',
      applied: result?.applied === true && (Number(result?.healing?.applied ?? 0) > 0 || result?.effect?.stabilizes === true),
      queued: result?.queued === true,
      band: config.band,
      formula: config.healingLabel,
    }
  }

  //First Aid Roll



}
