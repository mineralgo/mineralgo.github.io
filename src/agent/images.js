import { AGENT_CONFIG } from './mock.js'
export async function validateImage(file) {
  if (!file || file.size > AGENT_CONFIG.maxImageBytes || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('请选择 5 MB 以内的 JPEG、PNG 或 WebP / Choose JPEG, PNG or WebP up to 5 MB')
  const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer())
  const jpeg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255
  const png = [137,80,78,71,13,10,26,10].every((v,i) => bytes[i]===v)
  const webp = String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP'
  if (!(file.type==='image/jpeg' && jpeg || file.type==='image/png' && png || file.type==='image/webp' && webp)) throw new Error('文件内容与图片类型不符 / Invalid image content')
  const bitmap = await createImageBitmap(file)
  const tooLarge = bitmap.width * bitmap.height > 20000000
  bitmap.close()
  if (tooLarge) throw new Error('图片不能超过 2000 万像素 / Maximum 20 megapixels')
  return file
}
