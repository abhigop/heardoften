import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'

export const revision = '1110a243fdf4706b3f48f1d95db1a4f5529b4d41'
export const directory = new URL('./.models/', import.meta.url)
export const artifacts = [
  {
    name: 'tokenizer.json',
    size: 466247,
    sha256: 'be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037',
  },
  {
    name: 'tokenizer_config.json',
    size: 350,
    sha256: 'acb92769e8195aabd29b7b2137a9e6d6e25c476a4f15aa4355c233426c61576b',
  },
  {
    name: 'model_quint8_avx2.onnx',
    size: 23046789,
    sha256: 'b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21',
  },
]

export function verify(file, bytes) {
  if (bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error('Unexpected contents for ' + file.name + '. Check the pinned model revision.')
  }
  return bytes
}

export async function readArtifact(file) {
  const path = new URL(file.name, directory)
  const info = await stat(path)
  if (!info.isFile() || info.size !== file.size) throw new Error('Unexpected file size for ' + file.name)
  return verify(file, await readFile(path))
}
