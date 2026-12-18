import { createRequire } from 'node:module'

const require = createRequire(new URL('../../src/package.json', import.meta.url))
const {
  DynamoDBClient,
  DescribeTableCommand,
  QueryCommand,
  GetItemCommand,
  PutItemCommand,
  BatchWriteItemCommand,
} = require('@aws-sdk/client-dynamodb')

const DATA_TABLES = [
  'if-health',
  'if-sessions',
  'if-health-templates',
  'if-powerlifting-requests',
  'if-powerlifting-goals',
  'if-powerlifting-analysis-cache',
  'if-powerlifting-custom-frames',
  'if-powerlifting-glossary',
  'if-powerlifting-user-competitions',
  'if-powerlifting-user-federations',
  'if-powerlifting-notifications',
  'if-supplements',
]

const PROFILE_COPY_FIELDS = [
  'sex',
  'bodyweight_kg',
  'training_maxes',
  'training_maxes_estimated',
  'maxes_date',
  'country',
  'region',
  'ranking_country',
  'ranking_region',
  'bio',
  'tags',
  'publication',
  'profile_visibility',
  'public_training_summary_enabled',
  'athlete_basics_complete',
  'profile_complete',
  'federations',
]

const PROTECTED_TARGETS = new Set(['operator', 'sir_simpalot', 'juliosueiras'])

function parseArgs(argv) {
  const args = {
    region: 'ca-central-1',
    sourcePk: 'operator',
    sourceUserPk: 'sir_simpalot',
    targetPk: 'person_be8959131fea4ca395a38e8f',
    confirm: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--region') args.region = argv[++i]
    else if (arg === '--source-pk') args.sourcePk = argv[++i]
    else if (arg === '--source-user-pk') args.sourceUserPk = argv[++i]
    else if (arg === '--target-pk') args.targetPk = argv[++i]
    else if (arg === '--confirm') args.confirm = true
  }
  return args
}

async function keyAttrs(client, tableName) {
  const { Table } = await client.send(new DescribeTableCommand({ TableName: tableName }))
  const hash = Table.KeySchema.find(k => k.KeyType === 'HASH').AttributeName
  const range = Table.KeySchema.find(k => k.KeyType === 'RANGE')?.AttributeName
  return { hash, range }
}

async function queryAll(client, tableName, hashAttr, pkValue) {
  const items = []
  let ExclusiveStartKey
  do {
    const resp = await client.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: '#pk = :pk',
      ExpressionAttributeNames: { '#pk': hashAttr },
      ExpressionAttributeValues: { ':pk': { S: pkValue } },
      ExclusiveStartKey,
    }))
    items.push(...(resp.Items || []))
    ExclusiveStartKey = resp.LastEvaluatedKey
  } while (ExclusiveStartKey)
  return items
}

async function batchWriteAll(client, tableName, requests) {
  for (let i = 0; i < requests.length; i += 25) {
    let pending = requests.slice(i, i + 25)
    let attempt = 0
    while (pending.length > 0) {
      const resp = await client.send(new BatchWriteItemCommand({
        RequestItems: { [tableName]: pending },
      }))
      pending = resp.UnprocessedItems?.[tableName] || []
      if (pending.length > 0) {
        attempt += 1
        await new Promise(resolve => setTimeout(resolve, Math.min(1000, 100 * attempt)))
      }
    }
  }
}

function rewriteItem(item, hashAttr, sourcePks, targetPk) {
  const cloned = structuredClone(item)
  cloned[hashAttr] = { S: targetPk }
  for (const field of ['athlete_pk', 'person_pk', 'owner_pk', 'user_id', 'requester_pk']) {
    if (cloned[field]?.S && sourcePks.has(cloned[field].S)) {
      cloned[field] = { S: targetPk }
    }
  }
  return cloned
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (PROTECTED_TARGETS.has(args.targetPk)) {
    throw new Error(`Refusing to overwrite protected target pk: ${args.targetPk}`)
  }
  const client = new DynamoDBClient({ region: args.region })
  const sourcePks = new Set([args.sourcePk, args.sourceUserPk])

  for (const tableName of DATA_TABLES) {
    const { hash, range } = await keyAttrs(client, tableName)
    const existing = [
      ...(await queryAll(client, tableName, hash, args.targetPk)),
      ...(await queryAll(client, tableName, hash, `Grant#${args.targetPk}`)),
    ]
    const fromOperator = await queryAll(client, tableName, hash, args.sourcePk)
    const fromUser = args.sourceUserPk !== args.sourcePk
      ? await queryAll(client, tableName, hash, args.sourceUserPk)
      : []

    const dedup = new Map()
    for (const item of [...fromOperator, ...fromUser]) {
      const sk = range ? JSON.stringify(item[range]) : '__single__'
      if (!dedup.has(sk)) {
        dedup.set(sk, rewriteItem(item, hash, sourcePks, args.targetPk))
      }
    }
    const toWrite = [...dedup.values()]
    console.log(`${tableName}: purge=${existing.length} clone=${toWrite.length}`)

    if (!args.confirm) continue

    if (existing.length > 0) {
      const deletes = existing.map(item => {
        const Key = { [hash]: item[hash] }
        if (range) Key[range] = item[range]
        return { DeleteRequest: { Key } }
      })
      await batchWriteAll(client, tableName, deletes)
    }
    if (toWrite.length > 0) {
      const puts = toWrite.map(Item => ({ PutRequest: { Item } }))
      await batchWriteAll(client, tableName, puts)
    }
  }

  const srcProfile = (await client.send(new GetItemCommand({
    TableName: 'if-user',
    Key: { pk: { S: args.sourceUserPk } },
  }))).Item
  const dstProfile = (await client.send(new GetItemCommand({
    TableName: 'if-user',
    Key: { pk: { S: args.targetPk } },
  }))).Item

  if (srcProfile && dstProfile) {
    const merged = structuredClone(dstProfile)
    for (const field of PROFILE_COPY_FIELDS) {
      if (srcProfile[field] !== undefined) {
        merged[field] = structuredClone(srcProfile[field])
      }
    }
    delete merged.mapped_pk
    merged.updated_at = { S: new Date().toISOString() }
    console.log(`if-user: merge profile basics ${args.sourceUserPk} -> ${args.targetPk}`)
    if (args.confirm) {
      await client.send(new PutItemCommand({ TableName: 'if-user', Item: merged }))
    }
  }

  console.log(args.confirm ? 'Clone completed.' : 'Dry run only (pass --confirm to execute).')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
