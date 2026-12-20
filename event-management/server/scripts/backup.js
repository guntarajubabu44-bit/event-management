require('dotenv').config()
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const mongoose = require('mongoose')
const { connectDb } = require('../src/shared/config/db')

async function runBackup(outputRoot = path.join(__dirname, '..', 'backups')) {
  await connectDb()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = path.join(outputRoot, stamp)
  fs.mkdirSync(backupDir, { recursive: true })

  const collections = await mongoose.connection.db.listCollections().toArray()
  const manifest = { createdAt: new Date().toISOString(), collections: [] }

  for (const col of collections) {
    const docs = await mongoose.connection.db.collection(col.name).find({}).toArray()
    const outPath = path.join(backupDir, `${col.name}.json.gz`)
    const gzipped = zlib.gzipSync(Buffer.from(JSON.stringify(docs), 'utf8'))
    fs.writeFileSync(outPath, gzipped)
    manifest.collections.push({ name: col.name, count: docs.length, file: `${col.name}.json.gz` })
  }

  fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return { backupDir, manifest }
}

if (require.main === module) {
  runBackup()
    .then(async ({ backupDir, manifest }) => {
      console.log(`Backup written to ${backupDir} (${manifest.collections.length} collections)`)
      await mongoose.disconnect()
    })
    .catch(async (err) => {
      console.error('Database backup failed:', err.message)
      await mongoose.disconnect().catch(() => {})
      process.exit(1)
    })
}

module.exports = { runBackup }
