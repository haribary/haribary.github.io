// Leaves each session one entry on the all-time board, its best game, and
// writes the BEST item that says which entry that is (see store-dynamo.mjs).
// For the entries put there while the board still took every day's game.
// Safe to run again: all it ever removes is a session's entries other than
// its best. Prints counts only.
//
//   AWS_PROFILE=... AWS_REGION=us-west-2 TABLE_NAME=... node scripts/dedupe-board.mjs [--dry]

import { ALL_TIME } from "../src/store-memory.mjs";

export async function dedupe({ db, ddb, marshall, unmarshall, tableName, dry = false, log = console.log }) {
  const pk = `L#${ALL_TIME}`;
  const rows = [];
  let from;
  do {
    const r = await db.send(new ddb.QueryCommand({
      TableName: tableName,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: marshall({ ":pk": pk }),
      ConsistentRead: true,
      ExclusiveStartKey: from,
    }));
    for (const it of r.Items || []) rows.push(unmarshall(it));
    from = r.LastEvaluatedKey;
  } while (from);

  // The rows come back best first, so a session's first row is the one to
  // keep. A board key ends in the session id, which holds no "#".
  const kept = new Map(), extra = [];
  for (const row of rows) {
    const session = row.sk.slice(row.sk.lastIndexOf("#") + 1);
    if (kept.has(session)) extra.push(row);
    else kept.set(session, row);
  }

  let moved = 0;
  if (!dry) {
    for (const [session, row] of kept) {
      try {
        // Not if the session has put a better game up since the rows were read.
        await db.send(new ddb.PutItemCommand({
          TableName: tableName,
          Item: marshall({ pk: `${pk}#${session}`, sk: "BEST", bkey: row.sk, name: row.name, score: row.score, date: row.date }, { removeUndefinedValues: true }),
          ConditionExpression: "attribute_not_exists(pk) OR bkey >= :key",
          ExpressionAttributeValues: marshall({ ":key": row.sk }),
        }));
      } catch (e) {
        if (e?.name !== "ConditionalCheckFailedException") throw e;
        moved += 1;
      }
    }
    for (const row of extra) {
      await db.send(new ddb.DeleteItemCommand({ TableName: tableName, Key: marshall({ pk, sk: row.sk }) }));
    }
  }
  if (moved) log(`${moved} changed while this ran: run it again`);
  return { entries: rows.length, players: kept.size, extra: extra.length };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const tableName = process.env.TABLE_NAME;
  if (!tableName) { console.error("TABLE_NAME is not set"); process.exit(1); }
  const ddb = await import("@aws-sdk/client-dynamodb");
  const { marshall, unmarshall } = await import("@aws-sdk/util-dynamodb");
  const dry = process.argv.includes("--dry");
  const n = await dedupe({ db: new ddb.DynamoDBClient({}), ddb, marshall, unmarshall, tableName, dry });
  console.log(`${n.entries} entries from ${n.players} players; ${n.extra} ${dry ? "to remove" : "removed"}`);
}
