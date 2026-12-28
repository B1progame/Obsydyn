import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, parseReqs, gpusNamed, cpuScore } from '../src/lib/compat.ts'

const pc = (o = {}) => ({ os: 'windows', windows: 11, x64: true, cpu: 'AMD Ryzen 5 5600X 6-Core Processor', cores: 6, threads: 12, ghz: 3.7, ram_mb: 16300, gpus: [{ name: 'NVIDIA GeForce RTX 3060', vram_mb: 12100 }], free_mb: 212_000, ...o })
const line = (r, f) => r.lines.find(l => l.field === f)

// texts as Steam publishes them (appdetails, l=english and l=german)
const EN = '<strong>Minimum:</strong><br><ul class="bb_ul"><li>Requires a 64-bit processor and operating system<br></li><li><strong>OS:</strong> Windows 10 64-bit<br></li><li><strong>Processor:</strong> Intel Core i7-6700 or AMD Ryzen 5 1500X<br></li><li><strong>Memory:</strong> 12 GB RAM<br></li><li><strong>Graphics:</strong> NVIDIA GeForce GTX 1060 6GB or AMD Radeon RX 580 8GB<br></li><li><strong>DirectX:</strong> Version 12<br></li><li><strong>Storage:</strong> 100 GB available space<br></li><li><strong>Additional Notes:</strong> SSD required</li></ul>'
const DE = '<strong>Mindestanforderungen:</strong><br><ul class="bb_ul"><li>Setzt 64-Bit-Prozessor und -Betriebssystem voraus<br></li><li><strong>Betriebssystem *:</strong> Windows 7/8/10 (64-Bit)<br></li><li><strong>Prozessor:</strong> Intel® Core™ i5-2500K / AMD FX-6300<br></li><li><strong>Arbeitsspeicher:</strong> 8 GB RAM<br></li><li><strong>Grafik:</strong> NVIDIA® GeForce® GTX 770 (2 GB) / AMD Radeon™ R9 280 (3 GB)<br></li><li><strong>Speicherplatz:</strong> 65 GB verfügbarer Speicherplatz</li></ul>'

test('reads the labelled lines in English and German', () => {
  assert.deepEqual(Object.keys(parseReqs(EN)), ['os', 'cpu', 'ram', 'gpu', 'storage'])
  const de = parseReqs(DE)
  assert.deepEqual(Object.keys(de), ['os', 'cpu', 'ram', 'gpu', 'storage'])
  assert.equal(de.cpu, 'Intel Core i5-2500K / AMD FX-6300')
  assert.equal(parseReqs('Arbeitsspeicher: 4 GB\nSpeicherplatz: 500 MB').storage, '500 MB')
})

test('a strong PC meets both texts', () => {
  for (const t of [EN, DE]) {
    const r = compare(t, pc())
    assert.equal(r.overall, 'ok', JSON.stringify(r.lines.filter(l => l.verdict !== 'ok')))
  }
})

test('too little memory, space or an older Windows is not enough, with the reason', () => {
  const r = compare(EN, pc({ ram_mb: 8100, free_mb: 40_000 }))
  assert.equal(r.overall, 'no')
  assert.deepEqual([line(r, 'ram').why, line(r, 'ram').args], ['Needs {0} of memory.', ['12 GB']])
  assert.deepEqual(line(r, 'storage').args, ['100 GB'])
  assert.equal(line(compare('OS: Windows 11\nMemory: 8 GB\nGraphics: GTX 1060', pc({ windows: 10 })), 'os').verdict, 'no')
})

test('an unknown graphics card is never guessed', () => {
  const unknown = compare(EN, pc({ gpus: [{ name: 'Weird Adapter 3000', vram_mb: 8192 }] }))
  assert.equal(line(unknown, 'gpu').verdict, 'unknown')
  assert.equal(unknown.overall, 'unknown')
  assert.equal(line(compare('Graphics: A card with shader model 5\nMemory: 4 GB', pc()), 'gpu').verdict, 'unknown')
  // too little video memory is certain even without knowing the card
  assert.equal(line(compare(EN, pc({ gpus: [{ name: 'Weird Adapter 3000', vram_mb: 2048 }] })), 'gpu').verdict, 'no')
})

test('cards near the named one are only "probably", weaker ones are not enough', () => {
  const need = 'Graphics: NVIDIA GeForce GTX 1070\nMemory: 8 GB'
  const with_ = name => compare(need, pc({ gpus: [{ name, vram_mb: 8192 }] })).overall
  assert.equal(with_('NVIDIA GeForce RTX 3060'), 'ok')
  assert.equal(with_('AMD Radeon RX 5600 XT'), 'probably')
  assert.equal(with_('NVIDIA GeForce GTX 1650'), 'no')
  assert.equal(with_('NVIDIA GeForce GTX 1060 6GB'), 'no')
  // a laptop card counts for less than the desktop card of the same name
  assert.notEqual(with_('NVIDIA GeForce GTX 1070 Laptop GPU'), 'ok')
})

test('a page without a graphics card or memory line cannot be judged', () => {
  assert.equal(compare('OS: Windows 10', pc()).overall, 'unknown')
  assert.equal(compare('', pc()).overall, 'unknown')
})

test('card and processor names', () => {
  assert.deepEqual(gpusNamed('NVIDIA GeForce GTX 1050 Ti, AMD Radeon RX 6600 XT, Intel Arc A750, Intel UHD Graphics 630, RTX 4070 Ti SUPER').map(g => g.key), ['gtx1050ti', 'rtx4070tisuper', 'rx6600xt', 'uhd630', 'a750'])
  assert.ok(cpuScore('12th Gen Intel(R) Core(TM) i5-12400F') > cpuScore('Intel Core i7-4790K'))
  assert.ok(cpuScore('AMD Ryzen 7 7800X3D') > cpuScore('AMD Ryzen 5 3600'))
  assert.ok(cpuScore('Intel Core i7-8550U') < cpuScore('Intel Core i7-8700'))
  assert.equal(cpuScore('Some Server CPU 9000'), null)
})

test('an unknown processor is said to be unknown; core counts help', () => {
  assert.equal(line(compare('Processor: Intel Core i5-8400', pc({ cpu: 'Mystery Chip' })), 'cpu').verdict, 'unknown')
  assert.equal(line(compare('Processor: Quad Core 3 GHz', pc()), 'cpu').verdict, 'probably')
  assert.equal(line(compare('Prozessor: Achtkern-Prozessor', pc()), 'cpu').verdict, 'no')
})
