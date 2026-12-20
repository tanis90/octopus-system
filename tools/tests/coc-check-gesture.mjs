// CoC check gesture regression gate (owner side, pure Node, no Foundry/jsdom).
//
//   node tools/tests/coc-check-gesture.mjs
//
// Covers the ported interaction decision machine in module/apps/check.mjs
// (BRPCheck.checkFromGesture / createRequestCard / rollRequest):
//   A. dialog HTML, normalisation and clamping
//   B. modifier matrix (left/Shift/GM Ctrl/Meta, SAN branches, retired right-click/OP/GR/CO rejection)
//   C. SAN loss-pair priority (sheet form -> actor system.special.sanLoss -> 1/1D6)
//   D. retired card types cannot be joined/scanned; _trigger/normaliseRequest reject them
//   E. CB cover reroll contract preserved; legacy OP reroll rejected
//   F. roll-request record namespace flags.brp.coc.request, execution/permissions
//   G. viewer visibility DOM helper (applyViewerVisibility) and render hook

import { readFileSync } from "node:fs";

const checks = {};
const errors = [];
const check = (name, ok, detail) => {
  const passed = ok === true;
  checks[name] = passed ? true : { ok: false, detail: detail ?? ok };
  if (!passed) errors.push(`${name}: ${JSON.stringify(detail ?? ok)}`);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Minimal Foundry surface so the real app modules can be imported.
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
globalThis.ui = { notifications: { warn() {} }, chat: { scrollBottom() {} } };
globalThis.game = {
  user: { id: "u1", isGM: false },
  i18n: { localize: (k) => k, format: (k) => k },
  settings: { get: () => 0 },
  users: { activeGM: null },
  actors: new Map(),
  messages: new Map(),
};

const { BRPCheck } = await import("../../module/apps/check.mjs");
const { applyViewerVisibility, BRPChat } = await import("../../module/apps/chat.mjs");

const makeActor = (extra = {}) => ({
  id: "a1",
  name: "调查员",
  token: null,
  isOwner: true,
  system: {},
  items: new Map(),
  ...extra,
});

let msgSequence = 0;
function makeMessage({ id, timestamp = Date.now(), cardType = "NO", state = "open", chatCard, initiator, extraFlags = {} } = {}) {
  const brp = { cardType, state, ...extraFlags };
  if (chatCard !== undefined) brp.chatCard = chatCard;
  if (initiator !== undefined) brp.initiator = initiator;
  const message = {
    id: id ?? `m-${++msgSequence}`,
    timestamp,
    flags: { brp },
    closed: false,
    updates: [],
    getFlag(scope, key) { return scope === "brp" ? this.flags.brp?.[key] : this.flags?.[scope]?.[key]; },
    async update(changes) {
      this.updates.push(changes);
      for (const [path, value] of Object.entries(changes ?? {})) {
        const parts = path.split(".");
        let target = this;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (!target[parts[i]] || typeof target[parts[i]] !== "object") target[parts[i]] = {};
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = value;
      }
      if (changes?.["flags.brp.state"] === "closed") this.closed = true;
      if (changes?.content !== undefined) this.content = changes.content;
      return this;
    },
    async setFlag(scope, key, value) {
      if (!this.flags[scope]) this.flags[scope] = {};
      this.flags[scope][key] = value;
      if (scope === "brp" && key === "state" && value === "closed") this.closed = true;
    },
  };
  message._id = message.id;
  return message;
}

function makeWorld({
  messages = [],
  actors = [makeActor()],
  isGM = false,
  trigger = null,
  dialogInput = null,
  renderTemplate = null,
  chatCreate = "default",
} = {}) {
  const triggerCalls = [];
  const created = [];
  const warns = [];
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));
  actorMap.tokens = {};
  const list = [...messages];
  list.get = (id) => list.find((message) => (message?.id ?? message?._id) === id) ?? null;
  const collection = { filter: (fn) => list.filter(fn) };
  const triggerFn = trigger ?? (() => `new-${triggerCalls.length + 1}`);
  const checkApi = {
    async _trigger(opts) {
      triggerCalls.push(opts);
      return await triggerFn(opts);
    },
  };
  globalThis.game = {
    user: { id: isGM ? "gm" : "p1", name: isGM ? "GM" : "玩家", isGM },
    users: { activeGM: null },
    actors: actorMap,
    messages: list,
    i18n: { localize: (k) => k, format: (k) => k },
    settings: { get: () => 0 },
    brp: { BRPCheck: checkApi },
  };
  globalThis.ui = {
    notifications: { warns, warn(message) { warns.push(message); } },
    chat: { collection, scrollBottom() {} },
  };
  const foundry = baseFoundry();
  if (typeof dialogInput === "function") foundry.applications.api.DialogV2 = { input: dialogInput };
  if (typeof renderTemplate === "function") foundry.applications.handlebars.renderTemplate = renderTemplate;
  globalThis.foundry = foundry;
  if (chatCreate === null) {
    globalThis.ChatMessage = undefined;
  } else {
    const createFn = typeof chatCreate === "function"
      ? chatCreate
      : async (data) => ({ id: `req-${created.length}`, ...data });
    globalThis.ChatMessage = {
      async create(data) {
        created.push(data);
        return await createFn(data);
      },
    };
  }
  return { triggerCalls, created, warns, list, actorMap, checkApi };
}

const dialogStub = (raw = { difficulty: "hard", bonusDice: "1", penaltyDice: "0", flatMod: "5" }) => {
  const calls = [];
  const api = {
    input: async (config) => {
      calls.push(config);
      return typeof raw === "function" ? raw(config, calls.length) : raw;
    },
  };
  return { api, calls };
};

const baseSkill = {
  actorId: "a1", actorName: "调查员", rollType: "SK", cardType: "NO",
  skillId: "s1", label: "侦查", targetScore: 65,
};
const baseSan = {
  actorId: "a1", actorName: "调查员", rollType: "SN", cardType: "NO",
  label: "理智", targetScore: 55, sanLossSuccess: "1", sanLossFail: "1D6", sanLossPreset: "1/1D6",
};

// ===========================================================================
// A. Dialog HTML, normalisation and clamping
// ===========================================================================
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
  check("A1 左键弹完整对话框并触发 _trigger", out?.kind === "roll" && out.cardType === "NO"
    && stub.calls.length === 1 && world.triggerCalls.length === 1);
  const html = stub.calls[0].content;
  check("A2 对话框含难度三档与奖励/惩罚骰", html.includes('name="difficulty"')
    && html.includes('value="regular" selected') && html.includes("常规")
    && html.includes('value="hard"') && html.includes("困难")
    && html.includes('value="extreme"') && html.includes("极难")
    && html.includes('name="bonusDice"') && html.includes('name="penaltyDice"'));
  check("A3 不渲染 flatMod 输入与调整值文案", !html.includes('name="flatMod"') && !html.includes("调整值"));
  check("A4 正常左键参数与触发透传", out?.params.shiftKey === true && out.params.cardType === "NO"
    && out.params.requiredBand === "hard" && out.params.bonusDice === 1
    && out.params.penaltyDice === 0 && out.params.flatMod === 5
    && out.params.skillId === "s1" && out.params.label === "侦查"
    && world.triggerCalls[0].shiftKey === true && world.triggerCalls[0].requiredBand === "hard"
    && world.triggerCalls[0].bonusDice === 1 && world.triggerCalls[0].penaltyDice === 0);
  check("A5 对话框配置形状", typeof stub.calls[0].window?.title === "string"
    && typeof stub.calls[0].content === "string"
    && typeof stub.calls[0].ok?.label === "string"
    && typeof stub.calls[0].cancel?.label === "string"
    && stub.calls[0].position && typeof stub.calls[0].position === "object");
}
{
  const stub = dialogStub({ difficulty: "hard", bonusDice: 1, penaltyDice: 2, flatMod: 7, sanLossPreset: "1/1D6", sanLossSuccess: "9", sanLossFail: "9" });
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
  check("A6 非 SAN 不附带损失字段", out?.kind === "roll" && out.params.sanLossSuccess === undefined
    && out.params.sanLossFail === undefined);
  check("A7 难度/骰/调整值归一", out?.params.requiredBand === "hard" && out.params.bonusDice === 1
    && out.params.penaltyDice === 2 && out.params.flatMod === 7
    && world.triggerCalls.length === 1);
}
{
  const stub = dialogStub({ difficulty: "average", bonusDice: "9", penaltyDice: "-3", flatMod: "200" });
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
  check("A8 钳制 bonus/penalty 0..2、flatMod 99、average→regular",
    out?.params.requiredBand === "regular" && out.params.bonusDice === 2
    && out.params.penaltyDice === 0 && out.params.flatMod === 99
    && world.triggerCalls[0].requiredBand === "regular");
}
{
  const stub = dialogStub({ difficulty: "weird", bonusDice: "-1", penaltyDice: "3", flatMod: "-500" });
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
  check("A9 未知难度回退默认 regular，负数钳制 -99",
    out?.params.requiredBand === "regular" && out.params.bonusDice === 0
    && out.params.penaltyDice === 2 && out.params.flatMod === -99);
}
{
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: { input: async () => null } });
  check("A10 对话框取消返回 null 且不触发", out === null && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 } });
  check("A11 无对话框 API 时返回 null", out === null && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: {} });
  check("A12 dialogApi 无 input 返回 null", out === null && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: { input: async () => undefined } });
  check("A13 非交互返回 null", out === null && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: { input: async () => { throw new Error("boom"); } } });
  check("A14 对话框抛错被吞并返回 null", out === null && world.triggerCalls.length === 0);
}
{
  const stub = dialogStub();
  await BRPCheck.checkFromGesture({
    ...baseSkill,
    actorName: "调查员 <甲>",
    label: `侦查 "困难"`,
  }, { modifiers: { button: 0 }, dialogApi: stub.api });
  const html = stub.calls[0].content;
  check("A15 摘要转义角色/标签且无 form 标签", !/<form\b/i.test(html)
    && html.includes("调查员 &lt;甲&gt;") && html.includes("侦查 &quot;困难&quot;")
    && !html.includes("<甲>"));
  const hiddenCalls = [];
  await BRPCheck.checkFromGesture(baseSan, {
    modifiers: { button: 0, altKey: true, shiftKey: true },
    dialogApi: { input: async (config) => { hiddenCalls.push(config); return null; } },
  });
  check("A16 lossOnly 只渲染 SAN 损失字段", !hiddenCalls[0].content.includes('name="difficulty"')
    && !hiddenCalls[0].content.includes('name="bonusDice"')
    && !hiddenCalls[0].content.includes('name="penaltyDice"')
    && hiddenCalls[0].content.includes('name="sanLossPreset"')
    && hiddenCalls[0].content.includes('name="sanLossSuccess"')
    && hiddenCalls[0].content.includes('name="sanLossFail"'));
  const presetModelCalls = [];
  await BRPCheck.checkFromGesture({ ...baseSan, sanLossPreset: "custom", sanLossSuccess: "2", sanLossFail: "1D8" }, {
    modifiers: { button: 0, altKey: true },
    dialogApi: { input: async (config) => { presetModelCalls.push(config); return null; } },
  });
  check("A17 自定义损失预设选中 custom 并回填值", presetModelCalls[0].content.includes('value="custom" selected')
    && presetModelCalls[0].content.includes('value="2"')
    && presetModelCalls[0].content.includes('value="1D8"'));
}

// ===========================================================================
// B. Modifier matrix
// ===========================================================================
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { shiftKey: true, button: 0 }, dialogApi: stub.api });
  check("B1 Shift+左键快滚无对话框、默认参数", stub.calls.length === 0
    && out?.kind === "roll" && out.params.requiredBand === "regular"
    && out.params.bonusDice === 0 && out.params.penaltyDice === 0
    && out.params.flatMod === 0 && out.params.shiftKey === true
    && world.triggerCalls.length === 1 && world.triggerCalls[0].shiftKey === true);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 2 }, dialogApi: stub.api });
  check("B2 右键已被拒绝：不弹对话框、不触发、不建卡", out?.error === "unsupported-gesture"
    && stub.calls.length === 0 && world.triggerCalls.length === 0 && world.created.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 2, altKey: true }, dialogApi: stub.api });
  check("B3 Alt+右键同样拒绝", out?.error === "unsupported-gesture"
    && stub.calls.length === 0 && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 2, shiftKey: true }, dialogApi: stub.api });
  check("B4 Shift+右键同样拒绝", out?.error === "unsupported-gesture"
    && stub.calls.length === 0 && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { type: "contextmenu" }, dialogApi: stub.api });
  check("B5 contextmenu 无 button 默认按右键拒绝", out?.error === "unsupported-gesture"
    && stub.calls.length === 0 && world.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  for (const cardType of ["OP", "GR", "CO"]) {
    const out = await BRPCheck.checkFromGesture({ ...baseSkill, cardType }, { modifiers: { button: 0 }, dialogApi: stub.api });
    check(`B5-retired-${cardType} base cardType ${cardType} 拒绝且不造消息`, out?.error === "unsupported-card-type"
      && stub.calls.length === 0 && world.triggerCalls.length === 0 && world.created.length === 0);
  }
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { type: "contextmenu", button: 0 }, dialogApi: stub.api });
  check("B6 显式 button 优先于 type", out?.params.cardType === "NO" && stub.calls.length === 1);
}
{
  const world = makeWorld({ isGM: false });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { ctrlKey: true, button: 0 }, isGM: false, dialogApi: stub.api });
  check("B7 非 GM Ctrl+左键回落普通左键", stub.calls.length === 1 && out?.kind === "roll"
    && out.params.cardType === "NO" && world.triggerCalls.length === 1 && world.created.length === 0);
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub({ difficulty: "hard", bonusDice: 2, penaltyDice: 1, flatMod: -5 });
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { ctrlKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  const rec = out?.record;
  check("B8 GM Ctrl+左键创建请求（先弹对话框）", out?.kind === "request" && stub.calls.length === 1
    && rec?.askDialogOnClick === false && rec?.cardType === "NO"
    && rec?.requiredBand === "hard" && rec?.bonusDice === 2 && rec?.penaltyDice === 1
    && rec?.flatMod === -5 && world.triggerCalls.length === 0);
  check("B9 请求卡写入 ChatMessage.create 新命名空间", world.created.length === 1
    && world.created[0].flags?.brp?.coc?.request?.skillId === "s1"
    && !world.created[0].flags?.mtcompat
    && world.created[0].speaker?.alias === "调查员"
    && out?.message?.id === "req-1");
  check("B10 请求记录契约字段齐全且保留技能字段", rec?.actorId === "a1" && rec?.actorName === "调查员"
    && rec?.rollType === "SK" && rec?.label === "侦查" && rec?.targetScore === 65
    && rec?.skillId === "s1" && rec?.requiredBand === "hard"
    && rec?.bonusDice === 2 && rec?.penaltyDice === 1
    && rec?.sanLossSuccess === undefined && rec?.askDialogOnClick === false);
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { metaKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B11 GM Meta+左键创建请求", out?.kind === "request" && world.created.length === 1
    && stub.calls.length === 1 && out.record.askDialogOnClick === false);
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { ctrlKey: true, shiftKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B12 GM Ctrl+Shift 非 SAN 不弹对话框、ask=true 默认参数", stub.calls.length === 0
    && out?.kind === "request" && out.record.askDialogOnClick === true
    && out.record.requiredBand === "regular" && out.record.bonusDice === 0
    && out.record.penaltyDice === 0 && out.record.flatMod === 0
    && world.created.length === 1);
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub({ difficulty: "extreme", bonusDice: 1, penaltyDice: 2, flatMod: 4 });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { metaKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B13 GM Meta+Ctrl SAN 普通请求：弹难度（无损失字段）沿用基础损失对",
    stub.calls.length === 1 && stub.calls[0].content.includes('name="difficulty"')
    && !stub.calls[0].content.includes('name="sanLossPreset"')
    && out?.kind === "request" && out.record.askDialogOnClick === false
    && out.record.requiredBand === "extreme"
    && out.record.sanLossSuccess === "1" && out.record.sanLossFail === "1D6");
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { ctrlKey: true, shiftKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B14 GM Ctrl+Shift SAN：无对话框、ask=true + 基础损失对",
    stub.calls.length === 0 && out?.kind === "request" && out.record.askDialogOnClick === true
    && out.record.sanLossSuccess === "1" && out.record.sanLossFail === "1D6"
    && out.record.requiredBand === "regular");
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub({ difficulty: "extreme", bonusDice: 1, penaltyDice: 2, flatMod: 4, sanLossPreset: "1D6/1D20", sanLossSuccess: "1D6", sanLossFail: "1D20" });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { ctrlKey: true, altKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B15 GM Ctrl+Alt SAN：完整对话框含损失字段并采用所选损失对",
    stub.calls.length === 1 && stub.calls[0].content.includes('name="sanLossPreset"')
    && stub.calls[0].content.includes('name="difficulty"')
    && out?.kind === "request" && out.record.askDialogOnClick === false
    && out.record.sanLossSuccess === "1D6" && out.record.sanLossFail === "1D20");
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub({ sanLossPreset: "custom", sanLossSuccess: "3", sanLossFail: "1D10" });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { ctrlKey: true, shiftKey: true, altKey: true, button: 0 }, isGM: true, dialogApi: stub.api });
  check("B16 GM Ctrl+Shift+Alt SAN：只问损失对后请求，默认参数 ask=false",
    stub.calls.length === 1 && !stub.calls[0].content.includes('name="difficulty"')
    && stub.calls[0].content.includes('name="sanLossPreset"')
    && out?.kind === "request" && out.record.askDialogOnClick === false
    && out.record.requiredBand === "regular"
    && out.record.sanLossSuccess === "3" && out.record.sanLossFail === "1D10");
}
{
  const world = makeWorld({ isGM: true });
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { ctrlKey: true, button: 0 }, isGM: true, dialogApi: { input: async () => null } });
  check("B17 请求创建对话框取消返回 null、不建卡", out === null && world.created.length === 0);
}
{
  const world = makeWorld({ isGM: true });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { ctrlKey: true, button: 2, altKey: true }, isGM: true, dialogApi: stub.api });
  check("B18 右键优先于 GM Ctrl 请求：直接拒绝，不建请求/不掷骰", out?.error === "unsupported-gesture"
    && world.created.length === 0 && world.triggerCalls.length === 0 && stub.calls.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 2, altKey: true }, dialogApi: stub.api });
  check("B19 SAN 右键/Alt+右键拒绝", out?.error === "unsupported-gesture"
    && stub.calls.length === 0 && world.triggerCalls.length === 0);
  const stub2 = dialogStub();
  const world2 = makeWorld();
  const out2 = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 2 }, dialogApi: stub2.api });
  check("B20 SAN 右键同样拒绝（不造消息）", out2?.error === "unsupported-gesture"
    && stub2.calls.length === 0 && world2.triggerCalls.length === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub({ difficulty: "extreme", bonusDice: 1, penaltyDice: 1, flatMod: 2, sanLossPreset: "1/1D10", sanLossSuccess: "1", sanLossFail: "1D10" });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0 }, dialogApi: stub.api });
  check("B21 SAN 普通左键只问难度不含损失字段、沿用基础损失对",
    stub.calls.length === 1 && stub.calls[0].content.includes('name="difficulty"')
    && !stub.calls[0].content.includes('name="sanLossPreset"')
    && out?.params.sanLossSuccess === "1" && out.params.sanLossFail === "1D6"
    && out.params.requiredBand === "extreme" && world.triggerCalls.length === 1);
}
{
  const world = makeWorld();
  const stub = dialogStub({ difficulty: "hard", bonusDice: 0, penaltyDice: 0, flatMod: 0, sanLossPreset: "1/1D10", sanLossSuccess: "1", sanLossFail: "1D10" });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, altKey: true }, dialogApi: stub.api });
  check("B22 SAN Alt 完整对话框含损失字段并采用所选损失对",
    stub.calls[0].content.includes('name="sanLossPreset"')
    && stub.calls[0].content.includes('name="difficulty"')
    && out?.params.sanLossSuccess === "1" && out.params.sanLossFail === "1D10"
    && out.params.requiredBand === "hard");
}
{
  const world = makeWorld();
  const stub = dialogStub({ sanLossPreset: "custom", sanLossSuccess: "2", sanLossFail: "1D8", difficulty: "extreme", bonusDice: 1 });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, altKey: true, shiftKey: true }, dialogApi: stub.api });
  check("B23 SAN Alt+Shift 只问损失对（lossOnly）", stub.calls.length === 1
    && stub.calls[0].content.includes('name="sanLossPreset"')
    && !stub.calls[0].content.includes('name="difficulty"')
    && out?.params.sanLossSuccess === "2" && out.params.sanLossFail === "1D8");
  check("B24 SAN Alt+Shift 其余参数走默认", out?.params.requiredBand === "regular"
    && out.params.bonusDice === 0 && out.params.penaltyDice === 0 && out.params.flatMod === 0);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, shiftKey: true }, dialogApi: stub.api });
  check("B25 SAN Shift 快滚默认 + 基础损失对", stub.calls.length === 0
    && out?.params.requiredBand === "regular"
    && out.params.sanLossSuccess === "1" && out.params.sanLossFail === "1D6"
    && out.params.cardType === "NO" && world.triggerCalls.length === 1);
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture({
    ...baseSkill, extraParams: { foo: "bar", requiredBand: "extreme", rawScore: 60 },
    omitRawTarget: true, surface: "card",
  }, { modifiers: { shiftKey: true, button: 0 }, dialogApi: stub.api });
  check("B26 extraParams 合并且核心参数覆盖", out?.params.foo === "bar"
    && out.params.requiredBand === "regular" && out.params.surface === "card");
  check("B27 omitRawTarget 剔除 rawScore/targetScore", !("rawScore" in out.params) && !("targetScore" in out.params));
}
{
  makeWorld();
  const out = await BRPCheck.checkFromGesture({
    actorId: "a1", rollType: "CH", characteristic: "str", targetScore: 60,
  }, { modifiers: { shiftKey: true, button: 0 } });
  const outInt = await BRPCheck.checkFromGesture({
    actorId: "a1", rollType: "CH", characteristic: "int", targetScore: 65,
  }, { modifiers: { shiftKey: true, button: 0 } });
  const outApp = await BRPCheck.checkFromGesture({
    actorId: "a1", rollType: "CH", characteristic: "app", targetScore: 50,
  }, { modifiers: { shiftKey: true, button: 0 } });
  check("B28 缺省 label 按类型派生（CH 特征中文本地化：力量/智力/外貌）",
    out?.params.label === "力量" && outInt?.params.label === "智力" && outApp?.params.label === "外貌");
  const outSn = await BRPCheck.checkFromGesture({ ...baseSan, label: undefined }, { modifiers: { shiftKey: true, button: 0 } });
  check("B29 缺省 label SAN=理智", outSn?.params.label === "理智");
  const outLk = await BRPCheck.checkFromGesture({ actorId: "a1", rollType: "LK", label: undefined, rawScore: 50, targetScore: 50 }, { modifiers: { shiftKey: true, button: 0 } });
  check("B30 缺省 label LK=幸运", outLk?.params.label === "幸运");
}
{
  const actorWithSkill = makeActor({
    items: new Map([["s1", { id: "s1", name: "侦查", type: "skill" }]]),
  });
  const baseNoLabel = {
    actorId: "a1", actorName: "调查员", rollType: "SK", cardType: "NO",
    skillId: "s1", targetScore: 65,
  };

  const world = makeWorld({ isGM: true, actors: [actorWithSkill] });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture(baseNoLabel, {
    modifiers: { button: 0, ctrlKey: true }, isGM: true, dialogApi: stub.api,
  });
  check("B34 请求卡 label 从 actor.items(skillId) 解析技能名",
    out?.kind === "request" && out.record?.label === "侦查"
    && world.created.length === 1
    && world.created[0]?.flags?.brp?.coc?.request?.label === "侦查",
    { label: out?.record?.label, kind: out?.kind });

  const rollWorld = makeWorld({ actors: [actorWithSkill] });
  const rollStub = dialogStub();
  const rollOut = await BRPCheck.checkFromGesture(baseNoLabel, {
    modifiers: { button: 0 }, dialogApi: rollStub.api,
  });
  check("B35 手势对话框 model/title 同享解析出的技能名",
    rollOut?.kind === "roll" && rollStub.calls.length === 1
    && rollStub.calls[0].content.includes('<span class="coc-check-label">侦查</span>')
    && rollStub.calls[0].window?.title?.includes("侦查")
    && rollOut.params.label === "侦查"
    && rollWorld.triggerCalls[0]?.label === "侦查",
    { title: rollStub.calls[0]?.window?.title, paramsLabel: rollOut?.params?.label });

  const noSkillWorld = makeWorld({
    isGM: true,
    actors: [makeActor({ items: new Map() })],
  });
  const noSkillStub = dialogStub();
  const noSkillOut = await BRPCheck.checkFromGesture(baseNoLabel, {
    modifiers: { button: 0, ctrlKey: true }, isGM: true, dialogApi: noSkillStub.api,
  });
  check("B36 技能不存在时不抛错并回退空 label",
    noSkillOut?.kind === "request" && noSkillOut.record?.label === ""
    && noSkillWorld.created.length === 1);

  const noActorWorld = makeWorld({ isGM: true, actors: [] });
  const noActorStub = dialogStub();
  const noActorOut = await BRPCheck.checkFromGesture(baseNoLabel, {
    modifiers: { button: 0, ctrlKey: true }, isGM: true, dialogApi: noActorStub.api,
  });
  check("B37 actor 缺席时不抛错并回退原行为",
    noActorOut?.kind === "request" && noActorOut.record?.label === ""
    && noActorWorld.created.length === 1);
}
{
  const world = makeWorld({ actors: [makeActor({ token: { id: "tok1" } })] });
  const out = await BRPCheck.checkFromGesture(baseSkill, { modifiers: { shiftKey: true, button: 0 } });
  check("B31 触发透传解析出的 actor/token", out?.kind === "roll"
    && world.triggerCalls.length === 1
    && world.triggerCalls[0].actor?.id === "a1"
    && world.triggerCalls[0].token?.id === "tok1");
  const out2 = await BRPCheck.checkFromGesture({ ...baseSkill, omitRawTarget: true, targetScore: 65 }, { modifiers: { shiftKey: true, button: 0 } });
  check("B32 内部 flatMod 缺省 0 且夹在 -99..99", out2?.params.flatMod === 0
    && out?.params.flatMod === 0);
  const out3 = await BRPCheck.checkFromGesture({ ...baseSkill, flatMod: 500 }, { modifiers: { shiftKey: true, button: 0 } });
  check("B33 base.flatMod 内部透传并夹取", out3?.params.flatMod === 99);
}

// ===========================================================================
// C. SAN loss-pair priority
// ===========================================================================
{
  const actor = makeActor({ system: { special: { sanLoss: { checkPassed: "2", checkFailled: "1D10" } } } });
  makeWorld({ actors: [actor] });
  const out = await BRPCheck.checkFromGesture(baseSan, { modifiers: { shiftKey: true, button: 0 } });
  check("C1 基础显式损失对优先于 actor 默认", out?.params.sanLossSuccess === "1" && out.params.sanLossFail === "1D6");
  const outCustom = await BRPCheck.checkFromGesture({
    ...baseSan, sanLossPreset: "custom", sanLossSuccess: "0", sanLossFail: "1D4",
  }, { modifiers: { shiftKey: true, button: 0 } });
  check("C2 表单自定义损失对优先（0 不被空值吞掉）", outCustom?.params.sanLossSuccess === "0"
    && outCustom.params.sanLossFail === "1D4");
}
{
  const actor = makeActor({ system: { special: { sanLoss: { checkPassed: "0", checkFailled: "0" } } } });
  makeWorld({ actors: [actor] });
  const baseNoPair = { actorId: "a1", actorName: "调查员", rollType: "SN", cardType: "NO", label: "理智", targetScore: 55 };
  const out = await BRPCheck.checkFromGesture(baseNoPair, { modifiers: { shiftKey: true, button: 0 } });
  check("C3 base 未给损失对时回落 actor system.special.sanLoss", out?.params.sanLossSuccess === "0"
    && out.params.sanLossFail === "0");
}
{
  const actor = makeActor({ system: { special: { sanLoss: { checkSuccess: "2", checkFailed: "1D8" } } } });
  makeWorld({ actors: [actor] });
  const baseNoPair = { actorId: "a1", actorName: "调查员", rollType: "SN", cardType: "NO", label: "理智", targetScore: 55 };
  const out = await BRPCheck.checkFromGesture(baseNoPair, { modifiers: { shiftKey: true, button: 0 } });
  check("C4 actor 损失别名 checkSuccess/checkFailed 可读", out?.params.sanLossSuccess === "2"
    && out.params.sanLossFail === "1D8");
}
{
  const actor = makeActor({ system: {} });
  makeWorld({ actors: [actor] });
  const baseNoPair = { actorId: "a1", actorName: "调查员", rollType: "SN", cardType: "NO", label: "理智", targetScore: 55 };
  const out = await BRPCheck.checkFromGesture(baseNoPair, { modifiers: { shiftKey: true, button: 0 } });
  check("C5 无表单/无 actor 损失对回落 1/1D6", out?.params.sanLossSuccess === "1"
    && out.params.sanLossFail === "1D6");
}
{
  const actor = makeActor({ system: { special: { sanLoss: { checkPassed: "1", checkFailled: "1D6" } } } });
  const stub = dialogStub();
  makeWorld({ actors: [actor] });
  const baseNoPair = { actorId: "a1", actorName: "调查员", rollType: "SN", cardType: "NO", label: "理智", targetScore: 55 };
  const out = await BRPCheck.checkFromGesture(baseNoPair, { modifiers: { button: 0, altKey: true }, dialogApi: stub.api });
  check("C6 Alt SAN 对话框预填 actor 损失对", stub.calls[0].content.includes('value="1D6"')
    && stub.calls[0].content.includes('value="1/1D6" selected')
    && out?.params.sanLossSuccess === "1" && out.params.sanLossFail === "1D6");
}

// ===========================================================================
// D. Retired card types: no open-card join/scan; trigger/normalise reject
// ===========================================================================
{
  for (const cardType of ["OP", "GR", "CO"]) {
    makeWorld({ messages: [makeMessage({ id: `open-${cardType}`, cardType, state: "open" })] });
    const id = await BRPCheck.checkNewMsg({ cardType, chatCard: [{ particId: "a1" }] });
    check(`D-retired-${cardType} checkNewMsg 不扫描旧卡型`, id === false);
  }
}
{
  const world = makeWorld({ isGM: true });
  for (const cardType of ["OP", "GR", "CO"]) {
    const triggerOut = await BRPCheck._trigger({ rollType: "SK", cardType, actorId: "a1", skillId: "s1", actor: makeActor() });
    check(`D-trigger-${cardType} _trigger 拒绝`, triggerOut?.error === "unsupported-card-type"
      && world.triggerCalls.length === 0 && world.created.length === 0);
    const normalised = await BRPCheck.normaliseRequest({ rollType: "SK", cardType, actorId: "a1", skillId: "s1", actor: makeActor() });
    check(`D-normalise-${cardType} normaliseRequest 拒绝`, normalised?.error === "unsupported-card-type");
  }
}
{
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromGesture({
    ...baseSkill, extraParams: { joinMessageId: "old-op", cardType: "OP" },
  }, { modifiers: { shiftKey: true, button: 0 }, dialogApi: stub.api });
  check("D-extraParams 携带旧 cardType 也不得落成 OP", out?.kind === "roll"
    && out.params.cardType === "NO" && out.params.cardType !== "OP"
    && world.triggerCalls.every((call) => call.cardType === "NO"));
}

// ===========================================================================
// E. CB cover reroll contract preserved; legacy OP reroll rejected
// ===========================================================================
{
  const cb = makeMessage({
    id: "cb-cover", cardType: "CB", state: "open", chatCard: [{ particId: "a1" }],
    extraFlags: { coc: { reroll: { reason: "attacker-penalty-die", mode: "attacker", penaltyDice: 1, defenderForfeitsNextAttack: true } } },
  });
  const legacy = makeMessage({ id: "old-op", cardType: "OP", state: "open", chatCard: [{ particId: "a1" }, { particId: "a2" }] });
  makeWorld({ isGM: true, messages: [cb, legacy] });
  globalThis.game.users.activeGM = { id: "gm" };
  const cbOut = await BRPCheck.cocReroll({ messageId: "cb-cover" });
  check("E1 CB 扑掩体 reroll 契约保留", cbOut?.error === "combat-reroll-needs-new-attack"
    && cbOut.penaltyDice === 1 && cbOut.defenderForfeitsNextAttack === true && cb.updates.length === 0);
  const opOut = await BRPCheck.cocReroll({ messageId: "old-op" });
  check("E2 旧 OP reroll 拒绝且不写 flags", opOut?.error === "unsupported-card-type" && legacy.updates.length === 0);
  const cbClosed = makeMessage({ id: "cb-closed", cardType: "CB", state: "closed" });
  globalThis.game.messages.get = (id) => [cbClosed].find((message) => message.id === id) ?? null;
  const closedOut = await BRPCheck.cocReroll({ messageId: "cb-closed" });
  check("E3 CB 已关闭卡仍返回 card-closed", closedOut?.error === "card-closed");
}

// ===========================================================================
// F. Roll-request record and execution permission rules
// ===========================================================================
const requestMessage = (rec, id = "req-msg") => {
  const message = {
    id,
    flags: { brp: { coc: { request: rec } } },
    getFlag(scope, key) {
      if (scope === "brp" && key === "coc") return this.flags.brp.coc;
      return this.flags?.[scope]?.[key];
    },
  };
  message._id = id;
  return message;
};
{
  const msg = requestMessage({ actorId: "a1", actorName: "调查员", rollType: "SK", skillId: "s1", label: "侦查", requiredBand: "regular", askDialogOnClick: false });
  const world = makeWorld({ isGM: false, actors: [makeActor({ isOwner: false })], messages: [msg] });
  const out = await BRPCheck.rollRequest("req-msg", { actor: world.actorMap.get("a1"), isGM: false });
  check("F1 无权限时 warn 并返回 null、不触发", out === null && world.warns.length > 0 && world.triggerCalls.length === 0);
}
{
  const world = makeWorld({ isGM: false, actors: [makeActor({ isOwner: true })] });
  const out = await BRPCheck.rollRequest("req-msg", { isGM: false });
  check("F2 无消息记录返回 null", out === null);
}
{
  const rec = {
    actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查",
    requiredBand: "hard", bonusDice: 1, penaltyDice: 2, flatMod: 3, cardType: "NO", askDialogOnClick: false,
  };
  const actor = makeActor({ isOwner: true, token: { id: "tok1" } });
  const world = makeWorld({ isGM: false, actors: [actor], messages: [requestMessage(rec)], trigger: () => "ok" });
  const out = await BRPCheck.rollRequest("req-msg", { actor, isGM: false });
  check("F3 owner 触发 _trigger 并强制 shiftKey + actor/token", out === "ok"
    && world.triggerCalls.length === 1
    && world.triggerCalls[0].shiftKey === true
    && world.triggerCalls[0].cardType === "NO"
    && world.triggerCalls[0].requiredBand === "hard"
    && world.triggerCalls[0].bonusDice === 1
    && world.triggerCalls[0].penaltyDice === 2
    && world.triggerCalls[0].flatMod === 3
    && world.triggerCalls[0].skillId === "s1"
    && world.triggerCalls[0].actor === actor
    && world.triggerCalls[0].token?.id === "tok1"
    && !("askDialogOnClick" in world.triggerCalls[0]));
}
{
  const rec = { actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查", requiredBand: "hard", bonusDice: 1, penaltyDice: 2, flatMod: 3, cardType: "NO" };
  const world = makeWorld({ isGM: true, actors: [makeActor({ isOwner: false })], messages: [requestMessage(rec)], trigger: () => "ok" });
  const out = await BRPCheck.rollRequest("req-msg", { isGM: true });
  check("F4 GM 直接执行并解析 actor", out === "ok" && world.triggerCalls.length === 1
    && world.triggerCalls[0].actor?.id === "a1"
    && world.triggerCalls[0].requiredBand === "hard" && world.triggerCalls[0].bonusDice === 1
    && world.triggerCalls[0].penaltyDice === 2 && world.triggerCalls[0].flatMod === 3);
}
{
  const rec = { actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查" };
  const world = makeWorld({ isGM: true, actors: [makeActor({ isOwner: false })], messages: [requestMessage(rec)], trigger: () => "ok" });
  const out = await BRPCheck.rollRequest("req-msg", {});
  check("F5 未显式传 isGM 时读取 game.user.isGM", out === "ok" && world.triggerCalls.length === 1);
}
{
  const rec = {
    actorId: "a1", actorName: "甲", rollType: "SN", label: "理智",
    requiredBand: "regular", bonusDice: 0, penaltyDice: 0, flatMod: 0,
    sanLossSuccess: "1", sanLossFail: "1D6", askDialogOnClick: false,
  };
  const actor = makeActor({ isOwner: true });
  const world = makeWorld({ isGM: false, actors: [actor], messages: [requestMessage(rec)] });
  await BRPCheck.rollRequest("req-msg", { actor, isGM: false });
  check("F6 SAN 请求强制 NO 且使用记录损失对", world.triggerCalls.length === 1
    && world.triggerCalls[0].cardType === "NO"
    && world.triggerCalls[0].sanLossSuccess === "1"
    && world.triggerCalls[0].sanLossFail === "1D6");
}
{
  const rec = {
    actorId: "a1", actorName: "甲", rollType: "SN", label: "理智",
    requiredBand: "regular", bonusDice: 0, penaltyDice: 0, flatMod: 0,
    sanLossSuccess: "1", sanLossFail: "1D6", askDialogOnClick: true,
  };
  const actor = makeActor({ isOwner: true });
  const stub = dialogStub({ difficulty: "extreme", bonusDice: 2, penaltyDice: 1, flatMod: -4, sanLossPreset: "1/1D10", sanLossSuccess: "1", sanLossFail: "1D10" });
  const world = makeWorld({ isGM: true, actors: [actor], messages: [requestMessage(rec)], trigger: () => "ok-dialog" });
  const res = await BRPCheck.rollRequest("req-msg", { actor, isGM: true, dialogApi: stub.api });
  check("F7 askDialogOnClick SAN 预填并含损失字段，合并选择后触发",
    stub.calls.length === 1 && stub.calls[0].content.includes('name="difficulty"')
    && stub.calls[0].content.includes('name="sanLossPreset"')
    && res === "ok-dialog" && world.triggerCalls.length === 1
    && world.triggerCalls[0].requiredBand === "extreme"
    && world.triggerCalls[0].bonusDice === 2 && world.triggerCalls[0].penaltyDice === 1
    && world.triggerCalls[0].flatMod === -4
    && world.triggerCalls[0].sanLossSuccess === "1"
    && world.triggerCalls[0].sanLossFail === "1D10"
    && world.triggerCalls[0].cardType === "NO"
    && world.triggerCalls[0].shiftKey === true);
}
{
  const rec = { actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查", askDialogOnClick: true };
  const actor = makeActor({ isOwner: true });
  const world = makeWorld({ isGM: true, actors: [actor], messages: [requestMessage(rec)] });
  const res = await BRPCheck.rollRequest("req-msg", { actor, isGM: true, dialogApi: { input: async () => null } });
  check("F8 askDialogOnClick 取消返回 null 且不触发", res === null && world.triggerCalls.length === 0);
}
{
  const rec = {
    actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查",
    requiredBand: "average", bonusDice: 9, penaltyDice: -3, flatMod: 500,
  };
  const actor = makeActor({ isOwner: true });
  const world = makeWorld({ isGM: true, actors: [actor], messages: [requestMessage(rec)] });
  await BRPCheck.rollRequest("req-msg", { actor, isGM: true });
  check("F9 rollRequest 归一/钳制记录字段", world.triggerCalls.length === 1
    && world.triggerCalls[0].requiredBand === "regular"
    && world.triggerCalls[0].bonusDice === 2
    && world.triggerCalls[0].penaltyDice === 0
    && world.triggerCalls[0].flatMod === 99);
}
{
  const rec = { actorId: "a1", rollType: "LK", label: "幸运", rawScore: 50, targetScore: 50, omitRawTarget: true };
  const actor = makeActor({ isOwner: true });
  const world = makeWorld({ isGM: true, actors: [actor], messages: [requestMessage(rec)] });
  await BRPCheck.rollRequest("req-msg", { actor, isGM: true });
  check("F10 请求 omitRawTarget 触发时剔除分数", world.triggerCalls.length === 1
    && !("rawScore" in world.triggerCalls[0]) && !("targetScore" in world.triggerCalls[0]));
}
{
  const rec = { actorId: "a1", rollType: "SK", skillId: "s1", label: "侦查" };
  const actor = makeActor({ isOwner: true });
  const world = makeWorld({ isGM: true, actors: [actor], messages: [requestMessage(rec)] });
  world.checkApi._trigger = undefined;
  const res = await BRPCheck.rollRequest("req-msg", { actor, isGM: true });
  check("F11 _trigger 缺席时 warn 返回 null", res === null && world.warns.length === 0 && world.triggerCalls.length === 0);
}
{
  const rec = { actorId: "a1", actorName: "甲", rollType: "SK", skillId: "s1", label: "侦查", requiredBand: "hard", askDialogOnClick: false };
  const captures = [];
  const world = makeWorld({
    isGM: true,
    renderTemplate: async (template, data) => {
      captures.push({ template, data });
      return `<div class="mt-request"><button class="cardbutton" data-preset="coc-request-roll" data-request-id="${data.actorId}">roll</button></div>`;
    },
    chatCreate: async (data) => ({ id: "m-req", ...data }),
  });
  const actor = makeActor({ name: "甲" });
  const message = await BRPCheck.createRequestCard(rec, { actor });
  check("F12 createRequestCard 渲染模板并写入 flags.brp.coc.request",
    message?.id === "m-req"
    && captures.length === 1
    && captures[0].template === "systems/brp/templates/chat/roll-request.html"
    && eq(captures[0].data.record, rec)
    && captures[0].data.actorId === "a1"
    && captures[0].data.label === "侦查"
    && world.created.length === 1
    && world.created[0].speaker.alias === "甲"
    && eq(world.created[0].flags, { brp: { coc: { request: rec } } })
    && typeof world.created[0].content === "string"
    && world.created[0].content.includes('data-preset="coc-request-roll"'));
}
{
  makeWorld({ chatCreate: null });
  const out = await BRPCheck.createRequestCard({ actorId: "a1" }, {});
  check("F13 无 ChatMessage 时 createRequestCard 返回 null", out === null);
}

// ===========================================================================
// G. Viewer visibility DOM helper
// ===========================================================================
const fakeNode = (particId, particType) => {
  const node = { style: { display: "" }, dataset: {} };
  if (particId !== undefined) node.dataset.particId = particId;
  if (particType !== undefined) node.dataset.particType = particType;
  node.getAttribute = (name) => {
    if (name === "data-partic-id") return particId ?? null;
    if (name === "data-partic-type") return particType ?? null;
    return null;
  };
  return node;
};
const fakeRoot = ({ gmVisible = [], ownerOnly = [] } = {}) => ({
  querySelectorAll(selector) {
    if (selector === ".gm-visible-only") return gmVisible;
    if (selector === ".owner-only") return ownerOnly;
    return [];
  },
});
{
  const gmNode = fakeNode();
  const ownerNode = fakeNode("a1", "actor");
  const ownerVisible = fakeNode("a2", "actor");
  const noId = fakeNode();
  const root = fakeRoot({ gmVisible: [gmNode], ownerOnly: [ownerNode, ownerVisible, noId] });
  applyViewerVisibility(root, { isGM: false, ownsPartic: (id) => id === "a2" });
  check("G1 非 GM 隐藏所有 gm-visible-only", gmNode.style.display === "none");
  check("G2 非 GM 按 ownsPartic 决定 owner-only 可见性", ownerNode.style.display === "none"
    && ownerVisible.style.display === "");
  check("G3 无 data-partic-id 的 owner-only 对非 GM 隐藏（即使 ownsPartic 恒真）", noId.style.display === "none");
  const root2 = fakeRoot({ gmVisible: [fakeNode()], ownerOnly: [fakeNode("a1", "actor"), fakeNode()] });
  const root2Nodes = root2.querySelectorAll(".gm-visible-only").concat(root2.querySelectorAll(".owner-only"));
  applyViewerVisibility(root2, { isGM: false, ownsPartic: () => true });
  check("G4 无 id 节点始终 GM-only，有 id 且 owned 显示", root2Nodes[0].style.display === "none"
    && root2Nodes[1].style.display === "" && root2Nodes[2].style.display === "none");
}
{
  const gmNode = fakeNode();
  const ownerNode = fakeNode("a1", "actor");
  const noId = fakeNode();
  const root = fakeRoot({ gmVisible: [gmNode], ownerOnly: [ownerNode, noId] });
  applyViewerVisibility(root, { isGM: true, ownsPartic: () => false });
  check("G5 GM 看到所有 gm-visible-only 与 owner-only", gmNode.style.display === ""
    && ownerNode.style.display === "" && noId.style.display === "");
}
{
  const gmNode = fakeNode();
  const hiddenOwner = fakeNode("a1", "actor");
  const shownOwner = fakeNode("a2", "actor");
  const html = {
    querySelectorAll(selector) {
      if (selector === ".cardbutton") return [];
      if (selector === ".gm-visible-only") return [gmNode];
      if (selector === ".owner-only") return [hiddenOwner, shownOwner];
      return [];
    },
  };
  const actors = [
    makeActor({ id: "a1", isOwner: false }),
    makeActor({ id: "a2", isOwner: true }),
  ];
  makeWorld({ actors, isGM: false });
  await BRPChat.renderMessageHook({}, html);
  check("G6 renderMessageHook 非 GM 走 applyViewerVisibility 隐藏未拥有项", gmNode.style.display === "none"
    && hiddenOwner.style.display === "none" && shownOwner.style.display === "");
  const gmNode2 = fakeNode();
  const ownerNode2 = fakeNode("a1", "actor");
  const htmlGm = {
    querySelectorAll(selector) {
      if (selector === ".cardbutton") return [];
      if (selector === ".gm-visible-only") return [gmNode2];
      if (selector === ".owner-only") return [ownerNode2];
      return [];
    },
  };
  makeWorld({ actors, isGM: true });
  await BRPChat.renderMessageHook({}, htmlGm);
  check("G7 renderMessageHook GM 不隐藏任何可见性节点", gmNode2.style.display === ""
    && ownerNode2.style.display === "");
}
{
  let threw = false;
  try {
    applyViewerVisibility(null, { isGM: false });
    applyViewerVisibility({}, { isGM: false });
  } catch { threw = true; }
  check("G8 applyViewerVisibility 对空/非 DOM 根安全返回", !threw);
}

// ===========================================================================
// H. startChat view-model wiring
// ===========================================================================
{
  const renders = [];
  makeWorld({
    renderTemplate: async (template, data) => {
      renders.push({ template, data });
      return "<div class=\"coc-stub\"></div>";
    },
  });
  const viewTemplates = [
    "roll-result.html", "roll-combat.html", "roll-damage.html", "roll-armour.html",
    "roll-declare.html", "quick-combat.html", "roll-request.html",
  ];
  for (const name of viewTemplates) {
    const input = {
      chatTemplate: `systems/brp/templates/chat/${name}`,
      cardType: name === "roll-combat.html" ? "CB" : "NO",
      rollType: name === "roll-damage.html" ? "DM"
        : name === "roll-armour.html" ? "AR"
          : name === "roll-combat.html" || name === "roll-declare.html" ? "CM"
            : name === "quick-combat.html" ? "QC" : "SK",
      chatCard: [],
    };
    await BRPCheck.startChat(input);
  }
  check("H1 7 个重写模板收到 view model", renders.length === viewTemplates.length
    && renders.every(({ data }) => Array.isArray(data.entries)
      && typeof data.kindKey === "string" && data.kindKey.length > 0
      && typeof data.cardClass === "string" && data.cardClass.startsWith("coc-card")),
    renders.map(({ template, data }) => ({ template, kindKey: data.kindKey, cardClass: data.cardClass })));

  renders.length = 0;
  const otherInputs = [
    { chatTemplate: "systems/brp/templates/chat/madness-perma.html", chatCard: [] },
    { chatTemplate: "systems/brp/templates/dialog/difficulty.hbs", cardType: "NO", rollType: "SK", chatCard: [] },
    { chatTemplate: "systems/brp/templates/chat/roll-result.html", cardType: "NO", rollType: "SK", chatCard: [] },
  ];
  for (const input of otherInputs) await BRPCheck.startChat(input);
  const viewResult = renders[2].data;
  check("H2 非重写模板保持原始引用；重写模板为 view", renders.length === 3
    && renders[0].data === otherInputs[0] && renders[1].data === otherInputs[1]
    && !("entries" in renders[0].data) && !("entries" in renders[1].data)
    && renders[2].data !== otherInputs[2] && Array.isArray(viewResult.entries));

  renders.length = 0;
  const broken = {
    chatTemplate: "systems/brp/templates/chat/roll-result.html",
    chatCard: [],
  };
  Object.defineProperty(broken, "cardType", {
    get() { throw new Error("view boom"); },
  });
  const warns = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warns.push(args); };
  try {
    await BRPCheck.startChat(broken);
  } finally {
    console.warn = originalWarn;
  }
  check("H3 buildChatCardView 抛错回落原始对象", renders.length === 1
    && renders[0].data === broken
    && renders[0].template === "systems/brp/templates/chat/roll-result.html"
    && warns.length === 1, { data: renders[0]?.data === broken, warns: warns.length });
}

// ===========================================================================
// I. Gesture dialog de-frontend, localization and preset roster
// ===========================================================================
{
  const world = makeWorld();
  const stub = dialogStub();
  await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
  const config = stub.calls[0];
  const html = config.content;
  check("I1 对话框 HTML 不含 mt- 前缀类名且使用 coc-check-*", !/\bmt-[a-z][a-z0-9-]*/i.test(html)
    && html.includes('class="coc-check-dialog"')
    && html.includes('class="coc-check-summary"')
    && html.includes('class="coc-check-actor"')
    && html.includes('class="coc-check-label"')
    && html.includes('class="coc-check-target"')
    && html.includes('class="coc-check-hero"')
    && html.includes('class="coc-check-die-badge">d100<')
    && html.includes("coc-check-fields")
    && html.includes('class="coc-check-field"'), html.slice(0, 300));
  check("I2 对话框窗口类名去前端化", config.classes.includes("dialog")
    && config.classes.includes("coc-check-window")
    && !config.classes.some((name) => /(^|-)mt-/.test(name)), config.classes);
  const source = readFileSync(new URL("../../module/apps/check.mjs", import.meta.url), "utf8");
  check("I3 check.mjs 源码不含 mt- 前缀类名", !source.includes("mt-coc-")
    && !/["'`]mt-[a-z]/.test(source) && !source.includes("GESTURE_BAND_LABELS"));
}
{
  const world = makeWorld();
  const prevI18n = globalThis.game.i18n;
  globalThis.game.i18n = {
    localize: (key) => ({
      "BRP.coc.chat.band.regular": "Regular",
      "BRP.coc.chat.band.hard": "Hard",
      "BRP.coc.chat.band.extreme": "Extreme",
      "BRP.coc.dialog.title": "Check",
      "BRP.coc.dialog.titleWithLabel": "{label} · Check",
      "BRP.coc.dialog.difficulty": "Difficulty",
      "BRP.coc.dialog.bonusDice": "Bonus Dice",
      "BRP.coc.dialog.penaltyDice": "Penalty Dice",
      "BRP.coc.dialog.sanLossPreset": "SAN Loss Preset",
      "BRP.coc.dialog.sanLossPair": "Success / Failure",
      "BRP.coc.dialog.sanLossSuccess": "Success Loss",
      "BRP.coc.dialog.sanLossFail": "Failure Loss",
      "BRP.coc.dialog.custom": "Custom",
      "BRP.coc.dialog.ok": "Confirm",
      "BRP.coc.dialog.cancel": "Cancel",
      "BRP.coc.request.noPermission": "No permission for this request.",
    }[key] ?? key),
    format: (key) => key,
  };
  try {
    const stub = dialogStub(null);
    await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: stub.api });
    const config = stub.calls[0];
    check("I4 有 game.i18n 时文案取自 lang 键", config.content.includes("Regular")
      && config.content.includes("Hard") && config.content.includes("Extreme")
      && config.content.includes("Difficulty") && config.content.includes("Bonus Dice")
      && config.content.includes("Penalty Dice")
      && config.window.title === "侦查 · Check"
      && config.ok.label === "Confirm" && config.cancel.label === "Cancel",
      { title: config.window.title, ok: config.ok, cancel: config.cancel });
    const sanStub = dialogStub(null);
    await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, altKey: true }, dialogApi: sanStub.api });
    const sanHtml = sanStub.calls[0].content;
    check("I5 SAN 对话框文案本地化", sanHtml.includes("SAN Loss Preset")
      && sanHtml.includes("Success / Failure") && sanHtml.includes("Custom")
      && sanHtml.includes('aria-label="Success Loss"') && sanHtml.includes('aria-label="Failure Loss"')
      && sanHtml.includes('class="coc-check-pair"'),
      sanHtml.slice(0, 200));
  } finally {
    globalThis.game.i18n = prevI18n;
  }

  // No i18n available -> Chinese fallback.
  makeWorld();
  delete globalThis.game.i18n;
  const fallbackStub = dialogStub(null);
  await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: fallbackStub.api });
  const fallbackConfig = fallbackStub.calls[0];
  check("I6 无 game.i18n 时中文兜底", fallbackConfig.content.includes("常规")
    && fallbackConfig.content.includes("困难") && fallbackConfig.content.includes("极难")
    && fallbackConfig.content.includes("难度") && fallbackConfig.content.includes("奖励骰")
    && fallbackConfig.content.includes("惩罚骰")
    && fallbackConfig.content.includes("<legend>配置</legend>")
    && fallbackConfig.window.title === "侦查 检定"
    && fallbackConfig.ok.label === "检定" && fallbackConfig.ok.icon === ""
    && fallbackConfig.cancel.label === "取消" && fallbackConfig.cancel.icon === "",
    { title: fallbackConfig.window.title, ok: fallbackConfig.ok, cancel: fallbackConfig.cancel });
}
{
  makeWorld();
  const hadOwn = Object.prototype.hasOwnProperty.call(BRPCheck, "sanLossPresets");
  const original = BRPCheck.sanLossPresets;
  try {
    BRPCheck.sanLossPresets = () => ({ custom: "Custom", "2/2": "2/2", "1/1D8": "1/1D8" });
    const stub = dialogStub(null);
    await BRPCheck.checkFromGesture({
      ...baseSan, sanLossPreset: "1/1D8", sanLossSuccess: "1", sanLossFail: "1D8",
    }, { modifiers: { button: 0, altKey: true }, dialogApi: stub.api });
    const html = stub.calls[0].content;
    check("I7 预设列表取 sanLossPresets 返回对象除 custom 外的键",
      html.includes('value="2/2"') && html.includes('value="1/1D8" selected')
      && !html.includes('value="0/0"') && !html.includes('value="1D6/1D20"'),
      html);
    const stubCustom = dialogStub(null);
    await BRPCheck.checkFromGesture({
      ...baseSan, sanLossPreset: "0/0", sanLossSuccess: "0", sanLossFail: "0",
    }, { modifiers: { button: 0, altKey: true }, dialogApi: stubCustom.api });
    check("I8 inferSanPreset 与对话框预设同源（表外回退 custom）",
      stubCustom.calls[0].content.includes('value="custom" selected'), stubCustom.calls[0].content);

    BRPCheck.sanLossPresets = () => { throw new Error("no game"); };
    const stubFallback = dialogStub(null);
    await BRPCheck.checkFromGesture({
      ...baseSan, sanLossPreset: "0/0", sanLossSuccess: "0", sanLossFail: "0",
    }, { modifiers: { button: 0, altKey: true }, dialogApi: stubFallback.api });
    const fallbackHtml = stubFallback.calls[0].content;
    check("I9 sanLossPresets 不可用时回落 GESTURE_SAN_PRESETS",
      fallbackHtml.includes('value="0/0" selected') && fallbackHtml.includes('value="1D6/1D20"'),
      fallbackHtml);
  } finally {
    if (hadOwn) BRPCheck.sanLossPresets = original;
    else delete BRPCheck.sanLossPresets;
  }
}
{
  const msg = requestMessage({
    actorId: "a1", actorName: "调查员", rollType: "SK", skillId: "s1", label: "侦查",
    requiredBand: "regular", askDialogOnClick: false,
  }, "req-perm");
  const world = makeWorld({ isGM: false, actors: [makeActor({ id: "a1", isOwner: false })], messages: [msg] });
  await BRPCheck.rollRequest("req-perm", { actor: world.actorMap.get("a1"), isGM: false });
  check("I10 无权限提示中文兜底", world.warns.length === 1
    && world.warns[0] === "没有权限执行此检定请求。", world.warns);

  const world2 = makeWorld({ isGM: true, actors: [makeActor({ id: "a1", isOwner: false })], messages: [msg] });
  globalThis.game.users.activeGM = { id: "gm" };
  globalThis.game.i18n = {
    localize: (key) => (key === "BRP.coc.request.noPermission" ? "No permission for this request." : key),
    format: (key) => key,
  };
  await BRPCheck.handleChatButton({ presetType: "coc-request-roll", targetChatId: "req-perm", originGM: false });
  check("I11 handleChatButton 无权限提示走 lang 键",
    world2.warns.length === 1 && world2.warns[0] === "No permission for this request.", world2.warns);
}

// ===========================================================================
// J. Sheet-facing entry (checkFromSheetAction): DOM event -> gesture machine
// ===========================================================================
{
  // Modifier normalisation from DOM events, via a spy on checkFromGesture.
  const prev = BRPCheck.checkFromGesture;
  const calls = [];
  BRPCheck.checkFromGesture = async (base, options) => {
    calls.push({ base, options });
    return "spy-result";
  };
  try {
    const actor = makeActor();
    const click = { type: "click", button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
    const out1 = await BRPCheck.checkFromSheetAction({ skillId: "s1" }, click, { actor });
    check("J1 普通 click 归一为 button 0 且原样返回", out1 === "spy-result"
      && calls[0].options.modifiers.button === 0
      && calls[0].options.modifiers.shiftKey === false
      && calls[0].options.actor === actor
      && calls[0].base.skillId === "s1");

    const menu = { type: "contextmenu", button: 0, shiftKey: true, altKey: true, ctrlKey: true, metaKey: true };
    await BRPCheck.checkFromSheetAction({ skillId: "s1" }, menu, { actor, isGM: true, dialogApi: "api" });
    check("J2 contextmenu 强制 button 2，shift/alt/ctrl/meta 透传",
      calls[1].options.modifiers.button === 2
      && calls[1].options.modifiers.shiftKey === true
      && calls[1].options.modifiers.altKey === true
      && calls[1].options.modifiers.ctrlKey === true
      && calls[1].options.modifiers.metaKey === true
      && calls[1].options.isGM === true && calls[1].options.dialogApi === "api");

    const shiftClick = { type: "click", button: 0, shiftKey: true, altKey: false, ctrlKey: false, metaKey: false };
    await BRPCheck.checkFromSheetAction({ skillId: "s1" }, shiftClick, {});
    check("J3 Shift 键状态透传", calls[2].options.modifiers.shiftKey === true
      && calls[2].options.modifiers.button === 0);
  } finally {
    BRPCheck.checkFromGesture = prev;
  }
}
{
  const click = { type: "click", button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const base = {
    actorId: "a1", actorName: "调查员", rollType: "SK", cardType: "NO",
    skillId: "s1", label: "侦查", targetScore: 65,
  };
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromSheetAction(base, click, { actor: makeActor(), dialogApi: stub.api });
  check("J4 左键弹完整对话框且 showDifficulty 为 true", stub.calls.length === 1
    && out?.kind === "roll" && stub.calls[0].content.includes('name="difficulty"')
    && stub.calls[0].content.includes('value="regular" selected'));
  const trig = world.triggerCalls[0] ?? {};
  check("J5 base 字段原样进入 _trigger 参数，shiftKey 由手势机补上",
    trig.actorId === "a1" && trig.actorName === "调查员" && trig.skillId === "s1"
    && trig.targetScore === 65 && trig.label === "侦查" && trig.shiftKey === true
    && !Object.prototype.hasOwnProperty.call(base, "shiftKey"));
}
{
  const shiftClick = { type: "click", button: 0, shiftKey: true, altKey: false, ctrlKey: false, metaKey: false };
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromSheetAction(baseSkill, shiftClick, { dialogApi: stub.api });
  check("J6 Shift+左键快掷不过对话框", stub.calls.length === 0
    && out?.kind === "roll" && out.params.cardType === "NO"
    && world.triggerCalls.length === 1 && world.triggerCalls[0].shiftKey === true);
}
{
  const menu = { type: "contextmenu", button: 2, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromSheetAction(baseSkill, menu, { dialogApi: stub.api });
  check("J7 contextmenu 右键拒绝、不弹框不掷骰", out?.error === "unsupported-gesture"
    && world.triggerCalls.length === 0 && stub.calls.length === 0 && world.created.length === 0);
}
{
  const altMenu = { type: "contextmenu", button: 2, shiftKey: false, altKey: true, ctrlKey: false, metaKey: false };
  const world = makeWorld();
  const stub = dialogStub();
  const out = await BRPCheck.checkFromSheetAction(baseSkill, altMenu, { dialogApi: stub.api });
  check("J8 Alt+右键同样拒绝", out?.error === "unsupported-gesture"
    && world.triggerCalls.length === 0 && stub.calls.length === 0);
}
{
  const ctrlClick = { type: "click", button: 0, shiftKey: false, altKey: false, ctrlKey: true, metaKey: false };
  const world = makeWorld({ isGM: true });
  const stub = dialogStub();
  const out = await BRPCheck.checkFromSheetAction(baseSkill, ctrlClick, { isGM: true, dialogApi: stub.api });
  check("J9 GM+Ctrl+左键产出请求卡", out?.kind === "request"
    && out.record?.actorId === "a1" && out.record?.skillId === "s1"
    && world.created.length === 1 && world.triggerCalls.length === 0
    && world.created[0]?.flags?.brp?.coc?.request?.skillId === "s1");

  const playerWorld = makeWorld({ isGM: false });
  const playerStub = dialogStub();
  const playerOut = await BRPCheck.checkFromSheetAction(baseSkill, { ...ctrlClick, metaKey: true, ctrlKey: false }, { isGM: false, dialogApi: playerStub.api });
  check("J10 非 GM Ctrl/Meta+左键仍是普通对话框检定", playerStub.calls.length === 1
    && playerOut?.kind === "roll" && playerOut.params.cardType === "NO"
    && playerWorld.created.length === 0 && playerWorld.triggerCalls.length === 1);
}
{
  // Sheet wiring: all check handlers route through the sheet entry and the
  // native character/NPC/vehicle sheets no longer wire a contextmenu check.
  const character = readFileSync(new URL("../../module/actor/sheets/coc/character.mjs", import.meta.url), "utf8");
  const npc = readFileSync(new URL("../../module/actor/sheets/coc/npc.mjs", import.meta.url), "utf8");
  const vehicle = readFileSync(new URL("../../module/actor/sheets/coc/vehicle.mjs", import.meta.url), "utf8");
  const init = readFileSync(new URL("../../module/hooks/init.mjs", import.meta.url), "utf8");
  const count = (text, needle) => text.split(needle).length - 1;
  check("J11 角色卡/NPC 检定 action 全部接入 checkFromSheetAction，伤害直滚保留",
    !character.includes("BRPCheck._trigger(") && !npc.includes("BRPCheck._trigger(")
    && count(character, "BRPCheck.checkFromSheetAction(") === 6
    && count(npc, "BRPCheck.checkFromSheetAction(") === 6
    && !character.includes("contextmenu") && !npc.includes("contextmenu")
    && vehicle.includes("extends CocNpcSheet") && !vehicle.includes("contextmenu")
    && init.includes("checkFromSheetAction:"));
}

{
  const rollTypeSource = readFileSync(new URL("../../module/apps/rollType.mjs", import.meta.url), "utf8");
  const itemSource = readFileSync(new URL("../../module/item/item.mjs", import.meta.url), "utf8");
  const retiredMapping = /cardType\s*=\s*['"](?:OP|GR|CO)['"]/;
  check("J12 旧入口源码不再产生 OP/GR/CO 映射，特征 RE/PP 保留",
    !retiredMapping.test(rollTypeSource) && !retiredMapping.test(itemSource)
    && rollTypeSource.includes("cardType = 'RE'") && rollTypeSource.includes("cardType = 'PP'"));
  const { BRPRollType } = await import("../../module/apps/rollType.mjs");
  const prevTrigger = BRPCheck._trigger;
  const calls = [];
  BRPCheck._trigger = async (opts) => { calls.push(opts); return "ok"; };
  try {
    makeWorld();
    const evt = {
      shiftKey: false, altKey: true, ctrlKey: true,
      target: { closest: () => ({ dataset: { itemId: "s1", skillId: "sk1" } }) },
    };
    const actor = makeActor();
    await BRPRollType._onSkillRoll(evt, {}, actor);
    await BRPRollType._onStatRoll({ ...evt, altKey: false, ctrlKey: true }, {}, actor);
    await BRPRollType._onStatRoll({ ...evt, altKey: true, ctrlKey: false }, {}, actor);
    await BRPRollType._onPassionRoll(evt, {}, actor);
    await BRPRollType._onReputationRoll(evt, {}, actor);
    await BRPRollType._onPersTraitRoll(evt, { opp: "false" }, actor);
  } finally {
    BRPCheck._trigger = prevTrigger;
  }
  check("J13 旧快捷键下技能/激情/名誉/特质落 NO，特征仍走 RE/PP",
    calls[0]?.rollType === "SK" && calls[0]?.cardType === "NO"
    && calls[1]?.rollType === "CH" && calls[1]?.cardType === "RE"
    && calls[2]?.rollType === "CH" && calls[2]?.cardType === "PP" && calls[2]?.characteristic === "pow"
    && calls[3]?.cardType === "NO" && calls[4]?.cardType === "NO" && calls[5]?.cardType === "NO",
    calls.map((call) => ({ rollType: call.rollType, cardType: call.cardType, characteristic: call.characteristic })));
}

// ===========================================================================
// K. DND 经典三段式对话框结构与 SAN 独立理智损失框
// ===========================================================================
{
  makeWorld();
  delete globalThis.game.i18n;
  const skillStub = dialogStub(null);
  await BRPCheck.checkFromGesture(baseSkill, { modifiers: { button: 0 }, dialogApi: skillStub.api });
  const skillCfg = skillStub.calls[0];
  check("K1 技能对话框包含 d100 表盘、唯一阈值 ≤ 65%、配置 fieldset 与 render 钩子",
    skillCfg.content.includes('class="coc-check-hero"')
    && skillCfg.content.includes("≤ 65%")
    && skillCfg.content.includes("<legend>配置</legend>")
    && !skillCfg.content.includes("<legend>理智损失</legend>")
    && typeof skillCfg.render === "function");

  const sanFullStub = dialogStub(null);
  await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, altKey: true }, dialogApi: sanFullStub.api });
  const sanFullHtml = sanFullStub.calls[0].content;
  check("K2 Alt+SAN 对话框同时拥有独立的配置框与理智损失框（成功扣 / 失败扣 + 常用贴片）",
    sanFullHtml.includes("≤ 55%")
    && sanFullHtml.includes("<legend>配置</legend>")
    && sanFullHtml.includes("<legend>理智损失</legend>")
    && sanFullHtml.includes("成功扣") && sanFullHtml.includes("失败扣")
    && sanFullHtml.includes("常用") && sanFullHtml.includes('data-coc-san-chip="1/1D6"'));

  const sanLossOnlyStub = dialogStub(null);
  await BRPCheck.checkFromGesture(baseSan, { modifiers: { button: 0, altKey: true, shiftKey: true }, dialogApi: sanLossOnlyStub.api });
  const sanLossOnlyHtml = sanLossOnlyStub.calls[0].content;
  check("K3 Shift+Alt+SAN lossOnly 对话框省略配置框、保留表盘与独立理智损失框",
    sanLossOnlyHtml.includes("≤ 55%")
    && !sanLossOnlyHtml.includes("<legend>配置</legend>")
    && sanLossOnlyHtml.includes("<legend>理智损失</legend>"));
}

// ===========================================================================
// L. Legacy OP message freeze: cocResolve and chat buttons no-op
// ===========================================================================
{
  const legacy = makeMessage({
    id: "legacy-op", cardType: "OP", state: "open",
    chatCard: [
      { particId: "a1", targetScore: 60, rawScore: 60, band: "regular", bandRank: 2, rollVal: 20, taskSuccess: true },
      { particId: "a2", targetScore: 50, rawScore: 50, band: "regular", bandRank: 2, rollVal: 30, taskSuccess: true },
    ],
  });
  const actor = makeActor({ id: "a2", system: { attribs: { hp: { value: 10, max: 10 } } } });
  const renders = [];
  const world = makeWorld({
    isGM: true, actors: [actor], messages: [legacy],
    renderTemplate: async (template) => { renders.push(template); return "<div></div>"; },
  });
  globalThis.game.users.activeGM = { id: "gm" };
  const resolved = await BRPCheck.cocResolve({ messageId: "legacy-op" });
  check("L1 旧 OP cocResolve 返回 unsupported 且不写 flags/不扣伤害",
    resolved?.error === "unsupported-card-type" && legacy.updates.length === 0
    && legacy.flags.brp.state === "open" && actor.system.attribs.hp.value === 10 && renders.length === 0);

  for (const cardType of ["OP", "GR", "CO"]) {
    const oldCard = makeMessage({
      id: `legacy-${cardType}`, cardType, state: "open",
      chatCard: [{ particId: "a1", targetScore: 50, band: "regular", bandRank: 2, rollVal: 20 }],
    });
    const modalWorld = makeWorld({ isGM: true, messages: [oldCard], renderTemplate: async () => { renders.push("rerender"); return ""; } });
    globalThis.game.users.activeGM = { id: "gm" };
    for (const presetType of ["resolve-op-card", "resolve-gr-card", "resolve-co-card", "close-card", "remove-gr-roll", "resolve-cb-card"]) {
      let threw = false;
      let out;
      try {
        out = await BRPCheck.handleChatButton({ presetType, targetChatId: `legacy-${cardType}`, origin: "gm", originGM: true, dataset: { rank: "0" } });
      } catch { threw = true; }
      check(`L2 旧 ${cardType} 按钮 ${presetType} no-op`, !threw
        && out?.error === "unsupported-card-type" && oldCard.updates.length === 0
        && renders.length === 0 && modalWorld.warns.length >= 1);
    }
  }
}

// ===========================================================================
const result = {
  checks: Object.keys(checks).length,
  failed: errors.length,
  errors,
  summary: checks,
};
console.log(JSON.stringify(result, null, 2));
if (errors.length) process.exit(1);
