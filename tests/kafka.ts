import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { Kafka } from 'kafkajs'
import { openStore } from '../server/store'
import { today } from '../src/domain'

const url = process.env.TEST_DATABASE_URL,
  brokers = process.env.TEST_KAFKA_BROKERS
if (!url || !brokers) throw Error('Set disposable TEST_DATABASE_URL and TEST_KAFKA_BROKERS.')
const kafka = new Kafka({ brokers: brokers.split(','), clientId: 'siteledger-test' })
const topic = 'siteledger.events.v1'
const admin = kafka.admin()
await admin.connect()
await admin.createTopics({
  topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
  waitForLeaders: true,
})
await admin.disconnect()
const db = await openStore(url, '', true)
const id = randomUUID(),
  consumer = kafka.consumer({ groupId: 'test-' + id })
const version = (await db.read()).version
const s = await db.write(
  'owner',
  {
    type: 'create',
    name: id,
    client: 'Example Ltd',
    location: 'Test site',
    budget: 100000,
    followup: today(),
    deadline: today(20),
  },
  version,
  id,
  ['kafka'],
)
const child = spawn(process.execPath, ['--import', 'tsx', 'server/worker.ts'], {
  env: { PATH: process.env.PATH, DATABASE_URL: url, SITE_MODE: 'demo', KAFKA_BROKERS: brokers },
  stdio: 'inherit',
})
try {
  await consumer.connect()
  await consumer.subscribe({ topic, fromBeginning: true })
  let found = false
  await consumer.run({
    eachMessage: async ({ message }) => {
      const event = JSON.parse(message.value!.toString())
      if (event.data.command.name !== id) return
      assert.equal(message.key?.toString(), s.projects[0].id)
      assert.equal(event.type, 'in.siteledger.create.v1')
      assert.equal(event.id, String(version + 1))
      found = true
    },
  })
  for (let i = 0; i < 120 && !found; i++) await sleep(250)
  assert.ok(found, 'Could not read back the published event')
  const [out] = await db.transaction((q) =>
    q("SELECT delivered FROM outbox WHERE seq=$1 AND target='kafka'", [version + 1]),
  )
  assert.ok(out.delivered)
  console.log('PostgreSQL → Rust event → outbox → Kafka worker → consumer verified')
} finally {
  if (child.exitCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  await consumer.disconnect()
  await db.close()
}
