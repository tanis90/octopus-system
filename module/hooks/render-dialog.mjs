import { BRPCheck } from '../apps/check.mjs'

export function listen() {
  Hooks.on('renderApplicationV2', (app, element) => {
    BRPCheck.wireGestureDialog?.(element ?? app)
  })

  Hooks.on('renderDialog', (dialog, html) => {
    const form = html.find('form')
    if (form.is('#document-create') && form.find('select').length !== 0) {
      const entityCreateSelectTag = form.find("[name='type']")
      const entitySortedList = []
      entityCreateSelectTag.children().each((o, entityOption) => {
        const key = entityOption.textContent
        if (game.i18n.has(`BRP.${key}`)) {
          entityOption.textContent = game.i18n.localize(`BRP.${key}`)
        }
        entitySortedList.push(entityOption)
      })
      entityCreateSelectTag.empty()
      entityCreateSelectTag.append(
        entitySortedList.sort((first, second) =>
          first.innerText.localeCompare(second.innerText)
        )
      )
    }
  })
}
