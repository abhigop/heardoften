import { asObject, fail, oneOf } from './store.js'
import { repeatReason, canConsolidate } from '../shared/repeats.js'

export function repeatRoutes(app, store, auth) {
  app.post('/api/repeats', auth.requireEditor, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { original, repeat, decision } = asObject(req.body)
    oneOf(decision, ['archive', 'separate'], 'review decision')
    if (!Number.isInteger(original?.version) || !Number.isInteger(repeat?.version))
      fail('Reload the reports before reviewing.')
    const current = s.transaction(() => {
      const a = s.requireRecord('feedback', original.id, original.version)
      const b = s.requireRecord('feedback', repeat.id, repeat.version)
      if (!repeatReason(a, b)) fail('These reports no longer look like copies. Refresh to review.', 409)
      if (decision === 'separate') {
        s.log(b.id, req.user.name, 'Kept reports separate', 'Compared with ' + a.id)
        return s.put('feedback', { ...b, separateFrom: [...new Set([...(b.separateFrom || []), a.id])] })
      }
      if (!canConsolidate(b)) fail('Keep survey responses, private conversations and open follow-ups active.')
      if (
        store.db
          .prepare(
            "SELECT 1 FROM records WHERE space=? AND kind='feedback' AND json_extract(data,'$.duplicateOf')=?",
          )
          .get(s.space, b.id)
      )
        fail('This report already has archived copies. Keep it as the primary report.')
      const stored = s.put('feedback', { ...b, archived: true, duplicateOf: a.id })
      s.log(b.id, req.user.name, 'Archived repeated report', 'Kept ' + a.source + ' · ' + a.id)
      s.log(a.id, req.user.name, 'Linked archived copy', b.source + ' · ' + b.id)
      return stored
    })
    res.json(current)
  })
}
