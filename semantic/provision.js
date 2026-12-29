// This is the only code path that downloads weights. The app never imports this module.
import { mkdir, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { artifacts, directory, readArtifact, revision, verify } from './artifacts.js'

async function provision(file) {
  try {
    await readArtifact(file)
    console.log('Verified', file.name)
    return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const prefix = 'https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/' + revision + '/'
  const path = (file.name.endsWith('.onnx') ? 'onnx/' : '') + file.name
  const response = await fetch(prefix + path, { signal: AbortSignal.timeout(120000) })
  if (!response.ok || !response.url.startsWith('https://'))
    throw new Error('Could not fetch ' + path + ' (HTTP ' + response.status + ')')
  const buffer = Buffer.alloc(file.size)
  let offset = 0
  for await (const chunk of response.body) {
    if (offset + chunk.length > buffer.length) throw new Error('Unexpected download size for ' + path)
    buffer.set(chunk, offset)
    offset += chunk.length
  }
  verify(file, buffer.subarray(0, offset))
  await writeFile(new URL(file.name, directory), buffer, { flag: 'wx' })
  console.log('Installed and verified', file.name, file.size, 'bytes')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await mkdir(directory, { recursive: true })
  for (const file of artifacts) await provision(file)
}
