import initSqlJs from 'sql.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

let SQL
export async function loadDatabase() {
  SQL = await initSqlJs({ locateFile: () => '/demo/sql-wasm-browser.wasm' })
}

// Small compatibility layer for the synchronous node:sqlite methods used by
// the product. Every load gets a fresh DB. No persistence or file system.
export class DatabaseSync {
  #db = new SQL.Database()
  isTransaction = false
  exec(sql) {
    this.#db.run(sql)
    if (/^BEGIN/.test(sql)) this.isTransaction = true
    if (/^(COMMIT|ROLLBACK)/.test(sql)) this.isTransaction = false
  }
  prepare(sql) {
    const db = this.#db
    function* iterate(...args) {
      const statement = db.prepare(sql)
      try {
        statement.bind(args)
        while (statement.step()) yield statement.getAsObject()
      } finally {
        statement.free()
      }
    }
    return {
      iterate,
      get(...args) {
        for (const row of iterate(...args)) return row
      },
      all: (...args) => [...iterate(...args)],
      run(...args) {
        db.run(sql, args)
        return { changes: db.getRowsModified() }
      },
    }
  }
}

export const randomUUID = () => crypto.randomUUID()
export function createHash(name) {
  if (name !== 'sha256') throw Error('Unexpected hash type')
  return { update: (text) => ({ digest: () => bytesToHex(sha256(utf8ToBytes(text))) }) }
}

// Only the constant limits and local research functions survive tree shaking.
// An unexpected attempt to use a model, worker or provider must fail closed.
export function unavailable() {
  throw Error('External services are disabled in the browser demo.')
}
export { unavailable as Worker, unavailable as pathToFileURL, unavailable as isAbsolute }
