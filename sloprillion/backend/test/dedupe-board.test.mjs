import test from "node:test";
import assert from "node:assert/strict";
import { dedupe } from "../scripts/dedupe-board.mjs";
import { boardKey } from "../src/store-memory.mjs";

// A table of plain objects that answers the three commands the script sends.
const ddb = Object.fromEntries(["QueryCommand", "PutItemCommand", "DeleteItemCommand"].map((name) => [name, class { constructor(input) { this.input = input; } }]));
const plain = (x) => x;
function table(items) {
  const rows = new Map(items.map((it) => [`${it.pk}|${it.sk}`, it]));
  const send = async ({ constructor, input }) => {
    if (constructor === ddb.QueryCommand) {
      const pk = input.ExpressionAttributeValues[":pk"];
      return { Items: [...rows.values()].filter((it) => it.pk === pk).sort((a, b) => (a.sk < b.sk ? -1 : 1)) };
    }
    if (constructor === ddb.PutItemCommand) {
      const k = `${input.Item.pk}|${input.Item.sk}`, now = rows.get(k);
      if (now && !(now.bkey >= input.ExpressionAttributeValues[":key"])) throw Object.assign(new Error("condition"), { name: "ConditionalCheckFailedException" });
      rows.set(k, input.Item);
      return {};
    }
    rows.delete(`${input.Key.pk}|${input.Key.sk}`);
    return {};
  };
  const board = () => [...rows.values()].filter((it) => it.pk === "L#ALL").sort((a, b) => (a.sk < b.sk ? -1 : 1)).map((it) => [it.name, it.score]);
  return { rows, board, run: (dry, log = () => {}) => dedupe({ db: { send }, ddb, marshall: plain, unmarshall: plain, tableName: "t", dry, log }) };
}
const entry = (session, name, score, at, date) => ({ pk: "L#ALL", sk: boardKey(score, at, session), name, score, date });

test("dedupe-board: each session keeps its best entry and gets a BEST item for it", async () => {
  const t = table([
    entry("sessAAAA", "tack", 369, 2000, "2026-11-18"),
    entry("sessAAAA", "tack", 526, 3000, "2026-11-19"),
    entry("sessAAAA", "tack2", 274, 1000, "2026-11-17"),
    entry("sessBBBB", "katseye", 348, 1500, "2026-11-18"),
    entry("sessCCCC", "harrison", 301, 1000, "2026-11-17"),
    entry("sessCCCC", "harrison", 301, 4000, "2026-11-20"), // the same score again: the earlier game stays
    { pk: "L#2026-11-18", sk: boardKey(369, 2000, "sessAAAA"), name: "tack", score: 369 }, // a day's own list is left alone
  ]);
  assert.deepEqual(await t.run(true), { entries: 6, players: 3, extra: 3 });
  assert.equal(t.rows.size, 7, "a dry run writes nothing");

  assert.deepEqual(await t.run(false), { entries: 6, players: 3, extra: 3 });
  assert.deepEqual(t.board(), [["tack", 526], ["katseye", 348], ["harrison", 301]]);
  assert.deepEqual(t.rows.get("L#ALL#sessAAAA|BEST"), { pk: "L#ALL#sessAAAA", sk: "BEST", bkey: boardKey(526, 3000, "sessAAAA"), name: "tack", score: 526, date: "2026-11-19" });
  assert.equal(t.rows.get("L#ALL#sessCCCC|BEST").bkey, boardKey(301, 1000, "sessCCCC"));
  assert.ok(t.rows.has(`L#2026-11-18|${boardKey(369, 2000, "sessAAAA")}`));
  assert.equal(t.rows.size, 7); // 3 rows, 3 BEST items, the day's list

  // Again: nothing left to do, nothing changed.
  assert.deepEqual(await t.run(false), { entries: 3, players: 3, extra: 0 });
  assert.equal(t.rows.size, 7);
});

test("dedupe-board: a BEST item that points at a worse game is put right; one that points at a better game is left", async () => {
  const best = entry("sessAAAA", "tack", 526, 3000, "2026-11-19"), worse = entry("sessAAAA", "tack", 100, 9000, "2026-12-01");
  const t = table([best, worse, { pk: "L#ALL#sessAAAA", sk: "BEST", bkey: worse.sk, name: "tack", score: 100, date: "2026-12-01" }]);
  await t.run(false);
  assert.deepEqual(t.board(), [["tack", 526]]);
  assert.equal(t.rows.get("L#ALL#sessAAAA|BEST").bkey, best.sk);

  // The session put a better game up after the rows were read: its BEST item is not turned back.
  const newer = boardKey(600, 9500, "sessBBBB");
  const u = table([entry("sessBBBB", "katseye", 348, 1500, "2026-11-18"), { pk: "L#ALL#sessBBBB", sk: "BEST", bkey: newer, name: "katseye", score: 600, date: "2026-12-02" }]);
  const said = [];
  await u.run(false, (line) => said.push(line));
  assert.equal(u.rows.get("L#ALL#sessBBBB|BEST").bkey, newer);
  assert.deepEqual(said, ["1 changed while this ran: run it again"]);
});
