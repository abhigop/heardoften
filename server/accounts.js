import { asObject, fail, now, uid } from './store.js'
import { accountFields, accountIndex, planAccountImport, reserveNames } from '../shared/accounts.js'
import { dayKey } from '../shared/model.js'

function write(s, actor, fields, before) {
  const updatedAt = now()
  const account = s.put('account', {
    ...(before || { id: uid(), createdAt: updatedAt }),
    ...fields,
    updatedAt,
  })
  s.log(account.id, actor, before ? 'Updated company' : 'Added company', account.name)
  return account
}

function seedAccounts(s, members) {
  if (s.get('meta', 'sampleAccounts')) return
  const examples = [
    ['Northstar Labs', 98500, 13],
    ['Brightline', 25800, 48],
    ['Fieldstone', 21600, 101],
    ['Daybreak Studio', 4600, 26],
    ['Swiftframe', 3000, 54],
    ['Westbridge Energy', 140000, 9],
    ['Kiteworks Studio', 3200, 91],
    ['Juniper Works', 34800, 17],
    ['Boreal Freight', 86500, 201],
    ['Cloverwood', 13600, 120],
    ['Atlas Grove', 194000, 34],
    ['Wavelength Digital', 7200, 62],
    ['Orchard & Vale', 3600, 167],
    ['Breakwater Group', 122000, 74],
    ['Sundial Partners', 25200, 83],
    ['Silverpine Health', 76000, 23],
    ['Harborline', 104500, 127],
    ['Granite Systems', 172000, 145],
  ]
  s.transaction(() => {
    // Only assign fictional amounts to known sample names, never to user-supplied companies.
    if (!s.list('account').length) {
      const present = new Set(
        s
          .list('feedback')
          .filter((f) => f.sample)
          .map((f) => f.company),
      )
      const owners = members.filter((m) => m.active && m.role !== 'viewer')
      for (const [i, [name, arr, offset]] of examples.entries()) {
        if (!present.has(name)) continue
        const date = new Date()
        date.setDate(date.getDate() + offset)
        const fields = accountFields(
          { name, arr, currency: 'USD', renewal: dayKey(date), ownerId: owners[i % owners.length]?.id },
          null,
          members,
        )
        write(s, 'Heard Often', { ...fields, sample: true })
      }
    }
    s.put('meta', { id: 'sampleAccounts', edition: 1 })
  })
}

export function accountRoutes(app, store, auth, { demo = false } = {}) {
  if (demo) seedAccounts(store.scope(auth.demoWorkspaceId), auth.listMembers(auth.demoWorkspaceId))

  function save(req, res) {
    const s = store.scope(req.user.workspaceId)
    const input = asObject(req.body)
    res.json(
      s.transaction(() => {
        if (req.params.id && !Number.isSafeInteger(input.version))
          fail('Reopen the company before saving changes.', 409)
        const before = req.params.id ? s.requireRecord('account', req.params.id, input.version) : undefined
        const fields = accountFields(input, before, auth.listMembers(s.space))
        const others = s.list('account').filter((a) => a.id !== before?.id)
        reserveNames(accountIndex(others), fields)
        return write(s, req.user.name, fields, before)
      }),
    )
  }
  app.post('/api/accounts', auth.requireEditor, save)
  app.patch('/api/accounts/:id', auth.requireEditor, save)
  app.post('/api/accounts/import', auth.requireEditor, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { rows, expected } = asObject(req.body)
    if (!Array.isArray(expected)) fail('Preview this file before importing.')
    res.json(
      s.transaction(() => {
        const { entries, created, updated, unchanged } = planAccountImport(
          rows,
          s.list('account'),
          auth.listMembers(s.space),
          expected,
        )
        for (const { fields, before, action } of entries) {
          if (action !== 'keep') write(s, req.user.name, fields, before)
        }
        return { created, updated, unchanged }
      }),
    )
  })
}
