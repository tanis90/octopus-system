// Shared chat-card dice animation helper (used by the combat card).
export async function showDiceRoll(chatCard) {
  // If this is a Combat roll then roll the dice if Dice so Nice is used.
  if (game.modules.get('dice-so-nice')?.active) {
    // CoC stores the percentile value (bonus/penalty pools cannot be read from
    // the summed dice total); octopus keeps its historical rollResult.
    const shown = chatCard.band ? Number(chatCard.rollVal) : Number(chatCard.rollResult)
    let tens = Math.floor(shown / 10)
    let units = shown - (10 * tens)
    if (shown === 100) {
      tens = 0
      units = 0
    }
    const diceData = {
      throws: [{
        dice: [
          {
            resultLabel: shown,
            result: tens,
            type: "d100",
            options: {},
            vectors: []
          },
          {
            resultLabel: shown,
            result: units,
            type: "d10",
            options: {},
            vectors: []
          }
        ]
      }]
    }
    game.dice3d.show(diceData, game.user, true, null, false)  // Dice Data,user,sync,whispher,blind
  }
}

export const ChatDice = Object.freeze({ showDiceRoll })
