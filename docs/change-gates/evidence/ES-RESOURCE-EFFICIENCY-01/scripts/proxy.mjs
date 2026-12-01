// Counting TCP proxy: 55433 -> 55432; writes byte counters to a JSON file on demand.
import net from 'node:net'
import fs from 'node:fs'
const out = process.argv[2]
let toClient = 0, toServer = 0
net.createServer((c) => {
  const s = net.connect(55432, '127.0.0.1')
  c.on('data', (d) => { toServer += d.length; s.write(d) })
  s.on('data', (d) => { toClient += d.length; c.write(d) })
  c.on('close', () => s.destroy()); s.on('close', () => c.destroy())
  c.on('error', () => s.destroy()); s.on('error', () => c.destroy())
}).listen(55433, '127.0.0.1')
setInterval(() => fs.writeFileSync(out, JSON.stringify({ toClient, toServer })), 50)
