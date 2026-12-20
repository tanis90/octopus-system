import { BRPCheck } from "../apps/check.mjs"

const RETIRED_CARD_TYPES = new Set(['OP', 'GR', 'CO'])
const isRetiredCard = (message) => RETIRED_CARD_TYPES.has(String(message?.flags?.brp?.cardType ?? '').trim().toUpperCase())
const warnRetired = () => ui.notifications?.warn?.(game.i18n.localize('BRP.coc.chat.retiredCheck'))

export class GRCard {

  //Add a new entry to the shared card (CoC CB defender join)
  static async GRAdd(config, msgId) {
    //CoC CB joins are always written by the deterministic active GM and cap
    //the card at the two combatants; the octopus path below is untouched.
    const cocJoin = config?.cocJoin === true
    const cocWriter = cocJoin ? game.users?.activeGM : null
    const canWrite = cocJoin ? !!cocWriter && game.user.id === cocWriter.id : game.user.isGM
    if (canWrite) {
      let targetMsg = await game.messages.get(msgId)
      if (!targetMsg) { return false }
      if (isRetiredCard(targetMsg)) { warnRetired(); return false }
      if (cocJoin && (targetMsg.flags.brp.chatCard ?? []).length >= 2) {
        ui.notifications.warn(game.i18n.localize('BRP.resolveMax'))
        return false
      }

      let newChatCards = targetMsg.flags.brp.chatCard
      newChatCards.push(config.chatCard[0])
      const update = { 'flags.brp.chatCard': newChatCards }
      if (cocJoin && config.rolls) {
        //Keep the defender's real Roll on the message next to the attacker's.
        const rolls = Array.isArray(targetMsg.rolls) ? [...targetMsg.rolls] : []
        rolls.push(config.rolls)
        update.rolls = rolls
      }
      await targetMsg.update(update)
      const pushhtml = await BRPCheck.startChat(targetMsg.flags.brp)
      await targetMsg.update({ content: pushhtml })
      return true
    } else {
      const availableGM = cocJoin
        ? cocWriter?.id
        : game.users.find(d => d.active && d.isGM)?.id
      if (availableGM) {
        game.socket.emit('system.brp', {
          type: 'GRAdd',
          to: availableGM,
          value: { config, msgId }
        })
      } else {
        ui.notifications.warn(game.i18n.localize('BRP.noAvailableGM'))
      }
      return false
    }
  }


  //Remove an entry from the shared card (CoC CB open card)
  static async GRRemove(config) {
    let targetMsg = await game.messages.get(config.targetChatId)
    if (!targetMsg || isRetiredCard(targetMsg)) { return false }
    let rank = config.dataset.rank
    let newChatCards = targetMsg.flags.brp.chatCard
    newChatCards.splice(rank, 1)
    await targetMsg.update({ 'flags.brp.chatCard': newChatCards })
    return
  }


  static async GRClose(config) {
    let targetMsg = await game.messages.get(config.targetChatId)
    if (!targetMsg || isRetiredCard(targetMsg)) { return false }
    await targetMsg.update({
      'flags.brp.state': 'closed',
      'flgs.brp.successLevel': -1,
      'flags.brp.chatCard': []
    })
    const pushhtml = await BRPCheck.startChat(targetMsg.flags.brp)
    await targetMsg.update({ content: pushhtml })
    return
  }
}
