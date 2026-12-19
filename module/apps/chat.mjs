import { BRPCheck } from '../apps/check.mjs';
import { BRPactorDetails } from '../apps/actorDetails.mjs';

export function addChatListeners(html) {
  html.on('click', '.cardbutton', BRPCheck.triggerChatButton)
  //return
}

const readPartic = (node) => {
  const dataset = node?.dataset ?? {};
  const id = dataset.particId ?? node?.getAttribute?.('data-partic-id') ?? '';
  const type = dataset.particType ?? node?.getAttribute?.('data-partic-type') ?? '';
  return { id: String(id ?? ''), type: String(type ?? '') };
};

// Presentation-only visibility for chat cards: hide what this viewer must not
// see. Interaction wiring lives elsewhere and is never touched here.
export function applyViewerVisibility(root, { isGM = false, ownsPartic = null } = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return
  const gm = isGM === true
  const owns = typeof ownsPartic === 'function' ? ownsPartic : () => false
  if (!gm) {
    for (const elem of root.querySelectorAll('.gm-visible-only')) {
      if (elem?.style) elem.style.display = 'none'
    }
  }
  for (const zone of root.querySelectorAll('.owner-only')) {
    const { id, type } = readPartic(zone)
    // Nodes without data-partic-id are GM-only.
    const visible = gm || (!!id && owns(id, type) === true)
    if (!visible && zone?.style) zone.style.display = 'none'
  }
}

export class BRPChat {
  static async renderMessageHook(message, html) {
    ui.chat.scrollBottom()
    html.querySelectorAll(".cardbutton").forEach(b => b.addEventListener('click', BRPCheck.triggerChatButton));
    const isGM = game.user.isGM === true
    let ownsPartic = null
    if (!isGM && typeof html.querySelectorAll === 'function') {
      const resolved = new Map()
      for (const zone of html.querySelectorAll('.owner-only')) {
        const { id, type } = readPartic(zone)
        if (!id) continue
        const key = `${id}\u0000${type}`
        if (resolved.has(key)) continue
        let actor = null
        try { actor = await BRPactorDetails._getParticipant(id, type) } catch { actor = null }
        resolved.set(key, actor)
      }
      ownsPartic = (id, type) => {
        const actor = resolved.get(`${id}\u0000${type}`)
        return actor ? actor.isOwner === true : false
      }
    }
    applyViewerVisibility(html, { isGM, ownsPartic })
    ui.chat.scrollBottom()
    return
  }
}
